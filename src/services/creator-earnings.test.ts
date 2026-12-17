import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateLiveDay, canRegisterPostOnDate, influencerPostAmountCents, liveRateCents, parseCreatorDate, parseDuration, viewsAmountCents } from './creator-earnings';

test('1h40 no mesmo dia não gera voucher nem valor', () => {
  const result = calculateLiveDay([{ date: '2026-09-10', startTime: '18:00', durationMinutes: 100, averageViewers: 25 }]);
  assert.equal(result.qualifies, false);
  assert.equal(result.amountCents, 0);
  assert.equal(result.consideredMinutes, 0);
});

test('1h + 1h no mesmo dia fecha 120 minutos e usa média ponderada', () => {
  const result = calculateLiveDay([
    { date: '2026-09-10', startTime: '18:00', durationMinutes: 60, averageViewers: 10 },
    { date: '2026-09-10', startTime: '20:00', durationMinutes: 60, averageViewers: 30 },
  ]);
  assert.equal(result.qualifies, true);
  assert.equal(result.weightedAverageViewers, 20);
  assert.equal(result.amountCents, 2200);
});

test('mais de 2h corta as lives pela ordem de início e pondera só os primeiros 120 minutos', () => {
  const result = calculateLiveDay([
    { date: '2026-09-10', startTime: '22:00', durationMinutes: 50, averageViewers: 50 },
    { date: '2026-09-10', startTime: '20:00', durationMinutes: 90, averageViewers: 10 },
    { date: '2026-09-10', startTime: '23:30', durationMinutes: 90, averageViewers: 100 },
  ]);
  assert.equal(result.allocations[0]?.consideredMinutes, 90);
  assert.equal(result.allocations[1]?.consideredMinutes, 30);
  assert.equal(result.allocations[2]?.consideredMinutes, 0);
  assert.equal(result.weightedAverageViewers, 20);
  assert.equal(result.amountCents, 2200);
});

test('data retroativa normaliza DD/MM/AAAA e YYYY-MM-DD para o dia publicado', () => {
  assert.equal(parseCreatorDate('10/09/2026'), '2026-09-10');
  assert.equal(parseCreatorDate('2026-09-10'), '2026-09-10');
  assert.equal(canRegisterPostOnDate(['2026-09-10'], '10/09/2026'), false);
  assert.equal(canRegisterPostOnDate(['2026-09-10'], '11/09/2026'), true);
  assert.equal(parseCreatorDate('31/02/2026'), null);
});

test('conversão de duração rejeita valores inválidos', () => {
  assert.equal(parseDuration('2:30'), 150);
  assert.equal(parseDuration('20000:00'), 1_200_000);
  assert.equal(parseDuration('1:60'), null);
  assert.equal(parseDuration('0:00'), null);
});

test('faixas de pagamento da live respeitam todos os limites de espectadores', () => {
  assert.deepEqual([5, 6, 10, 11, 20, 21, 30, 31, 40, 41, 49, 50].map(liveRateCents), [1700, 1900, 1900, 2200, 2200, 2500, 2500, 2800, 2800, 3000, 3000, 3333]);
});

test('post limita o cálculo a R$ 33,33', () => {
  assert.equal(influencerPostAmountCents(100, 20, 13), 3325);
  assert.equal(influencerPostAmountCents(1000, 200, 100), 3333);
});

test('visualizações pagam R$ 1 por mil, proporcional e em centavos', () => {
  assert.equal(viewsAmountCents(1_000), 100);
  assert.equal(viewsAmountCents(10_000), 1000);
  assert.equal(viewsAmountCents(50_000), 5000);
  assert.equal(viewsAmountCents(100_000), 10000);
  assert.equal(viewsAmountCents(500_000), 50000);
  assert.equal(viewsAmountCents(500), 50);
});
