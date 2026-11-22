import type { LotteryType } from '../types';

export interface StoredExtraDraw {
  contest: number;
  date: string;
  numbers: number[];
  trevos?: number[];
}

const SYNCED_EXTRA_DRAWS_KEY = 'mega_sorte_synced_draws_v1';

type SyncedDrawsStore = Partial<Record<LotteryType, StoredExtraDraw[]>>;

function readStore(): SyncedDrawsStore {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(SYNCED_EXTRA_DRAWS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as SyncedDrawsStore) : {};
  } catch {
    return {};
  }
}

export function getSyncedExtraDraws(lottery: LotteryType): StoredExtraDraw[] {
  const store = readStore();
  const list = store[lottery];
  if (!Array.isArray(list)) return [];
  return list
    .filter(
      item =>
        item &&
        Number.isInteger(item.contest) &&
        item.contest > 0 &&
        Array.isArray(item.numbers) &&
        item.numbers.length >= 6
    )
    .sort((a, b) => b.contest - a.contest);
}

export function saveSyncedExtraDraws(lottery: LotteryType, draws: StoredExtraDraw[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const store = readStore();
    const existing = Array.isArray(store[lottery]) ? store[lottery]! : [];
    const byContest = new Map<number, StoredExtraDraw>();

    for (const d of existing) {
      if (d && Number.isInteger(d.contest) && d.contest > 0 && Array.isArray(d.numbers)) {
        byContest.set(d.contest, {
          contest: d.contest,
          date: d.date,
          numbers: [...d.numbers].sort((a, b) => a - b),
          trevos: Array.isArray(d.trevos) && d.trevos.length === 2 ? [...d.trevos].sort((a, b) => a - b) : undefined
        });
      }
    }

    for (const d of draws) {
      if (d && Number.isInteger(d.contest) && d.contest > 0 && Array.isArray(d.numbers) && d.numbers.length >= 6) {
        byContest.set(d.contest, {
          contest: d.contest,
          date: d.date,
          numbers: [...d.numbers].sort((a, b) => a - b),
          trevos: Array.isArray(d.trevos) && d.trevos.length === 2 ? [...d.trevos].sort((a, b) => a - b) : undefined
        });
      }
    }

    store[lottery] = Array.from(byContest.values())
      .sort((a, b) => b.contest - a.contest)
      .slice(0, 120);

    window.localStorage.setItem(SYNCED_EXTRA_DRAWS_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota / private mode
  }
}
