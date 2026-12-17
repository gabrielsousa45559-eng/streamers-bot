import { dbPayload, dbResult, supabase } from '../db';
import { env } from '../config';

export async function getOrCreateStreamer(guildId: string, discordId: string, displayName?: string) {
  const values = { guildId, discordId, ...(displayName ? { displayName } : {}) };
  return dbResult<any>(supabase.from('streamers').upsert(dbPayload(values), { onConflict: 'guild_id,discord_id' }).select('*').single());
}

export async function openLive(guildId: string, discordId: string, displayName: string, cityId: string, title: string, link: string) {
  const streamer = await getOrCreateStreamer(guildId, discordId, displayName);
  const existing = await dbResult<any[]>(supabase.from('live_sessions').select('*').eq('streamer_id', streamer.id).is('ended_at', null).limit(1));
  if (existing.length) throw new Error('Você já tem uma live ativa. Encerre a live atual antes de abrir outra.');
  await dbResult(supabase.from('streamers').update({ city_id: cityId }).eq('id', streamer.id));
  const live = await dbResult<any>(supabase.from('live_sessions').insert(dbPayload({ streamerId: streamer.id, title, link })).select('*').single());
  return { streamer: { ...streamer, cityId }, live };
}

export async function finishLive(guildId: string, discordId: string) {
  const streamer = await dbResult<any>(supabase.from('streamers').select('*').eq('guild_id', guildId).eq('discord_id', discordId).maybeSingle());
  if (!streamer) throw new Error('Não encontrei seu perfil de streamer.');
  const live = await dbResult<any>(supabase.from('live_sessions').select('*').eq('streamer_id', streamer.id).is('ended_at', null).order('started_at', { ascending: false }).limit(1).maybeSingle());
  if (!live) throw new Error('Você não tem live ativa para encerrar.');
  const endedAt = new Date();
  const durationMinutes = Math.max(1, Math.round((endedAt.getTime() - new Date(live.startedAt).getTime()) / 60_000));
  return dbResult<any>(supabase.from('live_sessions').update(dbPayload({ endedAt, durationMinutes })).eq('id', live.id).select('*').single());
}

export async function periodMinutes(streamerId: string, from: Date, until: Date) {
  const rows = await dbResult<any[]>(supabase.from('metric_submissions').select('duration_minutes,submitted_at,live_date').eq('streamer_id', streamerId).eq('status', 'APPROVED').limit(10000));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const startDay = day.format(from), untilDay = day.format(until);
  const eligibleRows = rows.filter(row => { const date = typeof row.liveDate === 'string' ? row.liveDate : day.format(new Date(row.submittedAt)); return date >= startDay && date < untilDay; });
  return eligibleRows.reduce((sum, row) => sum + row.durationMinutes, 0);
}

/** Vouchers credit only full 2-hour days, capped at 2h/day. Full metrics remain untouched for rankings. */
export async function voucherEligibleMinutes(streamerId: string, from: Date, until: Date) {
  const rows = await dbResult<any[]>(supabase.from('metric_submissions').select('duration_minutes,submitted_at,live_date').eq('streamer_id', streamerId).eq('status', 'APPROVED').limit(10000));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const startDay = day.format(from);
  const untilDay = day.format(until);
  const dailyTotals = new Map<string, number>();
  for (const row of rows) {
    const date = typeof row.liveDate === 'string' ? row.liveDate : day.format(new Date(row.submittedAt));
    if (date < startDay || date >= untilDay) continue;
    dailyTotals.set(date, (dailyTotals.get(date) ?? 0) + (Number(row.durationMinutes) || 0));
  }
  return [...dailyTotals.values()].reduce((sum, minutes) => sum + (minutes >= 120 ? 120 : 0), 0);
}

export async function leaderboard(from: Date, until: Date, guildId?: string) {
  let query = supabase.from('metric_submissions').select('streamer_id,duration_minutes,submitted_at,live_date,streamers!inner(id,guild_id,discord_id,display_name)').eq('status', 'APPROVED').limit(10000);
  if (guildId) query = query.eq('streamer.guild_id', guildId);
  const rows = await dbResult<any[]>(query);
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const startDay = day.format(from), untilDay = day.format(until);
  const grouped = new Map<string, { streamer: any; minutes: number }>();
  for (const row of rows) {
    const liveDay = typeof row.liveDate === 'string' ? row.liveDate : day.format(new Date(row.submittedAt));
    if (liveDay < startDay || liveDay >= untilDay) continue;
    const previous = grouped.get(row.streamerId);
    grouped.set(row.streamerId, { streamer: row.streamers, minutes: (previous?.minutes ?? 0) + row.durationMinutes });
  }
  return [...grouped.values()].sort((a, b) => b.minutes - a.minutes).slice(0, 10);
}
