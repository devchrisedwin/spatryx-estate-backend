import { env } from '../../config/env.js';
import { logger } from './logger.js';

export interface SendSmsInput {
  to: string;
  message: string;
}

export interface SendSmsResult {
  sent: boolean;
  provider: string;
}

/**
 * SMS delivery abstraction. The concrete provider (Termii/Twilio/etc.) is
 * configured via SMS_PROVIDER and SMS_API_* environment variables. When no API
 * key is configured (local development), messages are logged instead.
 */
export async function sendSms(input: SendSmsInput): Promise<SendSmsResult> {
  if (!env.SMS_API_KEY || !env.SMS_API_URL) {
    logger.info({ to: input.to, provider: env.SMS_PROVIDER }, 'SMS skipped: provider not configured');
    return { sent: false, provider: env.SMS_PROVIDER };
  }

  const response = await fetch(env.SMS_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.SMS_API_KEY}`,
    },
    body: JSON.stringify({
      to: input.to,
      sms: input.message,
      from: env.SMS_SENDER_ID,
      type: 'plain',
      channel: 'generic',
      api_key: env.SMS_API_KEY,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();
    logger.error({ status: response.status, errorText }, 'Failed to send SMS');
    return { sent: false, provider: env.SMS_PROVIDER };
  }

  return { sent: true, provider: env.SMS_PROVIDER };
}
