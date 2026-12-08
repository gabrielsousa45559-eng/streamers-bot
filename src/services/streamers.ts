import { and } from '@prisma/orm-postgres/orm-client';
import { db, orm } from '../db';

export async function getOrCreateStreamer(guildId: string, discordId: string, displayName?: string) {
  const existing = await orm.Streamer.where((s) => and(s.guildId.eq(guildId), s.discordId.eq(discordId))).first();
  if (existing) {
    if (!displayName) return existing;
    return (await orm.Streamer.where({ id: existing.id }).update({ displayName }))!;
  }
  return orm.Streamer.create({ guildId, discordId, displayName });
}

export async function openLive(guildId: string, discordId: string, displayName: string, cityId: string, title: string, link: string) {
  const streamer = await getOrCreateStreamer(guildId, discordId, displayName);
  const existing = await orm.LiveSession.where({ streamerId: streamer.id, endedAt: null }).first();
  if (existing) throw new Error('Você já tem uma live ativa. Encerre a live atual antes de abrir outra.');
  return db.transaction(async tx => {
    await tx.orm.public.Streamer.where({ id: streamer.id }).update({ cityId });
    const live = await tx.orm.public.LiveSession.create({ streamerId: streamer.id, title, link });
    return { streamer, live };
  });
}

export async function finishLive(guildId: string, discordId: string) {
  const streamer = await orm.Streamer.where((s) => and(s.guildId.eq(guildId), s.discordId.eq(discordId))).first();
  if (!streamer) throw new Error('Não encontrei seu perfil de streamer.');
  const live = await orm.LiveSession.where({ streamerId: streamer.id, endedAt: null }).orderBy((l) => l.startedAt.desc()).first();
  if (!live) throw new Error('Você não tem live ativa para encerrar.');
  const endedAt = new Date();
  const durationMinutes = Math.max(1, Math.round((endedAt.getTime() - live.startedAt.getTime()) / 60_000));
  return (await orm.LiveSession.where({ id: live.id }).update({ endedAt, durationMinutes }))!;
}

export async function periodMinutes(streamerId: string, from: Date, until: Date) {
  const result = await orm.MetricSubmission
    .where({ streamerId, status: 'APPROVED' })
    .where((m) => m.submittedAt.gte(from))
    .where((m) => m.submittedAt.lt(until))
    .aggregate((a) => ({ total: a.sum('durationMinutes') }));
  return result.total ?? 0;
}

export async function leaderboard(from: Date, until: Date) {
  const grouped = await orm.MetricSubmission
    .where({ status: 'APPROVED' })
    .where((m) => m.submittedAt.gte(from))
    .where((m) => m.submittedAt.lt(until))
    .groupBy('streamerId')
    .aggregate((a) => ({ minutes: a.sum('durationMinutes') }));
  const top = [...grouped].sort((x, y) => (y.minutes ?? 0) - (x.minutes ?? 0)).slice(0, 10);
  const profiles = await orm.Streamer.where((s) => s.id.in(top.map(item => item.streamerId))).all();
  return top.map(item => ({ streamer: profiles.find(profile => profile.id === item.streamerId)!, minutes: item.minutes ?? 0 }));
}
