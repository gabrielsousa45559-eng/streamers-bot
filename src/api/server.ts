import express from 'express';
import { timingSafeEqual } from 'node:crypto';
import { prisma } from '../db';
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
  try { const streamer = await prisma.streamer.findUnique({ where: { guildId_discordId: { guildId: req.query.guildId as string, discordId: req.params.discordId } }, include: { lives: { where: { endedAt: null }, take: 1 }, absences: { where: { status: 'ACTIVE' }, take: 1 } } }); if (!streamer) return res.status(404).json({ error: 'not_found' }); res.json(streamer); } catch (error) { next(error); }
});
app.get('/api/v1/live', async (req, res, next) => {
  try { const lives = await prisma.liveSession.findMany({ where: { endedAt: null, streamer: { guildId: req.query.guildId as string } }, include: { streamer: true }, orderBy: { startedAt: 'desc' } }); res.json(lives); } catch (error) { next(error); }
});
app.get('/api/v1/metrics', async (req, res, next) => {
  try { const rows = await prisma.metricSubmission.findMany({ where: { status: req.query.status === 'pending' ? 'PENDING' : 'APPROVED', streamer: { guildId: req.query.guildId as string }, ...(req.query.from || req.query.to ? { submittedAt: { ...(req.query.from ? { gte: new Date(req.query.from as string) } : {}), ...(req.query.to ? { lt: new Date(req.query.to as string) } : {}) } } : {}) }, include: { streamer: true }, orderBy: { submittedAt: 'desc' }, take: 500 }); res.json(rows); } catch (error) { next(error); }
});
app.get('/api/v1/rankings', async (req, res, next) => {
  try { const from = req.query.from ? new Date(req.query.from as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1); const to = req.query.to ? new Date(req.query.to as string) : new Date(); const rows = await prisma.metricSubmission.groupBy({ by: ['streamerId'], where: { status: 'APPROVED', submittedAt: { gte: from, lt: to }, streamer: { guildId: req.query.guildId as string } }, _sum: { durationMinutes: true }, orderBy: { _sum: { durationMinutes: 'desc' } }, take: 10 }); const streamers = await prisma.streamer.findMany({ where: { id: { in: rows.map(row => row.streamerId) } } }); res.json(rows.map((row, index) => ({ rank: index + 1, streamer: streamers.find(item => item.id === row.streamerId), approvedMinutes: row._sum.durationMinutes ?? 0 }))); } catch (error) { next(error); }
});
app.get('/api/v1/absences', async (req, res, next) => { try { const rows = await prisma.absence.findMany({ where: { status: 'ACTIVE', streamer: { guildId: req.query.guildId as string } }, include: { streamer: true } }); res.json(rows); } catch (error) { next(error); } });
app.get('/api/v1/vouchers', async (req, res, next) => { try { const rows = await prisma.voucher.findMany({ where: { streamer: { guildId: req.query.guildId as string }, ...(req.query.cycle ? { cycle: req.query.cycle as string } : {}) }, include: { streamer: true }, orderBy: { createdAt: 'desc' }, take: 500 }); res.json(rows); } catch (error) { next(error); } });
app.get('/api/v1/reports', async (req, res, next) => {
  try { const guildId = req.query.guildId as string; const from = req.query.from ? new Date(req.query.from as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1); const to = req.query.to ? new Date(req.query.to as string) : new Date(); const [streamers, metrics, applications, requests, absences] = await Promise.all([prisma.streamer.count({ where: { guildId } }), prisma.metricSubmission.groupBy({ by: ['status'], where: { streamer: { guildId }, submittedAt: { gte: from, lt: to } }, _count: true, _sum: { durationMinutes: true } }), prisma.application.groupBy({ by: ['status'], where: { guildId, createdAt: { gte: from, lt: to } }, _count: true }), prisma.staffRequest.groupBy({ by: ['status'], where: { streamer: { guildId }, createdAt: { gte: from, lt: to } }, _count: true }), prisma.absence.count({ where: { streamer: { guildId }, createdAt: { gte: from, lt: to } } })]); res.json({ from, to, streamers, metrics, applications, requests, absences }); } catch (error) { next(error); }
});
app.post('/api/v1/reviews/:id', async (req, res, next) => {
  try { const { status, reviewerId, reason } = req.body as { status?: string; reviewerId?: string; reason?: string }; if (!['APPROVED', 'REJECTED'].includes(status ?? '') || typeof reviewerId !== 'string') return res.status(400).json({ error: 'invalid_payload' }); const updated = await prisma.metricSubmission.updateMany({ where: { id: req.params.id, status: 'PENDING' }, data: { status: status as 'APPROVED' | 'REJECTED', reviewerId, reviewReason: status === 'REJECTED' ? reason : null, reviewedAt: new Date() } }); if (!updated.count) return res.status(409).json({ error: 'already_reviewed_or_missing' }); res.json({ ok: true }); } catch (error) { next(error); }
});
app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => { console.error('API error:', error); res.status(500).json({ error: 'internal_error' }); });
export const apiServer = process.env.BOT_ONLY_MODE?.trim().toLowerCase() === 'true'
  ? undefined
  : app.listen(env.API_PORT, () => console.log(`API ouvindo em :${env.API_PORT}`));
