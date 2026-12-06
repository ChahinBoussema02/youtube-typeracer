import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  /** Preferred. Falls back to PORT in production (Render/Heroku/Fly inject PORT). */
  API_PORT: z.coerce.number().int().positive().optional(),
  PORT: z.coerce.number().int().positive().optional(),
  CLIENT_URL: z.string().url().default('http://localhost:5173'),
  SESSION_SECRET: z
    .string()
    .min(32, 'SESSION_SECRET must be at least 32 characters')
    .default('dev-only-insecure-secret-change-me-please-0123456789'),
  GOOGLE_CLIENT_ID: z.string().optional().default(''),
  GOOGLE_CLIENT_SECRET: z.string().optional().default(''),
  GOOGLE_REDIRECT_URI: z.string().url().default('http://localhost:5173/api/auth/callback'),
  YOUTUBE_REGION_CODE: z.string().length(2).default('US'),
});

const parsed = EnvSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('❌ Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(`   ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

const env = parsed.data;

if (env.NODE_ENV === 'production' && env.SESSION_SECRET.startsWith('dev-only')) {
  console.error('❌ SESSION_SECRET must be set in production.');
  process.exit(1);
}

export const config = {
  env: env.NODE_ENV,
  isProd: env.NODE_ENV === 'production',
  port: env.API_PORT ?? (env.NODE_ENV === 'production' ? env.PORT : undefined) ?? 4000,
  clientUrl: env.CLIENT_URL.replace(/\/$/, ''),
  sessionSecret: env.SESSION_SECRET,
  google: {
    clientId: env.GOOGLE_CLIENT_ID,
    clientSecret: env.GOOGLE_CLIENT_SECRET,
    redirectUri: env.GOOGLE_REDIRECT_URI,
    enabled: Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET),
  },
  youtubeRegion: env.YOUTUBE_REGION_CODE.toUpperCase(),
} as const;

export type AppConfig = typeof config;
