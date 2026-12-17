import { createClient } from '@supabase/supabase-js';
import { env } from './config';

// Server-side only: the service-role key bypasses RLS and must never be sent to the browser.
export const supabase = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
});

const jsonColumns = new Set(['values', 'answers', 'details', 'payload', 'snapshot']);

function camelKey(value: string) { return value.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()); }
function snakeKey(value: string) { return value.replace(/[A-Z]/g, letter => `_${letter.toLowerCase()}`); }

function fromDatabase(value: unknown, preserveJson = false): unknown {
  if (Array.isArray(value)) return value.map(item => fromDatabase(item, preserveJson));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    preserveJson ? key : camelKey(key),
    fromDatabase(item, preserveJson || jsonColumns.has(camelKey(key))),
  ]));
}

function toDatabase(value: unknown, preserveJson = false): unknown {
  if (Array.isArray(value)) return value.map(item => toDatabase(item, preserveJson));
  if (!value || typeof value !== 'object' || value instanceof Date) return value;
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    preserveJson ? key : snakeKey(key),
    toDatabase(item, preserveJson || jsonColumns.has(key)),
  ]));
}

/** Unwrap Supabase responses and keep model properties in the bot's camelCase convention. */
export async function dbResult<T>(request: PromiseLike<{ data: unknown; error: unknown }>): Promise<T> {
  const { data, error } = await request;
  if (error) {
    const detail = error as { code?: string; message?: string; details?: string; hint?: string };
    throw new Error([detail.code, detail.message, detail.details, detail.hint].filter(Boolean).join(' — '));
  }
  return fromDatabase(data) as T;
}

export function dbPayload<T>(value: T): any { return toDatabase(value); }

export async function dbHealth() {
  const { error } = await supabase.from('guild_configs').select('guild_id').limit(1);
  if (error) throw new Error(`${error.code ?? ''} ${error.message}`.trim());
}

export async function disconnectDatabase() {
  // The Supabase client uses fetch and does not maintain a database pool to disconnect.
}
