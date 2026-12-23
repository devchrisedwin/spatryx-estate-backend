import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import bcrypt from 'bcryptjs';

const BCRYPT_ROUNDS = 12;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function hashToken(token: string): string {
  return sha256(token);
}

export function generateOpaqueToken(bytes = 48): string {
  return randomBytes(bytes).toString('hex');
}

export function generateNumericCode(length: number): string {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += randomInt(0, 10).toString();
  }
  return code;
}

export function hashOtp(identifier: string, code: string, secret: string): string {
  return createHmac('sha256', secret).update(`${identifier}:${code}`).digest('hex');
}

export function safeEqualHex(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, 'utf8');
  const bufferB = Buffer.from(b, 'utf8');
  if (bufferA.length !== bufferB.length) {
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

export function signHmacSha512(secret: string, payload: string | Buffer): string {
  return createHmac('sha512', secret).update(payload).digest('hex');
}

export function verifyHmacSha512(secret: string, payload: string | Buffer, signature: string): boolean {
  const expected = signHmacSha512(secret, payload);
  return safeEqualHex(expected, signature);
}
