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

// DATABASE_URL is the source of truth for both the bot and Prisma CLI.
// Shard Cloud requires TLS for remote MySQL connections.
export function mysqlConnectionOptions() {
  let url: URL;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL inválida. Use mysql://usuario:senha@host:3306/banco.');
  }

  if (url.protocol !== 'mysql:' || !url.hostname || !url.username || !url.pathname || url.pathname === '/') {
    throw new Error('DATABASE_URL inválida. Informe protocolo mysql, usuário, host e nome do banco.');
  }

  let user: string;
  let password: string;
  let database: string;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch {
    throw new Error('DATABASE_URL contém caracteres escapados inválidos.');
  }

  return {
    host: url.hostname,
    port: Number(url.port || 3306),
    user,
    password,
    database,
    ssl: true,
    connectionLimit: 5,
  };
}
