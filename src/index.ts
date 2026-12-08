import { Events } from 'discord.js';
import { env } from './config';
import { dbHealth } from './db';
import { client } from './bot/client';
import { registerInteractions } from './events/interactions';
import { registerLogging } from './events/logging';
import { startCron } from './services/cron';
import { seedInitialConfig } from './services/bootstrap';
import './api/server';

function databaseErrorDetails(error: unknown) {
  const queue: unknown[] = [error];
  const visited = new Set<object>();
  const details: string[] = [];
  while (queue.length) {
    const value = queue.shift();
    if (!value || typeof value !== 'object' || visited.has(value)) continue;
    visited.add(value);
    const row = value as Record<string, unknown>;
    for (const key of ['code', 'message', 'details', 'hint', 'cause']) {
      const item = row[key];
      if (typeof item === 'string' || typeof item === 'number') {
        details.push(`${key}=${String(item)}`);
      }
    }
    for (const key of ['cause', 'meta', 'driverAdapterError']) if (row[key] && typeof row[key] === 'object') queue.push(row[key]);
  }
  return [...new Set(details)].join(' | ') || String(error);
}

registerInteractions(client);
registerLogging(client);
client.once(Events.ClientReady, async ready => {
  console.log(`Estúdio Streamer online como ${ready.user.tag}`);
  console.log(`Supabase configurado: ${new URL(env.SUPABASE_URL).host}`);
  try {
    await dbHealth();
    await seedInitialConfig();
    startCron();
    console.log('Supabase conectado; métricas e aprovações habilitadas.');
  } catch (error) {
    console.error(`Falha ao conectar/configurar o Supabase: ${databaseErrorDetails(error)}`);
    console.error('O bot será encerrado para evitar fluxos que não salvam os dados.');
    process.exit(1);
  }
});
void (async () => {
  try {
    await client.login(env.DISCORD_TOKEN);
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error && error.code === 'TokenInvalid') {
      console.error('Falha no login do Discord: DISCORD_TOKEN inválido. Copie o token em Developer Portal > Aplicativo > Bot > Reset Token e cole o token do bot sem o prefixo "Bot ".');
    } else {
      console.error('Falha ao conectar ao Discord:', error);
    }
    process.exitCode = 1;
  }
})();

async function shutdown() { await client.destroy(); process.exit(0); }
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
