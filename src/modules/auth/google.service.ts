import { env } from '../../config/env.js';
import { UnauthorizedError } from '../../shared/errors/index.js';

export interface GoogleProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  name?: string;
  picture?: string;
}

interface TokenInfoResponse {
  sub?: string;
  email?: string;
  email_verified?: string | boolean;
  name?: string;
  picture?: string;
  aud?: string;
}

/** Verify a Google ID token using Google's public tokeninfo endpoint. */
export async function verifyGoogleIdToken(idToken: string): Promise<GoogleProfile> {
  const response = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`,
  );

  if (!response.ok) {
    throw new UnauthorizedError('The Google sign-in token is invalid or expired', undefined, 'INVALID_GOOGLE_TOKEN');
  }

  const data = (await response.json()) as TokenInfoResponse;

  if (env.GOOGLE_CLIENT_ID && data.aud && data.aud !== env.GOOGLE_CLIENT_ID) {
    throw new UnauthorizedError('The Google token audience does not match this app', undefined, 'INVALID_GOOGLE_TOKEN');
  }

  if (!data.sub || !data.email) {
    throw new UnauthorizedError('The Google token is missing required claims', undefined, 'INVALID_GOOGLE_TOKEN');
  }

  return {
    googleId: data.sub,
    email: data.email.toLowerCase(),
    emailVerified: data.email_verified === true || data.email_verified === 'true',
    ...(data.name ? { name: data.name } : {}),
    ...(data.picture ? { picture: data.picture } : {}),
  };
}
