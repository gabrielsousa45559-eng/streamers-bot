import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1), DISCORD_CLIENT_ID: z.string().min(1), DISCORD_GUILD_ID: z.string().min(1),
  SUPABASE_URL: z.string().url(), SUPABASE_SERVICE_ROLE_KEY: z.string().min(20),
  API_PORT: z.coerce.number().default(3000), API_BEARER_TOKEN: z.string().min(24),
  TIMEZONE: z.string().default('America/Sao_Paulo'),
});
// Shard Cloud supplies PORT (commonly 80); prefer it over the local API_PORT fallback.
export const env = schema.parse({ ...process.env, API_PORT: process.env.PORT ?? process.env.API_PORT });
export const brand = { name: 'Estúdio Streamer — Distrito RP', color: 0xf5b400 } as const;
