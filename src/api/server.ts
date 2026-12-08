import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { dbPayload, dbResult, supabase } from '../db';
import { env } from '../config';

const app = express(); app.disable('x-powered-by'); app.use(express.json({ limit: '1mb' }));
function authorized(req: express.Request, res: express.Response, next: express.NextFunction) {
  const header = req.header('authorization') ?? ''; const expected = `Bearer ${env.API_BEARER_TOKEN}`;
  const a = Buffer.from(header); const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return res.status(401).json({ error: 'unauthorized' });
  next();
}
app.get('/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api/v1', authorized);

app.get('/api/v1/streamers/:discordId', async (req, res, next) => {
  try {
    const guildId = String(req.query.guildId ?? '');
    const streamer = await dbResult<any>(supabase.from('streamers').select('*,lives:live_sessions(*),absences(*)').eq('guild_id', guildId).eq('discord_id', req.params.discordId).maybeSingle());
    if (!streamer) return res.status(404).json({ error: 'not_found' });
    streamer.lives = (streamer.lives ?? []).filter((row: any) => !row.endedAt).slice(0, 1);
    streamer.absences = (streamer.absences ?? []).filter((row: any) => row.status === 'ACTIVE').slice(0, 1);
    res.json(streamer);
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
    const rows = await dbResult<any[]>(supabase.from('metric_submissions').select('streamer_id,duration_minutes,streamer:streamers!inner(*)').eq('status', 'APPROVED').eq('streamer.guild_id', String(req.query.guildId ?? '')).gte('submitted_at', from).lt('submitted_at', to));
    const grouped = new Map<string, { streamer: any; approvedMinutes: number }>();
    for (const row of rows) { const old = grouped.get(row.streamerId); grouped.set(row.streamerId, { streamer: row.streamer, approvedMinutes: (old?.approvedMinutes ?? 0) + row.durationMinutes }); }
    res.json([...grouped.values()].sort((a, b) => b.approvedMinutes - a.approvedMinutes).slice(0, 10).map((row, index) => ({ rank: index + 1, ...row })));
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
export const apiServer = app.listen(env.API_PORT, () => console.log(`API ouvindo em :${env.API_PORT}`));
