/**
 * Motor de Benchmark Pareado, Backtest Cronológico Walk-Forward e Testes Estatísticos
 * para comparação rigorosa entre:
 *   1. Estratégia Híbrida (hybrid_combinatorial)
 *   2. Cobertura Combinatória Pura (combinatorial_cover)
 *   3. Carteira Aleatória Pareada (random_distinct)
 *
 * Separa estritamente:
 *   - Simulação Sintética Pareada (50+ sorteios pós-geração)
 *   - Backtest Histórico Cronológico Walk-Forward (concursos reais disponíveis no arquivo)
 *   - Auditoria Prospectiva Real (registrada no Ledger SHA-256)
 */

import { OfficialDrawResult, RecentHistoryWindowSize } from '../types';
import { getHistoricalDrawsForBacktest } from './backtestingEngine';
import {
  analyzePortfolioStructuralMetrics,
  deriveDeterministicSeed,
  generateHybridCoveragePortfolio,
  SeededRng
} from './hybridCoverageStrategy';
import {
  analyzePortfolioCoverage,
  drawRandomTicket,
  evaluatePortfolioAgainstDraw,
  generateCombinatorialPortfolio,
  generateRandomDistinctPortfolio,
  twoProportionZTest
} from './portfolioOptimizer';
import {
  analyzePortfolioHistoricalReport,
  appendDrawToHistoricalIndex,
  createEmptyHistoricalIndex
} from './historicalTernoQuadraEngine';

export type BenchmarkStrategyId = 'hybrid_combinatorial' | 'combinatorial_cover' | 'random_distinct';

export interface WilsonCI {
  proportionPct: number;
  lowPct: number;
  highPct: number;
}

export interface McNemarTestResult {
  bothWin: number;
  aOnlyWin: number;
  bOnlyWin: number;
  bothLose: number;
  discordantTotal: number;
  chiSquare: number;
  pValue: number;
  exactBinomialUsed: boolean;
  significantAt05: boolean;
}

export interface WinDrawLossSummary {
  aWins: number;
  ties: number;
  bWins: number;
}

export interface PairedComparisonStats {
  label: string;
  mcnemar3Plus: McNemarTestResult;
  mcnemar4Plus: McNemarTestResult;
  zTest3Plus: { zScore: number; pValue: number; diffPctPoints: number };
  wdlMaxHits: WinDrawLossSummary;
  wdlPrizes3PlusCount: WinDrawLossSummary;
}

export interface StrategyBenchmarkMetrics {
  strategyId: BenchmarkStrategyId;
  strategyName: string;
  simulationsCount: number;
  ticketCount: number;
  betSize: number;
  costPerContest: number;
  totalCost: number;
  // Métricas combinatórias médias
  avgUniquePairs: number;
  avgPairCoveragePct: number;
  avgUniqueTriples: number;
  avgTripleCoveragePct: number;
  avgGini: number;
  avgMeanJaccard: number;
  // Métricas estruturais médias
  avgSum: number;
  pctSum160to240: number;
  pctBalancedParity: number;
  avgDistinctQuadrants: number;
  pct3PlusConsecutive: number;
  avgMaxOverlap: number;
  // Métricas de desempenho
  contestsWith3Plus: number;
  rate3PlusPct: number;
  ci95_3Plus: WilsonCI;
  contestsWith4Plus: number;
  rate4PlusPct: number;
  ci95_4Plus: WilsonCI;
  ternos: number;
  quadras: number;
  quinas: number;
  senas: number;
  maxHitsObserved: number;
  avgMaxHitsPerDraw: number;
  hitDistribution: Record<number, number>; // 0..6 acertos em todos os bilhetes
}

export interface ThreeWayBenchmarkReport {
  kind: 'synthetic_paired';
  executedAt: number;
  baseSeed: number;
  simulationsCount: number;
  ticketCount: number;
  betSize: number;
  ticketPrice: number;
  hybrid: StrategyBenchmarkMetrics;
  pureCombinatorial: StrategyBenchmarkMetrics;
  randomBaseline: StrategyBenchmarkMetrics;
  comparisons: {
    hybridVsRandom: PairedComparisonStats;
    hybridVsPure: PairedComparisonStats;
    pureVsRandom: PairedComparisonStats;
  };
  sampleDrawsPreview: Array<{
    index: number;
    draw: number[];
    hybridMaxHits: number;
    pureMaxHits: number;
    randomMaxHits: number;
  }>;
}

export interface ChronologicalBacktestReport {
  kind: 'chronological_walk_forward';
  executedAt: number;
  baseSeed: number;
  contestsEvaluated: number;
  totalAvailableInArchive: number;
  startContest: number;
  endContest: number;
  ticketCount: number;
  betSize: number;
  ticketPrice: number;
  historicalPrizesAvailable: false;
  historicalLimitationNote: string;
  hybrid: StrategyBenchmarkMetrics;
  pureCombinatorial: StrategyBenchmarkMetrics;
  randomBaseline: StrategyBenchmarkMetrics;
  comparisons: {
    hybridVsRandom: PairedComparisonStats;
    hybridVsPure: PairedComparisonStats;
    pureVsRandom: PairedComparisonStats;
  };
  perContestTimeline: Array<{
    contest: number;
    date: string;
    drawnNumbers: number[];
    hybridMaxHits: number;
    hybridTernos: number;
    hybridQuadrasPlus: number;
    pureMaxHits: number;
    pureTernos: number;
    pureQuadrasPlus: number;
    randomMaxHits: number;
    randomTernos: number;
    randomQuadrasPlus: number;
  }>;
}

export type HistoricalFactorVariantId = 'A_no_hist' | 'B_ternos_only' | 'C_quadras_only' | 'D_integrated_55_45';

export interface HistoricalFactorVariantMetrics extends StrategyBenchmarkMetrics {
  variantId: HistoricalFactorVariantId;
  avgUnseenTernosPct: number;
  avgUnseenQuadrasPct: number;
  avgTernoHistoricalFreq: number;
  avgQuadraHistoricalFreq: number;
  avgExecutionMsPerContest: number;
}

export interface HistoricalABCDFactorsReport {
  kind: 'historical_abcd_walk_forward';
  executedAt: number;
  baseSeed: number;
  contestsEvaluated: number;
  totalAvailableInArchive: number;
  startContest: number;
  endContest: number;
  ticketCount: number;
  betSize: number;
  ticketPrice: number;
  recentWindowSize: RecentHistoryWindowSize;
  enableRecentAnalysis: boolean;
  historicalPrizesAvailable: false;
  historicalLimitationNote: string;
  scientificConclusion: string;
  variants: {
    A_no_hist: HistoricalFactorVariantMetrics;
    B_ternos_only: HistoricalFactorVariantMetrics;
    C_quadras_only: HistoricalFactorVariantMetrics;
    D_integrated_55_45: HistoricalFactorVariantMetrics;
  };
  comparisons: {
    dVsA: PairedComparisonStats;
    bVsA: PairedComparisonStats;
    cVsA: PairedComparisonStats;
    dVsB: PairedComparisonStats;
  };
}

/**
 * Intervalo de confiança de Wilson (95% por padrão) para proporção binomial k/n.
 */
export function wilsonConfidenceInterval(k: number, n: number, z: number = 1.96): WilsonCI {
  if (n <= 0) return { proportionPct: 0, lowPct: 0, highPct: 0 };
  const p = k / n;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom;
  return {
    proportionPct: p * 100,
    lowPct: Math.max(0, (center - margin) * 100),
    highPct: Math.min(100, (center + margin) * 100)
  };
}

function logFactorial(n: number): number {
  let sum = 0;
  for (let i = 2; i <= n; i++) sum += Math.log(i);
  return sum;
}

function erfcApprox(x: number): number {
  const absX = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * absX);
  const res =
    t *
    (0.254829592 +
      t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429)))) *
    Math.exp(-absX * absX);
  return x >= 0 ? res : 2 - res;
}

/**
 * Teste pareado de McNemar para desfechos binários em amostras pareadas.
 * Utiliza teste binomial exato bicaudal quando o total de pares discordantes (b+c) <= 25
 * e aproximação qui-quadrado com correção de continuidade de Edwards caso contrário.
 */
export function mcnemarTest(
  bothWin: number,
  aOnlyWin: number,
  bOnlyWin: number,
  bothLose: number
): McNemarTestResult {
  const discordant = aOnlyWin + bOnlyWin;
  if (discordant === 0) {
    return {
      bothWin,
      aOnlyWin,
      bOnlyWin,
      bothLose,
      discordantTotal: 0,
      chiSquare: 0,
      pValue: 1,
      exactBinomialUsed: true,
      significantAt05: false
    };
  }

  const diff = Math.abs(aOnlyWin - bOnlyWin);
  const corrected = Math.max(0, diff - 1);
  const chiSquare = (corrected * corrected) / discordant;

  let pValue = 1;
  let exactBinomialUsed = false;

  if (discordant <= 25) {
    exactBinomialUsed = true;
    const minDiscordant = Math.min(aOnlyWin, bOnlyWin);
    const logHalfPow = discordant * Math.log(0.5);
    const logNFact = logFactorial(discordant);
    let tail = 0;
    for (let i = 0; i <= minDiscordant; i++) {
      const logC = logNFact - logFactorial(i) - logFactorial(discordant - i);
      tail += Math.exp(logC + logHalfPow);
    }
    pValue = Math.min(1, 2 * tail);
  } else {
    pValue = Math.min(1, Math.max(0, erfcApprox(Math.sqrt(chiSquare / 2))));
  }

  return {
    bothWin,
    aOnlyWin,
    bOnlyWin,
    bothLose,
    discordantTotal: discordant,
    chiSquare,
    pValue,
    exactBinomialUsed,
    significantAt05: pValue < 0.05
  };
}

interface RawIterationRecord {
  games: number[][];
  drawn: number[];
  hits3PlusFlag: boolean;
  hits4PlusFlag: boolean;
  ternos: number;
  quadras: number;
  quinas: number;
  senas: number;
  maxHits: number;
  total3PlusTickets: number;
  pairCovPct: number;
  uniquePairs: number;
  tripleCovPct: number;
  uniqueTriples: number;
  gini: number;
  meanJaccard: number;
  avgSum: number;
  pctSum160to240: number;
  pctBalancedParity: number;
  avgDistinctQuadrants: number;
  pct3PlusConsecutive: number;
  maxOverlapBetweenTickets: number;
  ticketHitsCounts: Record<number, number>;
}

function computeFastPortfolioCoverageForBenchmark(games: number[][], maxNum: number = 60) {
  const n = games.length;
  const stride1 = maxNum + 1;
  const pairSeen = new Uint8Array(stride1 * stride1);
  const tripleSeen = maxNum <= 60 ? new Uint8Array(stride1 * stride1 * stride1) : null;
  const numFreq = new Int32Array(stride1);
  let uniquePairs = 0;
  let uniqueTriples = 0;
  let totalSlots = 0;

  for (let gIdx = 0; gIdx < n; gIdx++) {
    const g = games[gIdx];
    const len = g.length;
    totalSlots += len;
    for (let i = 0; i < len; i++) {
      const a = g[i];
      if (a >= 1 && a <= maxNum) numFreq[a]++;
      const rowOffset = a * stride1;
      for (let j = i + 1; j < len; j++) {
        const b = g[j];
        const pIdx = rowOffset + b;
        if (pairSeen[pIdx] === 0) {
          pairSeen[pIdx] = 1;
          uniquePairs++;
        }
        if (tripleSeen && len <= 9) {
          const ab = pIdx * stride1;
          for (let l = j + 1; l < len; l++) {
            const tIdx = ab + g[l];
            if (tripleSeen[tIdx] === 0) {
              tripleSeen[tIdx] = 1;
              uniqueTriples++;
            }
          }
        }
      }
    }
  }

  const freqs = Array.from(numFreq.subarray(1));
  freqs.sort((a, b) => a - b);
  let giniNum = 0;
  for (let i = 0; i < maxNum; i++) {
    giniNum += (2 * (i + 1) - maxNum - 1) * freqs[i];
  }
  const giniCoefficient = totalSlots > 0 ? giniNum / (maxNum * totalSlots) : 0;

  let jaccardSum = 0;
  let comparisons = 0;
  if (maxNum <= 60 && n > 1) {
    const loArr = new Uint32Array(n);
    const hiArr = new Uint32Array(n);
    for (let i = 0; i < n; i++) {
      const g = games[i];
      let lo = 0;
      let hi = 0;
      for (let k = 0; k < g.length; k++) {
        const b = g[k] - 1;
        if (b < 30) lo |= 1 << b;
        else hi |= 1 << (b - 30);
      }
      loArr[i] = lo >>> 0;
      hiArr[i] = hi >>> 0;
    }
    for (let i = 0; i < n; i++) {
      const lenA = games[i].length;
      const aLo = loArr[i];
      const aHi = hiArr[i];
      for (let j = i + 1; j < n; j++) {
        let x = (aLo & loArr[j]) >>> 0;
        x = x - ((x >>> 1) & 0x55555555);
        x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
        const popLo = (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;

        let y = (aHi & hiArr[j]) >>> 0;
        y = y - ((y >>> 1) & 0x55555555);
        y = (y & 0x33333333) + ((y >>> 2) & 0x33333333);
        const popHi = (((y + (y >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;

        const inter = popLo + popHi;
        const union = lenA + games[j].length - inter;
        if (union > 0) jaccardSum += inter / union;
        comparisons++;
      }
    }
  }

  const totalPossiblePairs = (maxNum * (maxNum - 1)) / 2;
  const totalPossibleTriples = (maxNum * (maxNum - 1) * (maxNum - 2)) / 6;

  return {
    uniquePairs,
    pairCoveragePct: totalPossiblePairs > 0 ? (uniquePairs / totalPossiblePairs) * 100 : 0,
    uniqueTriples,
    tripleCoveragePct: totalPossibleTriples > 0 ? (uniqueTriples / totalPossibleTriples) * 100 : 0,
    giniCoefficient,
    meanJaccard: comparisons > 0 ? jaccardSum / comparisons : 0
  };
}

function recordIteration(
  games: number[][],
  drawn: number[],
  precomputedCoverage?: ReturnType<typeof analyzePortfolioCoverage>,
  precomputedStruct?: ReturnType<typeof analyzePortfolioStructuralMetrics>
): RawIterationRecord {
  const cov = precomputedCoverage || computeFastPortfolioCoverageForBenchmark(games, 60);
  const st = precomputedStruct || analyzePortfolioStructuralMetrics(games);
  const evalDraw = evaluatePortfolioAgainstDraw(games, drawn);

  const drawnSet = new Set(drawn);
  const ticketHitsCounts: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  for (const g of games) {
    let h = 0;
    for (const n of g) if (drawnSet.has(n)) h++;
    const clamped = Math.min(6, h);
    ticketHitsCounts[clamped] = (ticketHitsCounts[clamped] || 0) + 1;
  }

  return {
    games,
    drawn,
    hits3PlusFlag: evalDraw.hasAny3Plus,
    hits4PlusFlag: evalDraw.hasAny4Plus,
    ternos: evalDraw.ternos,
    quadras: evalDraw.quadras,
    quinas: evalDraw.quinas,
    senas: evalDraw.senas,
    maxHits: evalDraw.maxHitsInPortfolio,
    total3PlusTickets: evalDraw.ternos + evalDraw.quadras + evalDraw.quinas + evalDraw.senas,
    pairCovPct: cov.pairCoveragePct,
    uniquePairs: cov.uniquePairs,
    tripleCovPct: cov.tripleCoveragePct,
    uniqueTriples: cov.uniqueTriples,
    gini: cov.giniCoefficient,
    meanJaccard: cov.meanJaccard,
    avgSum: st.avgSum,
    pctSum160to240: st.pctSum160to240,
    pctBalancedParity: st.pctBalancedParity,
    avgDistinctQuadrants: st.avgDistinctQuadrants,
    pct3PlusConsecutive: games.length > 0 ? (st.gamesWith3PlusConsecutive / games.length) * 100 : 0,
    maxOverlapBetweenTickets: st.maxOverlapBetweenTickets,
    ticketHitsCounts
  };
}

function aggregateStrategyRecords(
  strategyId: BenchmarkStrategyId,
  strategyName: string,
  records: RawIterationRecord[],
  ticketCount: number,
  betSize: number,
  ticketPrice: number
): StrategyBenchmarkMetrics {
  const n = records.length;
  const dist: Record<number, number> = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
  let sumUniquePairs = 0;
  let sumPairPct = 0;
  let sumUniqueTriples = 0;
  let sumTriplePct = 0;
  let sumGini = 0;
  let sumJaccard = 0;
  let sumAvgSum = 0;
  let sumPct160to240 = 0;
  let sumPctParity = 0;
  let sumQuad = 0;
  let sum3Cons = 0;
  let sumMaxOverlap = 0;

  let contests3Plus = 0;
  let contests4Plus = 0;
  let ternos = 0;
  let quadras = 0;
  let quinas = 0;
  let senas = 0;
  let maxHitsObserved = 0;
  let sumMaxHits = 0;

  for (const r of records) {
    sumUniquePairs += r.uniquePairs;
    sumPairPct += r.pairCovPct;
    sumUniqueTriples += r.uniqueTriples;
    sumTriplePct += r.tripleCovPct;
    sumGini += r.gini;
    sumJaccard += r.meanJaccard;
    sumAvgSum += r.avgSum;
    sumPct160to240 += r.pctSum160to240;
    sumPctParity += r.pctBalancedParity;
    sumQuad += r.avgDistinctQuadrants;
    sum3Cons += r.pct3PlusConsecutive;
    sumMaxOverlap += r.maxOverlapBetweenTickets;

    if (r.hits3PlusFlag) contests3Plus++;
    if (r.hits4PlusFlag) contests4Plus++;
    ternos += r.ternos;
    quadras += r.quadras;
    quinas += r.quinas;
    senas += r.senas;
    if (r.maxHits > maxHitsObserved) maxHitsObserved = r.maxHits;
    sumMaxHits += r.maxHits;

    for (let h = 0; h <= 6; h++) {
      dist[h] = (dist[h] || 0) + (r.ticketHitsCounts[h] || 0);
    }
  }

  const div = Math.max(1, n);
  const costPerContest = ticketCount * ticketPrice;
  return {
    strategyId,
    strategyName,
    simulationsCount: n,
    ticketCount,
    betSize,
    costPerContest,
    totalCost: costPerContest * n,
    avgUniquePairs: sumUniquePairs / div,
    avgPairCoveragePct: sumPairPct / div,
    avgUniqueTriples: sumUniqueTriples / div,
    avgTripleCoveragePct: sumTriplePct / div,
    avgGini: sumGini / div,
    avgMeanJaccard: sumJaccard / div,
    avgSum: sumAvgSum / div,
    pctSum160to240: sumPct160to240 / div,
    pctBalancedParity: sumPctParity / div,
    avgDistinctQuadrants: sumQuad / div,
    pct3PlusConsecutive: sum3Cons / div,
    avgMaxOverlap: sumMaxOverlap / div,
    contestsWith3Plus: contests3Plus,
    rate3PlusPct: n > 0 ? (contests3Plus / n) * 100 : 0,
    ci95_3Plus: wilsonConfidenceInterval(contests3Plus, n),
    contestsWith4Plus: contests4Plus,
    rate4PlusPct: n > 0 ? (contests4Plus / n) * 100 : 0,
    ci95_4Plus: wilsonConfidenceInterval(contests4Plus, n),
    ternos,
    quadras,
    quinas,
    senas,
    maxHitsObserved,
    avgMaxHitsPerDraw: sumMaxHits / div,
    hitDistribution: dist
  };
}

function buildPairedComparison(
  label: string,
  recordsA: RawIterationRecord[],
  recordsB: RawIterationRecord[]
): PairedComparisonStats {
  const n = Math.min(recordsA.length, recordsB.length);
  let bw3 = 0, aOnly3 = 0, bOnly3 = 0, bl3 = 0;
  let bw4 = 0, aOnly4 = 0, bOnly4 = 0, bl4 = 0;
  let a3Total = 0, b3Total = 0;

  const wdlMaxHits: WinDrawLossSummary = { aWins: 0, ties: 0, bWins: 0 };
  const wdlPrizes3PlusCount: WinDrawLossSummary = { aWins: 0, ties: 0, bWins: 0 };

  for (let i = 0; i < n; i++) {
    const a = recordsA[i];
    const b = recordsB[i];

    if (a.hits3PlusFlag) a3Total++;
    if (b.hits3PlusFlag) b3Total++;

    if (a.hits3PlusFlag && b.hits3PlusFlag) bw3++;
    else if (a.hits3PlusFlag && !b.hits3PlusFlag) aOnly3++;
    else if (!a.hits3PlusFlag && b.hits3PlusFlag) bOnly3++;
    else bl3++;

    if (a.hits4PlusFlag && b.hits4PlusFlag) bw4++;
    else if (a.hits4PlusFlag && !b.hits4PlusFlag) aOnly4++;
    else if (!a.hits4PlusFlag && b.hits4PlusFlag) bOnly4++;
    else bl4++;

    if (a.maxHits > b.maxHits) wdlMaxHits.aWins++;
    else if (b.maxHits > a.maxHits) wdlMaxHits.bWins++;
    else wdlMaxHits.ties++;

    if (a.total3PlusTickets > b.total3PlusTickets) wdlPrizes3PlusCount.aWins++;
    else if (b.total3PlusTickets > a.total3PlusTickets) wdlPrizes3PlusCount.bWins++;
    else wdlPrizes3PlusCount.ties++;
  }

  return {
    label,
    mcnemar3Plus: mcnemarTest(bw3, aOnly3, bOnly3, bl3),
    mcnemar4Plus: mcnemarTest(bw4, aOnly4, bOnly4, bl4),
    zTest3Plus: twoProportionZTest(a3Total, n, b3Total, n),
    wdlMaxHits,
    wdlPrizes3PlusCount
  };
}

/**
 * Executa benchmark pareado entre Estratégia Híbrida, Cobertura Combinatória Pura
 * e Carteira Aleatória em N simulações (padrão 50) com orçamento e sorteios idênticos.
 */
export async function runThreeWayPairedBenchmark(options?: {
  simulationsCount?: number;
  ticketCount?: number;
  betSize?: number;
  baseSeed?: number;
  candidatesPerTicket?: number;
  ticketPrice?: number;
  onProgress?: (completed: number, total: number) => void;
}): Promise<ThreeWayBenchmarkReport> {
  const simulationsCount = Math.max(10, Math.min(300, Math.trunc(options?.simulationsCount ?? 50)));
  const ticketCount = Math.max(5, Math.min(200, Math.trunc(options?.ticketCount ?? 78)));
  const betSize = Math.max(6, Math.min(10, Math.trunc(options?.betSize ?? 6)));
  const ticketPrice = options?.ticketPrice ?? 5.0;
  const candidatesPerTicket = options?.candidatesPerTicket ?? 200;
  const baseSeed =
    options?.baseSeed ??
    deriveDeterministicSeed({
      contestNumber: 3070,
      portfolioSize: ticketCount,
      betSize,
      salt: 50021
    });

  const hybridRecords: RawIterationRecord[] = [];
  const pureRecords: RawIterationRecord[] = [];
  const randomRecords: RawIterationRecord[] = [];
  const preview: ThreeWayBenchmarkReport['sampleDrawsPreview'] = [];

  for (let i = 0; i < simulationsCount; i++) {
    const iterHybridSeed = deriveDeterministicSeed({
      contestNumber: 4000 + i,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed
    });
    const iterRandomSeed = deriveDeterministicSeed({
      contestNumber: 9000 + i,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed + 77
    });
    const iterDrawSeed = deriveDeterministicSeed({
      contestNumber: 15000 + i,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed + 991
    });

    const hybridRes = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterHybridSeed,
      candidatesPerTicket
    });

    const pureGames = generateCombinatorialPortfolio(ticketCount, {
      betSize,
      maxNum: 60,
      useStructuralPlausibility: false,
      candidatesPerTicket: Math.min(candidatesPerTicket, 180)
    });

    const randRng = new SeededRng(iterRandomSeed);
    const randomGames = generateRandomDistinctPortfolio(ticketCount, betSize, 60, () => randRng.next());

    // Sorteio simulado gerado estritamente APÓS as 3 carteiras com RNG independente
    const drawRng = new SeededRng(iterDrawSeed);
    const simulatedDraw = drawRandomTicket(6, 60, () => drawRng.next());

    const hRec = recordIteration(hybridRes.games, simulatedDraw, hybridRes.coverage, hybridRes.structuralMetrics);
    const pRec = recordIteration(pureGames, simulatedDraw);
    const rRec = recordIteration(randomGames, simulatedDraw);

    hybridRecords.push(hRec);
    pureRecords.push(pRec);
    randomRecords.push(rRec);

    if (preview.length < 10) {
      preview.push({
        index: i + 1,
        draw: simulatedDraw,
        hybridMaxHits: hRec.maxHits,
        pureMaxHits: pRec.maxHits,
        randomMaxHits: rRec.maxHits
      });
    }

    if (options?.onProgress && (i % 5 === 4 || i === simulationsCount - 1)) {
      options.onProgress(i + 1, simulationsCount);
    }
    if (i % 5 === 4) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  return {
    kind: 'synthetic_paired',
    executedAt: Date.now(),
    baseSeed,
    simulationsCount,
    ticketCount,
    betSize,
    ticketPrice,
    hybrid: aggregateStrategyRecords('hybrid_combinatorial', 'Estratégia Híbrida', hybridRecords, ticketCount, betSize, ticketPrice),
    pureCombinatorial: aggregateStrategyRecords('combinatorial_cover', 'Cobertura Combinatória Pura', pureRecords, ticketCount, betSize, ticketPrice),
    randomBaseline: aggregateStrategyRecords('random_distinct', 'Carteira Aleatória Pareada', randomRecords, ticketCount, betSize, ticketPrice),
    comparisons: {
      hybridVsRandom: buildPairedComparison('Estratégia Híbrida vs Aleatória', hybridRecords, randomRecords),
      hybridVsPure: buildPairedComparison('Estratégia Híbrida vs Cobertura Pura', hybridRecords, pureRecords),
      pureVsRandom: buildPairedComparison('Cobertura Pura vs Aleatória', pureRecords, randomRecords)
    },
    sampleDrawsPreview: preview
  };
}

/**
 * Executa Backtest Cronológico Walk-Forward utilizando exclusivamente os concursos
 * oficiais disponíveis no arquivo histórico local (em ordem crescente de concurso),
 * garantindo causalidade estrita (apenas concursos < t são conhecidos em t).
 */
export async function runChronologicalPortfolioBacktest(options?: {
  ticketCount?: number;
  betSize?: number;
  ticketPrice?: number;
  baseSeed?: number;
  maxContests?: number;
  candidatesPerTicket?: number;
  latestOfficialDraw?: OfficialDrawResult;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}): Promise<ChronologicalBacktestReport> {
  const ticketCount = Math.max(5, Math.min(200, Math.trunc(options?.ticketCount ?? 78)));
  const betSize = Math.max(6, Math.min(10, Math.trunc(options?.betSize ?? 6)));
  const ticketPrice = options?.ticketPrice ?? 5.0;
  const baseSeed =
    options?.baseSeed ??
    deriveDeterministicSeed({
      contestNumber: 3010,
      portfolioSize: ticketCount,
      betSize,
      salt: 88211
    });

  // getHistoricalDrawsForBacktest retorna ordem decrescente; invertemos para ordem cronológica estrita
  const allDesc = getHistoricalDrawsForBacktest('megasena', options?.latestOfficialDraw);
  const allAsc = [...allDesc].sort((a, b) => a.contest - b.contest);
  const totalAvailableInArchive = allAsc.length;
  const limit = Math.max(5, Math.min(totalAvailableInArchive, options?.maxContests ?? totalAvailableInArchive));
  const startIdx = allAsc.length - limit;
  const targetWindow = allAsc.slice(startIdx);
  const candidatesPerTicket =
    options?.candidatesPerTicket ??
    (limit > 300 ? (ticketCount > 30 ? 48 : 80) : 160);

  const hybridRecords: RawIterationRecord[] = [];
  const pureRecords: RawIterationRecord[] = [];
  const randomRecords: RawIterationRecord[] = [];
  const timeline: ChronologicalBacktestReport['perContestTimeline'] = [];

  let lastYieldMs = typeof performance !== 'undefined' ? performance.now() : Date.now();

  for (let i = 0; i < targetWindow.length; i++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Backtest cancelado pelo usuário', 'AbortError');
    }

    const draw = targetWindow[i];
    // Garantia causal explícita: priorDrawsCount conta apenas concursos anteriores (< draw.contest)
    const priorDrawsCount = startIdx + i;

    const iterHybridSeed = deriveDeterministicSeed({
      contestNumber: draw.contest,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed + priorDrawsCount
    });
    const iterRandomSeed = deriveDeterministicSeed({
      contestNumber: draw.contest,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed + 503 + priorDrawsCount
    });

    const hybridRes = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterHybridSeed,
      candidatesPerTicket
    });

    const pureGames = generateCombinatorialPortfolio(ticketCount, {
      betSize,
      maxNum: 60,
      useStructuralPlausibility: false,
      candidatesPerTicket: Math.min(candidatesPerTicket, 160)
    });

    const randRng = new SeededRng(iterRandomSeed);
    const randomGames = generateRandomDistinctPortfolio(ticketCount, betSize, 60, () => randRng.next());

    const hRec = recordIteration(hybridRes.games, draw.numbers, hybridRes.coverage, hybridRes.structuralMetrics);
    const pRec = recordIteration(pureGames, draw.numbers);
    const rRec = recordIteration(randomGames, draw.numbers);

    hybridRecords.push(hRec);
    pureRecords.push(pRec);
    randomRecords.push(rRec);

    timeline.push({
      contest: draw.contest,
      date: draw.date,
      drawnNumbers: draw.numbers,
      hybridMaxHits: hRec.maxHits,
      hybridTernos: hRec.ternos,
      hybridQuadrasPlus: hRec.quadras + hRec.quinas + hRec.senas,
      pureMaxHits: pRec.maxHits,
      pureTernos: pRec.ternos,
      pureQuadrasPlus: pRec.quadras + pRec.quinas + pRec.senas,
      randomMaxHits: rRec.maxHits,
      randomTernos: rRec.ternos,
      randomQuadrasPlus: rRec.quadras + rRec.quinas + rRec.senas
    });

    const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (i === 0 || i === targetWindow.length - 1 || nowMs - lastYieldMs >= 32) {
      if (options?.onProgress) {
        options.onProgress(i + 1, targetWindow.length);
      }
      lastYieldMs = nowMs;
      if (i < targetWindow.length - 1) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
  }

  return {
    kind: 'chronological_walk_forward',
    executedAt: Date.now(),
    baseSeed,
    contestsEvaluated: targetWindow.length,
    totalAvailableInArchive,
    startContest: targetWindow[0]?.contest ?? 0,
    endContest: targetWindow[targetWindow.length - 1]?.contest ?? 0,
    ticketCount,
    betSize,
    ticketPrice,
    historicalPrizesAvailable: false,
    historicalLimitationNote: `A base histórica local contém as dezenas sorteadas de ${totalAvailableInArchive.toLocaleString('pt-BR')} concursos detalhados (#${allAsc[0]?.contest ?? 1}–#${allAsc[allAsc.length - 1]?.contest ?? 3087}), com janela avaliada de ${targetWindow.length.toLocaleString('pt-BR')} concursos (#${targetWindow[0]?.contest ?? 1}–#${targetWindow[targetWindow.length - 1]?.contest ?? 3087}), sem tabela histórica de valores pagos por faixa (Quadra/Quina/Sena). Por integridade financeira, apenas o custo real das apostas é contabilizado e nenhum prêmio médio fictício é inventado.`,
    hybrid: aggregateStrategyRecords('hybrid_combinatorial', 'Estratégia Híbrida', hybridRecords, ticketCount, betSize, ticketPrice),
    pureCombinatorial: aggregateStrategyRecords('combinatorial_cover', 'Cobertura Combinatória Pura', pureRecords, ticketCount, betSize, ticketPrice),
    randomBaseline: aggregateStrategyRecords('random_distinct', 'Carteira Aleatória Pareada', randomRecords, ticketCount, betSize, ticketPrice),
    comparisons: {
      hybridVsRandom: buildPairedComparison('Estratégia Híbrida vs Aleatória', hybridRecords, randomRecords),
      hybridVsPure: buildPairedComparison('Estratégia Híbrida vs Cobertura Pura', hybridRecords, pureRecords),
      pureVsRandom: buildPairedComparison('Cobertura Pura vs Aleatória', pureRecords, randomRecords)
    },
    perContestTimeline: timeline
  };
}

/**
 * Backtest Cronológico Walk-Forward Comparativo A/B/C/D para avaliar o impacto real
 * dos indicadores históricos de Ternos e Quadras na Estratégia Híbrida, com causalidade
 * estrita (< t) e atualização incremental do índice histórico sem vazamento de dados futuros.
 */
export async function runHistoricalFactorWalkForwardComparison(options?: {
  ticketCount?: number;
  betSize?: number;
  ticketPrice?: number;
  baseSeed?: number;
  maxContests?: number;
  candidatesPerTicket?: number;
  recentWindowSize?: RecentHistoryWindowSize;
  enableRecentAnalysis?: boolean;
  penalizeReincidence?: boolean;
  latestOfficialDraw?: OfficialDrawResult;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}): Promise<HistoricalABCDFactorsReport> {
  const ticketCount = Math.max(5, Math.min(200, Math.trunc(options?.ticketCount ?? 10)));
  const betSize = Math.max(6, Math.min(10, Math.trunc(options?.betSize ?? 6)));
  const ticketPrice = options?.ticketPrice ?? 5.0;
  const recentWindowSize: RecentHistoryWindowSize = options?.recentWindowSize ?? 62;
  const enableRecentAnalysis = options?.enableRecentAnalysis ?? true;
  const penalizeReincidence = options?.penalizeReincidence ?? true;
  const baseSeed =
    options?.baseSeed ??
    deriveDeterministicSeed({
      contestNumber: 3087,
      portfolioSize: ticketCount,
      betSize,
      salt: 91573
    });

  const allDesc = getHistoricalDrawsForBacktest('megasena', options?.latestOfficialDraw);
  const allAsc = [...allDesc].sort((a, b) => a.contest - b.contest);
  const totalAvailableInArchive = allAsc.length;
  const limit = Math.max(5, Math.min(totalAvailableInArchive, options?.maxContests ?? Math.min(200, totalAvailableInArchive)));
  // Garante mínimo de concursos de aquecimento causal se limit < totalAvailableInArchive
  const startIdx = Math.max(0, allAsc.length - limit);
  const targetWindow = allAsc.slice(startIdx);
  const candidatesPerTicket =
    options?.candidatesPerTicket ??
    (limit > 300 ? (ticketCount > 30 ? 48 : 80) : 140);

  // Pré-popula índice causal estritamente com concursos anteriores a startIdx
  const causalIndex = createEmptyHistoricalIndex();
  for (let p = 0; p < startIdx; p++) {
    appendDrawToHistoricalIndex(causalIndex, {
      contest: allAsc[p].contest,
      date: allAsc[p].date,
      numbers: allAsc[p].numbers
    });
  }

  const recsA: RawIterationRecord[] = [];
  const recsB: RawIterationRecord[] = [];
  const recsC: RawIterationRecord[] = [];
  const recsD: RawIterationRecord[] = [];

  const statsAcc = {
    A: { unseenT: 0, unseenQ: 0, freqT: 0, freqQ: 0, timeMs: 0 },
    B: { unseenT: 0, unseenQ: 0, freqT: 0, freqQ: 0, timeMs: 0 },
    C: { unseenT: 0, unseenQ: 0, freqT: 0, freqQ: 0, timeMs: 0 },
    D: { unseenT: 0, unseenQ: 0, freqT: 0, freqQ: 0, timeMs: 0 }
  };

  const cfgA = {
    enableTernoAnalysis: false,
    enableQuadraAnalysis: false,
    enableRecentAnalysis: false,
    recentWindowSize,
    ternoWeightPct: 55,
    quadraWeightPct: 45,
    penalizeReincidence
  };
  const cfgB = {
    enableTernoAnalysis: true,
    enableQuadraAnalysis: false,
    enableRecentAnalysis,
    recentWindowSize,
    ternoWeightPct: 100,
    quadraWeightPct: 0,
    penalizeReincidence
  };
  const cfgC = {
    enableTernoAnalysis: false,
    enableQuadraAnalysis: true,
    enableRecentAnalysis,
    recentWindowSize,
    ternoWeightPct: 0,
    quadraWeightPct: 100,
    penalizeReincidence
  };
  const cfgD = {
    enableTernoAnalysis: true,
    enableQuadraAnalysis: true,
    enableRecentAnalysis,
    recentWindowSize,
    ternoWeightPct: 55,
    quadraWeightPct: 45,
    penalizeReincidence
  };

  const evalPerf = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  let lastYieldMs = evalPerf();

  for (let i = 0; i < targetWindow.length; i++) {
    if (options?.signal?.aborted) {
      throw new DOMException('Backtest A/B/C/D cancelado pelo usuário', 'AbortError');
    }

    const draw = targetWindow[i];
    const priorCount = startIdx + i;
    const iterSeed = deriveDeterministicSeed({
      contestNumber: draw.contest,
      portfolioSize: ticketCount,
      betSize,
      salt: baseSeed + priorCount
    });

    // A: Híbrida sem indicadores históricos
    const t0 = evalPerf();
    const resA = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterSeed,
      candidatesPerTicket,
      historicalExclusionMode: 'off',
      historicalScoring: cfgA,
      historicalIndex: causalIndex
    });
    statsAcc.A.timeMs += evalPerf() - t0;

    // B: Híbrida + Ternos
    const t1 = evalPerf();
    const resB = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterSeed,
      candidatesPerTicket,
      historicalExclusionMode: 'off',
      historicalScoring: cfgB,
      historicalIndex: causalIndex
    });
    statsAcc.B.timeMs += evalPerf() - t1;

    // C: Híbrida + Quadras
    const t2 = evalPerf();
    const resC = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterSeed,
      candidatesPerTicket,
      historicalExclusionMode: 'off',
      historicalScoring: cfgC,
      historicalIndex: causalIndex
    });
    statsAcc.C.timeMs += evalPerf() - t2;

    // D: Híbrida + Ternos & Quadras (55/45)
    const t3 = evalPerf();
    const resD = generateHybridCoveragePortfolio({
      portfolioSize: ticketCount,
      betSize,
      maxNum: 60,
      seed: iterSeed,
      candidatesPerTicket,
      historicalExclusionMode: 'off',
      historicalScoring: cfgD,
      historicalIndex: causalIndex
    });
    statsAcc.D.timeMs += evalPerf() - t3;

    // Métricas históricas pré-sorteio estritamente causais (< t)
    const repA = analyzePortfolioHistoricalReport(resA.games, causalIndex, cfgD);
    const repB = resB.historicalReport || analyzePortfolioHistoricalReport(resB.games, causalIndex, cfgB);
    const repC = resC.historicalReport || analyzePortfolioHistoricalReport(resC.games, causalIndex, cfgC);
    const repD = resD.historicalReport || analyzePortfolioHistoricalReport(resD.games, causalIndex, cfgD);

    statsAcc.A.unseenT += repA.pctUnseenTernos;
    statsAcc.A.unseenQ += repA.pctUnseenQuadras;
    statsAcc.A.freqT += repA.avgTernoHistoricalFreq;
    statsAcc.A.freqQ += repA.avgQuadraHistoricalFreq;

    statsAcc.B.unseenT += repB.pctUnseenTernos;
    statsAcc.B.unseenQ += repB.pctUnseenQuadras;
    statsAcc.B.freqT += repB.avgTernoHistoricalFreq;
    statsAcc.B.freqQ += repB.avgQuadraHistoricalFreq;

    statsAcc.C.unseenT += repC.pctUnseenTernos;
    statsAcc.C.unseenQ += repC.pctUnseenQuadras;
    statsAcc.C.freqT += repC.avgTernoHistoricalFreq;
    statsAcc.C.freqQ += repC.avgQuadraHistoricalFreq;

    statsAcc.D.unseenT += repD.pctUnseenTernos;
    statsAcc.D.unseenQ += repD.pctUnseenQuadras;
    statsAcc.D.freqT += repD.avgTernoHistoricalFreq;
    statsAcc.D.freqQ += repD.avgQuadraHistoricalFreq;

    recsA.push(recordIteration(resA.games, draw.numbers, resA.coverage, resA.structuralMetrics));
    recsB.push(recordIteration(resB.games, draw.numbers, resB.coverage, resB.structuralMetrics));
    recsC.push(recordIteration(resC.games, draw.numbers, resC.coverage, resC.structuralMetrics));
    recsD.push(recordIteration(resD.games, draw.numbers, resD.coverage, resD.structuralMetrics));

    // Atualiza índice incremental APÓS avaliar o concurso t (causalidade estrita)
    appendDrawToHistoricalIndex(causalIndex, {
      contest: draw.contest,
      date: draw.date,
      numbers: draw.numbers
    });

    const nowMs = evalPerf();
    if (i === 0 || i === targetWindow.length - 1 || nowMs - lastYieldMs >= 32) {
      if (options?.onProgress) {
        options.onProgress(i + 1, targetWindow.length);
      }
      lastYieldMs = nowMs;
      if (i < targetWindow.length - 1) {
        await new Promise<void>(resolve => setTimeout(resolve, 0));
      }
    }
  }

  const div = Math.max(1, targetWindow.length);
  const buildVariant = (
    variantId: HistoricalFactorVariantId,
    strategyName: string,
    records: RawIterationRecord[],
    acc: { unseenT: number; unseenQ: number; freqT: number; freqQ: number; timeMs: number }
  ): HistoricalFactorVariantMetrics => {
    const base = aggregateStrategyRecords('hybrid_combinatorial', strategyName, records, ticketCount, betSize, ticketPrice);
    return {
      ...base,
      variantId,
      avgUnseenTernosPct: acc.unseenT / div,
      avgUnseenQuadrasPct: acc.unseenQ / div,
      avgTernoHistoricalFreq: acc.freqT / div,
      avgQuadraHistoricalFreq: acc.freqQ / div,
      avgExecutionMsPerContest: acc.timeMs / div
    };
  };

  const varA = buildVariant('A_no_hist', 'A: Híbrida (Sem Hist. T/Q)', recsA, statsAcc.A);
  const varB = buildVariant('B_ternos_only', 'B: Híbrida + Ternos', recsB, statsAcc.B);
  const varC = buildVariant('C_quadras_only', 'C: Híbrida + Quadras', recsC, statsAcc.C);
  const varD = buildVariant('D_integrated_55_45', 'D: Híbrida + T/Q (55/45)', recsD, statsAcc.D);

  const cmpDvsA = buildPairedComparison('D (Ternos+Quadras) vs A (Sem Hist.)', recsD, recsA);
  const cmpBvsA = buildPairedComparison('B (Ternos) vs A (Sem Hist.)', recsB, recsA);
  const cmpCvsA = buildPairedComparison('C (Quadras) vs A (Sem Hist.)', recsC, recsA);
  const cmpDvsB = buildPairedComparison('D (Ternos+Quadras) vs B (Ternos)', recsD, recsB);

  const covDiffPairs = varD.avgPairCoveragePct - varA.avgPairCoveragePct;
  const unseenTDiff = varD.avgUnseenTernosPct - varA.avgUnseenTernosPct;
  const unseenQDiff = varD.avgUnseenQuadrasPct - varA.avgUnseenQuadrasPct;
  const rateDiff3 = varD.rate3PlusPct - varA.rate3PlusPct;

  const scientificConclusion = `Em ${targetWindow.length} concursos avaliados com causalidade estrita (< t), a integração Ternos+Quadras (D) manteve a cobertura combinatória de pares em ${varD.avgPairCoveragePct.toFixed(1)}% (Δ ${covDiffPairs >= 0 ? '+' : ''}${covDiffPairs.toFixed(2)} p.p. vs A), elevou grupos inéditos em ${unseenTDiff >= 0 ? '+' : ''}${unseenTDiff.toFixed(1)} p.p. (ternos) e ${unseenQDiff >= 0 ? '+' : ''}${unseenQDiff.toFixed(2)} p.p. (quadras) e obteve ${varD.rate3PlusPct.toFixed(1)}% de concursos com 3+ acertos vs ${varA.rate3PlusPct.toFixed(1)}% na linha de base A (Δ ${rateDiff3 >= 0 ? '+' : ''}${rateDiff3.toFixed(2)} p.p., McNemar p=${cmpDvsA.mcnemar3Plus.pValue.toFixed(4)}). ${cmpDvsA.mcnemar3Plus.significantAt05 ? 'Houve diferença estatística nominal (p < 0,05) na amostra testada.' : 'Como esperado em sorteios aleatórios independentes, não há ganho preditivo estatisticamente significativo (p ≥ 0,05); os indicadores atuam como critério descritivo de diversificação sem prejuízo à cobertura.'}`;

  return {
    kind: 'historical_abcd_walk_forward',
    executedAt: Date.now(),
    baseSeed,
    contestsEvaluated: targetWindow.length,
    totalAvailableInArchive,
    startContest: targetWindow[0]?.contest ?? 0,
    endContest: targetWindow[targetWindow.length - 1]?.contest ?? 0,
    ticketCount,
    betSize,
    ticketPrice,
    recentWindowSize,
    enableRecentAnalysis,
    historicalPrizesAvailable: false,
    historicalLimitationNote: `A base local arquivada registra os números sorteados de ${totalAvailableInArchive.toLocaleString('pt-BR')} concursos sem tabela de rateio de prêmios em R$ por faixa. Os custos reais das apostas são contabilizados integralmente e nenhum prêmio fictício é estimado.`,
    scientificConclusion,
    variants: {
      A_no_hist: varA,
      B_ternos_only: varB,
      C_quadras_only: varC,
      D_integrated_55_45: varD
    },
    comparisons: {
      dVsA: cmpDvsA,
      bVsA: cmpBvsA,
      cVsA: cmpCvsA,
      dVsB: cmpDvsB
    }
  };
}
