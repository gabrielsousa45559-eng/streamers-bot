import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { dbPayload, dbResult, supabase } from '../db';
import { env } from '../config';
import { client } from '../bot/client';
import { DateTime } from 'luxon';
import { voucherEligibleMinutes } from '../services/streamers';

const app = express(); app.disable('x-powered-by'); app.use(express.json({ limit: '1mb' }));
function authorized(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.header('authorization') ?? ''; const expected = `Bearer ${env.API_BEARER_TOKEN}`;
  const a = Buffer.from(header); const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'unauthorized' });
  next();
}
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/v1', authorized);

// O site consulta os cargos no servidor via bot, sem depender de um token OAuth expirável.
app.get('/api/v1/members/:discordId/roles', async (req, res, next) => {
  try {
    const guildId = String(req.query.guildId ?? '').trim();
    const discordId = String(req.params.discordId ?? '').trim();
    if (!/^\d{1,32}$/.test(guildId)) return res.status(400).json({ error: 'invalid_guild_id' });
    if (!/^\d{1,32}$/.test(discordId)) return res.status(400).json({ error: 'invalid_discord_user_id' });
    if (!client.isReady()) return res.status(503).json({ error: 'discord_bot_not_ready' });
    const guild = await client.guilds.fetch(guildId);
    const member = await guild.members.fetch(discordId);
    res.json({ roleIds: [...member.roles.cache.keys()] });
  } catch (error) { next(error); }
});

app.get('/api/v1/streamers/:discordId', async (req, res, next) => {
  try {
    const guildId = String(req.query.guildId ?? '');
    const streamer = await dbResult<any>(supabase.from('streamers').select('*').eq('guild_id', guildId).eq('discord_id', req.params.discordId).maybeSingle());
    if (!streamer) return res.status(404).json({ error: 'not_found' });
    const now = DateTime.now().setZone(env.TIMEZONE);
    const weekStart = now.startOf('week');
    const monthStart = now.startOf('month');
    const voucherCycleStart = monthStart;
    const voucherCycleEnd = voucherCycleStart.plus({ months: 1 });
    const [metrics, lives, absences, vouchers, config, weekRank, monthRank, voucherMinutes, liveEarnings, postEarnings, viewEarnings] = await Promise.all([
      dbResult<any[]>(supabase.from('metric_submissions').select('*').eq('streamer_id', streamer.id).order('submitted_at', { ascending: false }).limit(10000)),
      dbResult<any[]>(supabase.from('live_sessions').select('*').eq('streamer_id', streamer.id).order('started_at', { ascending: false }).limit(50)),
      dbResult<any[]>(supabase.from('absences').select('*').eq('streamer_id', streamer.id).eq('status', 'ACTIVE').order('created_at', { ascending: false }).limit(1)),
      dbResult<any[]>(supabase.from('vouchers').select('*').eq('streamer_id', streamer.id).order('created_at', { ascending: false }).limit(50)),
      dbResult<any>(supabase.from('guild_configs').select('weekly_goal_minutes,monthly_goal_minutes,monthly_prize_minimum_minutes').eq('guild_id', guildId).maybeSingle()),
      getRanking(guildId, weekStart.toUTC().toISO()!, now.toUTC().toISO()!),
      getRanking(guildId, monthStart.toUTC().toISO()!, now.toUTC().toISO()!),
      voucherEligibleMinutes(streamer.id, voucherCycleStart.toUTC().toJSDate(), voucherCycleEnd.toUTC().toJSDate()),
      dbResult<any[]>(supabase.from('live_daily_earnings').select('live_date,amount_cents,considered_minutes,weighted_average_viewers').eq('streamer_id', streamer.id).order('live_date', { ascending: false }).limit(1000)),
      dbResult<any[]>(supabase.from('influencer_posts').select('id,published_date,platform,post_link,calculated_amount_cents,status,submitted_at').eq('streamer_id', streamer.id).eq('status', 'APPROVED').order('published_date', { ascending: false }).limit(1000)),
      dbResult<any[]>(supabase.from('view_submissions').select('id,content_date,platform,content_link,views,calculated_amount_cents,status,submitted_at').eq('streamer_id', streamer.id).eq('status', 'APPROVED').order('content_date', { ascending: false }).limit(1000)),
    ]);
    const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
    const approvedIn = (from: DateTime, until: DateTime) => metrics.filter((row: any) => { const date = row.liveDate ?? dayFormat.format(new Date(row.submittedAt)); return row.status === 'APPROVED' && date >= from.toFormat('yyyy-LL-dd') && date < until.toFormat('yyyy-LL-dd'); }).reduce((sum: number, row: any) => sum + row.durationMinutes, 0);
    const rankFor = (rows: any[]) => rows.find((row: any) => row.streamerId === streamer.id)?.rank ?? null;
    const voucherRequiredMinutes = voucherGoalMinutes(streamer.level);
    const ledger = [
      ...liveEarnings.map((row: any) => ({ id: `live-${row.liveDate}`, type: 'LIVE', date: row.liveDate, amountCents: Number(row.amountCents), status: 'APPROVED', description: `${row.consideredMinutes} min elegíveis · média ${row.weightedAverageViewers ?? '—'} espectadores` })),
      ...postEarnings.map((row: any) => ({ id: row.id, type: 'INFLUENCER', date: row.publishedDate, amountCents: Number(row.calculatedAmountCents), status: row.status, description: `Post ${row.platform}`, link: row.postLink })),
      ...viewEarnings.map((row: any) => ({ id: row.id, type: 'VIEWS', date: row.contentDate, amountCents: Number(row.calculatedAmountCents), status: row.status, description: `${Number(row.views).toLocaleString('pt-BR')} views · ${row.platform}`, link: row.contentLink })),
    ].sort((a, b) => b.date.localeCompare(a.date));
    const earnedTotalCents = ledger.reduce((sum, row) => sum + row.amountCents, 0);
    const cycleLedger = ledger.filter(row => row.date >= voucherCycleStart.toFormat('yyyy-LL-dd') && row.date < voucherCycleEnd.toFormat('yyyy-LL-dd'));
    const centsFor = (rows: typeof ledger, types: string[]) => rows.filter(row => types.includes(row.type)).reduce((sum, row) => sum + row.amountCents, 0);
    const voucherCents = centsFor(ledger, ['LIVE', 'INFLUENCER']), viewsCents = centsFor(ledger, ['VIEWS']);
    const cycleVoucherCents = centsFor(cycleLedger, ['LIVE', 'INFLUENCER']), cycleViewsCents = centsFor(cycleLedger, ['VIEWS']);
    const earnedCycleCents = cycleVoucherCents + cycleViewsCents;
    res.json({ ...streamer, metrics, lives, absences, vouchers, earnings: { totalCents: earnedTotalCents, cycleCents: earnedCycleCents, voucherCents, viewsCents, cycleVoucherCents, cycleViewsCents, ledger: ledger.slice(0, 200) }, goals: { weeklyMinutes: config?.weeklyGoalMinutes ?? 1080, monthlyMinutes: config?.monthlyGoalMinutes ?? 4320, prizeMinimumMinutes: config?.monthlyPrizeMinimumMinutes ?? 4320 }, progress: { weeklyApprovedMinutes: approvedIn(weekStart, weekStart.plus({ weeks: 1 })), monthlyApprovedMinutes: approvedIn(monthStart, monthStart.plus({ months: 1 })), approvedMinutes: metrics.filter((row: any) => row.status === 'APPROVED').reduce((sum: number, row: any) => sum + row.durationMinutes, 0) }, voucherProgress: { cycle: voucherCycleStart.toFormat('yyyy-LL'), eligibleMinutes: voucherMinutes, requiredMinutes: voucherRequiredMinutes, remainingMinutes: voucherRequiredMinutes === null ? null : Math.max(0, voucherRequiredMinutes - voucherMinutes), reached: voucherRequiredMinutes !== null && voucherMinutes >= voucherRequiredMinutes }, rankings: { weekly: rankFor(weekRank), monthly: rankFor(monthRank) } });
  } catch (error) { next(error); }
});

async function getRanking(guildId: string, from: string, to: string) {
  const rows = await dbResult<any[]>(supabase.from('metric_submissions').select('streamer_id,duration_minutes,submitted_at,live_date,streamer:streamers!inner(*)').eq('status', 'APPROVED').eq('streamer.guild_id', guildId).limit(10000));
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
  const startDay = day.format(new Date(from)), untilDay = day.format(new Date(to));
  const grouped = new Map<string, { streamer: any; approvedMinutes: number }>();
  for (const row of rows) { const liveDay = row.liveDate ?? day.format(new Date(row.submittedAt)); if (liveDay < startDay || liveDay >= untilDay) continue; const old = grouped.get(row.streamerId); grouped.set(row.streamerId, { streamer: row.streamer, approvedMinutes: (old?.approvedMinutes ?? 0) + row.durationMinutes }); }
  return [...grouped.entries()].sort((a, b) => b[1].approvedMinutes - a[1].approvedMinutes).map(([streamerId, row], index) => ({ streamerId, ...row, rank: index + 1 }));
}

app.get('/api/v1/staff/streamers', async (req, res, next) => {
  try {
    const guildId = String(req.query.guildId ?? '');
    const now = DateTime.now().setZone(env.TIMEZONE);
    const weekStart = now.startOf('week');
    const monthStart = now.startOf('month');
    const voucherCycleStart = monthStart;
    const voucherCycleEnd = voucherCycleStart.plus({ months: 1 });
    const [streamers, metrics, config, liveEarnings, postEarnings, viewEarnings] = await Promise.all([
      dbResult<any[]>(supabase.from('streamers').select('*').eq('guild_id', guildId).order('level', { ascending: false }).order('display_name', { ascending: true }).limit(2000)),
      dbResult<any[]>(supabase.from('metric_submissions').select('streamer_id,status,duration_minutes,submitted_at,live_date,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).limit(10000)),
      dbResult<any>(supabase.from('guild_configs').select('weekly_goal_minutes,monthly_goal_minutes').eq('guild_id', guildId).maybeSingle()),
      dbResult<any[]>(supabase.from('live_daily_earnings').select('streamer_id,live_date,amount_cents,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).limit(10000)),
      dbResult<any[]>(supabase.from('influencer_posts').select('streamer_id,published_date,calculated_amount_cents,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).eq('status', 'APPROVED').limit(10000)),
      dbResult<any[]>(supabase.from('view_submissions').select('streamer_id,content_date,calculated_amount_cents,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).eq('status', 'APPROVED').limit(10000)),
    ]);
    const dateForVoucher = new Intl.DateTimeFormat('en-CA', { timeZone: env.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
    const level = String(req.query.level ?? ''), creatorType = String(req.query.creatorType ?? '');
    const filtered = creatorType === 'INFLUENCER' || level === 'INFLUENCER' ? streamers.filter((row: any) => row.creatorType === 'INFLUENCER') : level && ['LEVEL_1','LEVEL_2','LEVEL_3','LEVEL_4','UNASSIGNED'].includes(level) ? streamers.filter((row: any) => level === 'UNASSIGNED' ? !row.level : row.level === level) : streamers;
    res.json(filtered.map((streamer: any) => {
      const own = metrics.filter((row: any) => row.streamerId === streamer.id);
      const approved = own.filter((row: any) => row.status === 'APPROVED');
      const sum = (from: DateTime, until: DateTime) => approved.filter((row: any) => { const date = row.liveDate ?? dateForVoucher.format(new Date(row.submittedAt)); return date >= from.toFormat('yyyy-LL-dd') && date < until.toFormat('yyyy-LL-dd'); }).reduce((total: number, row: any) => total + row.durationMinutes, 0);
      const dailyVoucherMinutes = new Map<string, number>();
      for (const row of approved) {
        const submittedAt = new Date(row.submittedAt);
        const day = row.liveDate ?? dateForVoucher.format(submittedAt);
        if (day < voucherCycleStart.toFormat('yyyy-LL-dd') || day >= voucherCycleEnd.toFormat('yyyy-LL-dd')) continue;
        dailyVoucherMinutes.set(day, (dailyVoucherMinutes.get(day) ?? 0) + (Number(row.durationMinutes) || 0));
      }
      const monthlyVoucherEligibleMinutes = [...dailyVoucherMinutes.values()].reduce((total, minutes) => total + (minutes >= 120 ? 120 : 0), 0);
      const monthlyVoucherRequiredMinutes = voucherGoalMinutes(streamer.level);
      const earnings = [
        ...liveEarnings.filter((row: any) => row.streamerId === streamer.id).map((row: any) => ({ date: row.liveDate, amountCents: Number(row.amountCents) })),
        ...postEarnings.filter((row: any) => row.streamerId === streamer.id).map((row: any) => ({ date: row.publishedDate, amountCents: Number(row.calculatedAmountCents) })),
        ...viewEarnings.filter((row: any) => row.streamerId === streamer.id).map((row: any) => ({ date: row.contentDate, amountCents: Number(row.calculatedAmountCents) })),
      ];
      const cycleEarnings = earnings.filter((row: any) => row.date >= voucherCycleStart.toFormat('yyyy-LL-dd') && row.date < voucherCycleEnd.toFormat('yyyy-LL-dd'));
      const sumType = (rows: any[], types: string[]) => rows.filter(row => types.includes(row.type)).reduce((total: number, row: any) => total + row.amountCents, 0);
      return { ...streamer, weeklyApprovedMinutes: sum(weekStart, weekStart.plus({ weeks: 1 })), monthlyApprovedMinutes: sum(voucherCycleStart, voucherCycleEnd), pendingMetrics: own.filter((row: any) => row.status === 'PENDING').length, weeklyGoalMinutes: config?.weeklyGoalMinutes ?? 1080, monthlyGoalMinutes: config?.monthlyGoalMinutes ?? 4320, monthlyVoucherEligibleMinutes, monthlyVoucherRequiredMinutes, monthlyVoucherRemainingMinutes: monthlyVoucherRequiredMinutes === null ? null : Math.max(0, monthlyVoucherRequiredMinutes - monthlyVoucherEligibleMinutes), monthlyVoucherReached: monthlyVoucherRequiredMinutes !== null && monthlyVoucherEligibleMinutes >= monthlyVoucherRequiredMinutes, earningsTotalCents: earnings.reduce((total: number, row: any) => total + row.amountCents, 0), earningsCycleCents: cycleEarnings.reduce((total: number, row: any) => total + row.amountCents, 0), voucherEarningsCycleCents: sumType(cycleEarnings, ['LIVE','INFLUENCER']), viewsEarningsCycleCents: sumType(cycleEarnings, ['VIEWS']) };
    }));
  } catch (error) { next(error); }
});

function voucherGoalMinutes(level: unknown): number | null {
  if (level === 'LEVEL_1' || level === 'LEVEL_2') return 35 * 60;
  if (level === 'LEVEL_3' || level === 'LEVEL_4') return 48 * 60;
  return null;
}

app.patch('/api/v1/staff/streamers/:id', async (req, res, next) => {
  try {
    const { level, active } = req.body as { level?: string | null; active?: boolean };
    const guildId = String(req.query.guildId ?? '');
    if (!(level === null || ['LEVEL_1','LEVEL_2','LEVEL_3','LEVEL_4'].includes(level ?? '')) || typeof active !== 'boolean') return res.status(400).json({ error: 'invalid_payload' });
    const streamer = await dbResult<any>(supabase.from('streamers').select('*').eq('id', req.params.id).eq('guild_id', guildId).maybeSingle());
    if (!streamer) return res.status(404).json({ error: 'not_found' });
    const config = await dbResult<any>(supabase.from('guild_configs').select('values').eq('guild_id', guildId).maybeSingle());
    const values = (config?.values ?? {}) as Record<string, unknown>;
    const roleKey: Record<string, string> = { LEVEL_1: 'streamerLevel1RoleId', LEVEL_2: 'streamerLevel2RoleId', LEVEL_3: 'streamerLevel3RoleId', LEVEL_4: 'streamerLevel4RoleId' };
    const roleSetting = typeof level === 'string' ? roleKey[level] : undefined;
    const selectedRole = roleSetting ? values[roleSetting] : null;
    if (active && level && typeof selectedRole !== 'string') return res.status(409).json({ error: 'streamer_role_not_configured' });
    if (!client.isReady()) return res.status(503).json({ error: 'discord_bot_not_ready' });
    const guild = await client.guilds.fetch(guildId);
    const member = await guild.members.fetch(streamer.discordId);
    const roleIds = Object.values(roleKey).map((key) => values[key]).filter((value): value is string => typeof value === 'string' && value.length > 0);
    const targetRole = active ? selectedRole : null;
    const remove = roleIds.filter((roleId) => roleId !== targetRole && member.roles.cache.has(roleId));
    if (remove.length) await member.roles.remove(remove, 'Nível atualizado pelo painel staff do site');
    if (active && typeof targetRole === 'string' && !member.roles.cache.has(targetRole)) await member.roles.add(targetRole, 'Nível atualizado pelo painel staff do site');
    const updated = await dbResult<any>(supabase.from('streamers').update({ level, active }).eq('id', req.params.id).eq('guild_id', guildId).select('*').maybeSingle());
    if (!updated) return res.status(404).json({ error: 'not_found' });
    res.json(updated);
  } catch (error) { next(error); }
});

app.get('/api/v1/live', async (req, res, next) => {
  try { res.json(await dbResult(supabase.from('live_sessions').select('*,streamer:streamers!inner(*)').is('ended_at', null).eq('streamer.guild_id', String(req.query.guildId ?? '')).order('started_at', { ascending: false }))); } catch (error) { next(error); }
});

app.get('/api/v1/metrics', async (req, res, next) => {
  try {
    let query = supabase.from('metric_submissions').select('*,streamer:streamers!inner(*)').eq('status', req.query.status === 'pending' ? 'PENDING' : 'APPROVED').eq('streamer.guild_id', String(req.query.guildId ?? '')).order('submitted_at', { ascending: false }).limit(500);
    if (req.query.from) query = query.gte('submitted_at', String(req.query.from));
    if (req.query.to) query = query.lt('submitted_at', String(req.query.to));
    res.json(await dbResult(query));
  } catch (error) { next(error); }
});

app.get('/api/v1/rankings', async (req, res, next) => {
  try {
    const from = String(req.query.from ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString());
    const to = String(req.query.to ?? new Date().toISOString());
    res.json((await getRanking(String(req.query.guildId ?? ''), from, to)).slice(0, 10));
  } catch (error) { next(error); }
});

app.get('/api/v1/absences', async (req, res, next) => { try { res.json(await dbResult(supabase.from('absences').select('*,streamer:streamers!inner(*)').eq('status', 'ACTIVE').eq('streamer.guild_id', String(req.query.guildId ?? '')))); } catch (error) { next(error); } });
app.get('/api/v1/vouchers', async (req, res, next) => {
  try { let query = supabase.from('vouchers').select('*,streamer:streamers!inner(*)').eq('streamer.guild_id', String(req.query.guildId ?? '')).order('created_at', { ascending: false }).limit(500); if (req.query.cycle) query = query.eq('cycle', String(req.query.cycle)); res.json(await dbResult(query)); } catch (error) { next(error); }
});

app.get('/api/v1/reports', async (req, res, next) => {
  try {
    const guildId = String(req.query.guildId ?? '');
    const from = String(req.query.from ?? new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString());
    const to = String(req.query.to ?? new Date().toISOString());
    const [streamers, metrics, applications, requests, absences] = await Promise.all([
      dbResult<any[]>(supabase.from('streamers').select('id').eq('guild_id', guildId)),
      dbResult<any[]>(supabase.from('metric_submissions').select('status,duration_minutes,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).gte('submitted_at', from).lt('submitted_at', to)),
      dbResult<any[]>(supabase.from('applications').select('status').eq('guild_id', guildId).gte('created_at', from).lt('created_at', to)),
      dbResult<any[]>(supabase.from('staff_requests').select('status,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).gte('created_at', from).lt('created_at', to)),
      dbResult<any[]>(supabase.from('absences').select('id,streamer:streamers!inner(guild_id)').eq('streamer.guild_id', guildId).gte('created_at', from).lt('created_at', to)),
    ]);
    const counts = (rows: any[], key = 'status') => Object.entries(rows.reduce((out, row) => { const status = row[key] as string; out[status] = (out[status] ?? 0) + 1; return out; }, {} as Record<string, number>)).map(([status, count]) => ({ status, _count: count }));
    res.json({ from, to, streamers: streamers.length, metrics: counts(metrics).map((item: any) => ({ ...item, _sum: { durationMinutes: metrics.filter((row: any) => row.status === item.status).reduce((sum: number, row: any) => sum + row.durationMinutes, 0) } })), applications: counts(applications), requests: counts(requests), absences: absences.length });
  } catch (error) { next(error); }
});

app.post('/api/v1/reviews/:id', async (req, res, next) => {
  try {
    const { status, reviewerId, reason } = req.body as { status?: string; reviewerId?: string; reason?: string };
    if (!['APPROVED', 'REJECTED'].includes(status ?? '') || typeof reviewerId !== 'string') return res.status(400).json({ error: 'invalid_payload' });
    const updated = await dbResult<any>(supabase.from('metric_submissions').update(dbPayload({ status, reviewerId, reviewReason: status === 'REJECTED' ? reason : null, reviewedAt: new Date() })).eq('id', req.params.id).eq('status', 'PENDING').select('id').maybeSingle());
    if (!updated) return res.status(409).json({ error: 'already_reviewed_or_missing' });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error('API error:', error); res.status(500).json({ error: 'internal_error' }); });
export const apiServer = app.listen(env.API_PORT, '0.0.0.0', () => console.log(`API ouvindo em 0.0.0.0:${env.API_PORT}`));
