import cron from 'node-cron';
import { randomBytes } from 'node:crypto';
import { DateTime } from 'luxon';
import { client } from '../bot/client';
import { env } from '../config';
import { dbPayload, dbResult, supabase } from '../db';
import { leaderboard } from './streamers';
import { embed } from '../lib/ui';

const DEFAULT_ABSENCE_LOG_CHANNEL_ID = '1582390737180434452';
const DEFAULT_ABSENCE_ROLE_ID = '1582390955531706409';
const PREVIOUS_ABSENCE_ROLE_ID = '1578855413393268888';

export function startCron() {
  cron.schedule('5 0 * * 1', async () => { const guilds = await dbResult<any[]>(supabase.from('guild_configs').select('guild_id')); for (const row of guilds) await postRanking(row.guildId, false); }, { timezone: env.TIMEZONE });
  cron.schedule('10 0 1 * *', async () => { const guilds = await dbResult<any[]>(supabase.from('guild_configs').select('guild_id')); for (const row of guilds) await awardMonthly(row.guildId); }, { timezone: env.TIMEZONE });
  cron.schedule('*/10 * * * *', async () => {
    const due = await dbResult<any[]>(supabase.from('absences').select('*,streamer:streamers(*)').eq('status', 'ACTIVE').lte('expected_return', new Date().toISOString()));
    for (const absence of due) {
      await dbResult(supabase.from('absences').update(dbPayload({ status: 'ENDED', endedAt: new Date() })).eq('id', absence.id));
      const settings = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', absence.streamer.guildId).maybeSingle());
      const configuredRole = process.env.ROLE_ABSENT_ID?.trim() || (typeof settings?.values?.absentRoleId === 'string' ? settings.values.absentRoleId : '');
      const roleId = !configuredRole || configuredRole === PREVIOUS_ABSENCE_ROLE_ID ? DEFAULT_ABSENCE_ROLE_ID : configuredRole;
      const member = await client.guilds.fetch(absence.streamer.guildId).then(g => g.members.fetch(absence.streamer.discordId)).catch(() => null);
      if (member) await member.roles.remove(roleId, 'Fim da ausência programada').catch(error => console.error('Não foi possível remover cargo de ausência:', error));
      const logId = typeof settings?.values?.absenceLogChannelId === 'string' ? settings.values.absenceLogChannelId : process.env.CHANNEL_ABSENCE_LOG_ID?.trim() || DEFAULT_ABSENCE_LOG_CHANNEL_ID;
      const log = await client.channels.fetch(logId).catch(() => null);
      if (log?.isTextBased() && !log.isDMBased()) await log.send({ embeds: [embed('☀️ AUSÊNCIA ENCERRADA', `**Criador:** <@${absence.streamer.discordId}>\n**Motivo registrado:** ${absence.reason}\n**Retorno previsto:** <t:${Math.floor(new Date(absence.expectedReturn).getTime() / 1000)}:F>\n**Cargo removido:** <@&${roleId}>\n\nA ausência foi encerrada automaticamente pelo bot.`)], allowedMentions: { parse: [] } }).catch(error => console.error('Não foi possível publicar encerramento da ausência:', error));
      await dbResult(supabase.from('audit_logs').insert(dbPayload({ guildId: absence.streamer.guildId, action: 'absence.ended', subjectId: absence.streamer.discordId, details: { absenceId: absence.id, reason: absence.reason, expectedReturn: absence.expectedReturn, roleId, logChannelId: logId } })));
    }
  }, { timezone: env.TIMEZONE });
}

async function postRanking(guildId: string, monthly: boolean) {
  const now = DateTime.now().setZone(env.TIMEZONE);
  const from = monthly ? now.minus({ months: 1 }).startOf('month').toUTC().toJSDate() : now.minus({ weeks: 1 }).startOf('week').toUTC().toJSDate();
  const until = monthly ? now.startOf('month').toUTC().toJSDate() : now.startOf('week').toUTC().toJSDate();
  const rows = await leaderboard(from, until, guildId);
  const config = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle());
  const channelId = config?.values?.rankingChannelId; if (typeof channelId !== 'string') return;
  const channel = await client.channels.fetch(channelId).catch(() => null); if (!channel?.isTextBased() || channel.isDMBased()) return;
  const text = rows.map((row, index) => `**${index + 1}.** <@${row.streamer.discordId}> — **${(row.minutes / 60).toFixed(1)}h**`).join('\n') || '_Sem métricas aprovadas neste período._';
  await channel.send({ embeds: [embed(`🏆 RANKING ${monthly ? 'MENSAL' : 'SEMANAL'} • TOP 10`, text)] });
}

async function awardMonthly(guildId: string) {
  const now = DateTime.now().setZone(env.TIMEZONE); const from = now.minus({ months: 1 }).startOf('month').toUTC().toJSDate(); const until = now.startOf('month').toUTC().toJSDate();
  const config = await dbResult<any>(supabase.from('guild_configs').select('*').eq('guild_id', guildId).maybeSingle());
  const settings = (config?.values ?? {}) as Record<string, unknown>; if (typeof settings.rankingChannelId !== 'string') return;
    const metrics = await dbResult<any[]>(supabase.from('metric_submissions').select('streamer_id,duration_minutes,streamer:streamers!inner(*)').eq('status', 'APPROVED').eq('streamer.guild_id', guildId).gte('submitted_at', from.toISOString()).lt('submitted_at', until.toISOString()));
  const totals = new Map<string, { streamer: any; minutes: number }>();
  for (const row of metrics) { const old = totals.get(row.streamerId); totals.set(row.streamerId, { streamer: row.streamer, minutes: (old?.minutes ?? 0) + row.durationMinutes }); }
  const winner = [...totals.values()].sort((a, b) => b.minutes - a.minutes).find(row => row.minutes >= (config?.monthlyPrizeMinimumMinutes ?? 4320))?.streamer;
  const previous = await dbResult<any>(supabase.from('audit_logs').select('*').eq('guild_id', guildId).eq('action', 'monthly_award').order('created_at', { ascending: false }).limit(1).maybeSingle());
  if (typeof settings.monthlyAwardRoleId === 'string' && previous?.subjectId) await client.guilds.fetch(guildId).then(g => g.members.fetch(previous.subjectId).then(m => m.roles.remove(settings.monthlyAwardRoleId as string))).catch(() => undefined);
  let voucher = '—';
  if (winner) {
    const code = `DRP-${randomBytes(8).toString('hex').toUpperCase()}`; voucher = code;
    await dbResult(supabase.from('vouchers').insert(dbPayload({ streamerId: winner.id, code, amount: 1000, cycle: now.minus({ months: 1 }).toFormat('yyyy-LL') })));
    if (typeof settings.monthlyAwardRoleId === 'string') await client.guilds.fetch(guildId).then(g => g.members.fetch(winner.discordId).then(m => m.roles.add(settings.monthlyAwardRoleId as string))).catch(() => undefined);
    const user = await client.users.fetch(winner.discordId).catch(() => null); await user?.send({ embeds: [embed('🏆 PRÊMIO MENSAL • DISTRITO RP', `Você ficou em 1º lugar e recebeu o voucher **${code}**. Valor: R$ 1.000,00.`)] }).catch(() => undefined);
  }
  const announcement = await client.channels.fetch(settings.rankingChannelId as string).catch(() => null);
  if (announcement?.isTextBased() && !announcement.isDMBased()) await announcement.send({ embeds: [embed('🏆 FECHAMENTO DO PRÊMIO MENSAL', winner ? `Vencedor: <@${winner.discordId}>\nVoucher único: **${voucher}**` : 'Nenhum participante atingiu a meta mínima para concorrer.')] });
  await dbResult(supabase.from('audit_logs').insert(dbPayload({ guildId, action: 'monthly_award', subjectId: winner?.discordId, details: { cycle: now.minus({ months: 1 }).toFormat('yyyy-LL'), voucher } })));
}
