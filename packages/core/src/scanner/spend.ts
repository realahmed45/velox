import { SCAN_CONFIG } from '../config/index';
import { getSettings, Spend } from '../models/index';

export const utcDateKey = (d = new Date()) => d.toISOString().slice(0, 10);

export async function addSpend(kind: 'scan' | 'writer', usd: number, calls = 0): Promise<void> {
  if (!(usd > 0) && !calls) return;
  await Spend.updateOne(
    { date: utcDateKey() },
    { $inc: { [kind === 'scan' ? 'scanUsd' : 'writerUsd']: usd, calls } },
    { upsert: true },
  );
}

export async function getSpendToday(): Promise<{ scanUsd: number; writerUsd: number; calls: number; capUsd: number; capReached: boolean }> {
  const [doc, settings] = await Promise.all([Spend.findOne({ date: utcDateKey() }).lean(), getSettings()]);
  const capUsd = settings.maxDailyScanSpendUsd ?? SCAN_CONFIG.maxDailySpendUsd;
  const scanUsd = doc?.scanUsd ?? 0;
  return { scanUsd, writerUsd: doc?.writerUsd ?? 0, calls: doc?.calls ?? 0, capUsd, capReached: scanUsd >= capUsd };
}
