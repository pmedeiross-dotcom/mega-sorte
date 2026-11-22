import type { HistoricalExclusionMode, LotteryType } from '../types';
import { RECENT_OFFICIAL_DRAWS } from './megaSenaContestsData';
import { MAIS_MILIONARIA_OFFICIAL_DRAWS } from './maisMilionariaContestsData';
import { RECENT_LOTOFACIL_DRAWS } from './lotofacilContestsData';
import { analyzeGameTernosAndQuadras, getMegaSenaHistoricalIndex } from './historicalTernoQuadraEngine';

export const RECENT_TERNO_WINDOW = 62;

interface DrawMaskEntry {
  contest: number;
  lo: number;
  hi: number;
  numbers: number[];
}

interface BaseExclusionIndex {
  lottery: LotteryType;
  maxNum: number;
  totalDraws: number;
  quadCountsAll: Map<number, number>;
  baseDrawSignatures: Set<string>;
  recentTripleSet: Set<number>;
  tripleCountsAll: Uint8Array;
  drawMasks: DrawMaskEntry[];
  recentDrawMasks: DrawMaskEntry[];
}

export interface QuadraRecurrenceStats {
  totalQuadsInGame: number;
  appearedCount: number;
  appearedOnceCount: number;
  appearedTwiceOrMoreCount: number;
  unseenCount: number;
  maxSingleQuadOccurrences: number;
  totalDrawsAnalyzed: number;
  repeatedQuadsSample: Array<{ numbers: [number, number, number, number]; occurrences: number }>;
}

export interface HistoricalMatchInspection {
  blocked: boolean;
  reason?: string;
  maxHitsAll: number;
  maxHitsRecent: number;
  matchedContest?: number;
  historicalTriplesCount: number;
}

export interface HistoricalFilterPredicate {
  lottery: LotteryType;
  requestedMode: HistoricalExclusionMode;
  isExcluded: (numbers: number[], tier?: 0 | 1 | 2 | 3) => boolean;
  countHistoricalTriples: (numbers: number[]) => number;
  totalHistoricalDraws: number;
}

const INDEX_CACHE = new Map<LotteryType, BaseExclusionIndex>();

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function encodeMask60(nums: number[]): [number, number] {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < nums.length; i++) {
    const b = nums[i] - 1;
    if (b >= 0 && b < 30) lo |= 1 << b;
    else if (b >= 30 && b < 60) hi |= 1 << (b - 30);
  }
  return [lo >>> 0, hi >>> 0];
}

function packTriple(a: number, b: number, c: number): number {
  return (a << 12) | (b << 6) | c;
}

function packQuad(a: number, b: number, c: number, d: number): number {
  return ((a << 18) | (b << 12) | (c << 6) | d) >>> 0;
}

function getBaseIndex(lottery: LotteryType): BaseExclusionIndex {
  const cached = INDEX_CACHE.get(lottery);
  if (cached) return cached;

  const maxNum = lottery === 'lotofacil' ? 25 : lottery === 'maismilionaria' ? 50 : 60;
  const rawDraws: Array<{ contest: number; numbers: number[] }> =
    lottery === 'lotofacil'
      ? RECENT_LOTOFACIL_DRAWS
      : lottery === 'maismilionaria'
      ? MAIS_MILIONARIA_OFFICIAL_DRAWS
      : RECENT_OFFICIAL_DRAWS;

  const stride = maxNum + 1;
  const quadCountsAll = new Map<number, number>();
  const baseDrawSignatures = new Set<string>();
  const recentTripleSet = new Set<number>();
  const tripleCountsAll =
    lottery === 'lotofacil' ? new Uint8Array(0) : new Uint8Array(stride * stride * stride);
  const drawMasks: DrawMaskEntry[] = [];
  const recentDrawMasks: DrawMaskEntry[] = [];

  for (let idx = 0; idx < rawDraws.length; idx++) {
    const d = rawDraws[idx];
    const sorted = [...d.numbers].sort((a, b) => a - b);
    baseDrawSignatures.add(sorted.join(','));
    const [lo, hi] = encodeMask60(sorted);
    const entry: DrawMaskEntry = { contest: d.contest, lo, hi, numbers: sorted };
    drawMasks.push(entry);
    if (idx < RECENT_TERNO_WINDOW) {
      recentDrawMasks.push(entry);
    }

    if (lottery !== 'lotofacil') {
      const len = sorted.length;
      for (let i = 0; i < len; i++) {
        const a = sorted[i];
        const aStride = a * stride;
        for (let j = i + 1; j < len; j++) {
          const b = sorted[j];
          const abIdx = (aStride + b) * stride;
          for (let k = j + 1; k < len; k++) {
            const c = sorted[k];
            const triIdx = abIdx + c;
            if (tripleCountsAll[triIdx] < 255) {
              tripleCountsAll[triIdx]++;
            }
            if (idx < RECENT_TERNO_WINDOW) {
              recentTripleSet.add(packTriple(a, b, c));
            }
            for (let l = k + 1; l < len; l++) {
              const pq = packQuad(a, b, c, sorted[l]);
              quadCountsAll.set(pq, (quadCountsAll.get(pq) || 0) + 1);
            }
          }
        }
      }
    }
  }

  const index: BaseExclusionIndex = {
    lottery,
    maxNum,
    totalDraws: rawDraws.length,
    quadCountsAll,
    baseDrawSignatures,
    recentTripleSet,
    tripleCountsAll,
    drawMasks,
    recentDrawMasks
  };
  INDEX_CACHE.set(lottery, index);
  return index;
}

function normalizeExtraDraws(extraDraws?: number[][]): DrawMaskEntry[] {
  if (!extraDraws || extraDraws.length === 0) return [];
  return extraDraws
    .filter(arr => Array.isArray(arr) && arr.length >= 6)
    .map((arr, idx) => {
      const sorted = [...arr].sort((a, b) => a - b);
      const [lo, hi] = encodeMask60(sorted);
      return { contest: 999999 - idx, lo, hi, numbers: sorted };
    });
}

function hasQuadInMap(sorted: number[], quadCounts: Map<number, number>): boolean {
  const len = sorted.length;
  for (let i = 0; i < len; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < len; j++) {
      const b = sorted[j];
      for (let k = j + 1; k < len; k++) {
        const c = sorted[k];
        for (let l = k + 1; l < len; l++) {
          if (quadCounts.has(packQuad(a, b, c, sorted[l]))) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function hasTripleInSet(sorted: number[], tripleSet: Set<number>): boolean {
  const len = sorted.length;
  for (let i = 0; i < len; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < len; j++) {
      const b = sorted[j];
      for (let k = j + 1; k < len; k++) {
        if (tripleSet.has(packTriple(a, b, sorted[k]))) {
          return true;
        }
      }
    }
  }
  return false;
}

function maxOverlapWithMasks(lo: number, hi: number, masks: DrawMaskEntry[]): { maxHits: number; contest?: number } {
  let maxHits = 0;
  let matchedContest: number | undefined;
  for (let i = 0; i < masks.length; i++) {
    const m = masks[i];
    const hits = popcount32(lo & m.lo) + popcount32(hi & m.hi);
    if (hits > maxHits) {
      maxHits = hits;
      matchedContest = m.contest;
    }
  }
  return { maxHits, contest: matchedContest };
}

function hasMinOverlapWithMasks(lo: number, hi: number, masks: DrawMaskEntry[], minHits: number): boolean {
  for (let i = 0; i < masks.length; i++) {
    const m = masks[i];
    const hits = popcount32(lo & m.lo) + popcount32(hi & m.hi);
    if (hits >= minHits) return true;
  }
  return false;
}

export function getHistoricalArchiveCount(lottery: LotteryType): number {
  return getBaseIndex(lottery).totalDraws;
}

export function countCandidateHistoricalTriples(numbers: number[], lottery: LotteryType = 'megasena'): number {
  if (lottery === 'lotofacil' || numbers.length < 3) return 0;
  const idx = getBaseIndex(lottery);
  const stride = idx.maxNum + 1;
  const sorted = [...numbers].sort((a, b) => a - b);
  let total = 0;
  for (let i = 0; i < sorted.length; i++) {
    const aStride = sorted[i] * stride;
    for (let j = i + 1; j < sorted.length; j++) {
      const ab = (aStride + sorted[j]) * stride;
      for (let k = j + 1; k < sorted.length; k++) {
        total += idx.tripleCountsAll[ab + sorted[k]];
      }
    }
  }
  return total;
}

/**
 * Cria um predicado rápido para filtrar candidatos durante a geração.
 * O parâmetro `tier` permite degradação controlada apenas quando matematicamente
 * necessário (ex: jogos de 8 a 15 dezenas onde 0 Quadras em 3.087 concursos é raro/impossível).
 */
export function createHistoricalPredicate(
  lottery: LotteryType = 'megasena',
  mode: HistoricalExclusionMode = 'no_quadra_no_terno_recent',
  extraDraws?: number[][]
): HistoricalFilterPredicate {
  const index = getBaseIndex(lottery);
  const extraMasks = normalizeExtraDraws(extraDraws);

  if (mode === 'off') {
    return {
      lottery,
      requestedMode: mode,
      isExcluded: () => false,
      countHistoricalTriples: (nums) => countCandidateHistoricalTriples(nums, lottery),
      totalHistoricalDraws: index.totalDraws
    };
  }

  const resolveEffectiveMode = (tier: 0 | 1 | 2 | 3 = 0): HistoricalExclusionMode => {
    if (tier === 0) return mode;
    if (tier === 1) {
      return mode === 'no_quadra_no_terno_recent' ? 'no_quadra_all' : 'no_quina_all';
    }
    if (tier === 2) return 'no_quina_all';
    return 'off';
  };

  const isExcluded = (numbers: number[], tier: 0 | 1 | 2 | 3 = 0): boolean => {
    const effective = resolveEffectiveMode(tier);
    if (effective === 'off') return false;

    const sorted = [...numbers].sort((a, b) => a - b);
    const [lo, hi] = encodeMask60(sorted);

    if (lottery === 'lotofacil') {
      const minThreshold = effective === 'no_quina_all' ? 14 : 13;
      if (hasMinOverlapWithMasks(lo, hi, index.drawMasks, minThreshold)) return true;
      if (extraMasks.length > 0 && hasMinOverlapWithMasks(lo, hi, extraMasks, minThreshold)) return true;
      return false;
    }

    if (effective === 'no_quina_all') {
      if (tier === 3) {
        if (hasMinOverlapWithMasks(lo, hi, index.drawMasks, 6)) return true;
        if (extraMasks.length > 0 && hasMinOverlapWithMasks(lo, hi, extraMasks, 6)) return true;
        return false;
      }
      if (hasMinOverlapWithMasks(lo, hi, index.drawMasks, 5)) return true;
      if (extraMasks.length > 0 && hasMinOverlapWithMasks(lo, hi, extraMasks, 5)) return true;
      return false;
    }

    // Bloqueia Quadra, Quina e Sena (4+ acertos) em toda a base oficial
    if (hasQuadInMap(sorted, index.quadCountsAll)) return true;
    if (extraMasks.length > 0 && hasMinOverlapWithMasks(lo, hi, extraMasks, 4)) return true;

    // Bloqueia também Ternos (3+ acertos) nos últimos 62 concursos + sorteios extras recentes
    if (effective === 'no_quadra_no_terno_recent') {
      if (hasTripleInSet(sorted, index.recentTripleSet)) return true;
      if (extraMasks.length > 0 && hasMinOverlapWithMasks(lo, hi, extraMasks, 3)) return true;
    }

    return false;
  };

  return {
    lottery,
    requestedMode: mode,
    isExcluded,
    countHistoricalTriples: (nums) => countCandidateHistoricalTriples(nums, lottery),
    totalHistoricalDraws: index.totalDraws
  };
}

export function isHistoricallyExcluded(
  numbers: number[],
  lottery: LotteryType = 'megasena',
  mode: HistoricalExclusionMode = 'no_quadra_no_terno_recent',
  extraDraws?: number[][]
): boolean {
  if (mode === 'off') return false;
  return createHistoricalPredicate(lottery, mode, extraDraws).isExcluded(numbers, 0);
}

export function inspectHistoricalMatch(
  numbers: number[],
  lottery: LotteryType = 'megasena',
  mode: HistoricalExclusionMode = 'no_quadra_no_terno_recent',
  extraDraws?: number[][]
): HistoricalMatchInspection {
  const index = getBaseIndex(lottery);
  const sorted = [...numbers].sort((a, b) => a - b);
  const [lo, hi] = encodeMask60(sorted);
  const extraMasks = normalizeExtraDraws(extraDraws);

  const allRes = maxOverlapWithMasks(lo, hi, index.drawMasks);
  const extraRes = extraMasks.length > 0 ? maxOverlapWithMasks(lo, hi, extraMasks) : { maxHits: 0, contest: undefined };
  const recentRes = maxOverlapWithMasks(lo, hi, index.recentDrawMasks);

  const maxHitsAll = Math.max(allRes.maxHits, extraRes.maxHits);
  const maxHitsRecent = Math.max(recentRes.maxHits, extraRes.maxHits);
  const matchedContest = extraRes.maxHits >= allRes.maxHits ? extraRes.contest : allRes.contest;
  const historicalTriplesCount = countCandidateHistoricalTriples(sorted, lottery);

  const blocked = isHistoricallyExcluded(sorted, lottery, mode, extraDraws);
  let reason: string | undefined;
  if (blocked) {
    if (lottery === 'lotofacil') {
      reason = `Já atingiu ${maxHitsAll} acertos no histórico oficial.`;
    } else if (maxHitsAll >= 6) {
      reason = `Já foi Sena (${maxHitsAll} acertos) no concurso #${matchedContest}.`;
    } else if (maxHitsAll === 5) {
      reason = `Já foi Quina no concurso #${matchedContest}.`;
    } else if (maxHitsAll === 4) {
      reason = `Já foi Quadra no concurso #${matchedContest}.`;
    } else if (maxHitsRecent >= 3) {
      reason = `Já fez Terno recente (últimos ${RECENT_TERNO_WINDOW} concursos).`;
    }
  }

  return {
    blocked,
    reason,
    maxHitsAll,
    maxHitsRecent,
    matchedContest,
    historicalTriplesCount
  };
}

/**
 * Analisa a reincidência histórica exata de todas as quadras C(n, 4) de um jogo
 * contra toda a base oficial arquivada (+ eventuais concursos extras inéditos).
 */
export function analyzeQuadraRecurrence(
  numbers: number[],
  lottery: LotteryType = 'megasena',
  extraDraws?: number[][]
): QuadraRecurrenceStats {
  if (lottery === 'megasena') {
    const hIndex = getMegaSenaHistoricalIndex(undefined, extraDraws);
    const report = analyzeGameTernosAndQuadras(numbers, hIndex, { includeGroupDetails: true });
    const repeatedQuadsSample = (report.quadraDetails || [])
      .filter(q => q.occurrences > 0)
      .map(q => ({ numbers: q.numbers, occurrences: q.occurrences }));
    return {
      totalQuadsInGame: report.quadras.total,
      appearedCount: report.quadras.once + report.quadras.reincident,
      appearedOnceCount: report.quadras.once,
      appearedTwiceOrMoreCount: report.quadras.reincident,
      unseenCount: report.quadras.unseen,
      maxSingleQuadOccurrences: report.quadras.maxOccurrences,
      totalDrawsAnalyzed: report.totalDrawsAnalyzed,
      repeatedQuadsSample
    };
  }

  const index = getBaseIndex(lottery);
  const sorted = Array.from(new Set(numbers))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= index.maxNum)
    .sort((a, b) => a - b);

  if (lottery === 'lotofacil' || sorted.length < 4) {
    return {
      totalQuadsInGame: 0,
      appearedCount: 0,
      appearedOnceCount: 0,
      appearedTwiceOrMoreCount: 0,
      unseenCount: 0,
      maxSingleQuadOccurrences: 0,
      totalDrawsAnalyzed: index.totalDraws,
      repeatedQuadsSample: []
    };
  }

  const extraQuadCounts = new Map<number, number>();
  let extraNewDrawsCount = 0;

  if (extraDraws && extraDraws.length > 0) {
    const seenExtra = new Set<string>();
    for (const rawExtra of extraDraws) {
      if (!Array.isArray(rawExtra) || rawExtra.length < 4) continue;
      const extraSorted = Array.from(new Set(rawExtra))
        .filter(n => Number.isInteger(n) && n >= 1 && n <= index.maxNum)
        .sort((a, b) => a - b);
      if (extraSorted.length < 4) continue;
      const sig = extraSorted.join(',');
      if (index.baseDrawSignatures.has(sig) || seenExtra.has(sig)) continue;
      seenExtra.add(sig);
      extraNewDrawsCount++;
      for (let i = 0; i < extraSorted.length; i++) {
        for (let j = i + 1; j < extraSorted.length; j++) {
          for (let k = j + 1; k < extraSorted.length; k++) {
            for (let l = k + 1; l < extraSorted.length; l++) {
              const pq = packQuad(extraSorted[i], extraSorted[j], extraSorted[k], extraSorted[l]);
              extraQuadCounts.set(pq, (extraQuadCounts.get(pq) || 0) + 1);
            }
          }
        }
      }
    }
  }

  let totalQuadsInGame = 0;
  let appearedCount = 0;
  let appearedOnceCount = 0;
  let appearedTwiceOrMoreCount = 0;
  let unseenCount = 0;
  let maxSingleQuadOccurrences = 0;
  const repeatedQuads: Array<{ numbers: [number, number, number, number]; occurrences: number }> = [];

  const len = sorted.length;
  for (let i = 0; i < len; i++) {
    const a = sorted[i];
    for (let j = i + 1; j < len; j++) {
      const b = sorted[j];
      for (let k = j + 1; k < len; k++) {
        const c = sorted[k];
        for (let l = k + 1; l < len; l++) {
          const d = sorted[l];
          totalQuadsInGame++;
          const pq = packQuad(a, b, c, d);
          const occ =
            (index.quadCountsAll.get(pq) || 0) +
            (extraQuadCounts.size > 0 ? extraQuadCounts.get(pq) || 0 : 0);

          if (occ === 0) {
            unseenCount++;
          } else {
            appearedCount++;
            if (occ === 1) {
              appearedOnceCount++;
            } else {
              appearedTwiceOrMoreCount++;
            }
            if (occ > maxSingleQuadOccurrences) {
              maxSingleQuadOccurrences = occ;
            }
            repeatedQuads.push({ numbers: [a, b, c, d], occurrences: occ });
          }
        }
      }
    }
  }

  repeatedQuads.sort((x, y) => y.occurrences - x.occurrences);

  return {
    totalQuadsInGame,
    appearedCount,
    appearedOnceCount,
    appearedTwiceOrMoreCount,
    unseenCount,
    maxSingleQuadOccurrences,
    totalDrawsAnalyzed: index.totalDraws + extraNewDrawsCount,
    repeatedQuadsSample: repeatedQuads
  };
}
