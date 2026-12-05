import { z } from 'zod';

export const TASK_TIERS = ['reasoning', 'regular', 'trivial', 'vision'] as const;
export type TaskTier = (typeof TASK_TIERS)[number];

export const RESERVED_SLUGS: readonly string[] = ['api', 'login', 'admin', 'assets', 'no-access'];

const localized = z.object({ pl: z.string().min(1), en: z.string().min(1) }).strict();

export const AppMetaSchema = z
  .object({
    slug: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,30}$/, 'slug must match ^[a-z][a-z0-9-]{1,30}$')
      .refine((s) => !RESERVED_SLUGS.includes(s), 'slug is reserved by the platform'),
    name: localized,
    description: localized,
    icon: z.string().min(1),
    roles: z
      .array(z.string().regex(/^[a-z][a-z-]*$/))
      .refine((r) => r.includes('admin') && r.includes('member'), 'roles must include "admin" and "member"'),
    access: z.enum(['invite', 'link-phrase']),
    aiTasks: z.record(
      z.string().regex(/^[a-z][a-z0-9-]*$/),
      z.object({ tier: z.enum(TASK_TIERS), description: z.string().min(1) }).strict(),
    ),
  })
  .strict();

export type AppMeta = z.infer<typeof AppMetaSchema>;

export function parseAppMeta(input: unknown): AppMeta {
  const result = AppMetaSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid app manifest: ${issues}. Fix meta.ts in the app package.`);
  }
  return result.data;
}

export interface PublicUser {
  id: string;
  name: string;
  isAnonymous: boolean;
}
