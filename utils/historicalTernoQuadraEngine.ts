/**
 * Motor Integrado de Análise Histórica de Ternos (C(60,3) = 34.220) e Quadras (C(60,4) = 487.635)
 *
 * Fornece:
 * - Índices combinatórios densos via sistema combinádico (bijectivo O(1)) sobre toda a base oficial
 * - Metadados completos por trinca/quadra: ocorrências, concursos distintos, repetições além da 1ª,
 *   data/concurso da primeira e última ocorrência, intervalo desde a última ocorrência e classificação
 * - Separação explícita entre Histórico Completo e Janelas Recentes (10, 20, 30, 62, 100 concursos)
 * - Atualização incremental para backtesting cronológico walk-forward sem vazamento futuro
 * - Análise conjunta para qualquer tamanho de aposta (6 a 15 dezenas)
 * - Função de pontuação histórica secundária e configurável (sem eliminação automática de jogos)
 *
 * Nota matemática: frequência histórica não altera a probabilidade matemática de sorteios futuros;
 * os indicadores servem exclusivamente para análise descritiva e diversificação combinatória.
 */

import type { HistoricalScoringConfig, OfficialDrawResult, RecentHistoryWindowSize } from '../types';
import { RECENT_OFFICIAL_DRAWS } from './megaSenaContestsData';
import { getSyncedExtraDraws } from './syncedDrawsStorage';

export const TOTAL_POSSIBLE_TERNOS = 34220; // C(60, 3)
export const TOTAL_POSSIBLE_QUADRAS = 487635; // C(60, 4)
export const HIGH_FREQ_TERNO_THRESHOLD = 4; // >= 4 ocorrências históricas (~top 11,2% em 3.087 conc.)
export const HIGH_FREQ_QUADRA_THRESHOLD = 3; // >= 3 ocorrências históricas (top ~0,014% em 3.087 conc.)
export const HISTORICAL_SCORE_MAX_AMPLITUDE = 14; // Escala secundária à cobertura de pares/trincas

export const DEFAULT_HISTORICAL_SCORING_CONFIG: HistoricalScoringConfig = {
  enableTernoAnalysis: true,
  enableQuadraAnalysis: true,
  enableRecentAnalysis: true,
  recentWindowSize: 62,
  ternoWeightPct: 55,
  quadraWeightPct: 45,
  penalizeReincidence: true
};

export type OccurrenceBucket = 'never' | 'once' | 'twice' | 'three' | 'four' | 'five_plus';

export interface OfficialContestInput {
  contest: number;
  date: string;
  numbers: number[];
}

export interface DataIntegrityReport {
  totalRawRows: number;
  validContestsCount: number;
  duplicateContestsCount: number;
  invalidDrawCount: number;
  unsortedDrawCount: number;
  gapsCount: number;
  gaps: Array<{ fromContest: number; toContest: number }>;
  firstContest: number | null;
  firstDate: string | null;
  latestContest: number | null;
  latestDate: string | null;
  isIntegrityValid: boolean;
}

export interface TernoHistoricalRecord {
  numbers: [number, number, number];
  occurrences: number;
  distinctContests: number;
  repetitionsBeyondFirst: number;
  firstOccurrenceDate: string | null;
  lastOccurrenceDate: string | null;
  firstOccurrenceContest: number | null;
  lastOccurrenceContest: number | null;
  intervalSinceLastOccurrence: number | null;
  classification: OccurrenceBucket;
  recentOccurrences: number;
}

export interface QuadraHistoricalRecord {
  numbers: [number, number, number, number];
  occurrences: number;
  distinctContests: number;
  repetitionsBeyondFirst: number;
  firstOccurrenceDate: string | null;
  lastOccurrenceDate: string | null;
  firstOccurrenceContest: number | null;
  lastOccurrenceContest: number | null;
  intervalSinceLastOccurrence: number | null;
  classification: OccurrenceBucket;
  recentOccurrences: number;
}

export interface UniverseBuckets {
  never: number;
  once: number;
  twice: number;
  three: number;
  four: number;
  fivePlus: number;
}

export interface UniverseGroupSummary {
  totalPossible: number;
  drawnAtLeastOnce: number;
  neverDrawn: number;
  onceDrawn: number;
  reincident: number; // >= 2 ocorrências
  buckets: UniverseBuckets;
  maxOccurrences: number;
  avgOccurrences: number;
  recentActiveDistinctCount?: number;
}

export interface HistoricalUniverseSummary {
  totalDrawsAnalyzed: number;
  firstContest: number | null;
  firstDate: string | null;
  latestContest: number | null;
  latestDate: string | null;
  recentWindowSize: RecentHistoryWindowSize;
  recentWindowActualDraws: number;
  dataIntegrity: DataIntegrityReport;
  ternos: UniverseGroupSummary;
  quadras: UniverseGroupSummary;
  topTernos: TernoHistoricalRecord[];
  topQuadras: QuadraHistoricalRecord[];
}

export interface GameGroupMetrics {
  total: number;
  unseen: number;
  once: number;
  reincident: number;
  highFrequency: number;
  highFreqThreshold: number;
  avgHistoricalFrequency: number;
  maxOccurrences: number;
  buckets: UniverseBuckets;
  recentHitsCount: number;
  recentReincidentCount: number;
}

export interface IntegratedHistoricalScoreBreakdown {
  enabled: boolean;
  ternoScore: number;
  quadraScore: number;
  diversityScore: number;
  unseenBonus: number;
  reincidencePenalty: number;
  recentAdjustment: number;
  historicalTotalScore: number;
  normalizedTernoWeight: number;
  normalizedQuadraWeight: number;
}

export interface GameTernoQuadraReport {
  numbers: number[];
  betSize: number;
  totalDrawsAnalyzed: number;
  latestContest: number | null;
  latestDate: string | null;
  recentWindowSize: RecentHistoryWindowSize;
  ternos: GameGroupMetrics;
  quadras: GameGroupMetrics;
  scoreBreakdown: IntegratedHistoricalScoreBreakdown;
  tripleDetails?: TernoHistoricalRecord[];
  quadraDetails?: QuadraHistoricalRecord[];
}

export interface PortfolioHistoricalAggregateSummary {
  gamesCount: number;
  avgUnseenTernos: number;
  avgOnceTernos: number;
  avgReincidentTernos: number;
  pctUnseenTernos: number;
  avgTernoHistoricalFreq: number;
  avgUnseenQuadras: number;
  avgOnceQuadras: number;
  avgReincidentQuadras: number;
  pctUnseenQuadras: number;
  avgQuadraHistoricalFreq: number;
  gamesWith100PctUnseenQuadras: number;
  avgHistoricalScore: number;
  uniqueHistoricalTernosCoveredInPortfolio: number;
  uniqueHistoricalQuadrasCoveredInPortfolio: number;
}

export interface RecentWindowCacheEntry {
  windowSize: RecentHistoryWindowSize;
  drawsCountAtBuild: number;
  windowDrawsActual: number;
  tripleRecent: Uint16Array;
  quadRecent: Uint16Array;
}

export interface HistoricalTernoQuadraIndex {
  drawsAsc: OfficialContestInput[];
  contestSet: Set<number>;
  totalDraws: number;
  latestContest: number | null;
  latestDate: string | null;
  firstContest: number | null;
  firstDate: string | null;
  dataIntegrity: DataIntegrityReport;
  tripleTotalCounts: Uint16Array;
  tripleFirstPos: Int32Array;
  tripleLastPos: Int32Array;
  quadTotalCounts: Uint16Array;
  quadFirstPos: Int32Array;
  quadLastPos: Int32Array;
  recentCache: Map<RecentHistoryWindowSize, RecentWindowCacheEntry>;
}

// ============================================================================
// TABELAS COMBINÁDICAS PRÉ-COMPUTADAS (BIJEÇÃO O(1) SEM ALOCAÇÕES)
// Para 0 <= a0 < b0 < c0 < 60:
//   tripleRank = C1[a0] + C2[b0] + C3[c0] in [0 .. 34219]
// Para 0 <= a0 < b0 < c0 < d0 < 60:
//   quadRank   = C1[a0] + C2[b0] + C3[c0] + C4[d0] in [0 .. 487634]
// ============================================================================

function nChooseK(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  if (k === 0 || k === n) return 1;
  let res = 1;
  const eff = Math.min(k, n - k);
  for (let i = 1; i <= eff; i++) {
    res = (res * (n - i + 1)) / i;
  }
  return Math.round(res);
}

export const C1 = new Int32Array(60);
export const C2 = new Int32Array(60);
export const C3 = new Int32Array(60);
export const C4 = new Int32Array(60);

for (let i = 0; i < 60; i++) {
  C1[i] = nChooseK(i, 1);
  C2[i] = nChooseK(i, 2);
  C3[i] = nChooseK(i, 3);
  C4[i] = nChooseK(i, 4);
}

export function tripleCombinadicRank(a1: number, b1: number, c1: number): number {
  return C1[a1 - 1] + C2[b1 - 1] + C3[c1 - 1];
}

export function quadCombinadicRank(a1: number, b1: number, c1: number, d1: number): number {
  return C1[a1 - 1] + C2[b1 - 1] + C3[c1 - 1] + C4[d1 - 1];
}

export function classifyOccurrenceCount(count: number): OccurrenceBucket {
  if (count <= 0) return 'never';
  if (count === 1) return 'once';
  if (count === 2) return 'twice';
  if (count === 3) return 'three';
  if (count === 4) return 'four';
  return 'five_plus';
}

function emptyBuckets(): UniverseBuckets {
  return { never: 0, once: 0, twice: 0, three: 0, four: 0, fivePlus: 0 };
}

function incrementBucket(buckets: UniverseBuckets, count: number): void {
  if (count <= 0) buckets.never++;
  else if (count === 1) buckets.once++;
  else if (count === 2) buckets.twice++;
  else if (count === 3) buckets.three++;
  else if (count === 4) buckets.four++;
  else buckets.fivePlus++;
}

/**
 * Normaliza, ordena cronologicamente e audita integridade da lista de resultados oficiais.
 */
export function normalizeAndAuditOfficialDraws(rawDraws: OfficialContestInput[]): {
  drawsAsc: OfficialContestInput[];
  integrity: DataIntegrityReport;
} {
  const seenContests = new Map<number, OfficialContestInput>();
  let duplicateContestsCount = 0;
  let invalidDrawCount = 0;
  let unsortedDrawCount = 0;

  for (let i = 0; i < rawDraws.length; i++) {
    const raw = rawDraws[i];
    if (!raw || !Number.isInteger(raw.contest) || raw.contest <= 0 || !Array.isArray(raw.numbers)) {
      invalidDrawCount++;
      continue;
    }

    const validNums = raw.numbers.filter(n => Number.isInteger(n) && n >= 1 && n <= 60);
    const uniqueSorted = Array.from(new Set(validNums)).sort((a, b) => a - b);
    if (raw.numbers.length !== 6 || uniqueSorted.length !== 6) {
      invalidDrawCount++;
      continue;
    }

    for (let p = 1; p < raw.numbers.length; p++) {
      if (raw.numbers[p] < raw.numbers[p - 1]) {
        unsortedDrawCount++;
        break;
      }
    }

    if (seenContests.has(raw.contest)) {
      duplicateContestsCount++;
      continue;
    }

    seenContests.set(raw.contest, {
      contest: raw.contest,
      date: raw.date || '',
      numbers: uniqueSorted
    });
  }

  const drawsAsc = Array.from(seenContests.values()).sort((a, b) => a.contest - b.contest);
  const gaps: Array<{ fromContest: number; toContest: number }> = [];
  for (let i = 1; i < drawsAsc.length; i++) {
    if (drawsAsc[i].contest - drawsAsc[i - 1].contest > 1) {
      gaps.push({
        fromContest: drawsAsc[i - 1].contest + 1,
        toContest: drawsAsc[i].contest - 1
      });
    }
  }

  const first = drawsAsc[0];
  const latest = drawsAsc[drawsAsc.length - 1];

  return {
    drawsAsc,
    integrity: {
      totalRawRows: rawDraws.length,
      validContestsCount: drawsAsc.length,
      duplicateContestsCount,
      invalidDrawCount,
      unsortedDrawCount,
      gapsCount: gaps.length,
      gaps,
      firstContest: first ? first.contest : null,
      firstDate: first ? first.date : null,
      latestContest: latest ? latest.contest : null,
      latestDate: latest ? latest.date : null,
      isIntegrityValid:
        duplicateContestsCount === 0 && invalidDrawCount === 0 && gaps.length === 0 && drawsAsc.length > 0
    }
  };
}

/**
 * Cria um índice vazio pronto para atualização incremental (ex: walk-forward cronológico).
 */
export function createEmptyHistoricalIndex(): HistoricalTernoQuadraIndex {
  const tripleFirstPos = new Int32Array(TOTAL_POSSIBLE_TERNOS);
  const tripleLastPos = new Int32Array(TOTAL_POSSIBLE_TERNOS);
  tripleFirstPos.fill(-1);
  tripleLastPos.fill(-1);

  const quadFirstPos = new Int32Array(TOTAL_POSSIBLE_QUADRAS);
  const quadLastPos = new Int32Array(TOTAL_POSSIBLE_QUADRAS);
  quadFirstPos.fill(-1);
  quadLastPos.fill(-1);

  return {
    drawsAsc: [],
    contestSet: new Set<number>(),
    totalDraws: 0,
    latestContest: null,
    latestDate: null,
    firstContest: null,
    firstDate: null,
    dataIntegrity: {
      totalRawRows: 0,
      validContestsCount: 0,
      duplicateContestsCount: 0,
      invalidDrawCount: 0,
      unsortedDrawCount: 0,
      gapsCount: 0,
      gaps: [],
      firstContest: null,
      firstDate: null,
      latestContest: null,
      latestDate: null,
      isIntegrityValid: true
    },
    tripleTotalCounts: new Uint16Array(TOTAL_POSSIBLE_TERNOS),
    tripleFirstPos,
    tripleLastPos,
    quadTotalCounts: new Uint16Array(TOTAL_POSSIBLE_QUADRAS),
    quadFirstPos,
    quadLastPos,
    recentCache: new Map()
  };
}

/**
 * Insere incrementalmente um concurso oficial (dezenas distintas e válidas) no índice.
 * Garante que o mesmo concurso nunca seja contabilizado duas vezes.
 */
export function appendDrawToHistoricalIndex(
  index: HistoricalTernoQuadraIndex,
  draw: OfficialContestInput
): boolean {
  if (!draw || !Number.isInteger(draw.contest) || draw.contest <= 0) return false;
  if (index.contestSet.has(draw.contest)) return false;

  const sorted = Array.from(new Set(draw.numbers))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 60)
    .sort((a, b) => a - b);
  if (sorted.length !== 6) return false;

  const pos = index.drawsAsc.length;
  const normalizedDraw: OfficialContestInput = {
    contest: draw.contest,
    date: draw.date || '',
    numbers: sorted
  };
  index.drawsAsc.push(normalizedDraw);
  index.contestSet.add(draw.contest);
  index.totalDraws = index.drawsAsc.length;

  if (pos === 0) {
    index.firstContest = normalizedDraw.contest;
    index.firstDate = normalizedDraw.date;
  } else {
    const prevContest = index.drawsAsc[pos - 1].contest;
    if (normalizedDraw.contest - prevContest > 1) {
      index.dataIntegrity.gaps.push({
        fromContest: prevContest + 1,
        toContest: normalizedDraw.contest - 1
      });
      index.dataIntegrity.gapsCount = index.dataIntegrity.gaps.length;
    }
  }
  index.latestContest = normalizedDraw.contest;
  index.latestDate = normalizedDraw.date;
  index.dataIntegrity.totalRawRows++;
  index.dataIntegrity.validContestsCount = index.totalDraws;
  index.dataIntegrity.firstContest = index.firstContest;
  index.dataIntegrity.firstDate = index.firstDate;
  index.dataIntegrity.latestContest = index.latestContest;
  index.dataIntegrity.latestDate = index.latestDate;
  index.dataIntegrity.isIntegrityValid =
    index.dataIntegrity.duplicateContestsCount === 0 &&
    index.dataIntegrity.invalidDrawCount === 0 &&
    index.dataIntegrity.gapsCount === 0 &&
    index.totalDraws > 0;

  // Atualiza C(6,3)=20 ternos e C(6,4)=15 quadras deste concurso sem duplicidade interna
  for (let i = 0; i < 6; i++) {
    const a0 = sorted[i] - 1;
    const c1a = C1[a0];
    for (let j = i + 1; j < 6; j++) {
      const b0 = sorted[j] - 1;
      const c12 = c1a + C2[b0];
      for (let k = j + 1; k < 6; k++) {
        const c0 = sorted[k] - 1;
        const tIdx = c12 + C3[c0];
        if (index.tripleTotalCounts[tIdx] < 65535) {
          index.tripleTotalCounts[tIdx]++;
        }
        if (index.tripleFirstPos[tIdx] === -1) {
          index.tripleFirstPos[tIdx] = pos;
        }
        index.tripleLastPos[tIdx] = pos;

        for (let l = k + 1; l < 6; l++) {
          const d0 = sorted[l] - 1;
          const qIdx = tIdx + C4[d0];
          if (index.quadTotalCounts[qIdx] < 65535) {
            index.quadTotalCounts[qIdx]++;
          }
          if (index.quadFirstPos[qIdx] === -1) {
            index.quadFirstPos[qIdx] = pos;
          }
          index.quadLastPos[qIdx] = pos;
        }
      }
    }
  }

  // Atualiza janelas recentes já cacheadas de forma incremental O(35)
  if (index.recentCache.size > 0) {
    index.recentCache.forEach((entry, wSize) => {
      if (entry.drawsCountAtBuild !== pos) {
        index.recentCache.delete(wSize);
        return;
      }
      // Remove concurso que saiu da janela deslizante (se houver)
      if (pos >= wSize) {
        const dropDraw = index.drawsAsc[pos - wSize].numbers;
        for (let i = 0; i < 6; i++) {
          const a0 = dropDraw[i] - 1;
          const c1a = C1[a0];
          for (let j = i + 1; j < 6; j++) {
            const c12 = c1a + C2[dropDraw[j] - 1];
            for (let k = j + 1; k < 6; k++) {
              const tIdx = c12 + C3[dropDraw[k] - 1];
              if (entry.tripleRecent[tIdx] > 0) entry.tripleRecent[tIdx]--;
              for (let l = k + 1; l < 6; l++) {
                const qIdx = tIdx + C4[dropDraw[l] - 1];
                if (entry.quadRecent[qIdx] > 0) entry.quadRecent[qIdx]--;
              }
            }
          }
        }
      }
      // Adiciona o novo concurso na janela
      for (let i = 0; i < 6; i++) {
        const a0 = sorted[i] - 1;
        const c1a = C1[a0];
        for (let j = i + 1; j < 6; j++) {
          const c12 = c1a + C2[sorted[j] - 1];
          for (let k = j + 1; k < 6; k++) {
            const tIdx = c12 + C3[sorted[k] - 1];
            entry.tripleRecent[tIdx]++;
            for (let l = k + 1; l < 6; l++) {
              const qIdx = tIdx + C4[sorted[l] - 1];
              entry.quadRecent[qIdx]++;
            }
          }
        }
      }
      entry.drawsCountAtBuild = pos + 1;
      entry.windowDrawsActual = Math.min(wSize, pos + 1);
    });
  }

  return true;
}

/**
 * Constrói o índice histórico completo de Ternos e Quadras a partir de uma lista de concursos oficiais.
 */
export function buildHistoricalTernoQuadraIndex(rawDraws: OfficialContestInput[]): HistoricalTernoQuadraIndex {
  const { drawsAsc, integrity } = normalizeAndAuditOfficialDraws(rawDraws);
  const index = createEmptyHistoricalIndex();
  index.drawsAsc = drawsAsc;
  index.totalDraws = drawsAsc.length;
  index.firstContest = integrity.firstContest;
  index.firstDate = integrity.firstDate;
  index.latestContest = integrity.latestContest;
  index.latestDate = integrity.latestDate;
  index.dataIntegrity = integrity;

  for (let pos = 0; pos < drawsAsc.length; pos++) {
    const draw = drawsAsc[pos];
    index.contestSet.add(draw.contest);
    const s = draw.numbers;
    for (let i = 0; i < 6; i++) {
      const a0 = s[i] - 1;
      const c1a = C1[a0];
      for (let j = i + 1; j < 6; j++) {
        const b0 = s[j] - 1;
        const c12 = c1a + C2[b0];
        for (let k = j + 1; k < 6; k++) {
          const c0 = s[k] - 1;
          const tIdx = c12 + C3[c0];
          if (index.tripleTotalCounts[tIdx] < 65535) {
            index.tripleTotalCounts[tIdx]++;
          }
          if (index.tripleFirstPos[tIdx] === -1) {
            index.tripleFirstPos[tIdx] = pos;
          }
          index.tripleLastPos[tIdx] = pos;

          for (let l = k + 1; l < 6; l++) {
            const d0 = s[l] - 1;
            const qIdx = tIdx + C4[d0];
            if (index.quadTotalCounts[qIdx] < 65535) {
              index.quadTotalCounts[qIdx]++;
            }
            if (index.quadFirstPos[qIdx] === -1) {
              index.quadFirstPos[qIdx] = pos;
            }
            index.quadLastPos[qIdx] = pos;
          }
        }
      }
    }
  }

  return index;
}

/**
 * Obtém ou constrói em cache o array de contagem da janela recente (10, 20, 30, 62 ou 100 concursos).
 */
export function getRecentWindowCounts(
  index: HistoricalTernoQuadraIndex,
  windowSize: RecentHistoryWindowSize
): RecentWindowCacheEntry {
  const cached = index.recentCache.get(windowSize);
  if (cached && cached.drawsCountAtBuild === index.totalDraws) {
    return cached;
  }

  const tripleRecent = new Uint16Array(TOTAL_POSSIBLE_TERNOS);
  const quadRecent = new Uint16Array(TOTAL_POSSIBLE_QUADRAS);
  const startPos = Math.max(0, index.totalDraws - windowSize);
  const actualCount = index.totalDraws - startPos;

  for (let pos = startPos; pos < index.totalDraws; pos++) {
    const s = index.drawsAsc[pos].numbers;
    for (let i = 0; i < 6; i++) {
      const a0 = s[i] - 1;
      const c1a = C1[a0];
      for (let j = i + 1; j < 6; j++) {
        const c12 = c1a + C2[s[j] - 1];
        for (let k = j + 1; k < 6; k++) {
          const tIdx = c12 + C3[s[k] - 1];
          tripleRecent[tIdx]++;
          for (let l = k + 1; l < 6; l++) {
            const qIdx = tIdx + C4[s[l] - 1];
            quadRecent[qIdx]++;
          }
        }
      }
    }
  }

  const entry: RecentWindowCacheEntry = {
    windowSize,
    drawsCountAtBuild: index.totalDraws,
    windowDrawsActual: actualCount,
    tripleRecent,
    quadRecent
  };
  index.recentCache.set(windowSize, entry);
  return entry;
}

// ============================================================================
// CACHE SINGLETON PARA BASE OFICIAL DA MEGA-SENA (+ EXTRA CONCURSO AO VIVO)
// ============================================================================

let CACHED_OFFICIAL_INDEX_KEY = '';
let CACHED_OFFICIAL_INDEX: HistoricalTernoQuadraIndex | null = null;

export function getMegaSenaHistoricalIndex(
  latestDraw?: OfficialDrawResult | null,
  extraDraws?: number[][]
): HistoricalTernoQuadraIndex {
  const syncedDraws = getSyncedExtraDraws('megasena');
  const sigSynced =
    syncedDraws.length > 0
      ? syncedDraws.map(d => `${d.contest}:${d.numbers.join(',')}`).join('|')
      : 'none';
  const sigLatest =
    latestDraw && latestDraw.numbers?.length === 6
      ? `${latestDraw.contestNumber}:${[...latestDraw.numbers].sort((a, b) => a - b).join(',')}`
      : 'none';
  const sigExtras =
    extraDraws && extraDraws.length > 0
      ? extraDraws.map(d => [...d].sort((a, b) => a - b).join(',')).join('|')
      : 'none';
  const cacheKey = `${RECENT_OFFICIAL_DRAWS.length}|${sigSynced}|${sigLatest}|${sigExtras}`;

  if (CACHED_OFFICIAL_INDEX && CACHED_OFFICIAL_INDEX_KEY === cacheKey) {
    return CACHED_OFFICIAL_INDEX;
  }

  const rawList: OfficialContestInput[] = RECENT_OFFICIAL_DRAWS.map(d => ({
    contest: d.contest,
    date: d.date,
    numbers: d.numbers
  }));

  const existingContests = new Set(rawList.map(d => d.contest));
  for (const s of syncedDraws) {
    if (s.numbers.length === 6 && !existingContests.has(s.contest)) {
      existingContests.add(s.contest);
      rawList.push({
        contest: s.contest,
        date: s.date,
        numbers: s.numbers
      });
    }
  }

  const index = buildHistoricalTernoQuadraIndex(rawList);

  // Mescla concurso ao vivo da API se for mais novo / ainda não estiver arquivado
  if (latestDraw && Array.isArray(latestDraw.numbers) && latestDraw.numbers.length === 6) {
    const valid = latestDraw.numbers.filter(n => Number.isInteger(n) && n >= 1 && n <= 60);
    if (new Set(valid).size === 6 && !index.contestSet.has(latestDraw.contestNumber)) {
      appendDrawToHistoricalIndex(index, {
        contest: latestDraw.contestNumber,
        date: latestDraw.date || '',
        numbers: valid
      });
    }
  }

  // Mescla sorteios extras avulsos sem duplicar assinaturas já presentes
  if (extraDraws && extraDraws.length > 0) {
    const existingSigs = new Set(index.drawsAsc.map(d => d.numbers.join(',')));
    let syntheticContestId = (index.latestContest || 3087) + 1;
    for (const rawExtra of extraDraws) {
      if (!Array.isArray(rawExtra) || rawExtra.length !== 6) continue;
      const sorted = Array.from(new Set(rawExtra))
        .filter(n => Number.isInteger(n) && n >= 1 && n <= 60)
        .sort((a, b) => a - b);
      if (sorted.length !== 6) continue;
      const sig = sorted.join(',');
      if (existingSigs.has(sig)) continue;
      existingSigs.add(sig);
      while (index.contestSet.has(syntheticContestId)) syntheticContestId++;
      appendDrawToHistoricalIndex(index, {
        contest: syntheticContestId,
        date: latestDraw?.date || 'Extra',
        numbers: sorted
      });
      syntheticContestId++;
    }
  }

  CACHED_OFFICIAL_INDEX_KEY = cacheKey;
  CACHED_OFFICIAL_INDEX = index;
  return index;
}

// ============================================================================
// CONSULTA INDIVIDUAL DE TRINCA OU QUADRA COM METADADOS COMPLETOS
// ============================================================================

export function buildTernoRecordFromRank(
  index: HistoricalTernoQuadraIndex,
  numbers: [number, number, number],
  tIdx: number,
  recentArr?: Uint16Array
): TernoHistoricalRecord {
  const occurrences = index.tripleTotalCounts[tIdx];
  const fPos = index.tripleFirstPos[tIdx];
  const lPos = index.tripleLastPos[tIdx];
  const firstDraw = fPos >= 0 ? index.drawsAsc[fPos] : null;
  const lastDraw = lPos >= 0 ? index.drawsAsc[lPos] : null;
  const intervalSinceLastOccurrence = lPos >= 0 ? index.totalDraws - 1 - lPos : null;

  return {
    numbers,
    occurrences,
    distinctContests: occurrences,
    repetitionsBeyondFirst: Math.max(0, occurrences - 1),
    firstOccurrenceDate: firstDraw ? firstDraw.date : null,
    lastOccurrenceDate: lastDraw ? lastDraw.date : null,
    firstOccurrenceContest: firstDraw ? firstDraw.contest : null,
    lastOccurrenceContest: lastDraw ? lastDraw.contest : null,
    intervalSinceLastOccurrence,
    classification: classifyOccurrenceCount(occurrences),
    recentOccurrences: recentArr ? recentArr[tIdx] : 0
  };
}

export function buildQuadraRecordFromRank(
  index: HistoricalTernoQuadraIndex,
  numbers: [number, number, number, number],
  qIdx: number,
  recentArr?: Uint16Array
): QuadraHistoricalRecord {
  const occurrences = index.quadTotalCounts[qIdx];
  const fPos = index.quadFirstPos[qIdx];
  const lPos = index.quadLastPos[qIdx];
  const firstDraw = fPos >= 0 ? index.drawsAsc[fPos] : null;
  const lastDraw = lPos >= 0 ? index.drawsAsc[lPos] : null;
  const intervalSinceLastOccurrence = lPos >= 0 ? index.totalDraws - 1 - lPos : null;

  return {
    numbers,
    occurrences,
    distinctContests: occurrences,
    repetitionsBeyondFirst: Math.max(0, occurrences - 1),
    firstOccurrenceDate: firstDraw ? firstDraw.date : null,
    lastOccurrenceDate: lastDraw ? lastDraw.date : null,
    firstOccurrenceContest: firstDraw ? firstDraw.contest : null,
    lastOccurrenceContest: lastDraw ? lastDraw.contest : null,
    intervalSinceLastOccurrence,
    classification: classifyOccurrenceCount(occurrences),
    recentOccurrences: recentArr ? recentArr[qIdx] : 0
  };
}

export function lookupTernoRecord(
  index: HistoricalTernoQuadraIndex,
  nums: [number, number, number],
  recentWindowSize?: RecentHistoryWindowSize
): TernoHistoricalRecord {
  const s = [...nums].sort((a, b) => a - b) as [number, number, number];
  const tIdx = tripleCombinadicRank(s[0], s[1], s[2]);
  const recent = recentWindowSize ? getRecentWindowCounts(index, recentWindowSize).tripleRecent : undefined;
  return buildTernoRecordFromRank(index, s, tIdx, recent);
}

export function lookupQuadraRecord(
  index: HistoricalTernoQuadraIndex,
  nums: [number, number, number, number],
  recentWindowSize?: RecentHistoryWindowSize
): QuadraHistoricalRecord {
  const s = [...nums].sort((a, b) => a - b) as [number, number, number, number];
  const qIdx = quadCombinadicRank(s[0], s[1], s[2], s[3]);
  const recent = recentWindowSize ? getRecentWindowCounts(index, recentWindowSize).quadRecent : undefined;
  return buildQuadraRecordFromRank(index, s, qIdx, recent);
}

// ============================================================================
// SUMÁRIO COMPLETO DO UNIVERSO (34.220 TERNOS & 487.635 QUADRAS)
// ============================================================================

function unrankTriple(rank: number): [number, number, number] {
  // Inverso combinádico para k=3 em 0..59: encontra maior c0 tal que C(c0,3) <= rank
  let lo = 2;
  let hi = 59;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (C3[mid] <= rank) lo = mid;
    else hi = mid - 1;
  }
  const c0 = lo;
  const rem2 = rank - C3[c0];

  lo = 1;
  hi = c0 - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (C2[mid] <= rem2) lo = mid;
    else hi = mid - 1;
  }
  const b0 = lo;
  const a0 = rem2 - C2[b0];
  return [a0 + 1, b0 + 1, c0 + 1];
}

function unrankQuad(rank: number): [number, number, number, number] {
  let lo = 3;
  let hi = 59;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (C4[mid] <= rank) lo = mid;
    else hi = mid - 1;
  }
  const d0 = lo;
  const rem3 = rank - C4[d0];

  lo = 2;
  hi = d0 - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (C3[mid] <= rem3) lo = mid;
    else hi = mid - 1;
  }
  const c0 = lo;
  const rem2 = rem3 - C3[c0];

  lo = 1;
  hi = c0 - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (C2[mid] <= rem2) lo = mid;
    else hi = mid - 1;
  }
  const b0 = lo;
  const a0 = rem2 - C2[b0];
  return [a0 + 1, b0 + 1, c0 + 1, d0 + 1];
}

export function getHistoricalUniverseSummary(
  index: HistoricalTernoQuadraIndex,
  recentWindowSize: RecentHistoryWindowSize = 62
): HistoricalUniverseSummary {
  const recentEntry = getRecentWindowCounts(index, recentWindowSize);

  const tBuckets = emptyBuckets();
  let tMax = 0;
  let tOccSum = 0;
  let tRecentDistinct = 0;
  const topTripleCandidates: Array<{ idx: number; occ: number }> = [];
  let minTopTripleOcc = 4;

  for (let i = 0; i < TOTAL_POSSIBLE_TERNOS; i++) {
    const occ = index.tripleTotalCounts[i];
    incrementBucket(tBuckets, occ);
    tOccSum += occ;
    if (occ > tMax) tMax = occ;
    if (recentEntry.tripleRecent[i] > 0) tRecentDistinct++;
    if (occ >= minTopTripleOcc) {
      topTripleCandidates.push({ idx: i, occ });
    }
  }
  topTripleCandidates.sort((a, b) => b.occ - a.occ || index.tripleLastPos[b.idx] - index.tripleLastPos[a.idx]);
  const topTernos = topTripleCandidates
    .slice(0, 12)
    .map(item => buildTernoRecordFromRank(index, unrankTriple(item.idx), item.idx, recentEntry.tripleRecent));

  const qBuckets = emptyBuckets();
  let qMax = 0;
  let qOccSum = 0;
  let qRecentDistinct = 0;
  const topQuadCandidates: Array<{ idx: number; occ: number }> = [];

  for (let i = 0; i < TOTAL_POSSIBLE_QUADRAS; i++) {
    const occ = index.quadTotalCounts[i];
    incrementBucket(qBuckets, occ);
    qOccSum += occ;
    if (occ > qMax) qMax = occ;
    if (recentEntry.quadRecent[i] > 0) qRecentDistinct++;
    if (occ >= 2) {
      topQuadCandidates.push({ idx: i, occ });
    }
  }
  topQuadCandidates.sort((a, b) => b.occ - a.occ || index.quadLastPos[b.idx] - index.quadLastPos[a.idx]);
  const topQuadras = topQuadCandidates
    .slice(0, 12)
    .map(item => buildQuadraRecordFromRank(index, unrankQuad(item.idx), item.idx, recentEntry.quadRecent));

  const tDrawn = TOTAL_POSSIBLE_TERNOS - tBuckets.never;
  const tReincident = tBuckets.twice + tBuckets.three + tBuckets.four + tBuckets.fivePlus;

  const qDrawn = TOTAL_POSSIBLE_QUADRAS - qBuckets.never;
  const qReincident = qBuckets.twice + qBuckets.three + qBuckets.four + qBuckets.fivePlus;

  return {
    totalDrawsAnalyzed: index.totalDraws,
    firstContest: index.firstContest,
    firstDate: index.firstDate,
    latestContest: index.latestContest,
    latestDate: index.latestDate,
    recentWindowSize,
    recentWindowActualDraws: recentEntry.windowDrawsActual,
    dataIntegrity: index.dataIntegrity,
    ternos: {
      totalPossible: TOTAL_POSSIBLE_TERNOS,
      drawnAtLeastOnce: tDrawn,
      neverDrawn: tBuckets.never,
      onceDrawn: tBuckets.once,
      reincident: tReincident,
      buckets: tBuckets,
      maxOccurrences: tMax,
      avgOccurrences: tOccSum / TOTAL_POSSIBLE_TERNOS,
      recentActiveDistinctCount: tRecentDistinct
    },
    quadras: {
      totalPossible: TOTAL_POSSIBLE_QUADRAS,
      drawnAtLeastOnce: qDrawn,
      neverDrawn: qBuckets.never,
      onceDrawn: qBuckets.once,
      reincident: qReincident,
      buckets: qBuckets,
      maxOccurrences: qMax,
      avgOccurrences: qOccSum / TOTAL_POSSIBLE_QUADRAS,
      recentActiveDistinctCount: qRecentDistinct
    },
    topTernos,
    topQuadras
  };
}

// ============================================================================
// PONTUAÇÃO HISTÓRICA INTEGRADA (RÁPIDA NO HOT-PATH + AUDITÁVEL)
// ============================================================================

function computeNormalizedEntropy(probs: number[]): number {
  let sum = 0;
  for (let i = 0; i < probs.length; i++) sum += probs[i];
  if (sum <= 0) return 0;
  let active = 0;
  let h = 0;
  for (let i = 0; i < probs.length; i++) {
    const p = probs[i] / sum;
    if (p > 1e-12) {
      h -= p * Math.log(p);
      active++;
    }
  }
  if (active <= 1) return 0;
  return h / Math.log(probs.length);
}

function computeHistoricalScoreFromCounts(params: {
  totalT: number;
  unseenT: number;
  onceT: number;
  reincidentT: number;
  highFreqT: number;
  recentHitsT: number;
  totalQ: number;
  unseenQ: number;
  onceQ: number;
  reincidentQ: number;
  highFreqQ: number;
  recentHitsQ: number;
  config: HistoricalScoringConfig;
}): IntegratedHistoricalScoreBreakdown {
  const {
    totalT,
    unseenT,
    onceT,
    reincidentT,
    highFreqT,
    recentHitsT,
    totalQ,
    unseenQ,
    onceQ,
    reincidentQ,
    highFreqQ,
    recentHitsQ,
    config
  } = params;

  const rawWT = config.enableTernoAnalysis && totalT > 0 ? Math.max(0, config.ternoWeightPct) : 0;
  const rawWQ = config.enableQuadraAnalysis && totalQ > 0 ? Math.max(0, config.quadraWeightPct) : 0;
  const weightSum = rawWT + rawWQ;

  if (weightSum <= 0) {
    return {
      enabled: false,
      ternoScore: 0,
      quadraScore: 0,
      diversityScore: 0,
      unseenBonus: 0,
      reincidencePenalty: 0,
      recentAdjustment: 0,
      historicalTotalScore: 0,
      normalizedTernoWeight: 0,
      normalizedQuadraWeight: 0
    };
  }

  const wT = rawWT / weightSum;
  const wQ = rawWQ / weightSum;

  let ternoScore = 0;
  let ternoDiversity = 0;
  let ternoUnseen = 0;
  let ternoReincPenalty = 0;
  let ternoRecentAdj = 0;

  if (wT > 0 && totalT > 0) {
    const uRatio = unseenT / totalT;
    const oRatio = onceT / totalT;
    const rRatio = reincidentT / totalT;
    const hfRatio = highFreqT / totalT;

    // Diversidade equilibrada entre inéditos, 1x e recorrentes
    const ent = computeNormalizedEntropy([uRatio, oRatio, rRatio]);
    ternoDiversity = (ent - 0.65) * 0.45;
    // Bônus suave por trincas inéditas / 1 vez (comparado à média de ~16,7% inéditas no arquivo)
    ternoUnseen = (uRatio - 0.1674) * 1.15 + oRatio * 0.18;
    // Penalização suave por reincidência e alta frequência (nunca eliminatória)
    ternoReincPenalty = config.penalizeReincidence
      ? rRatio * 0.42 + hfRatio * 0.58
      : 0;
    // Dimensão recente separada (apenas quando explicitamente ativada)
    ternoRecentAdj = config.enableRecentAnalysis
      ? -(recentHitsT / totalT) * (config.penalizeReincidence ? 0.55 : 0.18)
      : 0;

    const rawTScore = ternoDiversity + ternoUnseen - ternoReincPenalty + ternoRecentAdj;
    ternoScore = Math.max(-1.15, Math.min(1.15, rawTScore));
  }

  let quadraScore = 0;
  let quadraDiversity = 0;
  let quadraUnseen = 0;
  let quadraReincPenalty = 0;
  let quadraRecentAdj = 0;

  if (wQ > 0 && totalQ > 0) {
    const uRatio = unseenQ / totalQ;
    const oRatio = onceQ / totalQ;
    const rRatio = reincidentQ / totalQ;
    const hfRatio = highFreqQ / totalQ;

    // Para quadras (~91% são inéditas na história), valoriza inéditas e equilíbrio leve com 1x
    quadraDiversity = unseenQ === totalQ ? 0.14 : (onceQ > 0 && unseenQ > 0 ? 0.16 : -0.08);
    quadraUnseen = (uRatio - 0.9096) * 2.2 + (unseenQ === totalQ ? 0.14 : 0);
    quadraReincPenalty = config.penalizeReincidence
      ? rRatio * 2.4 + hfRatio * 2.8
      : 0;
    quadraRecentAdj = config.enableRecentAnalysis
      ? -(recentHitsQ / totalQ) * (config.penalizeReincidence ? 1.8 : 0.55)
      : 0;

    const rawQScore = quadraDiversity + quadraUnseen - quadraReincPenalty + quadraRecentAdj;
    quadraScore = Math.max(-1.15, Math.min(1.15, rawQScore));
  }

  const diversityScore = (wT * ternoDiversity + wQ * quadraDiversity) * HISTORICAL_SCORE_MAX_AMPLITUDE;
  const unseenBonus = (wT * ternoUnseen + wQ * quadraUnseen) * HISTORICAL_SCORE_MAX_AMPLITUDE;
  const reincidencePenalty = (wT * ternoReincPenalty + wQ * quadraReincPenalty) * HISTORICAL_SCORE_MAX_AMPLITUDE;
  const recentAdjustment = (wT * ternoRecentAdj + wQ * quadraRecentAdj) * HISTORICAL_SCORE_MAX_AMPLITUDE;
  const historicalTotalScore = (wT * ternoScore + wQ * quadraScore) * HISTORICAL_SCORE_MAX_AMPLITUDE;

  return {
    enabled: true,
    ternoScore,
    quadraScore,
    diversityScore,
    unseenBonus,
    reincidencePenalty,
    recentAdjustment,
    historicalTotalScore,
    normalizedTernoWeight: wT,
    normalizedQuadraWeight: wQ
  };
}

/**
 * Avaliação ultrarrápida sem alocações para o hot-path da Estratégia Híbrida (e Cobertura Pura).
 */
export function scoreCandidateHistoricalFast(
  sortedCandidate: number[],
  index: HistoricalTernoQuadraIndex,
  config: HistoricalScoringConfig,
  recentEntry?: RecentWindowCacheEntry
): IntegratedHistoricalScoreBreakdown {
  const k = sortedCandidate.length;
  if (k < 3 || (!config.enableTernoAnalysis && !config.enableQuadraAnalysis)) {
    return {
      enabled: false,
      ternoScore: 0,
      quadraScore: 0,
      diversityScore: 0,
      unseenBonus: 0,
      reincidencePenalty: 0,
      recentAdjustment: 0,
      historicalTotalScore: 0,
      normalizedTernoWeight: 0,
      normalizedQuadraWeight: 0
    };
  }

  const evalTriples = config.enableTernoAnalysis;
  const evalQuads = config.enableQuadraAnalysis && k >= 4;
  const useRecent = config.enableRecentAnalysis && Boolean(recentEntry);
  const tArr = index.tripleTotalCounts;
  const qArr = index.quadTotalCounts;
  const tRec = useRecent ? recentEntry!.tripleRecent : undefined;
  const qRec = useRecent ? recentEntry!.quadRecent : undefined;

  let totalT = 0;
  let unseenT = 0;
  let onceT = 0;
  let reincidentT = 0;
  let highFreqT = 0;
  let recentHitsT = 0;

  let totalQ = 0;
  let unseenQ = 0;
  let onceQ = 0;
  let reincidentQ = 0;
  let highFreqQ = 0;
  let recentHitsQ = 0;

  for (let i = 0; i < k; i++) {
    const c1a = C1[sortedCandidate[i] - 1];
    for (let j = i + 1; j < k; j++) {
      const c12 = c1a + C2[sortedCandidate[j] - 1];
      for (let l = j + 1; l < k; l++) {
        const tIdx = c12 + C3[sortedCandidate[l] - 1];
        if (evalTriples) {
          totalT++;
          const occ = tArr[tIdx];
          if (occ === 0) unseenT++;
          else if (occ === 1) onceT++;
          else {
            reincidentT++;
            if (occ >= HIGH_FREQ_TERNO_THRESHOLD) highFreqT++;
          }
          if (tRec && tRec[tIdx] > 0) recentHitsT++;
        }
        if (evalQuads) {
          for (let m = l + 1; m < k; m++) {
            totalQ++;
            const qIdx = tIdx + C4[sortedCandidate[m] - 1];
            const qOcc = qArr[qIdx];
            if (qOcc === 0) unseenQ++;
            else if (qOcc === 1) onceQ++;
            else {
              reincidentQ++;
              if (qOcc >= HIGH_FREQ_QUADRA_THRESHOLD) highFreqQ++;
            }
            if (qRec && qRec[qIdx] > 0) recentHitsQ++;
          }
        }
      }
    }
  }

  return computeHistoricalScoreFromCounts({
    totalT,
    unseenT,
    onceT,
    reincidentT,
    highFreqT,
    recentHitsT,
    totalQ,
    unseenQ,
    onceQ,
    reincidentQ,
    highFreqQ,
    recentHitsQ,
    config
  });
}

// ============================================================================
// ANÁLISE CONJUNTA COMPLETA DE UM JOGO (PARA QUALQUER N >= 4 DEZENAS)
// ============================================================================

export function analyzeGameTernosAndQuadras(
  numbers: number[],
  index: HistoricalTernoQuadraIndex,
  options?: {
    scoringConfig?: Partial<HistoricalScoringConfig>;
    recentWindowSize?: RecentHistoryWindowSize;
    includeGroupDetails?: boolean;
  }
): GameTernoQuadraReport {
  const sorted = Array.from(new Set(numbers))
    .filter(n => Number.isInteger(n) && n >= 1 && n <= 60)
    .sort((a, b) => a - b);

  const config: HistoricalScoringConfig = {
    ...DEFAULT_HISTORICAL_SCORING_CONFIG,
    ...(options?.scoringConfig || {})
  };
  const recentWindowSize = options?.recentWindowSize ?? config.recentWindowSize;
  const recentEntry = getRecentWindowCounts(index, recentWindowSize);
  const includeDetails = Boolean(options?.includeGroupDetails);

  const k = sorted.length;
  const tBuckets = emptyBuckets();
  const qBuckets = emptyBuckets();

  let totalT = 0;
  let unseenT = 0;
  let onceT = 0;
  let reincidentT = 0;
  let highFreqT = 0;
  let sumFreqT = 0;
  let maxOccT = 0;
  let recentHitsT = 0;
  let recentReincT = 0;

  let totalQ = 0;
  let unseenQ = 0;
  let onceQ = 0;
  let reincidentQ = 0;
  let highFreqQ = 0;
  let sumFreqQ = 0;
  let maxOccQ = 0;
  let recentHitsQ = 0;
  let recentReincQ = 0;

  const tripleDetails: TernoHistoricalRecord[] | undefined = includeDetails ? [] : undefined;
  const quadraDetails: QuadraHistoricalRecord[] | undefined = includeDetails ? [] : undefined;

  for (let i = 0; i < k; i++) {
    const a = sorted[i];
    const c1a = C1[a - 1];
    for (let j = i + 1; j < k; j++) {
      const b = sorted[j];
      const c12 = c1a + C2[b - 1];
      for (let l = j + 1; l < k; l++) {
        const c = sorted[l];
        const tIdx = c12 + C3[c - 1];

        totalT++;
        const occ = index.tripleTotalCounts[tIdx];
        const rOcc = recentEntry.tripleRecent[tIdx];
        incrementBucket(tBuckets, occ);
        sumFreqT += occ;
        if (occ > maxOccT) maxOccT = occ;
        if (occ === 0) unseenT++;
        else if (occ === 1) onceT++;
        else {
          reincidentT++;
          if (occ >= HIGH_FREQ_TERNO_THRESHOLD) highFreqT++;
        }
        if (rOcc > 0) {
          recentHitsT++;
          if (rOcc >= 2) recentReincT++;
        }
        if (tripleDetails) {
          tripleDetails.push(buildTernoRecordFromRank(index, [a, b, c], tIdx, recentEntry.tripleRecent));
        }

        for (let m = l + 1; m < k; m++) {
          const d = sorted[m];
          const qIdx = tIdx + C4[d - 1];

          totalQ++;
          const qOcc = index.quadTotalCounts[qIdx];
          const qrOcc = recentEntry.quadRecent[qIdx];
          incrementBucket(qBuckets, qOcc);
          sumFreqQ += qOcc;
          if (qOcc > maxOccQ) maxOccQ = qOcc;
          if (qOcc === 0) unseenQ++;
          else if (qOcc === 1) onceQ++;
          else {
            reincidentQ++;
            if (qOcc >= HIGH_FREQ_QUADRA_THRESHOLD) highFreqQ++;
          }
          if (qrOcc > 0) {
            recentHitsQ++;
            if (qrOcc >= 2) recentReincQ++;
          }
          if (quadraDetails) {
            quadraDetails.push(buildQuadraRecordFromRank(index, [a, b, c, d], qIdx, recentEntry.quadRecent));
          }
        }
      }
    }
  }

  if (tripleDetails) {
    tripleDetails.sort((x, y) => y.occurrences - x.occurrences || (y.lastOccurrenceContest ?? 0) - (x.lastOccurrenceContest ?? 0));
  }
  if (quadraDetails) {
    quadraDetails.sort((x, y) => y.occurrences - x.occurrences || (y.lastOccurrenceContest ?? 0) - (x.lastOccurrenceContest ?? 0));
  }

  const scoreBreakdown = computeHistoricalScoreFromCounts({
    totalT,
    unseenT,
    onceT,
    reincidentT,
    highFreqT,
    recentHitsT,
    totalQ,
    unseenQ,
    onceQ,
    reincidentQ,
    highFreqQ,
    recentHitsQ,
    config
  });

  return {
    numbers: sorted,
    betSize: k,
    totalDrawsAnalyzed: index.totalDraws,
    latestContest: index.latestContest,
    latestDate: index.latestDate,
    recentWindowSize,
    ternos: {
      total: totalT,
      unseen: unseenT,
      once: onceT,
      reincident: reincidentT,
      highFrequency: highFreqT,
      highFreqThreshold: HIGH_FREQ_TERNO_THRESHOLD,
      avgHistoricalFrequency: totalT > 0 ? sumFreqT / totalT : 0,
      maxOccurrences: maxOccT,
      buckets: tBuckets,
      recentHitsCount: recentHitsT,
      recentReincidentCount: recentReincT
    },
    quadras: {
      total: totalQ,
      unseen: unseenQ,
      once: onceQ,
      reincident: reincidentQ,
      highFrequency: highFreqQ,
      highFreqThreshold: HIGH_FREQ_QUADRA_THRESHOLD,
      avgHistoricalFrequency: totalQ > 0 ? sumFreqQ / totalQ : 0,
      maxOccurrences: maxOccQ,
      buckets: qBuckets,
      recentHitsCount: recentHitsQ,
      recentReincidentCount: recentReincQ
    },
    scoreBreakdown,
    tripleDetails,
    quadraDetails
  };
}

/**
 * Avalia métricas históricas agregadas de toda uma carteira de jogos.
 */
export function analyzePortfolioHistoricalReport(
  games: number[][],
  index: HistoricalTernoQuadraIndex,
  scoringConfig?: Partial<HistoricalScoringConfig>
): PortfolioHistoricalAggregateSummary {
  if (games.length === 0) {
    return {
      gamesCount: 0,
      avgUnseenTernos: 0,
      avgOnceTernos: 0,
      avgReincidentTernos: 0,
      pctUnseenTernos: 0,
      avgTernoHistoricalFreq: 0,
      avgUnseenQuadras: 0,
      avgOnceQuadras: 0,
      avgReincidentQuadras: 0,
      pctUnseenQuadras: 0,
      avgQuadraHistoricalFreq: 0,
      gamesWith100PctUnseenQuadras: 0,
      avgHistoricalScore: 0,
      uniqueHistoricalTernosCoveredInPortfolio: 0,
      uniqueHistoricalQuadrasCoveredInPortfolio: 0
    };
  }

  let sumUnseenT = 0;
  let sumOnceT = 0;
  let sumReincT = 0;
  let sumTotalT = 0;
  let sumAvgFreqT = 0;

  let sumUnseenQ = 0;
  let sumOnceQ = 0;
  let sumReincQ = 0;
  let sumTotalQ = 0;
  let sumAvgFreqQ = 0;

  let gamesWith100PctUnseenQuadras = 0;
  let sumScore = 0;

  const uniqueHistTernosInPortfolio = new Set<number>();
  const uniqueHistQuadrasInPortfolio = new Set<number>();

  for (const g of games) {
    const rep = analyzeGameTernosAndQuadras(g, index, { scoringConfig });
    sumUnseenT += rep.ternos.unseen;
    sumOnceT += rep.ternos.once;
    sumReincT += rep.ternos.reincident;
    sumTotalT += rep.ternos.total;
    sumAvgFreqT += rep.ternos.avgHistoricalFrequency;

    sumUnseenQ += rep.quadras.unseen;
    sumOnceQ += rep.quadras.once;
    sumReincQ += rep.quadras.reincident;
    sumTotalQ += rep.quadras.total;
    sumAvgFreqQ += rep.quadras.avgHistoricalFrequency;

    if (rep.quadras.total > 0 && rep.quadras.unseen === rep.quadras.total) {
      gamesWith100PctUnseenQuadras++;
    }
    sumScore += rep.scoreBreakdown.historicalTotalScore;

    const s = rep.numbers;
    for (let i = 0; i < s.length; i++) {
      const c1a = C1[s[i] - 1];
      for (let j = i + 1; j < s.length; j++) {
        const c12 = c1a + C2[s[j] - 1];
        for (let l = j + 1; l < s.length; l++) {
          const tIdx = c12 + C3[s[l] - 1];
          if (index.tripleTotalCounts[tIdx] > 0) uniqueHistTernosInPortfolio.add(tIdx);
          for (let m = l + 1; m < s.length; m++) {
            const qIdx = tIdx + C4[s[m] - 1];
            if (index.quadTotalCounts[qIdx] > 0) uniqueHistQuadrasInPortfolio.add(qIdx);
          }
        }
      }
    }
  }

  const n = games.length;
  return {
    gamesCount: n,
    avgUnseenTernos: sumUnseenT / n,
    avgOnceTernos: sumOnceT / n,
    avgReincidentTernos: sumReincT / n,
    pctUnseenTernos: sumTotalT > 0 ? (sumUnseenT / sumTotalT) * 100 : 0,
    avgTernoHistoricalFreq: sumAvgFreqT / n,
    avgUnseenQuadras: sumUnseenQ / n,
    avgOnceQuadras: sumOnceQ / n,
    avgReincidentQuadras: sumReincQ / n,
    pctUnseenQuadras: sumTotalQ > 0 ? (sumUnseenQ / sumTotalQ) * 100 : 0,
    avgQuadraHistoricalFreq: sumAvgFreqQ / n,
    gamesWith100PctUnseenQuadras,
    avgHistoricalScore: sumScore / n,
    uniqueHistoricalTernosCoveredInPortfolio: uniqueHistTernosInPortfolio.size,
    uniqueHistoricalQuadrasCoveredInPortfolio: uniqueHistQuadrasInPortfolio.size
  };
}
