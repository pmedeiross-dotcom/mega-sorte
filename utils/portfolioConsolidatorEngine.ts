/**
 * CONSOLIDADOR INTELIGENTE DE CARTEIRAS — Camada 2 de Otimização Combinatória e Estatística
 *
 * Reúne combinações geradas pelos motores originais do Mega-Sorte (sem duplicá-los),
 * normaliza e desduplica preservando todas as origens, aplica filtro configurável de soma,
 * avalia rankings independentes (Base Oficial vs Base de Candidatos) cobrindo Duques C(60,2),
 * Ternos C(60,3) e Quadras C(60,4), seleciona por valor marginal dinâmico, executa
 * recomposição inteligente opcional e refina a carteira global via busca local / Simulated Annealing.
 *
 * Nota matemática: frequência histórica é exclusivamente descritiva para diversificação;
 * não altera a probabilidade matemática de nenhum sorteio futuro.
 */

import type {
  Bet,
  CandidateOriginRecord,
  ConsolidatedCandidate,
  ConsolidatorCandidateInput,
  ConsolidatorConfig,
  ConsolidatorScoreBreakdown,
  ConsolidatorSourceId,
  ConsolidatorWeights,
  GeneratorLogic,
  HistoricalExclusionMode,
  HistoricalFrequencyOrientation,
  OfficialDrawResult,
  RecentHistoryWindowSize,
  SumFilterMode
} from '../types';
import {
  analyzePortfolioCoverage,
  drawRandomTicket,
  evaluatePortfolioAgainstDraw,
  generateCombinatorialPortfolio,
  PortfolioCoverageMetrics,
  PortfolioDrawEvaluation
} from './portfolioOptimizer';
import {
  analyzePortfolioStructuralMetrics,
  createExplicitRandomSeed,
  deriveDeterministicSeed,
  generateHybridCoveragePortfolio,
  PortfolioStructuralMetrics,
  SeededRng
} from './hybridCoverageStrategy';
import { generateGameWithRules, generatePortfolioWithRules } from './lotteryRules';
import { generateBatchLuckyNumbersWithAI } from '../services/geminiService';
import { createHistoricalPredicate } from './historicalExclusion';
import {
  analyzeGameTernosAndQuadras,
  analyzePortfolioHistoricalReport,
  appendDrawToHistoricalIndex,
  C1,
  C2,
  C3,
  C4,
  createEmptyHistoricalIndex,
  DEFAULT_HISTORICAL_SCORING_CONFIG,
  GameTernoQuadraReport,
  getMegaSenaHistoricalIndex,
  getRecentWindowCounts,
  HIGH_FREQ_QUADRA_THRESHOLD,
  HIGH_FREQ_TERNO_THRESHOLD,
  HistoricalTernoQuadraIndex,
  PortfolioHistoricalAggregateSummary,
  QuadraHistoricalRecord,
  RecentWindowCacheEntry,
  TernoHistoricalRecord,
  TOTAL_POSSIBLE_TERNOS,
  tripleCombinadicRank
} from './historicalTernoQuadraEngine';
import {
  analyzeGameDuques,
  buildHistoricalDuqueIndex,
  DuqueHistoricalRecord,
  DuqueUniverseSummary,
  GameDuquesMetrics,
  getDuqueUniverseSummary,
  getRecentDuqueArray,
  HistoricalDuqueIndex,
  pairCombinadicRank,
  TOTAL_POSSIBLE_DUQUES,
  unrankPair
} from './historicalDuqueEngine';
import { getHistoricalDrawsForBacktest } from './backtestingEngine';
import { getQuadrant } from './megaSenaOfficialStats';
import { BET_COST_BY_SIZE_MEGA } from './probabilityEngine';

// ============================================================================
// CONSTANTES, METADADOS E DEFAULTS
// ============================================================================

export const DEFAULT_CONSOLIDATOR_WEIGHTS: ConsolidatorWeights = {
  unseenPairsPct: 25,
  unseenTriplesPct: 25,
  numberBalancePct: 15,
  duquesHistoryPct: 10,
  ternosHistoryPct: 10,
  quadrasHistoryPct: 5,
  structuralSumPct: 5,
  redundancyPenaltyPct: 5
};

export interface ConsolidatorSourceMeta {
  id: ConsolidatorSourceId;
  label: string;
  shortLabel: string;
  category: 'combinatorial' | 'ai' | 'rules' | 'lab' | 'user';
  description: string;
}

export const CONSOLIDATOR_SOURCE_CATALOG: ConsolidatorSourceMeta[] = [
  {
    id: 'hybrid_combinatorial',
    label: 'Estratégia Híbrida',
    shortLabel: 'Híbrida',
    category: 'combinatorial',
    description: 'Cobertura de pares/trincas com equilíbrio estrutural suave'
  },
  {
    id: 'combinatorial_cover',
    label: 'Cobertura Anti-Colisão',
    shortLabel: 'Cobertura',
    category: 'combinatorial',
    description: 'Minimização de sobreposição e máxima dispersão combinatória'
  },
  {
    id: 'ai',
    label: 'IA Gemini',
    shortLabel: 'IA Gemini',
    category: 'ai',
    description: 'Sugestões geradas via inteligência artificial integrando último concurso'
  },
  {
    id: 'smart_rules',
    label: 'Regras Estatísticas',
    shortLabel: 'Regras',
    category: 'rules',
    description: 'Motor estatístico com soma, paridade, moldura e ciclos'
  },
  {
    id: 'balanced',
    label: 'Padrão Ouro (Lab)',
    shortLabel: 'Padrão Ouro',
    category: 'lab',
    description: 'Multi-objetivo Pareto + Poisson + Moldura/Centro'
  },
  {
    id: 'momentum',
    label: 'Momentum Recente (Lab)',
    shortLabel: 'Momentum',
    category: 'lab',
    description: 'Decaimento exponencial e tendência recente'
  },
  {
    id: 'cycle_delay',
    label: 'Pressão & Ciclo (Lab)',
    shortLabel: 'Pressão/Ciclo',
    category: 'lab',
    description: 'Z-score de atraso e dezenas pendentes do ciclo'
  },
  {
    id: 'cooccurrence',
    label: 'Afinidade de Duques (Lab)',
    shortLabel: 'Duques Lab',
    category: 'lab',
    description: 'Coocorrência de pares com lift positivo histórico'
  },
  {
    id: 'entropy_shannon',
    label: 'Entropia de Shannon (Lab)',
    shortLabel: 'Entropia',
    category: 'lab',
    description: 'Dispersão uniforme de máxima entropia no volante'
  },
  {
    id: 'saved_bets',
    label: 'Apostas Salvas do Usuário',
    shortLabel: 'Salvos',
    category: 'user',
    description: 'Inclui combinações compatíveis já salvas no histórico'
  }
];

export function getConsolidatorSourceLabel(id: ConsolidatorSourceId): string {
  return CONSOLIDATOR_SOURCE_CATALOG.find(s => s.id === id)?.label || id;
}

export function getDefaultConsolidatorSumRange(betSize: number): { minSum: number; maxSum: number } {
  const n = Math.max(6, Math.min(15, Math.trunc(betSize)));
  if (n === 6) {
    return { minSum: 160, maxSum: 240 };
  }
  const theoreticalMin = (n * (n + 1)) / 2;
  const theoreticalMax = (n * (121 - n)) / 2;
  const scaledMin = Math.max(theoreticalMin, Math.round((160 * n) / 6));
  const scaledMax = Math.min(theoreticalMax, Math.round((240 * n) / 6));
  return { minSum: scaledMin, maxSum: scaledMax };
}

export function createDefaultConsolidatorConfig(
  overrides?: Partial<ConsolidatorConfig>
): ConsolidatorConfig {
  const betSize = Math.max(6, Math.min(15, Math.trunc(overrides?.betSize ?? 6)));
  const sumRange = getDefaultConsolidatorSumRange(betSize);
  return {
    selectedSources: overrides?.selectedSources ?? [
      'hybrid_combinatorial',
      'combinatorial_cover',
      'smart_rules',
      'balanced',
      'momentum',
      'cycle_delay',
      'cooccurrence',
      'entropy_shannon'
    ],
    candidatesPerSource: overrides?.candidatesPerSource ?? 15,
    targetPortfolioSize: overrides?.targetPortfolioSize ?? 12,
    betSize,
    sumFilterMode: overrides?.sumFilterMode ?? 'mandatory',
    minSum: overrides?.minSum ?? sumRange.minSum,
    maxSum: overrides?.maxSum ?? sumRange.maxSum,
    enableDuquesHistory: overrides?.enableDuquesHistory ?? true,
    enableTernosHistory: overrides?.enableTernosHistory ?? true,
    enableQuadrasHistory: overrides?.enableQuadrasHistory ?? true,
    recentWindowSize: overrides?.recentWindowSize ?? 62,
    frequencyOrientation: overrides?.frequencyOrientation ?? 'balanced',
    enableRecomposition: overrides?.enableRecomposition ?? true,
    recompositionMaxCandidates: overrides?.recompositionMaxCandidates ?? 60,
    enableGlobalOptimization: overrides?.enableGlobalOptimization ?? true,
    globalOptimizationIterations: overrides?.globalOptimizationIterations ?? 180,
    historicalExclusionMode: overrides?.historicalExclusionMode ?? 'off',
    seed: overrides?.seed ?? createExplicitRandomSeed(),
    targetContest: overrides?.targetContest ?? 3090,
    weights: {
      ...DEFAULT_CONSOLIDATOR_WEIGHTS,
      ...(overrides?.weights || {})
    }
  };
}

// ============================================================================
// ESTRUTURAS DE SAÍDA & RELATÓRIOS
// ============================================================================

export interface CandidatePoolStats {
  totalCandidates: number;
  numberFreqs: Uint32Array; // índice 1..60
  pairFreqs: Uint32Array; // 1770
  tripleFreqs: Uint16Array; // 34220
  maxNumberFreq: number;
  maxPairFreq: number;
  topDezenas: Array<{ number: number; count: number; pctOfPool: number }>;
  topDuques: Array<{ numbers: [number, number]; count: number; pctOfPool: number }>;
}

export interface CandidatePoolGameMetrics {
  avgNumberRepetitionInPool: number;
  avgPairRepetitionInPool: number;
  recurrentDuquesInPoolCount: number;
  recurrentTernosInPoolCount: number;
  overlapWithPortfolioAvg: number;
  overlapWithPortfolioMax: number;
}

export interface ConsolidatorGameReport {
  rank: number;
  candidate: ConsolidatedCandidate;
  scoreBreakdown: ConsolidatorScoreBreakdown;
  marginalNewPairs: number;
  marginalNewTriples: number;
  bandCounts: [number, number, number, number, number, number]; // 01-10 .. 51-60
  duquesSummary: GameDuquesMetrics;
  ternosQuadrasReport: GameTernoQuadraReport;
  duqueDetails?: DuqueHistoricalRecord[];
  tripleDetails?: TernoHistoricalRecord[];
  quadraDetails?: QuadraHistoricalRecord[];
  poolMetrics: CandidatePoolGameMetrics;
  explanation: string;
}

export interface SourceContributionStat {
  sourceId: ConsolidatorSourceId;
  label: string;
  rawSupplied: number;
  survivedFilter: number;
  selectedFinal: number;
  sharePct: number;
}

export interface ConsolidatorResult {
  executedAt: number;
  config: ConsolidatorConfig;
  seedUsed: number;
  targetContest: number;
  pipelineStats: {
    initialCandidatesCount: number;
    invalidDiscardedCount: number;
    postDedupCount: number;
    duplicatesMergedCount: number;
    eliminatedBySumCount: number;
    outsideSumSoftCount: number;
    recomposedGeneratedCount: number;
    evaluatedCount: number;
    selectedCount: number;
    recomposedSelectedCount: number;
    allEliminatedBySumWarning: boolean;
    pipelineExecutionMs: number;
  };
  sourceContributions: SourceContributionStat[];
  selectedGames: ConsolidatorGameReport[];
  gamesNumbers: number[][];
  coverage: PortfolioCoverageMetrics;
  structuralMetrics: PortfolioStructuralMetrics;
  historicalReport: PortfolioHistoricalAggregateSummary;
  duqueUniverseSummary: DuqueUniverseSummary;
  duquesAggregate: {
    avgNever: number;
    avgLow: number;
    avgIntermediate: number;
    avgFrequent: number;
    avgHighRecentReincidence: number;
    pctFrequentDuques: number;
  };
  poolRanking: {
    topDezenas: Array<{ number: number; count: number; pctOfPool: number }>;
    topDuques: Array<{ numbers: [number, number]; count: number; pctOfPool: number }>;
  };
  officialRanking: {
    topDuques: DuqueHistoricalRecord[];
    recentReincidentDuques: DuqueHistoricalRecord[];
  };
  globalOptimizationMetrics: {
    applied: boolean;
    beforeObjective: number;
    afterObjective: number;
    beforeUniquePairs: number;
    afterUniquePairs: number;
    beforeUniqueTriples: number;
    afterUniqueTriples: number;
    swapsAccepted: number;
    executionMs: number;
  };
  portfolioOverallScore: number;
}

export interface ConsolidatorVariantMetrics {
  variantId: 'A_selection_only' | 'B_selection_recomp_opt' | 'C_original_hybrid';
  label: string;
  gamesCount: number;
  betSize: number;
  totalCost: number;
  coverage: PortfolioCoverageMetrics;
  structural: PortfolioStructuralMetrics;
  historical: PortfolioHistoricalAggregateSummary;
  duquesAvgFrequent: number;
  duquesAvgNever: number;
  portfolioScore: number;
  executionMs: number;
  games: number[][];
}

export interface ConsolidatorThreeWayComparisonReport {
  executedAt: number;
  seed: number;
  targetContest: number;
  portfolioSize: number;
  betSize: number;
  ticketPrice: number;
  totalCost: number;
  A_selectionOnly: ConsolidatorVariantMetrics;
  B_fullConsolidator: ConsolidatorVariantMetrics;
  C_originalHybrid: ConsolidatorVariantMetrics;
}

export interface ConsolidatorWalkForwardVariantStats {
  variantId: 'A_selection_only' | 'B_selection_recomp_opt' | 'C_original_hybrid';
  label: string;
  contestsEvaluated: number;
  contestsWith3Plus: number;
  rate3PlusPct: number;
  contestsWith4Plus: number;
  rate4PlusPct: number;
  ternos: number;
  quadras: number;
  quinas: number;
  senas: number;
  avgUniquePairs: number;
  avgUniqueTriples: number;
  avgPctSumTarget: number;
  avgMaxHits: number;
}

export interface ConsolidatorWalkForwardReport {
  executedAt: number;
  seed: number;
  contestsEvaluated: number;
  startContest: number;
  endContest: number;
  portfolioSize: number;
  betSize: number;
  totalCostPerContest: number;
  A_selectionOnly: ConsolidatorWalkForwardVariantStats;
  B_fullConsolidator: ConsolidatorWalkForwardVariantStats;
  C_originalHybrid: ConsolidatorWalkForwardVariantStats;
  causalNote: string;
}

// ============================================================================
// UTILITÁRIOS COMBINATÓRIOS & SOMA
// ============================================================================

function combinationsCount(n: number, k: number): number {
  if (k > n || k < 0) return 0;
  if (k === 0 || k === n) return 1;
  let num = 1;
  let den = 1;
  const eff = Math.min(k, n - k);
  for (let i = 1; i <= eff; i++) {
    num *= n - i + 1;
    den *= i;
  }
  return Math.round(num / den);
}

function encodeMask60(nums: number[]): [number, number] {
  let lo = 0;
  let hi = 0;
  for (let i = 0; i < nums.length; i++) {
    const b = nums[i] - 1;
    if (b < 30) lo |= 1 << b;
    else hi |= 1 << (b - 30);
  }
  return [lo >>> 0, hi >>> 0];
}

function popcount32(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function computeBandCounts(nums: number[]): [number, number, number, number, number, number] {
  const bands: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < nums.length; i++) {
    const idx = Math.min(5, Math.floor((nums[i] - 1) / 10));
    bands[idx]++;
  }
  return bands;
}

function maxConsecutiveRun(sorted: number[]): number {
  let best = 1;
  let cur = 1;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i] === sorted[i - 1] + 1) {
      cur++;
      if (cur > best) best = cur;
    } else {
      cur = 1;
    }
  }
  return best;
}

// ============================================================================
// 1. COLETA DE CANDIDATOS DOS MOTORES EXISTENTES (SEM DUPLICAR ALGORITMOS)
// ============================================================================

export function collectConsolidatorCandidatesSync(params: {
  selectedSources: ConsolidatorSourceId[];
  candidatesPerSource: number;
  betSize: number;
  targetContest: number;
  seed: number;
  logicOptions?: GeneratorLogic;
  latestDraw?: OfficialDrawResult;
  savedBets?: Bet[];
  historicalIndex?: HistoricalTernoQuadraIndex;
  historicalExclusionMode?: HistoricalExclusionMode;
}): ConsolidatorCandidateInput[] {
  const safeBetSize = Math.max(6, Math.min(15, Math.trunc(params.betSize)));
  const count = Math.max(1, Math.min(250, Math.trunc(params.candidatesPerSource)));
  const seed = Math.trunc(params.seed) || 2026001;
  const now = Date.now();
  const refNums = params.latestDraw?.numbers?.length === 6 ? params.latestDraw.numbers : [10, 21, 24, 28, 34, 44];
  const exclMode: HistoricalExclusionMode = params.historicalExclusionMode ?? 'off';
  const results: ConsolidatorCandidateInput[] = [];

  const baseLogic: GeneratorLogic = {
    repeat1to2: false,
    balanceEvenOdd: true,
    sum160to240: false,
    spreadDistribution: true,
    concentrate20to50: false,
    max2Consecutive: true,
    max2IdenticalEndings: true,
    ...(params.logicOptions || {}),
    historicalExclusionMode: exclMode
  };

  params.selectedSources.forEach((srcId, srcOffset) => {
    const genId = `${srcId}_${seed}_${srcOffset}`;
    const srcSeed = deriveDeterministicSeed({
      contestNumber: params.targetContest,
      portfolioSize: count,
      betSize: safeBetSize,
      salt: seed + srcOffset * 131
    });

    if (srcId === 'hybrid_combinatorial') {
      const res = generateHybridCoveragePortfolio({
        portfolioSize: count,
        betSize: safeBetSize,
        maxNum: 60,
        seed: srcSeed,
        candidatesPerTicket: 160,
        historicalExclusionMode: exclMode,
        historicalIndex: params.historicalIndex
      });
      res.games.forEach((nums, i) => {
        results.push({
          numbers: nums,
          sourceStrategy: 'hybrid_combinatorial',
          generationId: genId,
          seed: res.seed,
          createdAt: now + i,
          originalScore: Math.round(res.coverage.pairCoveragePct * 10) / 10,
          targetContest: params.targetContest
        });
      });
      return;
    }

    if (srcId === 'combinatorial_cover') {
      const games = generateCombinatorialPortfolio(count, {
        betSize: safeBetSize,
        maxNum: 60,
        useStructuralPlausibility: false,
        candidatesPerTicket: 120,
        historicalExclusionMode: exclMode
      });
      games.forEach((nums, i) => {
        results.push({
          numbers: nums,
          sourceStrategy: 'combinatorial_cover',
          generationId: genId,
          createdAt: now + i,
          originalScore: 80,
          targetContest: params.targetContest
        });
      });
      return;
    }

    if (srcId === 'saved_bets') {
      const megaSaved = (params.savedBets || []).filter(
        b => (!b.lottery || b.lottery === 'megasena') && b.numbers.length === safeBetSize
      );
      megaSaved.slice(0, Math.max(count, megaSaved.length)).forEach((b, i) => {
        results.push({
          numbers: [...b.numbers],
          sourceStrategy: 'saved_bets',
          generationId: `saved_${b.id || i}`,
          createdAt: b.createdAt || now,
          originalScore: b.advancedMetrics?.advancedScore ?? 70,
          targetContest: params.targetContest,
          reasoning: b.reasoning
        });
      });
      return;
    }

    if (srcId === 'ai') {
      // Modo síncrono determinístico via motor de regras quando sem chamada assíncrona externa
      const res = generatePortfolioWithRules(
        count,
        safeBetSize,
        {
          ...baseLogic,
          calculationStrategy: 'balanced',
          sum160to240: true,
          preferHistoricalHotNumbers: true,
          portfolioSeed: srcSeed
        },
        refNums
      );
      res.games.forEach((g, i) => {
        results.push({
          numbers: g.numbers,
          sourceStrategy: 'ai',
          generationId: `${genId}_fallback`,
          seed: srcSeed,
          createdAt: now + i,
          originalScore: g.validation.advancedScore,
          targetContest: params.targetContest,
          reasoning: g.reasoning
        });
      });
      return;
    }

    if (srcId === 'smart_rules') {
      const res = generatePortfolioWithRules(
        count,
        safeBetSize,
        {
          ...baseLogic,
          calculationStrategy: 'balanced',
          sum160to240: true,
          balanceEvenOdd: true,
          spreadDistribution: true,
          frameAndCenterBalance: true
        },
        refNums
      );
      res.games.forEach((g, i) => {
        results.push({
          numbers: g.numbers,
          sourceStrategy: 'smart_rules',
          generationId: genId,
          seed: srcSeed,
          createdAt: now + i,
          originalScore: g.validation.advancedScore,
          targetContest: params.targetContest,
          reasoning: g.reasoning
        });
      });
      return;
    }

    // Estratégias de Laboratório existentes: balanced, momentum, cycle_delay, cooccurrence, entropy_shannon
    const res = generatePortfolioWithRules(
      count,
      safeBetSize,
      {
        ...baseLogic,
        calculationStrategy: srcId
      },
      refNums
    );
    res.games.forEach((g, i) => {
      results.push({
        numbers: g.numbers,
        sourceStrategy: srcId,
        generationId: genId,
        seed: srcSeed,
        createdAt: now + i,
        originalScore: g.validation.advancedScore,
        targetContest: params.targetContest,
        reasoning: g.reasoning
      });
    });
  });

  return results;
}

export async function collectConsolidatorCandidates(params: {
  selectedSources: ConsolidatorSourceId[];
  candidatesPerSource: number;
  betSize: number;
  targetContest: number;
  seed: number;
  logicOptions?: GeneratorLogic;
  latestDraw?: OfficialDrawResult;
  savedBets?: Bet[];
  historicalIndex?: HistoricalTernoQuadraIndex;
  historicalExclusionMode?: HistoricalExclusionMode;
  allowRemoteAI?: boolean;
}): Promise<ConsolidatorCandidateInput[]> {
  const wantsRemoteAI = Boolean(params.allowRemoteAI && params.selectedSources.includes('ai'));
  const nonAiSources = wantsRemoteAI
    ? params.selectedSources.filter(s => s !== 'ai')
    : params.selectedSources;

  const collected = collectConsolidatorCandidatesSync({
    ...params,
    selectedSources: nonAiSources
  });

  if (wantsRemoteAI) {
    const safeBetSize = Math.max(6, Math.min(15, Math.trunc(params.betSize)));
    const aiBatchCount = Math.max(1, Math.min(2, Math.ceil(params.candidatesPerSource / 5)));
    const now = Date.now();
    for (let b = 0; b < aiBatchCount; b++) {
      try {
        const res = await generateBatchLuckyNumbersWithAI(
          params.logicOptions,
          params.latestDraw,
          'megasena',
          safeBetSize
        );
        res.games.forEach((g, i) => {
          collected.push({
            numbers: g.numbers,
            sourceStrategy: 'ai',
            generationId: `ai_batch_${params.seed}_${b}`,
            createdAt: now + b * 10 + i,
            originalScore: 82,
            targetContest: params.targetContest,
            reasoning: g.reasoning
          });
        });
      } catch {
        // Fallback determinístico local caso não haja chave ou falhe rede
        const fallback = generateGameWithRules(safeBetSize, params.logicOptions || {
          repeat1to2: false,
          balanceEvenOdd: true,
          sum160to240: true,
          spreadDistribution: true,
          concentrate20to50: false,
          max2Consecutive: true,
          max2IdenticalEndings: true
        }, params.latestDraw?.numbers);
        collected.push({
          numbers: fallback.numbers,
          sourceStrategy: 'ai',
          generationId: `ai_fallback_${params.seed}_${b}`,
          createdAt: now + b,
          originalScore: fallback.validation.advancedScore,
          targetContest: params.targetContest,
          reasoning: fallback.reasoning
        });
      }
    }
  }

  return collected;
}

// ============================================================================
// 2. FORMAÇÃO DA BASE CONSOLIDADA, NORMALIZAÇÃO, DEDUP & FILTRO DE SOMA
// ============================================================================

export function normalizeAndConsolidateCandidates(
  rawInputs: ConsolidatorCandidateInput[],
  expectedBetSize: number
): {
  candidates: ConsolidatedCandidate[];
  initialCandidatesCount: number;
  invalidDiscardedCount: number;
  duplicatesMergedCount: number;
  sourceRawCounts: Map<ConsolidatorSourceId, number>;
} {
  const byKey = new Map<string, ConsolidatedCandidate>();
  const sourceRawCounts = new Map<ConsolidatorSourceId, number>();
  let invalidDiscardedCount = 0;
  let duplicatesMergedCount = 0;

  for (let idx = 0; idx < rawInputs.length; idx++) {
    const raw = rawInputs[idx];
    if (!raw) {
      invalidDiscardedCount++;
      continue;
    }
    sourceRawCounts.set(raw.sourceStrategy, (sourceRawCounts.get(raw.sourceStrategy) || 0) + 1);

    if (!Array.isArray(raw.numbers) || raw.numbers.length !== expectedBetSize) {
      invalidDiscardedCount++;
      continue;
    }

    const normalizedSet = new Set<number>();
    let hasInvalidNumber = false;
    for (let i = 0; i < raw.numbers.length; i++) {
      const val = Math.trunc(Number(raw.numbers[i]));
      if (!Number.isInteger(val) || val < 1 || val > 60) {
        hasInvalidNumber = true;
        break;
      }
      normalizedSet.add(val);
    }

    if (hasInvalidNumber || normalizedSet.size !== expectedBetSize) {
      invalidDiscardedCount++;
      continue;
    }

    const sorted = Array.from(normalizedSet).sort((a, b) => a - b);
    const key = sorted.map(n => String(n).padStart(2, '0')).join('-');
    const origin: CandidateOriginRecord = {
      sourceStrategy: raw.sourceStrategy,
      generationId: raw.generationId,
      seed: raw.seed,
      createdAt: raw.createdAt ?? Date.now(),
      originalScore: raw.originalScore,
      targetContest: raw.targetContest,
      reasoning: raw.reasoning
    };

    const existing = byKey.get(key);
    if (existing) {
      duplicatesMergedCount++;
      existing.origins.push(origin);
      if (!existing.distinctSourceStrategies.includes(raw.sourceStrategy)) {
        existing.distinctSourceStrategies.push(raw.sourceStrategy);
      }
      existing.engineHitCount = existing.distinctSourceStrategies.length;
      if (typeof raw.originalScore === 'number' && raw.originalScore > existing.bestOriginalScore) {
        existing.bestOriginalScore = raw.originalScore;
      }
    } else {
      let sum = 0;
      let evenCount = 0;
      for (let i = 0; i < sorted.length; i++) {
        sum += sorted[i];
        if ((sorted[i] & 1) === 0) evenCount++;
      }
      byKey.set(key, {
        id: `cand_${key}_${byKey.size}`,
        key,
        numbers: sorted,
        betSize: expectedBetSize,
        sum,
        evenCount,
        oddCount: expectedBetSize - evenCount,
        origins: [origin],
        distinctSourceStrategies: [raw.sourceStrategy],
        engineHitCount: 1,
        bestOriginalScore: raw.originalScore ?? 0,
        isRecomposed: false
      });
    }
  }

  return {
    candidates: Array.from(byKey.values()),
    initialCandidatesCount: rawInputs.length,
    invalidDiscardedCount,
    duplicatesMergedCount,
    sourceRawCounts
  };
}

export function applyConsolidatorSumFilter(
  candidates: ConsolidatedCandidate[],
  mode: SumFilterMode,
  minSum: number,
  maxSum: number
): {
  surviving: ConsolidatedCandidate[];
  eliminatedBySumCount: number;
  outsideSumSoftCount: number;
} {
  if (mode === 'off') {
    return {
      surviving: candidates.map(c => ({ ...c, outsideTargetSumRange: false })),
      eliminatedBySumCount: 0,
      outsideSumSoftCount: 0
    };
  }

  const low = Math.min(minSum, maxSum);
  const high = Math.max(minSum, maxSum);
  const surviving: ConsolidatedCandidate[] = [];
  let eliminatedBySumCount = 0;
  let outsideSumSoftCount = 0;

  for (let i = 0; i < candidates.length; i++) {
    const cand = candidates[i];
    const inRange = cand.sum >= low && cand.sum <= high;
    if (mode === 'mandatory') {
      if (inRange) {
        surviving.push({ ...cand, outsideTargetSumRange: false });
      } else {
        eliminatedBySumCount++;
      }
    } else {
      if (!inRange) outsideSumSoftCount++;
      surviving.push({ ...cand, outsideTargetSumRange: !inRange });
    }
  }

  return {
    surviving,
    eliminatedBySumCount,
    outsideSumSoftCount
  };
}

// ============================================================================
// 3. RANKING INDEPENDENTE B: FREQUÊNCIA INTERNA DA BASE DE CANDIDATOS
// ============================================================================

export function buildCandidatePoolStats(candidates: ConsolidatedCandidate[]): CandidatePoolStats {
  const numberFreqs = new Uint32Array(61);
  const pairFreqs = new Uint32Array(TOTAL_POSSIBLE_DUQUES);
  const tripleFreqs = new Uint16Array(TOTAL_POSSIBLE_TERNOS);

  for (let c = 0; c < candidates.length; c++) {
    const nums = candidates[c].numbers;
    const len = nums.length;
    for (let i = 0; i < len; i++) {
      const a = nums[i];
      numberFreqs[a]++;
      for (let j = i + 1; j < len; j++) {
        const b = nums[j];
        const pRank = pairCombinadicRank(a, b);
        pairFreqs[pRank]++;
        for (let l = j + 1; l < len; l++) {
          const tRank = tripleCombinadicRank(a, b, nums[l]);
          if (tripleFreqs[tRank] < 65535) tripleFreqs[tRank]++;
        }
      }
    }
  }

  let maxNumberFreq = 0;
  const numberEntries: Array<{ number: number; count: number; pctOfPool: number }> = [];
  const total = Math.max(1, candidates.length);
  for (let n = 1; n <= 60; n++) {
    const count = numberFreqs[n];
    if (count > maxNumberFreq) maxNumberFreq = count;
    numberEntries.push({ number: n, count, pctOfPool: (count / total) * 100 });
  }
  numberEntries.sort((a, b) => b.count - a.count || a.number - b.number);

  let maxPairFreq = 0;
  const pairRanks: number[] = [];
  for (let r = 0; r < TOTAL_POSSIBLE_DUQUES; r++) {
    const cnt = pairFreqs[r];
    if (cnt > maxPairFreq) maxPairFreq = cnt;
    if (cnt > 0) pairRanks.push(r);
  }
  pairRanks.sort((a, b) => pairFreqs[b] - pairFreqs[a] || a - b);

  const topDuques = pairRanks.slice(0, 15).map(r => ({
    numbers: unrankPair(r),
    count: pairFreqs[r],
    pctOfPool: (pairFreqs[r] / total) * 100
  }));

  return {
    totalCandidates: candidates.length,
    numberFreqs,
    pairFreqs,
    tripleFreqs,
    maxNumberFreq,
    maxPairFreq,
    topDezenas: numberEntries.slice(0, 15),
    topDuques
  };
}

// ============================================================================
// 4. FUNÇÃO CONFIGURÁVEL & NORMALIZADA DE PONTUAÇÃO DE CANDIDATOS
// ============================================================================

interface PortfolioRunningState {
  selectedCount: number;
  betSize: number;
  selectedNumberFreq: Uint16Array; // 1..60
  selectedPairCounts: Uint16Array; // 1770
  selectedTripleCounts: Uint16Array; // 34220
  selectedMasks: Array<[number, number]>;
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function scoreConsolidatorCandidate(params: {
  candidate: ConsolidatedCandidate;
  portfolioState: PortfolioRunningState;
  duqueIndex: HistoricalDuqueIndex;
  tqIndex: HistoricalTernoQuadraIndex;
  recentTqEntry: RecentWindowCacheEntry;
  config: ConsolidatorConfig;
}): {
  breakdown: ConsolidatorScoreBreakdown;
  marginalNewPairs: number;
  marginalNewTriples: number;
} {
  const { candidate, portfolioState, duqueIndex, tqIndex, recentTqEntry, config } = params;
  const nums = candidate.numbers;
  const k = nums.length;
  const totalPairsInBet = (k * (k - 1)) / 2;
  const totalTriplesInBet = (k * (k - 1) * (k - 2)) / 6;
  const totalQuadsInBet = k >= 4 ? (k * (k - 1) * (k - 2) * (k - 3)) / 24 : 0;

  const recentDuqueArr = getRecentDuqueArray(duqueIndex, config.recentWindowSize);

  let newPairsInPortfolio = 0;
  let pairCollisionSum = 0;
  let newTriplesInPortfolio = 0;
  let tripleCollisionSum = 0;

  // Métricas históricas (Ranking Oficial A)
  let dNever = 0;
  let dLow = 0;
  let dInter = 0;
  let dFreq = 0;
  let dHighRecent = 0;

  let tUnseen = 0;
  let tOnce = 0;
  let tReinc = 0;
  let tHighFreq = 0;
  let tRecentHits = 0;

  let qUnseen = 0;
  let qOnce = 0;
  let qReinc = 0;
  let qHighFreq = 0;

  for (let i = 0; i < k; i++) {
    const a = nums[i];
    const a0 = a - 1;
    const c1a = C1[a0];
    for (let j = i + 1; j < k; j++) {
      const b = nums[j];
      const b0 = b - 1;
      const pRank = a0 + PAIR_C2_FAST[b0];
      const pSeen = portfolioState.selectedPairCounts[pRank];
      if (pSeen === 0) newPairsInPortfolio++;
      else pairCollisionSum += Math.min(4, pSeen);

      if (config.enableDuquesHistory) {
        const tier = duqueIndex.tierByRank[pRank];
        if (tier === 0) dNever++;
        else if (tier === 1) dLow++;
        else if (tier === 2) dInter++;
        else dFreq++;
        if (duqueIndex.highRecentFlag[pRank] === 1 || recentDuqueArr[pRank] >= 2) {
          dHighRecent++;
        }
      }

      const c12 = c1a + C2[b0];
      for (let l = j + 1; l < k; l++) {
        const c = nums[l];
        const c0 = c - 1;
        const tRank = c12 + C3[c0];
        const tSeen = portfolioState.selectedTripleCounts[tRank];
        if (tSeen === 0) newTriplesInPortfolio++;
        else tripleCollisionSum += Math.min(3, tSeen);

        if (config.enableTernosHistory) {
          const tOcc = tqIndex.tripleTotalCounts[tRank];
          if (tOcc === 0) tUnseen++;
          else if (tOcc === 1) tOnce++;
          else {
            tReinc++;
            if (tOcc >= HIGH_FREQ_TERNO_THRESHOLD) tHighFreq++;
          }
          if (recentTqEntry.tripleRecent[tRank] > 0) tRecentHits++;
        }

        if (config.enableQuadrasHistory && totalQuadsInBet > 0) {
          for (let m = l + 1; m < k; m++) {
            const qRank = tRank + C4[nums[m] - 1];
            const qOcc = tqIndex.quadTotalCounts[qRank];
            if (qOcc === 0) qUnseen++;
            else if (qOcc === 1) qOnce++;
            else {
              qReinc++;
              if (qOcc >= HIGH_FREQ_QUADRA_THRESHOLD) qHighFreq++;
            }
          }
        }
      }
    }
  }

  // 1. Pares inéditos na carteira (0..1)
  const unseenPairsNorm = clamp01(
    totalPairsInBet > 0
      ? newPairsInPortfolio / totalPairsInBet - (pairCollisionSum / (totalPairsInBet * 3)) * 0.25
      : 0.5
  );

  // 2. Trincas inéditas na carteira (0..1)
  const unseenTriplesNorm = clamp01(
    totalTriplesInBet > 0
      ? newTriplesInPortfolio / totalTriplesInBet - (tripleCollisionSum / (totalTriplesInBet * 2.5)) * 0.2
      : 0.5
  );

  // 3. Equilíbrio de frequência das dezenas na carteira (0..1)
  const targetFreq = ((portfolioState.selectedCount + 1) * k) / 60;
  let freqSqPenalty = 0;
  for (let i = 0; i < k; i++) {
    const projected = portfolioState.selectedNumberFreq[nums[i]] + 1;
    const diff = projected - targetFreq;
    if (diff > 0) {
      freqSqPenalty += diff * diff;
    } else {
      // Leve recompensa por puxar dezenas ainda abaixo da média
      freqSqPenalty -= Math.min(0.6, Math.abs(diff) * 0.25);
    }
  }
  const numberBalanceNorm = clamp01(0.75 - freqSqPenalty / (k * 3.5));

  // 4. Duques históricos conforme orientação selecionada (0..1)
  const orient: HistoricalFrequencyOrientation = config.frequencyOrientation;
  let duquesNorm = 0.5;
  if (config.enableDuquesHistory && orient !== 'off' && totalPairsInBet > 0) {
    const freqRatio = dFreq / totalPairsInBet;
    const interRatio = dInter / totalPairsInBet;
    const lowNeverRatio = (dLow + dNever) / totalPairsInBet;
    const recentRatio = dHighRecent / totalPairsInBet;
    if (orient === 'balanced') {
      // Equilibra duques frequentes/intermediários (ideal ~30–55%) + pouco frequentes/inéditos
      const balanceTarget = 1 - Math.abs(freqRatio + 0.5 * interRatio - 0.48) * 1.45;
      const diversitySpan = dFreq > 0 && dLow + dNever > 0 ? 0.16 : -0.08;
      duquesNorm = clamp01(0.45 * balanceTarget + 0.35 * interRatio + diversitySpan + 0.2 - recentRatio * 0.12);
    } else if (orient === 'prioritize_frequent') {
      duquesNorm = clamp01(0.25 + freqRatio * 0.6 + interRatio * 0.25 + recentRatio * 0.1);
    } else {
      duquesNorm = clamp01(0.25 + lowNeverRatio * 0.68 + interRatio * 0.15 - recentRatio * 0.1);
    }
  }

  // 5. Ternos históricos (0..1)
  let ternosNorm = 0.5;
  if (config.enableTernosHistory && orient !== 'off' && totalTriplesInBet > 0) {
    const uRatio = tUnseen / totalTriplesInBet;
    const oRatio = tOnce / totalTriplesInBet;
    const rRatio = tReinc / totalTriplesInBet;
    const hfRatio = tHighFreq / totalTriplesInBet;
    const recRatio = tRecentHits / totalTriplesInBet;
    if (orient === 'balanced') {
      const sweetU = 1 - Math.abs(uRatio - 0.24) * 1.3;
      const sweetO = 1 - Math.abs(oRatio - 0.38) * 1.2;
      ternosNorm = clamp01(0.45 * sweetU + 0.35 * sweetO + 0.25 - hfRatio * 0.45 - recRatio * 0.15);
    } else if (orient === 'prioritize_frequent') {
      ternosNorm = clamp01(0.25 + rRatio * 0.55 + oRatio * 0.25);
    } else {
      ternosNorm = clamp01(0.2 + uRatio * 0.72 + oRatio * 0.25 - hfRatio * 0.35);
    }
  }

  // 6. Quadras históricas (0..1)
  let quadrasNorm = 0.5;
  if (config.enableQuadrasHistory && orient !== 'off' && totalQuadsInBet > 0) {
    const uRatio = qUnseen / totalQuadsInBet;
    const oRatio = qOnce / totalQuadsInBet;
    const rRatio = qReinc / totalQuadsInBet;
    const hfRatio = qHighFreq / totalQuadsInBet;
    if (orient === 'balanced') {
      quadrasNorm = clamp01(0.35 + uRatio * 0.55 + (qUnseen > 0 && qOnce > 0 ? 0.12 : 0) - rRatio * 0.55 - hfRatio * 0.65);
    } else if (orient === 'prioritize_frequent') {
      quadrasNorm = clamp01(0.3 + (rRatio + oRatio) * 0.6);
    } else {
      quadrasNorm = clamp01(0.15 + uRatio * 0.85 - rRatio * 0.6);
    }
  }

  // 7. Estrutura e Soma (0..1)
  const midSum = (config.minSum + config.maxSum) * 0.5;
  const halfSpan = Math.max(12, (config.maxSum - config.minSum) * 0.5);
  const sumNorm =
    config.sumFilterMode === 'off'
      ? 0.8
      : clamp01(1 - Math.abs(candidate.sum - midSum) / (halfSpan * 1.5));
  const parityDiff = Math.abs(candidate.evenCount - candidate.oddCount);
  const maxAllowedDiff = k % 2 === 0 ? 2 : 3;
  const parityNorm = parityDiff <= maxAllowedDiff ? 1 - parityDiff * 0.12 : 0.25;
  const quadsHit = [0, 0, 0, 0];
  for (let i = 0; i < k; i++) quadsHit[getQuadrant(nums[i])]++;
  const distinctQuads = quadsHit.filter(x => x > 0).length;
  const quadNorm = clamp01(distinctQuads / 4);
  const runLen = maxConsecutiveRun(nums);
  const seqNorm = runLen <= 2 ? 1 : runLen === 3 ? 0.5 : 0.15;
  const structuralSumNorm = clamp01(0.4 * sumNorm + 0.25 * parityNorm + 0.2 * quadNorm + 0.15 * seqNorm);

  // 8. Redundância inter-jogos na carteira já selecionada (0..1; 1 = mínima redundância)
  let maxOverlap = 0;
  if (portfolioState.selectedMasks.length > 0) {
    const [mLo, mHi] = encodeMask60(nums);
    for (let s = 0; s < portfolioState.selectedMasks.length; s++) {
      const [sLo, sHi] = portfolioState.selectedMasks[s];
      const common = popcount32(mLo & sLo) + popcount32(mHi & sHi);
      if (common > maxOverlap) maxOverlap = common;
    }
  }
  const redundancyNorm =
    portfolioState.selectedCount === 0
      ? 1
      : clamp01(1 - Math.pow(maxOverlap / k, 1.4));

  // Normaliza pesos ativos
  const w = config.weights;
  const effW = {
    pairs: Math.max(0, w.unseenPairsPct),
    triples: Math.max(0, w.unseenTriplesPct),
    balance: Math.max(0, w.numberBalancePct),
    duques: config.enableDuquesHistory && orient !== 'off' ? Math.max(0, w.duquesHistoryPct) : 0,
    ternos: config.enableTernosHistory && orient !== 'off' ? Math.max(0, w.ternosHistoryPct) : 0,
    quadras: config.enableQuadrasHistory && orient !== 'off' ? Math.max(0, w.quadrasHistoryPct) : 0,
    struct: Math.max(0, w.structuralSumPct),
    redundancy: Math.max(0, w.redundancyPenaltyPct)
  };
  const weightSum =
    effW.pairs +
    effW.triples +
    effW.balance +
    effW.duques +
    effW.ternos +
    effW.quadras +
    effW.struct +
    effW.redundancy;
  const normDiv = weightSum > 0 ? weightSum : 1;

  const baseWeighted =
    (effW.pairs * unseenPairsNorm +
      effW.triples * unseenTriplesNorm +
      effW.balance * numberBalanceNorm +
      effW.duques * duquesNorm +
      effW.ternos * ternosNorm +
      effW.quadras * quadrasNorm +
      effW.struct * structuralSumNorm +
      effW.redundancy * redundancyNorm) /
    normDiv;

  // Indicador secundário não-dominante: convergência entre múltiplos motores (<= 1.2 pts em 0..100)
  const multiEngineSecondaryBonus = Math.min(1.2, Math.max(0, candidate.engineHitCount - 1) * 0.4);
  const weightedTotal = Math.min(100, baseWeighted * 100 + multiEngineSecondaryBonus);

  return {
    breakdown: {
      unseenPairsScore: unseenPairsNorm * 100,
      unseenTriplesScore: unseenTriplesNorm * 100,
      numberBalanceScore: numberBalanceNorm * 100,
      duquesHistoryScore: duquesNorm * 100,
      ternosHistoryScore: ternosNorm * 100,
      quadrasHistoryScore: quadrasNorm * 100,
      structuralSumScore: structuralSumNorm * 100,
      redundancyScore: redundancyNorm * 100,
      multiEngineSecondaryBonus,
      weightedTotal
    },
    marginalNewPairs: newPairsInPortfolio,
    marginalNewTriples: newTriplesInPortfolio
  };
}

// Pré-cálculo rápido de PAIR_C2 sem importar array privada
const PAIR_C2_FAST = new Int32Array(60);
for (let i = 0; i < 60; i++) {
  PAIR_C2_FAST[i] = (i * (i - 1)) >> 1;
}

// ============================================================================
// 5. RECOMPOSIÇÃO INTELIGENTE (GERAÇÃO DE NOVAS COMBINAÇÕES A PARTIR DE PADRÕES)
// ============================================================================

export function synthesizeRecomposedCandidates(params: {
  baseCandidates: ConsolidatedCandidate[];
  poolStats: CandidatePoolStats;
  config: ConsolidatorConfig;
  seed: number;
  isAllowedTicket?: (nums: number[]) => boolean;
}): ConsolidatedCandidate[] {
  const { baseCandidates, poolStats, config, seed, isAllowedTicket } = params;
  if (baseCandidates.length < 2) return [];

  const k = config.betSize;
  const maxBuild = Math.max(12, Math.min(240, config.recompositionMaxCandidates ?? Math.max(config.targetPortfolioSize * 4, 48)));
  const rng = new SeededRng(seed + 7919);

  // Coleta duques mais recorrentes da base de candidatos (Ranking B)
  const topPairs: Array<{ a: number; b: number; freq: number }> = [];
  for (let r = 0; r < TOTAL_POSSIBLE_DUQUES; r++) {
    const freq = poolStats.pairFreqs[r];
    if (freq > 0) {
      const [a, b] = unrankPair(r);
      topPairs.push({ a, b, freq });
    }
  }
  topPairs.sort((x, y) => y.freq - x.freq || x.a - y.a);
  const pairAnchorPool = topPairs.slice(0, Math.min(45, topPairs.length));

  // Coleta dezenas ordenadas por participação na base + dezenas sub-representadas para equilíbrio
  const rankedNums = Array.from({ length: 60 }, (_, idx) => ({
    n: idx + 1,
    freq: poolStats.numberFreqs[idx + 1]
  }));
  const topNums = [...rankedNums].sort((a, b) => b.freq - a.freq || a.n - b.n).slice(0, 28).map(x => x.n);
  const lowNums = [...rankedNums].sort((a, b) => a.freq - b.freq || a.n - b.n).slice(0, 24).map(x => x.n);

  const existingKeys = new Set<string>(baseCandidates.map(c => c.key));
  const recomposed: ConsolidatedCandidate[] = [];
  const lowSum = Math.min(config.minSum, config.maxSum);
  const highSum = Math.max(config.minSum, config.maxSum);
  const midSum = (lowSum + highSum) * 0.5;

  let attempts = 0;
  const maxAttempts = maxBuild * 14;

  while (recomposed.length < maxBuild && attempts < maxAttempts) {
    attempts++;
    const pickedSet = new Set<number>();
    const patterns: string[] = [];

    // 1) Semente com 1 duque forte do pool + opcionalmente 1 duque complementar
    if (pairAnchorPool.length > 0) {
      const pIdx = rng.nextInt(0, Math.min(pairAnchorPool.length - 1, 24));
      const p = pairAnchorPool[pIdx];
      pickedSet.add(p.a);
      pickedSet.add(p.b);
      patterns.push(`Duque ${String(p.a).padStart(2, '0')}-${String(p.b).padStart(2, '0')} (${p.freq}x na base)`);
    }

    // 2) Completa com mistura controlada de dezenas fortes do pool e dezenas equilibradoras
    let innerGuard = 0;
    while (pickedSet.size < k && innerGuard < 40) {
      innerGuard++;
      const roll = rng.next();
      let candidateNum: number;
      if (roll < 0.45 && topNums.length > 0) {
        candidateNum = topNums[rng.nextInt(0, topNums.length - 1)];
      } else if (roll < 0.72 && lowNums.length > 0) {
        candidateNum = lowNums[rng.nextInt(0, lowNums.length - 1)];
      } else {
        candidateNum = rng.nextInt(1, 60);
      }
      pickedSet.add(candidateNum);
    }

    if (pickedSet.size !== k) continue;
    let sorted = Array.from(pickedSet).sort((a, b) => a - b);

    // 3) Se filtro de soma estiver ativo, ajusta suavemente uma dezena para entrar na faixa alvo
    let sum = sorted.reduce((acc, v) => acc + v, 0);
    if (config.sumFilterMode !== 'off' && (sum < lowSum || sum > highSum)) {
      const adjustable = [...sorted];
      const sSet = new Set(adjustable);
      for (let adj = 0; adj < 8 && (sum < lowSum || sum > highSum); adj++) {
        const needHigher = sum < lowSum;
        const replacePos = needHigher ? 0 : adjustable.length - 1;
        const oldVal = adjustable[replacePos];
        const deltaNeeded = midSum - sum;
        const targetVal = Math.max(1, Math.min(60, Math.round(oldVal + deltaNeeded)));
        let chosen = -1;
        let bestDist = 999;
        for (let probe = Math.max(1, targetVal - 10); probe <= Math.min(60, targetVal + 10); probe++) {
          if (!sSet.has(probe)) {
            const dist = Math.abs(probe - targetVal);
            if (dist < bestDist) {
              bestDist = dist;
              chosen = probe;
            }
          }
        }
        if (chosen > 0) {
          sSet.delete(oldVal);
          sSet.add(chosen);
          adjustable[replacePos] = chosen;
          adjustable.sort((a, b) => a - b);
          sum = adjustable.reduce((acc, v) => acc + v, 0);
        } else {
          break;
        }
      }
      sorted = adjustable;
    }

    const inSumRange = sum >= lowSum && sum <= highSum;
    if (config.sumFilterMode === 'mandatory' && !inSumRange) continue;
    if (isAllowedTicket && !isAllowedTicket(sorted)) continue;

    const key = sorted.map(n => String(n).padStart(2, '0')).join('-');
    if (existingKeys.has(key)) continue;
    existingKeys.add(key);

    // Identifica estratégias que contribuíram para as dezenas desta recomposição
    const contribSources = new Set<ConsolidatorSourceId>();
    for (let i = 0; i < baseCandidates.length && contribSources.size < 4; i++) {
      const bc = baseCandidates[i];
      let shared = 0;
      for (let j = 0; j < sorted.length; j++) {
        if (bc.numbers.includes(sorted[j])) shared++;
      }
      if (shared >= 2) {
        bc.distinctSourceStrategies.forEach(s => contribSources.add(s));
      }
    }
    const sourceList = Array.from(contribSources);
    let evenCount = 0;
    for (let i = 0; i < sorted.length; i++) if ((sorted[i] & 1) === 0) evenCount++;

    recomposed.push({
      id: `recomp_${key}_${recomposed.length}`,
      key,
      numbers: sorted,
      betSize: k,
      sum,
      evenCount,
      oddCount: k - evenCount,
      origins: sourceList.map(src => ({
        sourceStrategy: src,
        generationId: `recomposed_seed_${seed}`,
        seed,
        createdAt: Date.now(),
        targetContest: config.targetContest,
        reasoning: `Combinação recomposta por padrões do pool (${patterns.join(', ')})`
      })),
      distinctSourceStrategies: sourceList,
      engineHitCount: sourceList.length,
      bestOriginalScore: 0,
      isRecomposed: true,
      recompositionPatterns: patterns,
      recompositionSourceIds: sourceList.map(getConsolidatorSourceLabel),
      outsideTargetSumRange: config.sumFilterMode === 'soft' && !inSumRange
    });
  }

  return recomposed;
}

// ============================================================================
// 6. OTIMIZAÇÃO GLOBAL DA CARTEIRA (BUSCA LOCAL / SIMULATED ANNEALING)
// ============================================================================

function computeGlobalPortfolioObjective(
  tickets: ConsolidatedCandidate[],
  config: ConsolidatorConfig,
  duqueIndex: HistoricalDuqueIndex,
  tqIndex: HistoricalTernoQuadraIndex
): {
  objective: number;
  uniquePairs: number;
  uniqueTriples: number;
} {
  const m = tickets.length;
  if (m === 0) return { objective: 0, uniquePairs: 0, uniqueTriples: 0 };

  const numFreq = new Uint16Array(61);
  const pairSeen = new Uint8Array(TOTAL_POSSIBLE_DUQUES);
  const tripleSeen = new Uint8Array(TOTAL_POSSIBLE_TERNOS);
  let uniquePairs = 0;
  let uniqueTriples = 0;
  let sumAlignSum = 0;
  let histPenalty = 0;
  const k = tickets[0].numbers.length;

  const masks: Array<[number, number]> = new Array(m);
  for (let idx = 0; idx < m; idx++) {
    const nums = tickets[idx].numbers;
    masks[idx] = encodeMask60(nums);
    const mid = (config.minSum + config.maxSum) * 0.5;
    const halfSpan = Math.max(12, (config.maxSum - config.minSum) * 0.5);
    sumAlignSum += clamp01(1 - Math.abs(tickets[idx].sum - mid) / (halfSpan * 1.4));

    for (let i = 0; i < nums.length; i++) {
      const a = nums[i];
      numFreq[a]++;
      const a0 = a - 1;
      const c1a = C1[a0];
      for (let j = i + 1; j < nums.length; j++) {
        const b = nums[j];
        const b0 = b - 1;
        const pRank = a0 + PAIR_C2_FAST[b0];
        if (pairSeen[pRank] === 0) {
          pairSeen[pRank] = 1;
          uniquePairs++;
        }
        const c12 = c1a + C2[b0];
        for (let l = j + 1; l < nums.length; l++) {
          const tRank = c12 + C3[nums[l] - 1];
          if (tripleSeen[tRank] === 0) {
            tripleSeen[tRank] = 1;
            uniqueTriples++;
          }
          if (config.enableTernosHistory && tqIndex.tripleTotalCounts[tRank] >= HIGH_FREQ_TERNO_THRESHOLD) {
            histPenalty += 0.08;
          }
        }
      }
    }
  }

  // Desvio de uniformidade nas 60 dezenas
  const ideal = (m * k) / 60;
  let varianceSum = 0;
  for (let n = 1; n <= 60; n++) {
    const d = numFreq[n] - ideal;
    varianceSum += d * d;
  }

  // Sobreposição máxima / média
  let overlapSum = 0;
  let comps = 0;
  for (let i = 0; i < m; i++) {
    for (let j = i + 1; j < m; j++) {
      overlapSum += popcount32(masks[i][0] & masks[j][0]) + popcount32(masks[i][1] & masks[j][1]);
      comps++;
    }
  }
  const avgOverlap = comps > 0 ? overlapSum / comps : 0;

  const wP = config.weights.unseenPairsPct / 25;
  const wT = config.weights.unseenTriplesPct / 25;
  const wB = config.weights.numberBalancePct / 15;
  const wR = config.weights.redundancyPenaltyPct / 5;
  const wS = config.weights.structuralSumPct / 5;

  const objective =
    uniquePairs * 2.5 * wP +
    uniqueTriples * 1.15 * wT -
    varianceSum * 0.6 * wB -
    avgOverlap * 18 * wR +
    sumAlignSum * 4.0 * wS -
    (config.frequencyOrientation === 'prioritize_frequent' ? -histPenalty * 0.5 : histPenalty);

  return { objective, uniquePairs, uniqueTriples };
}

function runGlobalPortfolioOptimizationSA(params: {
  selected: ConsolidatedCandidate[];
  unselectedPool: ConsolidatedCandidate[];
  config: ConsolidatorConfig;
  duqueIndex: HistoricalDuqueIndex;
  tqIndex: HistoricalTernoQuadraIndex;
  seed: number;
  isAllowedTicket?: (nums: number[]) => boolean;
}): {
  optimized: ConsolidatedCandidate[];
  beforeObjective: number;
  afterObjective: number;
  beforeUniquePairs: number;
  afterUniquePairs: number;
  beforeUniqueTriples: number;
  afterUniqueTriples: number;
  swapsAccepted: number;
  executionMs: number;
} {
  const t0 = performance.now();
  const { selected, unselectedPool, config, duqueIndex, tqIndex, seed, isAllowedTicket } = params;

  const initialEval = computeGlobalPortfolioObjective(selected, config, duqueIndex, tqIndex);
  if (selected.length < 2) {
    return {
      optimized: selected,
      beforeObjective: initialEval.objective,
      afterObjective: initialEval.objective,
      beforeUniquePairs: initialEval.uniquePairs,
      afterUniquePairs: initialEval.uniquePairs,
      beforeUniqueTriples: initialEval.uniqueTriples,
      afterUniqueTriples: initialEval.uniqueTriples,
      swapsAccepted: 0,
      executionMs: Math.round((performance.now() - t0) * 100) / 100
    };
  }

  const rng = new SeededRng(seed + 4099);
  const maxIter = Math.max(40, Math.min(400, config.globalOptimizationIterations ?? 160));

  let current = [...selected];
  let currentEval = initialEval;
  let best = [...selected];
  let bestEval = initialEval;
  let swapsAccepted = 0;

  const currentKeys = new Set(current.map(c => c.key));
  const reserve = [...unselectedPool];
  const lowSum = Math.min(config.minSum, config.maxSum);
  const highSum = Math.max(config.minSum, config.maxSum);

  for (let iter = 0; iter < maxIter; iter++) {
    const temp = Math.max(0.15, 6.0 * Math.pow(0.975, iter));
    const slotIdx = rng.nextInt(0, current.length - 1);
    const oldTicket = current[slotIdx];

    // Alterna entre trocar um bilhete por um candidato não-selecionado e perturbar uma dezena
    const doCandidateSwap = reserve.length > 0 && (iter % 3 !== 2);

    if (doCandidateSwap) {
      const resIdx = rng.nextInt(0, reserve.length - 1);
      const repl = reserve[resIdx];
      if (currentKeys.has(repl.key)) continue;

      current[slotIdx] = repl;
      const candEval = computeGlobalPortfolioObjective(current, config, duqueIndex, tqIndex);
      const delta = candEval.objective - currentEval.objective;

      if (delta > 0 || rng.next() < Math.exp(delta / temp)) {
        currentKeys.delete(oldTicket.key);
        currentKeys.add(repl.key);
        reserve[resIdx] = oldTicket;
        currentEval = candEval;
        swapsAccepted++;
        if (candEval.objective > bestEval.objective) {
          bestEval = candEval;
          best = [...current];
        }
      } else {
        current[slotIdx] = oldTicket;
      }
    } else {
      // Troca local de uma dezena preservando tamanho, unicidade e filtro obrigatório de soma
      const oldNums = oldTicket.numbers;
      const posToChange = rng.nextInt(0, oldNums.length - 1);
      const newNum = rng.nextInt(1, 60);
      if (oldNums.includes(newNum)) continue;

      const newNums = [...oldNums];
      newNums[posToChange] = newNum;
      newNums.sort((a, b) => a - b);
      const newSum = newNums.reduce((acc, v) => acc + v, 0);
      const inSumRange = newSum >= lowSum && newSum <= highSum;
      if (config.sumFilterMode === 'mandatory' && !inSumRange) continue;
      if (isAllowedTicket && !isAllowedTicket(newNums)) continue;

      const newKey = newNums.map(n => String(n).padStart(2, '0')).join('-');
      if (currentKeys.has(newKey)) continue;

      let evenCount = 0;
      for (let i = 0; i < newNums.length; i++) if ((newNums[i] & 1) === 0) evenCount++;

      const mutated: ConsolidatedCandidate = {
        ...oldTicket,
        id: `${oldTicket.id}_sa${iter}`,
        key: newKey,
        numbers: newNums,
        sum: newSum,
        evenCount,
        oddCount: newNums.length - evenCount,
        isRecomposed: true,
        recompositionPatterns: [
          ...(oldTicket.recompositionPatterns || []),
          `Ajuste global ${String(oldNums[posToChange]).padStart(2, '0')}→${String(newNum).padStart(2, '0')}`
        ],
        outsideTargetSumRange: config.sumFilterMode === 'soft' && !inSumRange
      };

      current[slotIdx] = mutated;
      const candEval = computeGlobalPortfolioObjective(current, config, duqueIndex, tqIndex);
      const delta = candEval.objective - currentEval.objective;

      if (delta > 0 || rng.next() < Math.exp(delta / temp)) {
        currentKeys.delete(oldTicket.key);
        currentKeys.add(newKey);
        currentEval = candEval;
        swapsAccepted++;
        if (candEval.objective > bestEval.objective) {
          bestEval = candEval;
          best = [...current];
        }
      } else {
        current[slotIdx] = oldTicket;
      }
    }
  }

  // Garantia estrita de não regressão: se busca não superou inicial, retorna inicial
  const finalPortfolio = bestEval.objective >= initialEval.objective ? best : selected;
  const finalMetrics = bestEval.objective >= initialEval.objective ? bestEval : initialEval;

  return {
    optimized: finalPortfolio,
    beforeObjective: initialEval.objective,
    afterObjective: finalMetrics.objective,
    beforeUniquePairs: initialEval.uniquePairs,
    afterUniquePairs: finalMetrics.uniquePairs,
    beforeUniqueTriples: initialEval.uniqueTriples,
    afterUniqueTriples: finalMetrics.uniqueTriples,
    swapsAccepted,
    executionMs: Math.round((performance.now() - t0) * 100) / 100
  };
}

// ============================================================================
// 7. FUNÇÃO PRINCIPAL INDEPENDENTE: generateConsolidatedPortfolio
// ============================================================================

export function generateConsolidatedPortfolio(params: {
  candidates: ConsolidatorCandidateInput[];
  config: ConsolidatorConfig;
  latestDraw?: OfficialDrawResult | null;
  historicalIndex?: HistoricalTernoQuadraIndex;
  includeGroupDetails?: boolean;
}): ConsolidatorResult {
  const startTime = performance.now();
  const { config } = params;
  const k = Math.max(6, Math.min(15, Math.trunc(config.betSize)));
  const targetSize = Math.max(1, Math.min(200, Math.trunc(config.targetPortfolioSize)));

  // Índices históricos oficiais (reutilizando engine existente sem recálculo redundante)
  const tqIndex = params.historicalIndex || getMegaSenaHistoricalIndex(params.latestDraw);
  const duqueIndex = buildHistoricalDuqueIndex(tqIndex);
  const recentTqEntry = getRecentWindowCounts(tqIndex, config.recentWindowSize);

  // Filtro opcional de exclusão histórica (quando configurado pelo usuário)
  const useHistExclusion = config.historicalExclusionMode !== 'off';
  const histPredicate = useHistExclusion
    ? createHistoricalPredicate(
        'megasena',
        config.historicalExclusionMode,
        params.latestDraw?.numbers ? [params.latestDraw.numbers] : undefined
      )
    : null;
  const isAllowedTicket = histPredicate
    ? (nums: number[]) => !histPredicate.isExcluded(nums, 0)
    : undefined;

  // Passo 1: Normalização, ordenação, validação de tamanho e desduplicação preservando origens
  const norm = normalizeAndConsolidateCandidates(params.candidates, k);

  // Passo 2: Filtro de soma configurável (ex: 160-240 obrigatório para 6 dezenas)
  const sumFiltered = applyConsolidatorSumFilter(
    norm.candidates,
    config.sumFilterMode,
    config.minSum,
    config.maxSum
  );

  let workingPool = sumFiltered.surviving;
  const allEliminatedBySumWarning = workingPool.length === 0 && norm.candidates.length > 0;

  // Se filtro obrigatório excluiu tudo e recomposição estiver ligada, sintetiza a partir da base dedup pré-filtro
  const seedBaseForPool = norm.candidates.length > 0 ? norm.candidates : workingPool;
  const poolStats = buildCandidatePoolStats(workingPool.length > 0 ? workingPool : seedBaseForPool);

  // Passo 3: Recomposição Inteligente Opcional (concorre na mesma pontuação!)
  let recomposedGeneratedCount = 0;
  if (config.enableRecomposition && seedBaseForPool.length >= 2) {
    const recomposedList = synthesizeRecomposedCandidates({
      baseCandidates: workingPool.length > 0 ? workingPool : seedBaseForPool,
      poolStats,
      config,
      seed: config.seed,
      isAllowedTicket
    });
    recomposedGeneratedCount = recomposedList.length;
    workingPool = [...workingPool, ...recomposedList];
  }

  // Passo 4: Seleção gulosa por valor marginal dinâmico sobre o pool unificado
  const evaluatedCount = workingPool.length;
  const actualTarget = Math.min(targetSize, evaluatedCount);

  const portfolioState: PortfolioRunningState = {
    selectedCount: 0,
    betSize: k,
    selectedNumberFreq: new Uint16Array(61),
    selectedPairCounts: new Uint16Array(TOTAL_POSSIBLE_DUQUES),
    selectedTripleCounts: new Uint16Array(TOTAL_POSSIBLE_TERNOS),
    selectedMasks: []
  };

  const remaining = [...workingPool];
  const greedySelected: ConsolidatedCandidate[] = [];

  for (let slot = 0; slot < actualTarget; slot++) {
    let bestIdx = -1;
    let bestTotalScore = -1e9;

    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      if (isAllowedTicket && !isAllowedTicket(cand.numbers)) continue;
      const evalRes = scoreConsolidatorCandidate({
        candidate: cand,
        portfolioState,
        duqueIndex,
        tqIndex,
        recentTqEntry,
        config
      });
      if (evalRes.breakdown.weightedTotal > bestTotalScore) {
        bestTotalScore = evalRes.breakdown.weightedTotal;
        bestIdx = i;
      }
    }

    // Se histPredicate filtrou todos restantes, relaxa estritamente apenas para não deixar carteira incompleta
    if (bestIdx === -1 && remaining.length > 0) {
      for (let i = 0; i < remaining.length; i++) {
        const evalRes = scoreConsolidatorCandidate({
          candidate: remaining[i],
          portfolioState,
          duqueIndex,
          tqIndex,
          recentTqEntry,
          config
        });
        if (evalRes.breakdown.weightedTotal > bestTotalScore) {
          bestTotalScore = evalRes.breakdown.weightedTotal;
          bestIdx = i;
        }
      }
    }

    if (bestIdx === -1) break;
    const chosen = remaining.splice(bestIdx, 1)[0];
    greedySelected.push(chosen);

    // Atualiza estado incremental da carteira selecionada
    portfolioState.selectedCount++;
    portfolioState.selectedMasks.push(encodeMask60(chosen.numbers));
    for (let i = 0; i < chosen.numbers.length; i++) {
      const a = chosen.numbers[i];
      portfolioState.selectedNumberFreq[a]++;
      const a0 = a - 1;
      const c1a = C1[a0];
      for (let j = i + 1; j < chosen.numbers.length; j++) {
        const b = chosen.numbers[j];
        const b0 = b - 1;
        portfolioState.selectedPairCounts[a0 + PAIR_C2_FAST[b0]]++;
        const c12 = c1a + C2[b0];
        for (let l = j + 1; l < chosen.numbers.length; l++) {
          portfolioState.selectedTripleCounts[c12 + C3[chosen.numbers[l] - 1]]++;
        }
      }
    }
  }

  // Passo 5: Otimização Global Pós-Seleção (Busca Local / Simulated Annealing)
  let finalCandidates = greedySelected;
  let globalOptMetrics = {
    applied: false,
    beforeObjective: 0,
    afterObjective: 0,
    beforeUniquePairs: 0,
    afterUniquePairs: 0,
    beforeUniqueTriples: 0,
    afterUniqueTriples: 0,
    swapsAccepted: 0,
    executionMs: 0
  };

  if (config.enableGlobalOptimization && greedySelected.length >= 2) {
    const optOut = runGlobalPortfolioOptimizationSA({
      selected: greedySelected,
      unselectedPool: remaining,
      config,
      duqueIndex,
      tqIndex,
      seed: config.seed,
      isAllowedTicket
    });
    finalCandidates = optOut.optimized;
    globalOptMetrics = {
      applied: true,
      beforeObjective: optOut.beforeObjective,
      afterObjective: optOut.afterObjective,
      beforeUniquePairs: optOut.beforeUniquePairs,
      afterUniquePairs: optOut.afterUniquePairs,
      beforeUniqueTriples: optOut.beforeUniqueTriples,
      afterUniqueTriples: optOut.afterUniqueTriples,
      swapsAccepted: optOut.swapsAccepted,
      executionMs: optOut.executionMs
    };
  } else {
    const baseObj = computeGlobalPortfolioObjective(greedySelected, config, duqueIndex, tqIndex);
    globalOptMetrics.beforeObjective = baseObj.objective;
    globalOptMetrics.afterObjective = baseObj.objective;
    globalOptMetrics.beforeUniquePairs = baseObj.uniquePairs;
    globalOptMetrics.afterUniquePairs = baseObj.uniquePairs;
    globalOptMetrics.beforeUniqueTriples = baseObj.uniqueTriples;
    globalOptMetrics.afterUniqueTriples = baseObj.uniqueTriples;
  }

  // Passo 6: Geração dos relatórios individuais com decomposição completa de pontuação e grupos 2/3/4
  const reportState: PortfolioRunningState = {
    selectedCount: 0,
    betSize: k,
    selectedNumberFreq: new Uint16Array(61),
    selectedPairCounts: new Uint16Array(TOTAL_POSSIBLE_DUQUES),
    selectedTripleCounts: new Uint16Array(TOTAL_POSSIBLE_TERNOS),
    selectedMasks: []
  };

  const finalMasks = finalCandidates.map(c => encodeMask60(c.numbers));
  const includeDetails = params.includeGroupDetails !== false;
  const selectedGames: ConsolidatorGameReport[] = [];
  let sumScore = 0;
  let recomposedSelectedCount = 0;

  let dNeverTotal = 0;
  let dLowTotal = 0;
  let dInterTotal = 0;
  let dFreqTotal = 0;
  let dRecentTotal = 0;
  let dAllPairsCount = 0;

  for (let idx = 0; idx < finalCandidates.length; idx++) {
    const cand = finalCandidates[idx];
    if (cand.isRecomposed) recomposedSelectedCount++;

    const evalRes = scoreConsolidatorCandidate({
      candidate: cand,
      portfolioState: reportState,
      duqueIndex,
      tqIndex,
      recentTqEntry,
      config
    });

    const duquesAnalysis = analyzeGameDuques(cand.numbers, duqueIndex, {
      recentWindowSize: config.recentWindowSize,
      includeDetails
    });

    const tqReport = analyzeGameTernosAndQuadras(cand.numbers, tqIndex, {
      recentWindowSize: config.recentWindowSize,
      includeGroupDetails: includeDetails,
      scoringConfig: {
        ...DEFAULT_HISTORICAL_SCORING_CONFIG,
        enableTernoAnalysis: config.enableTernosHistory,
        enableQuadraAnalysis: config.enableQuadrasHistory,
        recentWindowSize: config.recentWindowSize
      }
    });

    // Métricas na base de candidatos (Ranking B) e sobreposição real na carteira final
    let numRepSum = 0;
    let pairRepSum = 0;
    let recDuquesPool = 0;
    let recTernosPool = 0;
    const nums = cand.numbers;
    for (let i = 0; i < nums.length; i++) {
      numRepSum += poolStats.numberFreqs[nums[i]];
      for (let j = i + 1; j < nums.length; j++) {
        const pf = poolStats.pairFreqs[pairCombinadicRank(nums[i], nums[j])];
        pairRepSum += pf;
        if (pf >= 2) recDuquesPool++;
        for (let l = j + 1; l < nums.length; l++) {
          if (poolStats.tripleFreqs[tripleCombinadicRank(nums[i], nums[j], nums[l])] >= 2) {
            recTernosPool++;
          }
        }
      }
    }
    const pairsTotal = (nums.length * (nums.length - 1)) / 2;
    let overlapSum = 0;
    let overlapMax = 0;
    const [mLo, mHi] = finalMasks[idx];
    for (let j = 0; j < finalMasks.length; j++) {
      if (j === idx) continue;
      const common = popcount32(mLo & finalMasks[j][0]) + popcount32(mHi & finalMasks[j][1]);
      overlapSum += common;
      if (common > overlapMax) overlapMax = common;
    }

    dNeverTotal += duquesAnalysis.metrics.never;
    dLowTotal += duquesAnalysis.metrics.low;
    dInterTotal += duquesAnalysis.metrics.intermediate;
    dFreqTotal += duquesAnalysis.metrics.frequent;
    dRecentTotal += duquesAnalysis.metrics.highRecentReincidence;
    dAllPairsCount += duquesAnalysis.metrics.total;
    sumScore += evalRes.breakdown.weightedTotal;

    const originNames = cand.distinctSourceStrategies.map(getConsolidatorSourceLabel);
    const originSummary = cand.isRecomposed
      ? `Recomposto por padrões (${cand.recompositionPatterns?.slice(0, 2).join(' • ') || 'base'})`
      : originNames.length > 1
      ? `Convergência de ${originNames.length} motores (${originNames.join(' + ')})`
      : `Origem: ${originNames[0] || 'Consolidador'}`;

    const explanation = `${originSummary} · +${evalRes.marginalNewPairs} pares e +${evalRes.marginalNewTriples} trincas inéditas · Soma ${cand.sum} · Duques: ${duquesAnalysis.metrics.frequent} freq / ${duquesAnalysis.metrics.never + duquesAnalysis.metrics.low} baixos-inéditos · Ternos inéditos: ${tqReport.ternos.unseen}/${tqReport.ternos.total} · Quadras inéditas: ${tqReport.quadras.unseen}/${tqReport.quadras.total}.`;

    selectedGames.push({
      rank: idx + 1,
      candidate: cand,
      scoreBreakdown: evalRes.breakdown,
      marginalNewPairs: evalRes.marginalNewPairs,
      marginalNewTriples: evalRes.marginalNewTriples,
      bandCounts: computeBandCounts(cand.numbers),
      duquesSummary: duquesAnalysis.metrics,
      ternosQuadrasReport: tqReport,
      duqueDetails: duquesAnalysis.details,
      tripleDetails: tqReport.tripleDetails,
      quadraDetails: tqReport.quadraDetails,
      poolMetrics: {
        avgNumberRepetitionInPool: nums.length > 0 ? numRepSum / nums.length : 0,
        avgPairRepetitionInPool: pairsTotal > 0 ? pairRepSum / pairsTotal : 0,
        recurrentDuquesInPoolCount: recDuquesPool,
        recurrentTernosInPoolCount: recTernosPool,
        overlapWithPortfolioAvg: finalMasks.length > 1 ? overlapSum / (finalMasks.length - 1) : 0,
        overlapWithPortfolioMax: overlapMax
      },
      explanation
    });

    // Atualiza estado corrente para medir ganho marginal sequencial
    reportState.selectedCount++;
    reportState.selectedMasks.push(finalMasks[idx]);
    for (let i = 0; i < nums.length; i++) {
      const a = nums[i];
      reportState.selectedNumberFreq[a]++;
      const a0 = a - 1;
      const c1a = C1[a0];
      for (let j = i + 1; j < nums.length; j++) {
        const b = nums[j];
        const b0 = b - 1;
        reportState.selectedPairCounts[a0 + PAIR_C2_FAST[b0]]++;
        const c12 = c1a + C2[b0];
        for (let l = j + 1; l < nums.length; l++) {
          reportState.selectedTripleCounts[c12 + C3[nums[l] - 1]]++;
        }
      }
    }
  }

  // Estatísticas por estratégia de origem
  const sourceStatsMap = new Map<ConsolidatorSourceId, { raw: number; survived: number; selected: number }>();
  for (const s of config.selectedSources) {
    sourceStatsMap.set(s, { raw: norm.sourceRawCounts.get(s) || 0, survived: 0, selected: 0 });
  }
  for (const [src, rawCnt] of norm.sourceRawCounts.entries()) {
    if (!sourceStatsMap.has(src)) {
      sourceStatsMap.set(src, { raw: rawCnt, survived: 0, selected: 0 });
    }
  }
  for (const cand of sumFiltered.surviving) {
    for (const src of cand.distinctSourceStrategies) {
      const rec = sourceStatsMap.get(src) || { raw: 0, survived: 0, selected: 0 };
      rec.survived++;
      sourceStatsMap.set(src, rec);
    }
  }
  for (const cand of finalCandidates) {
    for (const src of cand.distinctSourceStrategies) {
      const rec = sourceStatsMap.get(src) || { raw: 0, survived: 0, selected: 0 };
      rec.selected++;
      sourceStatsMap.set(src, rec);
    }
  }
  const totalSelectedRefs = Math.max(
    1,
    Array.from(sourceStatsMap.values()).reduce((acc, v) => acc + v.selected, 0)
  );
  const sourceContributions: SourceContributionStat[] = Array.from(sourceStatsMap.entries())
    .map(([sourceId, s]) => ({
      sourceId,
      label: getConsolidatorSourceLabel(sourceId),
      rawSupplied: s.raw,
      survivedFilter: s.survived,
      selectedFinal: s.selected,
      sharePct: (s.selected / totalSelectedRefs) * 100
    }))
    .sort((a, b) => b.selectedFinal - a.selectedFinal || b.survivedFilter - a.survivedFilter);

  const gamesNumbers = finalCandidates.map(c => c.numbers);
  const coverage = analyzePortfolioCoverage(gamesNumbers, 60);
  const structuralMetrics = analyzePortfolioStructuralMetrics(gamesNumbers);
  const historicalReport = analyzePortfolioHistoricalReport(gamesNumbers, tqIndex, {
    ...DEFAULT_HISTORICAL_SCORING_CONFIG,
    enableTernoAnalysis: config.enableTernosHistory,
    enableQuadraAnalysis: config.enableQuadrasHistory,
    recentWindowSize: config.recentWindowSize
  });
  const duqueUniverseSummary = getDuqueUniverseSummary(duqueIndex, 10);
  const gDiv = Math.max(1, finalCandidates.length);

  return {
    executedAt: Date.now(),
    config,
    seedUsed: config.seed,
    targetContest: config.targetContest,
    pipelineStats: {
      initialCandidatesCount: norm.initialCandidatesCount,
      invalidDiscardedCount: norm.invalidDiscardedCount,
      postDedupCount: norm.candidates.length,
      duplicatesMergedCount: norm.duplicatesMergedCount,
      eliminatedBySumCount: sumFiltered.eliminatedBySumCount,
      outsideSumSoftCount: sumFiltered.outsideSumSoftCount,
      recomposedGeneratedCount,
      evaluatedCount,
      selectedCount: finalCandidates.length,
      recomposedSelectedCount,
      allEliminatedBySumWarning,
      pipelineExecutionMs: Math.round((performance.now() - startTime) * 100) / 100
    },
    sourceContributions,
    selectedGames,
    gamesNumbers,
    coverage,
    structuralMetrics,
    historicalReport,
    duqueUniverseSummary,
    duquesAggregate: {
      avgNever: dNeverTotal / gDiv,
      avgLow: dLowTotal / gDiv,
      avgIntermediate: dInterTotal / gDiv,
      avgFrequent: dFreqTotal / gDiv,
      avgHighRecentReincidence: dRecentTotal / gDiv,
      pctFrequentDuques: dAllPairsCount > 0 ? (dFreqTotal / dAllPairsCount) * 100 : 0
    },
    poolRanking: {
      topDezenas: poolStats.topDezenas,
      topDuques: poolStats.topDuques
    },
    officialRanking: {
      topDuques: duqueUniverseSummary.topFrequent,
      recentReincidentDuques: duqueUniverseSummary.topRecentReincident
    },
    globalOptimizationMetrics: globalOptMetrics,
    portfolioOverallScore: finalCandidates.length > 0 ? sumScore / finalCandidates.length : 0
  };
}

// ============================================================================
// 8. COMPARAÇÃO 3 VIAS (A: SELEÇÃO PURA × B: COMPLETO × C: HÍBRIDA ORIGINAL)
// ============================================================================

export function compareConsolidatorPortfolios(params: {
  candidates: ConsolidatorCandidateInput[];
  config: ConsolidatorConfig;
  latestDraw?: OfficialDrawResult | null;
  historicalIndex?: HistoricalTernoQuadraIndex;
}): ConsolidatorThreeWayComparisonReport {
  const { candidates, config, latestDraw, historicalIndex } = params;
  const tqIndex = historicalIndex || getMegaSenaHistoricalIndex(latestDraw);
  const targetSize = Math.max(1, Math.min(200, config.targetPortfolioSize));
  const k = Math.max(6, Math.min(15, config.betSize));
  const ticketPrice = BET_COST_BY_SIZE_MEGA[k] || combinationsCount(k, 6) * 5;

  // A: Consolidador (Seleção Pura — sem recomposição, sem otimização global)
  const tA = performance.now();
  const resA = generateConsolidatedPortfolio({
    candidates,
    config: {
      ...config,
      enableRecomposition: false,
      enableGlobalOptimization: false
    },
    latestDraw,
    historicalIndex: tqIndex,
    includeGroupDetails: false
  });
  const msA = Math.round((performance.now() - tA) * 100) / 100;

  // B: Consolidador Completo (Seleção + Recomposição Inteligente + Otimização Global)
  const tB = performance.now();
  const resB = generateConsolidatedPortfolio({
    candidates,
    config: {
      ...config,
      enableRecomposition: true,
      enableGlobalOptimization: true
    },
    latestDraw,
    historicalIndex: tqIndex,
    includeGroupDetails: false
  });
  const msB = Math.round((performance.now() - tB) * 100) / 100;

  // C: Estratégia Híbrida Original sem consolidação (mesmo tamanho e seed)
  const effectiveSize = resB.gamesNumbers.length || resA.gamesNumbers.length || targetSize;
  const tC = performance.now();
  const hybridRes = generateHybridCoveragePortfolio({
    portfolioSize: effectiveSize,
    betSize: k,
    maxNum: 60,
    seed: config.seed,
    candidatesPerTicket: 220,
    historicalExclusionMode: config.historicalExclusionMode,
    historicalIndex: tqIndex
  });
  const msC = Math.round((performance.now() - tC) * 100) / 100;

  const duqueIndex = buildHistoricalDuqueIndex(tqIndex);
  let hDuqueFreq = 0;
  let hDuqueNever = 0;
  for (const g of hybridRes.games) {
    const d = analyzeGameDuques(g, duqueIndex, { recentWindowSize: config.recentWindowSize });
    hDuqueFreq += d.metrics.frequent;
    hDuqueNever += d.metrics.never;
  }
  const hDiv = Math.max(1, hybridRes.games.length);
  const hHistorical =
    hybridRes.historicalReport || analyzePortfolioHistoricalReport(hybridRes.games, tqIndex);

  return {
    executedAt: Date.now(),
    seed: config.seed,
    targetContest: config.targetContest,
    portfolioSize: effectiveSize,
    betSize: k,
    ticketPrice,
    totalCost: effectiveSize * ticketPrice,
    A_selectionOnly: {
      variantId: 'A_selection_only',
      label: 'A: Consolidador (Seleção Pura)',
      gamesCount: resA.gamesNumbers.length,
      betSize: k,
      totalCost: resA.gamesNumbers.length * ticketPrice,
      coverage: resA.coverage,
      structural: resA.structuralMetrics,
      historical: resA.historicalReport,
      duquesAvgFrequent: resA.duquesAggregate.avgFrequent,
      duquesAvgNever: resA.duquesAggregate.avgNever,
      portfolioScore: resA.portfolioOverallScore,
      executionMs: msA,
      games: resA.gamesNumbers
    },
    B_fullConsolidator: {
      variantId: 'B_selection_recomp_opt',
      label: 'B: Consolidador Completo (Seleção + Recomposição + Otim. Global)',
      gamesCount: resB.gamesNumbers.length,
      betSize: k,
      totalCost: resB.gamesNumbers.length * ticketPrice,
      coverage: resB.coverage,
      structural: resB.structuralMetrics,
      historical: resB.historicalReport,
      duquesAvgFrequent: resB.duquesAggregate.avgFrequent,
      duquesAvgNever: resB.duquesAggregate.avgNever,
      portfolioScore: resB.portfolioOverallScore,
      executionMs: msB,
      games: resB.gamesNumbers
    },
    C_originalHybrid: {
      variantId: 'C_original_hybrid',
      label: 'C: Estratégia Híbrida Original (Sem Consolidação)',
      gamesCount: hybridRes.games.length,
      betSize: k,
      totalCost: hybridRes.games.length * ticketPrice,
      coverage: hybridRes.coverage,
      structural: hybridRes.structuralMetrics,
      historical: hHistorical,
      duquesAvgFrequent: hDuqueFreq / hDiv,
      duquesAvgNever: hDuqueNever / hDiv,
      portfolioScore:
        (hybridRes.coverage.pairCoveragePct * 0.6 + hybridRes.structuralMetrics.pctSum160to240 * 0.4),
      executionMs: msC,
      games: hybridRes.games
    }
  };
}

// ============================================================================
// 9. COMPARAÇÃO CRONOLÓGICA WALK-FORWARD ESTRITAMENTE CAUSAL (< t)
// ============================================================================

export async function runConsolidatorWalkForwardComparison(params: {
  contestsLimit?: number;
  portfolioSize?: number;
  betSize?: number;
  seed?: number;
  configOverrides?: Partial<ConsolidatorConfig>;
  latestOfficialDraw?: OfficialDrawResult;
  onProgress?: (done: number, total: number) => void;
  signal?: AbortSignal;
}): Promise<ConsolidatorWalkForwardReport> {
  const rawDraws = getHistoricalDrawsForBacktest('megasena', params.latestOfficialDraw);
  const sortedAsc = [...rawDraws].sort((a, b) => a.contest - b.contest);
  const contestsLimit = Math.max(5, Math.min(250, params.contestsLimit ?? 30));
  const portfolioSize = Math.max(5, Math.min(30, params.portfolioSize ?? 12));
  const betSize = Math.max(6, Math.min(10, params.betSize ?? 6));
  const baseSeed = params.seed ?? 2026099;

  // Garante histórico mínimo prévio (< t) antes de iniciar janela de avaliação
  const evalStartIdx = Math.max(120, sortedAsc.length - contestsLimit);
  const causalIndex = createEmptyHistoricalIndex();
  for (let i = 0; i < evalStartIdx; i++) {
    const d = sortedAsc[i];
    appendDrawToHistoricalIndex(causalIndex, {
      contest: d.contest,
      date: d.date,
      numbers: d.numbers
    });
  }

  const totalToEval = sortedAsc.length - evalStartIdx;
  const initAcc = (
    variantId: ConsolidatorWalkForwardVariantStats['variantId'],
    label: string
  ) => ({
    variantId,
    label,
    contestsEvaluated: 0,
    contestsWith3Plus: 0,
    contestsWith4Plus: 0,
    ternos: 0,
    quadras: 0,
    quinas: 0,
    senas: 0,
    sumUniquePairs: 0,
    sumUniqueTriples: 0,
    sumPctTarget: 0,
    sumMaxHits: 0
  });

  const accA = initAcc('A_selection_only', 'A: Consolidador (Seleção Pura)');
  const accB = initAcc('B_selection_recomp_opt', 'B: Consolidador Completo');
  const accC = initAcc('C_original_hybrid', 'C: Híbrida Original');

  const updateAcc = (
    acc: ReturnType<typeof initAcc>,
    games: number[][],
    ev: PortfolioDrawEvaluation,
    cov: PortfolioCoverageMetrics,
    pctSum: number
  ) => {
    acc.contestsEvaluated++;
    if (ev.hasAny3Plus) acc.contestsWith3Plus++;
    if (ev.hasAny4Plus) acc.contestsWith4Plus++;
    acc.ternos += ev.ternos;
    acc.quadras += ev.quadras;
    acc.quinas += ev.quinas;
    acc.senas += ev.senas;
    acc.sumUniquePairs += cov.uniquePairs;
    acc.sumUniqueTriples += cov.uniqueTriples;
    acc.sumPctTarget += pctSum;
    acc.sumMaxHits += ev.maxHitsInPortfolio;
  };

  for (let pos = evalStartIdx; pos < sortedAsc.length; pos++) {
    if (params.signal?.aborted) {
      throw new DOMException('Walk-forward do Consolidador cancelado.', 'AbortError');
    }
    const prevDraw = sortedAsc[pos - 1];
    const targetDraw = sortedAsc[pos];
    const stepSeed = baseSeed + targetDraw.contest;

    const cfg = createDefaultConsolidatorConfig({
      ...(params.configOverrides || {}),
      targetPortfolioSize: portfolioSize,
      betSize,
      targetContest: targetDraw.contest,
      seed: stepSeed,
      candidatesPerSource: 8,
      selectedSources: ['hybrid_combinatorial', 'combinatorial_cover', 'balanced', 'momentum', 'entropy_shannon'],
      globalOptimizationIterations: 60
    });

    const latestCausalDraw: OfficialDrawResult = {
      contestNumber: prevDraw.contest,
      date: prevDraw.date,
      numbers: prevDraw.numbers
    };

    const poolCandidates = collectConsolidatorCandidatesSync({
      selectedSources: cfg.selectedSources,
      candidatesPerSource: cfg.candidatesPerSource,
      betSize,
      targetContest: targetDraw.contest,
      seed: stepSeed,
      latestDraw: latestCausalDraw,
      historicalIndex: causalIndex,
      historicalExclusionMode: 'off'
    });

    const cmp = compareConsolidatorPortfolios({
      candidates: poolCandidates,
      config: cfg,
      latestDraw: latestCausalDraw,
      historicalIndex: causalIndex
    });

    updateAcc(
      accA,
      cmp.A_selectionOnly.games,
      evaluatePortfolioAgainstDraw(cmp.A_selectionOnly.games, targetDraw.numbers),
      cmp.A_selectionOnly.coverage,
      cmp.A_selectionOnly.structural.pctSum160to240
    );
    updateAcc(
      accB,
      cmp.B_fullConsolidator.games,
      evaluatePortfolioAgainstDraw(cmp.B_fullConsolidator.games, targetDraw.numbers),
      cmp.B_fullConsolidator.coverage,
      cmp.B_fullConsolidator.structural.pctSum160to240
    );
    updateAcc(
      accC,
      cmp.C_originalHybrid.games,
      evaluatePortfolioAgainstDraw(cmp.C_originalHybrid.games, targetDraw.numbers),
      cmp.C_originalHybrid.coverage,
      cmp.C_originalHybrid.structural.pctSum160to240
    );

    // Somente APÓS avaliar o concurso t, adiciona t ao índice causal (< t+1)
    appendDrawToHistoricalIndex(causalIndex, {
      contest: targetDraw.contest,
      date: targetDraw.date,
      numbers: targetDraw.numbers
    });

    const done = pos - evalStartIdx + 1;
    if (params.onProgress) params.onProgress(done, totalToEval);
    if (done % 4 === 0) {
      await new Promise<void>(resolve => setTimeout(resolve, 0));
    }
  }

  const finalize = (acc: ReturnType<typeof initAcc>): ConsolidatorWalkForwardVariantStats => {
    const n = Math.max(1, acc.contestsEvaluated);
    return {
      variantId: acc.variantId,
      label: acc.label,
      contestsEvaluated: acc.contestsEvaluated,
      contestsWith3Plus: acc.contestsWith3Plus,
      rate3PlusPct: (acc.contestsWith3Plus / n) * 100,
      contestsWith4Plus: acc.contestsWith4Plus,
      rate4PlusPct: (acc.contestsWith4Plus / n) * 100,
      ternos: acc.ternos,
      quadras: acc.quadras,
      quinas: acc.quinas,
      senas: acc.senas,
      avgUniquePairs: acc.sumUniquePairs / n,
      avgUniqueTriples: acc.sumUniqueTriples / n,
      avgPctSumTarget: acc.sumPctTarget / n,
      avgMaxHits: acc.sumMaxHits / n
    };
  };

  const ticketPrice = BET_COST_BY_SIZE_MEGA[betSize] || 5;
  return {
    executedAt: Date.now(),
    seed: baseSeed,
    contestsEvaluated: totalToEval,
    startContest: sortedAsc[evalStartIdx]?.contest || 0,
    endContest: sortedAsc[sortedAsc.length - 1]?.contest || 0,
    portfolioSize,
    betSize,
    totalCostPerContest: portfolioSize * ticketPrice,
    A_selectionOnly: finalize(accA),
    B_fullConsolidator: finalize(accB),
    C_originalHybrid: finalize(accC),
    causalNote: `Protocolo walk-forward estritamente causal (< t): cada concurso foi avaliado usando exclusivamente resultados anteriores ao sorteio analisado (${totalToEval} concursos reais).`
  };
}

// Re-export auxiliar para facilitar consumo único
export { drawRandomTicket, evaluatePortfolioAgainstDraw };
