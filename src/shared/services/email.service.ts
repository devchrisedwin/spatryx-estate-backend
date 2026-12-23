import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { logger } from './logger.js';

const EMAIL_LOGO_CID = 'spatryx-logo';
const EMAIL_LOGO_PATH = path.resolve(process.cwd(), 'public', 'email', 'spatryx-logo.png');

let emailLogoContent: Promise<string | null> | undefined;

function resolveResendRecipient(to: string): string {
  const fromAddress = env.EMAIL_FROM.match(/<([^>]+)>/)?.[1] ?? env.EMAIL_FROM;
  if (!fromAddress.trim().toLowerCase().endsWith('@resend.dev')) {
    return to;
  }

  const fallbackTo = env.RESEND_FALLBACK_TO ?? env.ADMIN_2FA_EMAIL;
  if (!fallbackTo || fallbackTo === to) {
    return to;
  }

  logger.info(
    { to, fallbackTo },
    'Redirecting email to Resend test recipient because EMAIL_FROM uses @resend.dev',
  );
  return fallbackTo;
}

function loadEmailLogo(): Promise<string | null> {
  if (!emailLogoContent) {
    emailLogoContent = readFile(EMAIL_LOGO_PATH)
      .then((file) => file.toString('base64'))
      .catch((error: unknown) => {
        logger.error({ error, path: EMAIL_LOGO_PATH }, 'Failed to load inline email logo');
        return null;
      });
  }
  return emailLogoContent;
}

export interface SendEmailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider: 'resend' | 'log';
  id?: string;
}

export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (!env.RESEND_API_KEY) {
    logger.info({ to: input.to, subject: input.subject }, 'Email skipped: RESEND_API_KEY not configured');
    return { sent: false, provider: 'log' };
  }

  const recipient = resolveResendRecipient(input.to);
  const body: Record<string, unknown> = {
    from: env.EMAIL_FROM,
    to: recipient,
    subject: input.subject,
    html: input.html,
    ...(input.text ? { text: input.text } : {}),
  };

  if (input.html.includes(`cid:${EMAIL_LOGO_CID}`)) {
    const logoContent = await loadEmailLogo();
    if (logoContent) {
      body.attachments = [
        {
          filename: 'spatryx-logo.png',
          content: logoContent,
          content_type: 'image/png',
          content_id: EMAIL_LOGO_CID,
        },
      ];
    }
  }

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!response.ok) {
    const errorText = await response.text();
    logger.error({ status: response.status, errorText }, 'Failed to send email via Resend');
    return { sent: false, provider: 'resend' };
  }

  const data = (await response.json()) as { id?: string };
  return { sent: true, provider: 'resend', ...(data.id ? { id: data.id } : {}) };
}
