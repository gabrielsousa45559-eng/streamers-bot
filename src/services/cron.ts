import cron from 'node-cron';
import { randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import { client } from '../bot/client';
import { env } from '../config';
import { prisma } from '../db';
import { embed } from '../lib/ui';

export function startCron() {
  // Relatório de fechamento do mês, segunda-feira 00:05 e 1º dia do mês às 00:10.
  cron.schedule('5 0 * * 1', async () => {
    const guilds = await prisma.guildConfig.findMany();
    for (const config of guilds) await postRanking(config.guildId, false);
  }, { timezone: env.TIMEZONE });

  cron.schedule('10 0 1 * *', async () => {
    const guilds = await prisma.guildConfig.findMany();
    for (const config of guilds) await awardMonthly(config.guildId);
  }, { timezone: env.TIMEZONE });

  cron.schedule('*/10 * * * *', async () => {
    const due = await prisma.absence.findMany({ where: { status: 'ACTIVE', expectedReturn: { lte: new Date() } }, include: { streamer: true } });
    for (const absence of due) {
      await prisma.absence.update({ where: { id: absence.id }, data: { status: 'ENDED', endedAt: new Date() } });
      const settings = (await prisma.guildConfig.findUnique({ where: { guildId: absence.streamer.guildId } }))?.values as Record<string, unknown> | undefined;
      if (typeof settings?.absentRoleId === 'string') await client.guilds.fetch(absence.streamer.guildId).then(guild => guild.members.fetch(absence.streamer.discordId).then(member => member.roles.remove(settings.absentRoleId as string))).catch(() => undefined);
    }
  }, { timezone: env.TIMEZONE });
}

async function postRanking(guildId: string, monthly: boolean) {
  const now = DateTime.now().setZone(env.TIMEZONE);
  const from = monthly ? now.minus({ months: 1 }).startOf('month').toUTC().toJSDate() : now.minus({ weeks: 1 }).startOf('week').toUTC().toJSDate();
  const until = monthly ? now.startOf('month').toUTC().toJSDate() : now.startOf('week').toUTC().toJSDate();
  const rows = await prisma.metricSubmission.groupBy({ by: ['streamerId'], where: { status: 'APPROVED', submittedAt: { gte: from, lt: until }, streamer: { guildId } }, _sum: { durationMinutes: true }, orderBy: { _sum: { durationMinutes: 'desc' } }, take: 10 });
  const streamers = await prisma.streamer.findMany({ where: { id: { in: rows.map(row => row.streamerId) } } });
  const config = (await prisma.guildConfig.findUnique({ where: { guildId } }))?.values as Record<string, unknown> | undefined;
  const channelId = config?.rankingChannelId;
  if (typeof channelId !== 'string') return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || channel.isDMBased()) return;
  const text = rows.map((row, index) => `**${index + 1}.** <@${streamers.find(item => item.id === row.streamerId)?.discordId}> — **${((row._sum.durationMinutes ?? 0) / 60).toFixed(1)}h**`).join('\n') || '_Sem métricas aprovadas neste período._';
  await channel.send({ embeds: [embed(`🏆 RANKING ${monthly ? 'MENSAL' : 'SEMANAL'} • TOP 10`, text)] });
}

async function awardMonthly(guildId: string) {
  const now = DateTime.now().setZone(env.TIMEZONE); const from = now.minus({ months: 1 }).startOf('month').toUTC().toJSDate(); const until = now.startOf('month').toUTC().toJSDate();
  const settings = (await prisma.guildConfig.findUnique({ where: { guildId } }))?.values as Record<string, unknown> | undefined;
  if (typeof settings?.rankingChannelId !== 'string') return;
  const config = await prisma.guildConfig.findUnique({ where: { guildId } }); const minimum = config?.monthlyPrizeMinimumMinutes ?? 4320;
  const groups = await prisma.metricSubmission.groupBy({ by: ['streamerId'], where: { status: 'APPROVED', submittedAt: { gte: from, lt: until }, streamer: { guildId } }, _sum: { durationMinutes: true }, orderBy: { _sum: { durationMinutes: 'desc' } } });
  const winnerGroup = groups.find(row => (row._sum.durationMinutes ?? 0) >= minimum);
  const winner = winnerGroup ? await prisma.streamer.findUnique({ where: { id: winnerGroup.streamerId } }) : null;
  const previous = await prisma.auditLog.findFirst({ where: { guildId, action: 'monthly_award' }, orderBy: { createdAt: 'desc' } });
  if (typeof settings.monthlyAwardRoleId === 'string' && previous?.subjectId) await client.guilds.fetch(guildId).then(guild => guild.members.fetch(previous.subjectId!).then(member => member.roles.remove(settings.monthlyAwardRoleId as string))).catch(() => undefined);
  let voucher = '—';
  if (winner) {
    const code = `DRP-${randomBytes(8).toString('hex').toUpperCase()}`; voucher = code;
    await prisma.voucher.create({ data: { streamerId: winner.id, code, amount: 1000, cycle: now.minus({ months: 1 }).toFormat('yyyy-LL') } });
    if (typeof settings.monthlyAwardRoleId === 'string') await client.guilds.fetch(guildId).then(guild => guild.members.fetch(winner.discordId).then(member => member.roles.add(settings.monthlyAwardRoleId as string))).catch(() => undefined);
    const user = await client.users.fetch(winner.discordId).catch(() => null); await user?.send({ embeds: [embed('🏆 PRÊMIO MENSAL • DISTRITO RP', `Você ficou em 1º lugar e recebeu o voucher **${code}**. Valor: R$ 1.000,00.`)] }).catch(() => undefined);
  }
  const announcement = await client.channels.fetch(settings.rankingChannelId).catch(() => null);
  if (announcement?.isTextBased() && !announcement.isDMBased()) await announcement.send({ embeds: [embed('🏆 FECHAMENTO DO PRÊMIO MENSAL', winner ? `Vencedor: <@${winner.discordId}>\nVoucher único: **${voucher}**` : 'Nenhum participante atingiu a meta mínima para concorrer.') ] });
  await prisma.auditLog.create({ data: { guildId, action: 'monthly_award', subjectId: winner?.discordId, details: { cycle: now.minus({ months: 1 }).toFormat('yyyy-LL'), voucher } } });
}
