import { prisma } from '../db';

export async function getOrCreateStreamer(guildId: string, discordId: string, displayName?: string) {
  return prisma.streamer.upsert({ where: { guildId_discordId: { guildId, discordId } },
    create: { guildId, discordId, displayName }, update: displayName ? { displayName } : {} });
}

export async function openLive(guildId: string, discordId: string, displayName: string, cityId: string, title: string, link: string) {
  const streamer = await getOrCreateStreamer(guildId, discordId, displayName);
  const existing = await prisma.liveSession.findFirst({ where: { streamerId: streamer.id, endedAt: null } });
  if (existing) throw new Error('Você já tem uma live ativa. Encerre a live atual antes de abrir outra.');
  const [, live] = await prisma.$transaction([
    prisma.streamer.update({ where: { id: streamer.id }, data: { cityId } }),
    prisma.liveSession.create({ data: { streamerId: streamer.id, title, link } }),
  ]);
  return { streamer, live };
}

export async function finishLive(guildId: string, discordId: string) {
  const streamer = await prisma.streamer.findUnique({ where: { guildId_discordId: { guildId, discordId } } });
  if (!streamer) throw new Error('Não encontrei seu perfil de streamer.');
  const live = await prisma.liveSession.findFirst({ where: { streamerId: streamer.id, endedAt: null }, orderBy: { startedAt: 'desc' } });
  if (!live) throw new Error('Você não tem live ativa para encerrar.');
  const endedAt = new Date();
  const durationMinutes = Math.max(1, Math.round((endedAt.getTime() - live.startedAt.getTime()) / 60_000));
  return prisma.liveSession.update({ where: { id: live.id }, data: { endedAt, durationMinutes } });
}

export async function periodMinutes(streamerId: string, from: Date, until: Date) {
  const result = await prisma.metricSubmission.aggregate({ where: { streamerId, status: 'APPROVED', submittedAt: { gte: from, lt: until } }, _sum: { durationMinutes: true } });
  return result._sum.durationMinutes ?? 0;
}

export async function leaderboard(from: Date, until: Date) {
  const grouped = await prisma.metricSubmission.groupBy({ by: ['streamerId'], where: { status: 'APPROVED', submittedAt: { gte: from, lt: until } }, _sum: { durationMinutes: true }, orderBy: { _sum: { durationMinutes: 'desc' } }, take: 10 });
  const profiles = await prisma.streamer.findMany({ where: { id: { in: grouped.map(item => item.streamerId) } } });
  return grouped.map(item => ({ streamer: profiles.find(profile => profile.id === item.streamerId)!, minutes: item._sum.durationMinutes ?? 0 }));
}
