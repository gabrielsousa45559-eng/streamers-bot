import service from './composer/service';

const binding = service.load().db;

export const databaseUrl = binding.url;
export const db = binding.client;
export const orm = db.orm.public;
