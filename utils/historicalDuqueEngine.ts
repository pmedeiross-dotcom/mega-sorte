/**
 * Motor de Análise Histórica de Duques (C(60, 2) = 1.770 pares possíveis)
 *
 * Reutiliza integralmente a base oficial auditada e ordenada cronologicamente do
 * `historicalTernoQuadraEngine` (`drawsAsc`), evitando duplicação ou reprocessamento.
 *
 * Calcula para todos os 1.770 duques:
 * - Ocorrências históricas totais (equivalente a concursos distintos, pois não há repetição intra-sorteio)
 * - Data e número do concurso da 1ª e da última ocorrência
 * - Intervalo (em concursos) desde a última ocorrência
 * - Frequência separada nas janelas de 10, 20, 30, 62 e 100 últimos concursos
 * - Classificação em frequentes, intermediários, pouco frequentes, nunca sorteados e reincidência recente
 *
 * Nota matemática: frequência histórica é descritiva e não altera a probabilidade futura dos sorteios.
 */

import type { OfficialDrawResult, RecentHistoryWindowSize } from '../types';
import {
  getMegaSenaHistoricalIndex,
  HistoricalTernoQuadraIndex
} from './historicalTernoQuadraEngine';

export const TOTAL_POSSIBLE_DUQUES = 1770; // C(60, 2)
export const DUQUE_WINDOWS: readonly RecentHistoryWindowSize[] = [10, 20, 30, 62, 100];

export type DuqueFrequencyTier = 'never' | 'low' | 'intermediate' | 'frequent';

export interface DuqueHistoricalRecord {
  numbers: [number, number];
  occurrences: number;
  distinctContests: number;
  firstOccurrenceDate: string | null;
  lastOccurrenceDate: string | null;
  firstOccurrenceContest: number | null;
  lastOccurrenceContest: number | null;
  intervalSinceLastOccurrence: number | null;
  freqLast10: number;
  freqLast20: number;
  freqLast30: number;
  freqLast62: number;
  freqLast100: number;
  classification: DuqueFrequencyTier;
  highRecentReincidence: boolean;
}

export interface DuqueUniverseSummary {
  totalPossible: number; // 1770
  totalDrawsAnalyzed: number;
  latestContest: number | null;
  latestDate: string | null;
  neverDrawn: number;
  lowFrequency: number;
  intermediateFrequency: number;
  frequent: number;
  highRecentReincidenceCount: number;
  lowMaxThreshold: number;
  frequentMinThreshold: number;
  maxOccurrences: number;
  avgOccurrences: number;
  topFrequent: DuqueHistoricalRecord[];
  intermediateSamples: DuqueHistoricalRecord[];
  lowSamples: DuqueHistoricalRecord[];
  neverSamples: DuqueHistoricalRecord[];
  topRecentReincident: DuqueHistoricalRecord[];
}

export interface GameDuquesMetrics {
  total: number; // C(n, 2)
  never: number;
  low: number;
  intermediate: number;
  frequent: number;
  highRecentReincidence: number;
  avgHistoricalFrequency: number;
  avgRecentWindowFrequency: number;
  maxOccurrences: number;
}

export interface HistoricalDuqueIndex {
  totalDraws: number;
  latestContest: number | null;
  latestDate: string | null;
  totalCounts: Uint16Array;
  firstPos: Int32Array;
  lastPos: Int32Array;
  recent10: Uint16Array;
  recent20: Uint16Array;
  recent30: Uint16Array;
  recent62: Uint16Array;
  recent100: Uint16Array;
  lowMaxThreshold: number;
  frequentMinThreshold: number;
  tierByRank: Uint8Array; // 0=never, 1=low, 2=intermediate, 3=frequent
  highRecentFlag: Uint8Array; // 0 ou 1
  sourceTqIndex: HistoricalTernoQuadraIndex;
}

// ============================================================================
// SISTEMA COMBINÁDICO BIJECTIVO PARA PARES: 1 <= a1 < b1 <= 60 => [0 .. 1769]
// ============================================================================

const PAIR_C2 = new Int32Array(60);
for (let i = 0; i < 60; i++) {
  PAIR_C2[i] = (i * (i - 1)) >> 1;
}

export function pairCombinadicRank(a1: number, b1: number): number {
  return (a1 - 1) + PAIR_C2[b1 - 1];
}

export function unrankPair(rank: number): [number, number] {
  let lo = 1;
  let hi = 59;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (PAIR_C2[mid] <= rank) lo = mid;
    else hi = mid - 1;
  }
  const b0 = lo;
  const a0 = rank - PAIR_C2[b0];
  return [a0 + 1, b0 + 1];
}

// Cache associado ao índice base (validado por totalDraws e latestContest para suportar appends incrementais)
const DUQUE_INDEX_CACHE = new WeakMap<
  HistoricalTernoQuadraIndex,
  { totalDraws: number; latestContest: number | null; duqueIndex: HistoricalDuqueIndex }
>();

/**
 * Constrói ou recupera do cache o índice completo de C(60,2)=1.770 duques
 * diretamente a partir de `HistoricalTernoQuadraIndex.drawsAsc`.
 */
export function buildHistoricalDuqueIndex(tqIndex: HistoricalTernoQuadraIndex): HistoricalDuqueIndex {
  const cached = DUQUE_INDEX_CACHE.get(tqIndex);
  if (
    cached &&
    cached.totalDraws === tqIndex.totalDraws &&
    cached.latestContest === tqIndex.latestContest
  ) {
    return cached.duqueIndex;
  }

  const totalDraws = tqIndex.drawsAsc.length;
  const totalCounts = new Uint16Array(TOTAL_POSSIBLE_DUQUES);
  const firstPos = new Int32Array(TOTAL_POSSIBLE_DUQUES);
  const lastPos = new Int32Array(TOTAL_POSSIBLE_DUQUES);
  firstPos.fill(-1);
  lastPos.fill(-1);

  const recent10 = new Uint16Array(TOTAL_POSSIBLE_DUQUES);
  const recent20 = new Uint16Array(TOTAL_POSSIBLE_DUQUES);
  const recent30 = new Uint16Array(TOTAL_POSSIBLE_DUQUES);
  const recent62 = new Uint16Array(TOTAL_POSSIBLE_DUQUES);
  const recent100 = new Uint16Array(TOTAL_POSSIBLE_DUQUES);

  const start10 = Math.max(0, totalDraws - 10);
  const start20 = Math.max(0, totalDraws - 20);
  const start30 = Math.max(0, totalDraws - 30);
  const start62 = Math.max(0, totalDraws - 62);
  const start100 = Math.max(0, totalDraws - 100);

  for (let pos = 0; pos < totalDraws; pos++) {
    const s = tqIndex.drawsAsc[pos].numbers;
    const in10 = pos >= start10;
    const in20 = pos >= start20;
    const in30 = pos >= start30;
    const in62 = pos >= start62;
    const in100 = pos >= start100;

    for (let i = 0; i < 6; i++) {
      const a0 = s[i] - 1;
      for (let j = i + 1; j < 6; j++) {
        const rank = a0 + PAIR_C2[s[j] - 1];
        if (totalCounts[rank] < 65535) totalCounts[rank]++;
        if (firstPos[rank] === -1) firstPos[rank] = pos;
        lastPos[rank] = pos;
        if (in100) {
          recent100[rank]++;
          if (in62) {
            recent62[rank]++;
            if (in30) {
              recent30[rank]++;
              if (in20) {
                recent20[rank]++;
                if (in10) recent10[rank]++;
              }
            }
          }
        }
      }
    }
  }

  // Calibra limiares empíricos sobre duques já sorteados (P30 e P70)
  const nonZeroCounts: number[] = [];
  for (let r = 0; r < TOTAL_POSSIBLE_DUQUES; r++) {
    if (totalCounts[r] > 0) nonZeroCounts.push(totalCounts[r]);
  }
  nonZeroCounts.sort((a, b) => a - b);

  let lowMaxThreshold = 1;
  let frequentMinThreshold = 2;
  if (nonZeroCounts.length > 0) {
    lowMaxThreshold = nonZeroCounts[Math.floor((nonZeroCounts.length - 1) * 0.30)];
    frequentMinThreshold = Math.max(
      lowMaxThreshold + 1,
      nonZeroCounts[Math.floor((nonZeroCounts.length - 1) * 0.70)]
    );
  }

  const tierByRank = new Uint8Array(TOTAL_POSSIBLE_DUQUES);
  const highRecentFlag = new Uint8Array(TOTAL_POSSIBLE_DUQUES);
  const recent30Threshold = totalDraws >= 30 ? 2 : 1;
  const recent62Threshold = totalDraws >= 62 ? 3 : 2;

  for (let r = 0; r < TOTAL_POSSIBLE_DUQUES; r++) {
    const c = totalCounts[r];
    if (c === 0) {
      tierByRank[r] = 0;
    } else if (c <= lowMaxThreshold) {
      tierByRank[r] = 1;
    } else if (c >= frequentMinThreshold) {
      tierByRank[r] = 3;
    } else {
      tierByRank[r] = 2;
    }

    if (recent10[r] >= 2 || recent30[r] >= recent30Threshold || recent62[r] >= recent62Threshold) {
      highRecentFlag[r] = 1;
    }
  }

  const duqueIndex: HistoricalDuqueIndex = {
    totalDraws,
    latestContest: tqIndex.latestContest,
    latestDate: tqIndex.latestDate,
    totalCounts,
    firstPos,
    lastPos,
    recent10,
    recent20,
    recent30,
    recent62,
    recent100,
    lowMaxThreshold,
    frequentMinThreshold,
    tierByRank,
    highRecentFlag,
    sourceTqIndex: tqIndex
  };

  DUQUE_INDEX_CACHE.set(tqIndex, {
    totalDraws: tqIndex.totalDraws,
    latestContest: tqIndex.latestContest,
    duqueIndex
  });

  return duqueIndex;
}

export function getMegaSenaDuqueIndex(
  latestDraw?: OfficialDrawResult | null,
  extraDraws?: number[][]
): HistoricalDuqueIndex {
  const tqIndex = getMegaSenaHistoricalIndex(latestDraw, extraDraws);
  return buildHistoricalDuqueIndex(tqIndex);
}

export function tierCodeToLabel(code: number): DuqueFrequencyTier {
  if (code === 0) return 'never';
  if (code === 1) return 'low';
  if (code === 3) return 'frequent';
  return 'intermediate';
}

export function getRecentDuqueArray(
  duqueIndex: HistoricalDuqueIndex,
  windowSize: RecentHistoryWindowSize
): Uint16Array {
  if (windowSize === 10) return duqueIndex.recent10;
  if (windowSize === 20) return duqueIndex.recent20;
  if (windowSize === 30) return duqueIndex.recent30;
  if (windowSize === 100) return duqueIndex.recent100;
  return duqueIndex.recent62;
}

export function buildDuqueRecordFromRank(
  duqueIndex: HistoricalDuqueIndex,
  numbers: [number, number],
  rank: number
): DuqueHistoricalRecord {
  const occurrences = duqueIndex.totalCounts[rank];
  const fPos = duqueIndex.firstPos[rank];
  const lPos = duqueIndex.lastPos[rank];
  const draws = duqueIndex.sourceTqIndex.drawsAsc;
  const firstDraw = fPos >= 0 ? draws[fPos] : null;
  const lastDraw = lPos >= 0 ? draws[lPos] : null;

  return {
    numbers,
    occurrences,
    distinctContests: occurrences,
    firstOccurrenceDate: firstDraw ? firstDraw.date : null,
    lastOccurrenceDate: lastDraw ? lastDraw.date : null,
    firstOccurrenceContest: firstDraw ? firstDraw.contest : null,
    lastOccurrenceContest: lastDraw ? lastDraw.contest : null,
    intervalSinceLastOccurrence: lPos >= 0 ? duqueIndex.totalDraws - 1 - lPos : null,
    freqLast10: duqueIndex.recent10[rank],
    freqLast20: duqueIndex.recent20[rank],
    freqLast30: duqueIndex.recent30[rank],
    freqLast62: duqueIndex.recent62[rank],
    freqLast100: duqueIndex.recent100[rank],
    classification: tierCodeToLabel(duqueIndex.tierByRank[rank]),
    highRecentReincidence: duqueIndex.highRecentFlag[rank] === 1
  };
}

export function lookupDuqueRecord(
  duqueIndex: HistoricalDuqueIndex,
  pair: [number, number]
): DuqueHistoricalRecord {
  const a = Math.min(pair[0], pair[1]);
  const b = Math.max(pair[0], pair[1]);
  const rank = pairCombinadicRank(a, b);
  return buildDuqueRecordFromRank(duqueIndex, [a, b], rank);
}

/**
 * Sumário global do universo de 1.770 duques da Mega-Sena.
 */
export function getDuqueUniverseSummary(
  duqueIndex: HistoricalDuqueIndex,
  sampleLimit: number = 12
): DuqueUniverseSummary {
  let neverDrawn = 0;
  let lowFrequency = 0;
  let intermediateFrequency = 0;
  let frequent = 0;
  let highRecentReincidenceCount = 0;
  let maxOccurrences = 0;
  let totalOccSum = 0;

  const frequentRanks: number[] = [];
  const intermediateRanks: number[] = [];
  const lowRanks: number[] = [];
  const neverRanks: number[] = [];
  const recentRanks: number[] = [];

  for (let r = 0; r < TOTAL_POSSIBLE_DUQUES; r++) {
    const occ = duqueIndex.totalCounts[r];
    totalOccSum += occ;
    if (occ > maxOccurrences) maxOccurrences = occ;

    const tier = duqueIndex.tierByRank[r];
    if (tier === 0) {
      neverDrawn++;
      if (neverRanks.length < sampleLimit) neverRanks.push(r);
    } else if (tier === 1) {
      lowFrequency++;
      lowRanks.push(r);
    } else if (tier === 2) {
      intermediateFrequency++;
      intermediateRanks.push(r);
    } else {
      frequent++;
      frequentRanks.push(r);
    }

    if (duqueIndex.highRecentFlag[r] === 1) {
      highRecentReincidenceCount++;
      recentRanks.push(r);
    }
  }

  frequentRanks.sort(
    (a, b) =>
      duqueIndex.totalCounts[b] - duqueIndex.totalCounts[a] ||
      duqueIndex.lastPos[b] - duqueIndex.lastPos[a]
  );
  intermediateRanks.sort(
    (a, b) =>
      duqueIndex.totalCounts[b] - duqueIndex.totalCounts[a] ||
      duqueIndex.lastPos[b] - duqueIndex.lastPos[a]
  );
  lowRanks.sort(
    (a, b) =>
      duqueIndex.totalCounts[a] - duqueIndex.totalCounts[b] ||
      duqueIndex.lastPos[a] - duqueIndex.lastPos[b]
  );
  recentRanks.sort(
    (a, b) =>
      duqueIndex.recent62[b] - duqueIndex.recent62[a] ||
      duqueIndex.recent30[b] - duqueIndex.recent30[a] ||
      duqueIndex.totalCounts[b] - duqueIndex.totalCounts[a]
  );

  const toRecords = (ranks: number[]) =>
    ranks.slice(0, sampleLimit).map(r => buildDuqueRecordFromRank(duqueIndex, unrankPair(r), r));

  return {
    totalPossible: TOTAL_POSSIBLE_DUQUES,
    totalDrawsAnalyzed: duqueIndex.totalDraws,
    latestContest: duqueIndex.latestContest,
    latestDate: duqueIndex.latestDate,
    neverDrawn,
    lowFrequency,
    intermediateFrequency,
    frequent,
    highRecentReincidenceCount,
    lowMaxThreshold: duqueIndex.lowMaxThreshold,
    frequentMinThreshold: duqueIndex.frequentMinThreshold,
    maxOccurrences,
    avgOccurrences: totalOccSum / TOTAL_POSSIBLE_DUQUES,
    topFrequent: toRecords(frequentRanks),
    intermediateSamples: toRecords(intermediateRanks),
    lowSamples: toRecords(lowRanks),
    neverSamples: toRecords(neverRanks),
    topRecentReincident: toRecords(recentRanks)
  };
}

/**
 * Avalia os C(n,2) duques de uma combinação ordenada contra o índice histórico oficial.
 */
export function analyzeGameDuques(
  numbers: number[],
  duqueIndex: HistoricalDuqueIndex,
  options?: {
    recentWindowSize?: RecentHistoryWindowSize;
    includeDetails?: boolean;
  }
): { metrics: GameDuquesMetrics; details?: DuqueHistoricalRecord[] } {
  const sorted = Array.from(new Set(numbers))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 60)
    .sort((a, b) => a - b);

  const recentArr = getRecentDuqueArray(duqueIndex, options?.recentWindowSize ?? 62);
  const includeDetails = Boolean(options?.includeDetails);
  const details: DuqueHistoricalRecord[] | undefined = includeDetails ? [] : undefined;

  let total = 0;
  let never = 0;
  let low = 0;
  let intermediate = 0;
  let frequent = 0;
  let highRecentReincidence = 0;
  let sumOcc = 0;
  let sumRecent = 0;
  let maxOccurrences = 0;

  for (let i = 0; i < sorted.length; i++) {
    const a = sorted[i];
    const a0 = a - 1;
    for (let j = i + 1; j < sorted.length; j++) {
      const b = sorted[j];
      const rank = a0 + PAIR_C2[b - 1];
      total++;
      const occ = duqueIndex.totalCounts[rank];
      sumOcc += occ;
      sumRecent += recentArr[rank];
      if (occ > maxOccurrences) maxOccurrences = occ;

      const tier = duqueIndex.tierByRank[rank];
      if (tier === 0) never++;
      else if (tier === 1) low++;
      else if (tier === 2) intermediate++;
      else frequent++;

      if (duqueIndex.highRecentFlag[rank] === 1) highRecentReincidence++;

      if (details) {
        details.push(buildDuqueRecordFromRank(duqueIndex, [a, b], rank));
      }
    }
  }

  if (details) {
    details.sort((x, y) => y.occurrences - x.occurrences || y.freqLast62 - x.freqLast62);
  }

  return {
    metrics: {
      total,
      never,
      low,
      intermediate,
      frequent,
      highRecentReincidence,
      avgHistoricalFrequency: total > 0 ? sumOcc / total : 0,
      avgRecentWindowFrequency: total > 0 ? sumRecent / total : 0,
      maxOccurrences
    },
    details
  };
}
