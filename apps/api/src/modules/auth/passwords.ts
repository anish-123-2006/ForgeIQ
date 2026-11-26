import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const HASH_ROUNDS = 12;

export function validatePasswordStrength(password: string): boolean {
  return password.length >= 12 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, HASH_ROUNDS);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function createTemporaryPassword(): string {
  // base64url avoids ambiguous punctuation while retaining 192 bits of entropy.
  return randomBytes(24).toString('base64url');
}
