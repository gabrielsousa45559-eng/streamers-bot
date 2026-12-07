import 'dotenv/config';
import { z } from 'zod';

const schema = z.object({
  DISCORD_TOKEN: z.string().min(1), DISCORD_CLIENT_ID: z.string().min(1), DISCORD_GUILD_ID: z.string().min(1),
  DATABASE_URL: z.string().min(1), API_PORT: z.coerce.number().default(3000), API_BEARER_TOKEN: z.string().min(24),
  DB_HOST: z.string().default('localhost'), DB_PORT: z.coerce.number().default(3306), DB_USER: z.string().default('root'),
  DB_PASSWORD: z.string().default(''), DB_NAME: z.string().default('distrito_streamers'),
  TIMEZONE: z.string().default('America/Sao_Paulo'),
});
export const env = schema.parse(process.env);
export const brand = { name: 'Estúdio Streamer — Distrito RP', color: 0xf5b400 } as const;
