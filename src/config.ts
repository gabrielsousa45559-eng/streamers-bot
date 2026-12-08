import service from './composer/service';

const input = service.input();

export const env = {
  DISCORD_TOKEN: input.discordToken.expose(),
  DISCORD_CLIENT_ID: input.discordClientId,
  DISCORD_GUILD_ID: input.discordGuildId,
  API_BEARER_TOKEN: input.apiBearerToken.expose(),
  TIMEZONE: input.timezone,
} as const;

export const brand = { name: 'Estúdio Streamer — Distrito RP', color: 0xf5b400 } as const;
