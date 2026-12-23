import { z } from 'zod';

const emailSchema = z.email();

export const updateMeSchema = z
  .object({
    firstName: z.string().trim().min(1).max(80).optional(),
    lastName: z.string().trim().min(1).max(80).optional(),
    displayName: z.string().trim().min(1).max(120).optional(),
    bio: z.string().trim().max(1000).optional(),
    email: emailSchema.optional(),
  })
  .refine((value) => Object.keys(value).length > 0, { message: 'Provide at least one field to update' });

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(1).max(128).optional(),
});

const categoryToggles = z.record(z.string(), z.boolean());

export const notificationSettingsSchema = z.object({
  emailEnabled: z.boolean().optional(),
  smsEnabled: z.boolean().optional(),
  pushEnabled: z.boolean().optional(),
  marketingEnabled: z.boolean().optional(),
  settings: z
    .object({
      email: categoryToggles.optional(),
      sms: categoryToggles.optional(),
      push: categoryToggles.optional(),
    })
    .optional(),
});

export const registerDeviceSchema = z.object({
  token: z.string().min(10).max(500),
  platform: z.enum(['ios', 'android', 'web']).default('web'),
  deviceId: z.string().min(1).max(200).optional(),
  appVersion: z.string().min(1).max(50).optional(),
});

export const savedListingsQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().positive().max(100).optional(),
});

export type UpdateMeInput = z.infer<typeof updateMeSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type DeleteAccountInput = z.infer<typeof deleteAccountSchema>;
export type NotificationSettingsInput = z.infer<typeof notificationSettingsSchema>;
export type RegisterDeviceInput = z.infer<typeof registerDeviceSchema>;
export type SavedListingsQuery = z.infer<typeof savedListingsQuerySchema>;
