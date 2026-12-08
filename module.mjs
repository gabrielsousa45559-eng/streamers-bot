import { appRoot } from '@prisma/composer';
import { variable } from '@prisma/composer-prisma-cloud';
import { postgres } from '@prisma/composer-prisma-cloud/orm';
import { catalogData } from './dist/composer/contract.js';
import botService from './dist/composer/service.js';

export default appRoot('streamers-bot', ({ provision }) => {
  const db = provision(postgres({ name: 'db', contract: catalogData, config: 'prisma.config.ts' }));
  const discordToken = provision(variable.secret({ name: 'DISCORD_TOKEN' })); // Logs the bot in to Discord.
  const apiBearerToken = provision(variable.secret({ name: 'API_BEARER_TOKEN' })); // Guards the bot's HTTP API.
  const discordClientId = provision(variable({ name: 'DISCORD_CLIENT_ID' })); // Identifies the Discord application the bot serves.
  const discordGuildId = provision(variable({ name: 'DISCORD_GUILD_ID' })); // Names the Discord guild the bot manages.
  const timezone = provision(variable({ name: 'TIMEZONE' })); // Timezone for the bot's scheduled cron jobs.

  provision(botService, { deps: { db }, input: { discordToken, apiBearerToken, discordClientId, discordGuildId, timezone } });
});
