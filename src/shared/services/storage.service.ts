import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, extname, join, normalize, resolve } from 'node:path';
import { v2 as cloudinary } from 'cloudinary';
import type { UploadApiResponse } from 'cloudinary';
import { env } from '../../config/env.js';
import { AppError, ServiceUnavailableError } from '../errors/index.js';
import { signHmacSha512 } from '../utils/crypto.js';

export interface StoredFile {
  key: string;
  url: string;
  size: number;
  contentType: string;
}

export interface StorageService {
  save(input: { key: string; buffer: Buffer; contentType: string }): Promise<StoredFile>;
  delete(key: string): Promise<void>;
  getPublicUrl(key: string): string;
  getSignedUrl(key: string, expiresInSeconds?: number): Promise<string>;
  read(key: string): Promise<Buffer>;
}

function sanitizeKey(key: string): string {
  const normalized = normalize(key).replace(/^(\.\.(\/|\\|$))+/, '');
  if (normalized.includes('..')) {
    throw new AppError('Invalid storage key', 400, 'INVALID_STORAGE_KEY');
  }
  return normalized.replace(/^[/\\]+/, '');
}

class LocalStorageService implements StorageService {
  private readonly baseDir: string;

  constructor(baseDir: string) {
    this.baseDir = resolve(baseDir);
  }

  private resolvePath(key: string): string {
    const safeKey = sanitizeKey(key);
    const fullPath = resolve(join(this.baseDir, safeKey));
    if (!fullPath.startsWith(this.baseDir)) {
      throw new AppError('Invalid storage key', 400, 'INVALID_STORAGE_KEY');
    }
    return fullPath;
  }

  async save(input: { key: string; buffer: Buffer; contentType: string }): Promise<StoredFile> {
    const target = this.resolvePath(input.key);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, input.buffer);
    return {
      key: input.key,
      url: this.getPublicUrl(input.key),
      size: input.buffer.byteLength,
      contentType: input.contentType,
    };
  }

  async delete(key: string): Promise<void> {
    try {
      await unlink(this.resolvePath(key));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }
  }

  getPublicUrl(key: string): string {
    return `${env.APP_BASE_URL}/files/${sanitizeKey(key)}`;
  }

  async getSignedUrl(key: string, expiresInSeconds = 900): Promise<string> {
    const safeKey = sanitizeKey(key);
    const expires = Math.floor(Date.now() / 1000) + expiresInSeconds;
    const signature = signHmacSha512(env.JWT_ACCESS_SECRET, `${safeKey}:${expires}`);
    return `${env.APP_BASE_URL}/files/${safeKey}?expires=${expires}&signature=${signature}`;
  }

  async read(key: string): Promise<Buffer> {
    return readFile(this.resolvePath(key));
  }
}

const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif', 'heic', 'heif', 'avif']);

function splitKey(key: string): { folder: string; base: string; ext: string } {
  const safeKey = sanitizeKey(key).replace(/\\/g, '/');
  const ext = extname(safeKey).replace('.', '').toLowerCase();
  const base = ext ? safeKey.slice(0, -(ext.length + 1)) : safeKey;
  const slash = base.lastIndexOf('/');
  return {
    folder: slash === -1 ? '' : base.slice(0, slash),
    base: slash === -1 ? base : base.slice(slash + 1),
    ext,
  };
}

class CloudinaryStorageService implements StorageService {
  private readonly cloudName: string;
  private readonly folder: string;

  constructor(credentials: { cloudName: string; apiKey: string; apiSecret: string; folder: string }) {
    this.cloudName = credentials.cloudName;
    this.folder = credentials.folder.replace(/^\/+|\/+$/g, '');
    cloudinary.config({
      cloud_name: credentials.cloudName,
      api_key: credentials.apiKey,
      api_secret: credentials.apiSecret,
      secure: true,
    });
  }

  private resolvePublicId(key: string): { publicId: string; format: string; resourceType: 'image' | 'raw' } {
    const { folder, base, ext } = splitKey(key);
    const scopedFolder = this.folder ? (folder ? `${this.folder}/${folder}` : this.folder) : folder;
    const publicId = scopedFolder ? `${scopedFolder}/${base}` : base;
    return {
      publicId,
      format: ext,
      resourceType: IMAGE_EXTENSIONS.has(ext) ? 'image' : 'raw',
    };
  }

  async save(input: { key: string; buffer: Buffer; contentType: string }): Promise<StoredFile> {
    const { publicId, resourceType } = this.resolvePublicId(input.key);
    const result = await new Promise<UploadApiResponse>((resolvePromise, rejectPromise) => {
      const upload = cloudinary.uploader.upload_stream(
        {
          public_id: publicId,
          resource_type: resourceType,
          overwrite: true,
          invalidate: true,
        },
        (error, response) => {
          if (error || !response) {
            rejectPromise(error ?? new Error('Cloudinary upload failed'));
            return;
          }
          resolvePromise(response);
        },
      );
      upload.end(input.buffer);
    }).catch((error: unknown) => {
      throw new AppError('Failed to upload file to storage', 502, 'STORAGE_UPLOAD_FAILED', {
        cause: error instanceof Error ? error.message : String(error),
      });
    });

    return {
      key: input.key,
      url: result.secure_url,
      size: input.buffer.byteLength,
      contentType: input.contentType,
    };
  }

  async delete(key: string): Promise<void> {
    const { publicId, resourceType } = this.resolvePublicId(key);
    try {
      await cloudinary.uploader.destroy(publicId, { resource_type: resourceType, invalidate: true });
    } catch (error) {
      throw new AppError('Failed to delete file from storage', 502, 'STORAGE_DELETE_FAILED', {
        cause: error instanceof Error ? error.message : String(error),
      });
    }
  }

  getPublicUrl(key: string): string {
    const { folder, base, ext } = splitKey(key);
    const scopedFolder = this.folder ? (folder ? `${this.folder}/${folder}` : this.folder) : folder;
    const scoped = scopedFolder ? `${scopedFolder}/${base}` : base;
    const resourceType = IMAGE_EXTENSIONS.has(ext) ? 'image' : 'raw';
    return `https://res.cloudinary.com/${this.cloudName}/${resourceType}/upload/${scoped}${ext ? `.${ext}` : ''}`;
  }

  async getSignedUrl(key: string, expiresInSeconds = 900): Promise<string> {
    const { publicId, format, resourceType } = this.resolvePublicId(key);
    const expiresAt = Math.floor(Date.now() / 1000) + expiresInSeconds;
    if (!format) {
      return cloudinary.url(publicId, { resource_type: resourceType, type: 'upload', sign_url: true, secure: true });
    }
    return cloudinary.utils.private_download_url(publicId, format, {
      resource_type: resourceType,
      type: 'upload',
      expires_at: expiresAt,
    });
  }

  async read(key: string): Promise<Buffer> {
    const url = await this.getSignedUrl(key, 60);
    const response = await fetch(url);
    if (!response.ok) {
      throw new AppError('Failed to read file from storage', 502, 'STORAGE_READ_FAILED');
    }
    return Buffer.from(await response.arrayBuffer());
  }
}

function createStorageService(): StorageService {
  switch (env.STORAGE_DRIVER) {
    case 'cloudinary': {
      if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) {
        throw new ServiceUnavailableError('Cloudinary storage driver is missing credentials');
      }
      return new CloudinaryStorageService({
        cloudName: env.CLOUDINARY_CLOUD_NAME,
        apiKey: env.CLOUDINARY_API_KEY,
        apiSecret: env.CLOUDINARY_API_SECRET,
        folder: env.CLOUDINARY_FOLDER,
      });
    }
    case 'local':
      return new LocalStorageService(env.STORAGE_LOCAL_DIR);
    case 's3':
      throw new ServiceUnavailableError('S3 storage driver is not configured yet');
    case 'supabase':
      throw new ServiceUnavailableError('Supabase storage driver is not configured yet');
    default:
      return new LocalStorageService(env.STORAGE_LOCAL_DIR);
  }
}

export const storageService: StorageService = createStorageService();

export interface UploadValidationOptions {
  maxSizeBytes: number;
  allowedMimeTypes: string[];
}

export function validateUpload(
  file: { mimetype: string; size: number },
  options: UploadValidationOptions,
): void {
  if (file.size > options.maxSizeBytes) {
    throw new AppError(
      `File exceeds the maximum allowed size of ${Math.floor(options.maxSizeBytes / (1024 * 1024))}MB`,
      400,
      'FILE_TOO_LARGE',
    );
  }
  if (!options.allowedMimeTypes.includes(file.mimetype)) {
    throw new AppError('Unsupported file type', 400, 'UNSUPPORTED_FILE_TYPE', {
      allowed: options.allowedMimeTypes,
    });
  }
}
