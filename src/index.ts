import { Events } from 'discord.js';
import { env } from './config';
import { prisma } from './db';
import { client } from './bot/client';
import { registerInteractions } from './events/interactions';
import { registerLogging } from './events/logging';
import { startCron } from './services/cron';
import { seedInitialConfig } from './services/bootstrap';
import './api/server';

registerInteractions(client);
registerLogging(client);
client.once(Events.ClientReady, async ready => {
  console.log(`Estúdio Streamer online como ${ready.user.tag}`);
  try {
    await prisma.$connect();
    await seedInitialConfig();
    startCron();
    console.log('Banco MySQL conectado; métricas e aprovações habilitadas.');
  } catch (error) {
    console.error('Falha ao conectar/configurar o MySQL. O bot será encerrado para evitar fluxos que não salvam os dados:', error);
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

async function shutdown() { await client.destroy(); await prisma.$disconnect(); process.exit(0); }
process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
