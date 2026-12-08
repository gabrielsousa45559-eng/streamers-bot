import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { and } from '@prisma/orm-postgres/orm-client';
import { orm } from '../db';
import { env } from '../config';
import service from '../composer/service';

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
    const streamer = await orm.Streamer
      .include('lives', (lives) => lives.where((l) => l.endedAt.isNull()).limit(1))
      .include('absences', (absences) => absences.where({ status: 'ACTIVE' }).limit(1))
      .where((s) => and(s.guildId.eq(req.query.guildId as string), s.discordId.eq(req.params.discordId)))
      .first();
    if (!streamer) return res.status(404).json({ error: 'not_found' });
    res.json(streamer);
  } catch (error) { next(error); }
});
app.get('/api/v1/live', async (req, res, next) => {
  try {
    const lives = await orm.LiveSession
      .where((l) => l.endedAt.isNull())
      .where((l) => l.streamer.some((s) => s.guildId.eq(req.query.guildId as string)))
      .include('streamer')
      .orderBy((l) => l.startedAt.desc())
      .all();
    res.json(lives);
  } catch (error) { next(error); }
});
app.get('/api/v1/metrics', async (req, res, next) => {
  try {
    let query = orm.MetricSubmission
      .where({ status: req.query.status === 'pending' ? 'PENDING' : 'APPROVED' })
      .where((m) => m.streamer.some((s) => s.guildId.eq(req.query.guildId as string)));
    if (req.query.from) query = query.where((m) => m.submittedAt.gte(new Date(req.query.from as string)));
    if (req.query.to) query = query.where((m) => m.submittedAt.lt(new Date(req.query.to as string)));
    const rows = await query.include('streamer').orderBy((m) => m.submittedAt.desc()).limit(500).all();
    res.json(rows);
  } catch (error) { next(error); }
});
app.get('/api/v1/rankings', async (req, res, next) => {
  try {
    const from = req.query.from ? new Date(req.query.from as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const grouped = await orm.MetricSubmission
      .where({ status: 'APPROVED' })
      .where((m) => m.submittedAt.gte(from))
      .where((m) => m.submittedAt.lt(to))
      .where((m) => m.streamer.some((s) => s.guildId.eq(req.query.guildId as string)))
      .groupBy('streamerId')
      .aggregate((a) => ({ minutes: a.sum('durationMinutes') }));
    const top = [...grouped].sort((x, y) => (y.minutes ?? 0) - (x.minutes ?? 0)).slice(0, 10);
    const streamers = await orm.Streamer.where((s) => s.id.in(top.map(row => row.streamerId))).all();
    res.json(top.map((row, index) => ({ rank: index + 1, streamer: streamers.find(item => item.id === row.streamerId), approvedMinutes: row.minutes ?? 0 })));
  } catch (error) { next(error); }
});
app.get('/api/v1/absences', async (req, res, next) => {
  try {
    const rows = await orm.Absence.where({ status: 'ACTIVE' }).where((a) => a.streamer.some((s) => s.guildId.eq(req.query.guildId as string))).include('streamer').all();
    res.json(rows);
  } catch (error) { next(error); }
});
app.get('/api/v1/vouchers', async (req, res, next) => {
  try {
    let query = orm.Voucher.where((v) => v.streamer.some((s) => s.guildId.eq(req.query.guildId as string)));
    if (req.query.cycle) query = query.where({ cycle: req.query.cycle as string });
    const rows = await query.include('streamer').orderBy((v) => v.createdAt.desc()).limit(500).all();
    res.json(rows);
  } catch (error) { next(error); }
});
app.get('/api/v1/reports', async (req, res, next) => {
  try {
    const guildId = req.query.guildId as string;
    const from = req.query.from ? new Date(req.query.from as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    const to = req.query.to ? new Date(req.query.to as string) : new Date();
    const [streamers, metrics, applications, requests, absences] = await Promise.all([
      orm.Streamer.where({ guildId }).aggregate((a) => ({ total: a.count() })).then(row => row.total),
      orm.MetricSubmission.where((m) => m.streamer.some((s) => s.guildId.eq(guildId))).where((m) => m.submittedAt.gte(from)).where((m) => m.submittedAt.lt(to)).groupBy('status').aggregate((a) => ({ count: a.count(), minutes: a.sum('durationMinutes') })),
      orm.Application.where({ guildId }).where((x) => x.createdAt.gte(from)).where((x) => x.createdAt.lt(to)).groupBy('status').aggregate((a) => ({ count: a.count() })),
      orm.StaffRequest.where((r) => r.streamer.some((s) => s.guildId.eq(guildId))).where((r) => r.createdAt.gte(from)).where((r) => r.createdAt.lt(to)).groupBy('status').aggregate((a) => ({ count: a.count() })),
      orm.Absence.where((x) => x.streamer.some((s) => s.guildId.eq(guildId))).where((x) => x.createdAt.gte(from)).where((x) => x.createdAt.lt(to)).aggregate((a) => ({ total: a.count() })).then(row => row.total),
    ]);
    res.json({
      from, to,
      streamers,
      metrics: metrics.map(row => ({ status: row.status, _count: row.count, _sum: { durationMinutes: row.minutes } })),
      applications: applications.map(row => ({ status: row.status, _count: row.count })),
      requests: requests.map(row => ({ status: row.status, _count: row.count })),
      absences,
    });
  } catch (error) { next(error); }
});
app.post('/api/v1/reviews/:id', async (req, res, next) => {
  try {
    const { status, reviewerId, reason } = req.body as { status?: string; reviewerId?: string; reason?: string };
    if (!['APPROVED', 'REJECTED'].includes(status ?? '') || typeof reviewerId !== 'string') return res.status(400).json({ error: 'invalid_payload' });
    const updated = await orm.MetricSubmission
      .where((m) => and(m.id.eq(req.params.id), m.status.eq('PENDING')))
      .updateAndCount({ status: status as 'APPROVED' | 'REJECTED', reviewerId, reviewReason: status === 'REJECTED' ? reason : null, reviewedAt: new Date() });
    if (!updated) return res.status(409).json({ error: 'already_reviewed_or_missing' });
    res.json({ ok: true });
  } catch (error) { next(error); }
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error('API error:', error); res.status(500).json({ error: 'internal_error' }); });
export const apiServer = app.listen(service.port(), '0.0.0.0', () => console.log(`API ouvindo em :${service.port()}`));
