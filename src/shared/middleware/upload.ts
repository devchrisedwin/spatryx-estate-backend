import multer from 'multer';
import type { RequestHandler } from 'express';
import { AppError } from '../errors/index.js';

const IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
];

const DOCUMENT_MIME_TYPES = [...IMAGE_MIME_TYPES, 'application/pdf'];

const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

function buildUploader(allowed: string[]): RequestHandler {
  return multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 10 },
    fileFilter: (_req, file, callback) => {
      if (!allowed.includes(file.mimetype)) {
        callback(new AppError('Unsupported file type', 400, 'UNSUPPORTED_FILE_TYPE', { allowed }));
        return;
      }
      callback(null, true);
    },
  }).any();
}

export const imageUpload = buildUploader(IMAGE_MIME_TYPES);
export const documentUpload = buildUploader(DOCUMENT_MIME_TYPES);

export function getUploadedFile(files: Express.Multer.File[] | undefined, field: string): Express.Multer.File {
  const file = files?.find((item) => item.fieldname === field) ?? files?.[0];
  if (!file) {
    throw new AppError('No file uploaded', 400, 'FILE_REQUIRED');
  }
  return file;
}

export function extensionForMime(mime: string): string {
  switch (mime) {
    case 'image/jpeg':
      return 'jpg';
    case 'image/png':
      return 'png';
    case 'image/webp':
      return 'webp';
    case 'image/heic':
      return 'heic';
    case 'image/heif':
      return 'heif';
    case 'application/pdf':
      return 'pdf';
    default:
      return 'bin';
  }
}
