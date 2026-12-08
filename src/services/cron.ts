import cron from 'node-cron';
import { randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import { client } from '../bot/client';
import { env } from '../config';
import { orm } from '../db';
import { embed } from '../lib/ui';

export function startCron() {
  // Relatório de fechamento do mês, segunda-feira 00:05 e 1º dia do mês às 00:10.
  cron.schedule('5 0 * * 1', async () => {
    const guilds = await orm.GuildConfig.all();
    for (const config of guilds) await postRanking(config.guildId, false);
  }, { timezone: env.TIMEZONE });

  cron.schedule('10 0 1 * *', async () => {
    const guilds = await orm.GuildConfig.all();
    for (const config of guilds) await awardMonthly(config.guildId);
  }, { timezone: env.TIMEZONE });

  cron.schedule('*/10 * * * *', async () => {
    const due = await orm.Absence.where({ status: 'ACTIVE' }).where((a) => a.expectedReturn.lte(new Date())).include('streamer').all();
    for (const absence of due) {
      await orm.Absence.where({ id: absence.id }).update({ status: 'ENDED', endedAt: new Date() });
      const settings = (await orm.GuildConfig.where({ guildId: absence.streamer.guildId }).first())?.values as Record<string, unknown> | undefined;
      if (typeof settings?.absentRoleId === 'string') await client.guilds.fetch(absence.streamer.guildId).then(guild => guild.members.fetch(absence.streamer.discordId).then(member => member.roles.remove(settings.absentRoleId as string))).catch(() => undefined);
    }
  }, { timezone: env.TIMEZONE });
}

async function postRanking(guildId: string, monthly: boolean) {
  const now = DateTime.now().setZone(env.TIMEZONE);
  const from = monthly ? now.minus({ months: 1 }).startOf('month').toUTC().toJSDate() : now.minus({ weeks: 1 }).startOf('week').toUTC().toJSDate();
  const until = monthly ? now.startOf('month').toUTC().toJSDate() : now.startOf('week').toUTC().toJSDate();
  const grouped = await orm.MetricSubmission
    .where({ status: 'APPROVED' })
    .where((m) => m.submittedAt.gte(from))
    .where((m) => m.submittedAt.lt(until))
    .where((m) => m.streamer.some((s) => s.guildId.eq(guildId)))
    .groupBy('streamerId')
    .aggregate((a) => ({ minutes: a.sum('durationMinutes') }));
  const rows = [...grouped].sort((x, y) => (y.minutes ?? 0) - (x.minutes ?? 0)).slice(0, 10);
  const streamers = await orm.Streamer.where((s) => s.id.in(rows.map(row => row.streamerId))).all();
  const config = (await orm.GuildConfig.where({ guildId }).first())?.values as Record<string, unknown> | undefined;
  const channelId = config?.rankingChannelId;
  if (typeof channelId !== 'string') return;
  const channel = await client.channels.fetch(channelId).catch(() => null);
  if (!channel?.isTextBased() || channel.isDMBased()) return;
  const text = rows.map((row, index) => `**${index + 1}.** <@${streamers.find(item => item.id === row.streamerId)?.discordId}> — **${((row.minutes ?? 0) / 60).toFixed(1)}h**`).join('\n') || '_Sem métricas aprovadas neste período._';
  await channel.send({ embeds: [embed(`🏆 RANKING ${monthly ? 'MENSAL' : 'SEMANAL'} • TOP 10`, text)] });
}

async function awardMonthly(guildId: string) {
  const now = DateTime.now().setZone(env.TIMEZONE); const from = now.minus({ months: 1 }).startOf('month').toUTC().toJSDate(); const until = now.startOf('month').toUTC().toJSDate();
  const settings = (await orm.GuildConfig.where({ guildId }).first())?.values as Record<string, unknown> | undefined;
  if (typeof settings?.rankingChannelId !== 'string') return;
  const config = await orm.GuildConfig.where({ guildId }).first(); const minimum = config?.monthlyPrizeMinimumMinutes ?? 4320;
  const grouped = await orm.MetricSubmission
    .where({ status: 'APPROVED' })
    .where((m) => m.submittedAt.gte(from))
    .where((m) => m.submittedAt.lt(until))
    .where((m) => m.streamer.some((s) => s.guildId.eq(guildId)))
    .groupBy('streamerId')
    .aggregate((a) => ({ minutes: a.sum('durationMinutes') }));
  const groups = [...grouped].sort((x, y) => (y.minutes ?? 0) - (x.minutes ?? 0));
  const winnerGroup = groups.find(row => (row.minutes ?? 0) >= minimum);
  const winner = winnerGroup ? await orm.Streamer.first({ id: winnerGroup.streamerId }) : null;
  const previous = await orm.AuditLog.where({ guildId, action: 'monthly_award' }).orderBy((x) => x.createdAt.desc()).first();
  if (typeof settings.monthlyAwardRoleId === 'string' && previous?.subjectId) await client.guilds.fetch(guildId).then(guild => guild.members.fetch(previous.subjectId!).then(member => member.roles.remove(settings.monthlyAwardRoleId as string))).catch(() => undefined);
  let voucher = '—';
  if (winner) {
    const code = `DRP-${randomBytes(8).toString('hex').toUpperCase()}`; voucher = code;
    await orm.Voucher.create({ streamerId: winner.id, code, amount: '1000.00' as never, cycle: now.minus({ months: 1 }).toFormat('yyyy-LL') });
    if (typeof settings.monthlyAwardRoleId === 'string') await client.guilds.fetch(guildId).then(guild => guild.members.fetch(winner.discordId).then(member => member.roles.add(settings.monthlyAwardRoleId as string))).catch(() => undefined);
    const user = await client.users.fetch(winner.discordId).catch(() => null); await user?.send({ embeds: [embed('🏆 PRÊMIO MENSAL • DISTRITO RP', `Você ficou em 1º lugar e recebeu o voucher **${code}**. Valor: R$ 1.000,00.`)] }).catch(() => undefined);
  }
  const announcement = await client.channels.fetch(settings.rankingChannelId).catch(() => null);
  if (announcement?.isTextBased() && !announcement.isDMBased()) await announcement.send({ embeds: [embed('🏆 FECHAMENTO DO PRÊMIO MENSAL', winner ? `Vencedor: <@${winner.discordId}>\nVoucher único: **${voucher}**` : 'Nenhum participante atingiu a meta mínima para concorrer.') ] });
  await orm.AuditLog.create({ guildId, action: 'monthly_award', subjectId: winner?.discordId, details: { cycle: now.minus({ months: 1 }).toFormat('yyyy-LL'), voucher } });
}
