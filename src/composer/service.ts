import { compute } from '@prisma/composer-prisma-cloud';
import nodeBuild from '@prisma/composer/node';
import { postgres } from '@prisma/composer-prisma-cloud/orm';
import { field, secretString } from '@prisma/composer/arktype';
import { type } from 'arktype';
import { catalogData } from './contract';

const inputSchema = type({
  discordToken: secretString(),
  apiBearerToken: secretString(),
  discordClientId: field(type('string')),
  discordGuildId: field(type('string')),
  timezone: field(type('string')),
});

const streamersBot = compute({
  name: 'bot',
  deps: { db: postgres(catalogData) },
  input: inputSchema,
  build: nodeBuild({ module: 'file://' + __filename, dir: '..', entry: 'index.js', dependencies: 'external' }),
});

export = streamersBot;
