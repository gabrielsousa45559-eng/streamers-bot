export type LiveEntry = {
  date: string;
  startTime: string;
  durationMinutes: number;
  averageViewers: number;
  totalViews?: number;
};

export type LiveAllocation = { entry: LiveEntry; consideredMinutes: number };
export type LiveDayCalculation = {
  qualifies: boolean;
  submittedMinutes: number;
  consideredMinutes: number;
  weightedAverageViewers: number | null;
  amountCents: number;
  allocations: LiveAllocation[];
};

const DAILY_LIVE_LIMIT_MINUTES = 120;
const INFLUENCER_POST_LIMIT_CENTS = 3333;

/** Maximum combined voucher + views payout for each creator tier, per monthly cycle. */
export function creatorCycleCapCents(level: string | null | undefined, creatorType?: string | null): number | null {
  if (creatorType === 'INFLUENCER') return 100_000;
  if (level === 'LEVEL_1') return 30_000;
  if (level === 'LEVEL_2') return 50_000;
  if (level === 'LEVEL_3' || level === 'LEVEL_4') return 100_000;
  return null;
}

export function parseCreatorDate(input: string): string | null {
  const value = input.trim();
  let year: number, month: number, day: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const br = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (iso) [, year, month, day] = iso.map(Number) as [string, number, number, number];
  else if (br) [, day, month, year] = br.map(Number) as [string, number, number, number];
  else return null;
  const date = new Date(Date.UTC(year!, month! - 1, day!));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month! - 1 || date.getUTCDate() !== day) return null;
  return `${year!.toString().padStart(4, '0')}-${month!.toString().padStart(2, '0')}-${day!.toString().padStart(2, '0')}`;
}

export function isValidClockTime(input: string): boolean {
  const match = /^(\d{2}):(\d{2})$/.exec(input.trim());
  return Boolean(match && Number(match[1]) <= 23 && Number(match[2]) <= 59);
}

export function parseDuration(input: string): number | null {
  const match = /^(\d{1,9}):(\d{2})$/.exec(input.trim());
  if (!match || Number(match[2]) > 59) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number.isSafeInteger(minutes) && minutes > 0 && minutes <= 2_147_483_647 ? minutes : null;
}

export function calculateLiveDay(entries: LiveEntry[]): LiveDayCalculation {
  const sorted = [...entries].sort((a, b) => a.startTime.localeCompare(b.startTime));
  const submittedMinutes = sorted.reduce((sum, item) => sum + Math.max(0, Math.floor(item.durationMinutes)), 0);
  let remaining = DAILY_LIVE_LIMIT_MINUTES;
  const allocations = sorted.map(entry => {
    const consideredMinutes = Math.min(remaining, Math.max(0, Math.floor(entry.durationMinutes)));
    remaining -= consideredMinutes;
    return { entry, consideredMinutes };
  });
  const consideredMinutes = DAILY_LIVE_LIMIT_MINUTES - remaining;
  const qualifies = consideredMinutes >= DAILY_LIVE_LIMIT_MINUTES;
  if (!qualifies) return { qualifies: false, submittedMinutes, consideredMinutes: 0, weightedAverageViewers: null, amountCents: 0, allocations };
  const rawAverage = allocations.reduce((sum, row) => sum + row.entry.averageViewers * row.consideredMinutes, 0) / DAILY_LIVE_LIMIT_MINUTES;
  const weightedAverageViewers = Math.round(rawAverage * 100) / 100;
  return { qualifies: true, submittedMinutes, consideredMinutes: DAILY_LIVE_LIMIT_MINUTES, weightedAverageViewers, amountCents: liveRateCents(weightedAverageViewers), allocations };
}

export function liveRateCents(viewers: number): number {
  if (viewers <= 5) return 1700;
  if (viewers <= 10) return 1900;
  if (viewers <= 20) return 2200;
  if (viewers <= 30) return 2500;
  if (viewers <= 40) return 2800;
  if (viewers <= 49) return 3000;
  return 3333;
}

export function influencerPostAmountCents(likes: number, comments: number, shares: number): number {
  const engagement = [likes, comments, shares].reduce((total, value) => total + Math.min(2_147_483_647, Math.max(0, Math.floor(value))), 0);
  return Math.min(INFLUENCER_POST_LIMIT_CENTS, engagement * 25);
}

export function viewsAmountCents(views: number): number {
  return Math.max(0, Math.round(Math.max(0, Math.floor(views)) / 10));
}

export function canRegisterPostOnDate(existingPublishedDates: Iterable<string>, requestedDate: string): boolean {
  const normalized = parseCreatorDate(requestedDate);
  if (!normalized) return false;
  for (const date of existingPublishedDates) if (parseCreatorDate(date) === normalized) return false;
  return true;
}

export function formatBRL(cents: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
}
