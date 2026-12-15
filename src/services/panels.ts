import { dbPayload, dbResult, supabase } from '../db';
import type { PublicPanelKind } from '../panels/publish';

export async function setConfig(guildId: string, key: string, value: unknown) {
  const current = await dbResult<any>(supabase.from('guild_configs').select('*').eq('guild_id', guildId).maybeSingle());
  const values = { ...((current?.values ?? {}) as Record<string, unknown>), [key]: value };
  const payload = { guildId, values, updatedAt: new Date() };
  return dbResult<any>(supabase.from('guild_configs').upsert(dbPayload(payload), { onConflict: 'guild_id' }).select('*').single());
}

export async function setPanelText(guildId: string, kind: PublicPanelKind, title: string, body: string) {
  return dbResult<any>(supabase.from('panel_contents').upsert(dbPayload({ guildId, kind, title, body, updatedAt: new Date() }), { onConflict: 'guild_id,kind' }).select('*').single());
}

export async function setGoals(guildId: string, weeklyHours: number, monthlyHours: number, prizeHours: number) {
  const current = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle());
  const values = { weeklyGoalMinutes: Math.round(weeklyHours * 60), monthlyGoalMinutes: Math.round(monthlyHours * 60), monthlyPrizeMinimumMinutes: Math.round(prizeHours * 60) };
  return dbResult<any>(supabase.from('guild_configs').upsert(dbPayload({ guildId, values: current?.values ?? {}, ...values, updatedAt: new Date() }), { onConflict: 'guild_id' }).select('*').single());
}
