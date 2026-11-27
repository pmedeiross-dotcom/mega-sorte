
export interface AnalysisResult {
  hasSena: boolean;
  hasQuina: boolean;
  hasQuadra: boolean;
  hasTerno: boolean;
  details: string;
  matchCounts: {
    sena: number;
    quina: number;
    quadra: number;
    terno: number;
  };
}

export type CalculationStrategy = 
  | 'balanced'             // Padrão Ouro Multi-Objetivo (Pareto + Poisson/Bernoulli + Moldura)
  | 'momentum'             // Decaimento Exponencial & Momentum Recente (últimos 50-100 concursos)
  | 'cycle_delay'          // Pressão Estatística (Z-Score de Atraso & Fechamento de Ciclo)
  | 'cooccurrence'         // Coocorrência & Duques de Alta Afinidade (Lift Positivo)
  | 'entropy_shannon'      // Máxima Entropia de Shannon & Dispersão Uniforme
  | 'combinatorial_cover'  // Otimização Combinatória Anti-Colisão de Carteira (Recomendado)
  | 'hybrid_combinatorial'; // Estratégia Híbrida de Cobertura Combinatória (Pares/Trincas + Equilíbrio Suave)

export interface AdvancedBetMetrics {
  duquePair?: [number, number];
  duqueName?: string;
  primesCount: number;
  fibonacciCount: number;
  multiplesOfThreeCount: number;
  frameCount: number;
  centerCount: number;
  paretoCount: number;
  cycleMissingCount: number;
  maxInRow: number;
  maxInCol: number;
  historicalHotCount: number;
  advancedScore?: number;
  // Sugestões e Métricas Matemáticas Avançadas
  strategyUsed?: CalculationStrategy;
  hybridSeed?: number;
  shannonEntropy?: number;
  entropyLabel?: 'Baixa' | 'Ideal' | 'Alta';
  delayZScoreMax?: number;
  hasHighPressureDezena?: boolean;
  cooccurrenceLiftAvg?: number;
  chiSquareConformity?: number;
  smartSuggestions?: string[];
}

export type LotteryType = 'megasena' | 'maismilionaria' | 'lotofacil';

export interface Bet {
  id: string;
  numbers: number[];
  trevos?: number[]; // Trevos para +Milionária (1 a 6)
  lottery?: LotteryType;
  createdAt: number;
  type: 'manual' | 'random' | 'ai' | 'smart_rules';
  reasoning?: string;
  groundingUrls?: Array<{ uri: string; title: string }>;
  analysis?: AnalysisResult;
  sum: number;
  sumStatus: 'low' | 'ideal' | 'high';
  advancedMetrics?: AdvancedBetMetrics;
  userId?: string;
  isCloudSynced?: boolean;
  isFavorite?: boolean;
}

export interface TernoBoostProfile {
  lottery: LotteryType;
  sourceSimulationsCount: number;
  ternoSimulationsCount: number;
  minHitsThreshold: number;
  topNumbers: number[];
  matchedHotNumbers: number[];
  numberWeights: Record<number, number>;
  targetSumMin: number;
  targetSumMax: number;
  avgSum: number;
  preferredEvenCounts: number[];
  avgFrameCount: number;
  avgPrimesCount: number;
  topPairs: Array<[number, number]>;
  updatedAt: number;
}

export type HistoricalExclusionMode =
  | 'no_quadra_no_terno_recent'
  | 'no_quadra_all'
  | 'no_quina_all'
  | 'off';

export type RecentHistoryWindowSize = 10 | 20 | 30 | 62 | 100;

export interface HistoricalScoringConfig {
  enableTernoAnalysis: boolean;
  enableQuadraAnalysis: boolean;
  enableRecentAnalysis: boolean;
  recentWindowSize: RecentHistoryWindowSize;
  ternoWeightPct: number;
  quadraWeightPct: number;
  penalizeReincidence: boolean;
}

export interface GeneratorLogic {
  repeat1to2: boolean;
  balanceEvenOdd: boolean;
  sum160to240: boolean;
  spreadDistribution: boolean;
  concentrate20to50: boolean;
  max2Consecutive: boolean;
  max2IdenticalEndings: boolean;
  preferHistoricalHotNumbers?: boolean;
  // Pilares da Análise Avançada
  useAdvancedDuques?: boolean;
  frameAndCenterBalance?: boolean;
  balancePrimesAndFibonacci?: boolean;
  paretoTopSelection?: boolean;
  includeCycleDezenas?: boolean;
  multiplesOfThreeBalance?: boolean;
  rowAndColDispersion?: boolean;
  // Estratégia de Cálculo Matemático
  calculationStrategy?: CalculationStrategy;
  // Seed determinística opcional para reprodutibilidade da carteira (Estratégia Híbrida)
  portfolioSeed?: number;
  hybridPostOptimization?: boolean;
  // Tamanho do sub-pool de dezenas para carteiras concentradas (60 = Cobertura Global padrão)
  portfolioSubPoolSize?: number;
  // Filtro de Plausibilidade Histórica (Centralizar nos clusters de máxima densidade)
  strictPlausibilityFilter?: boolean;
  // Filtro Anti-Repetição Histórica (ignora candidatos que já fizeram Sena/Quina/Quadra/Terno)
  historicalExclusionMode?: HistoricalExclusionMode;
  // Pontuação Histórica Integrada de Ternos e Quadras (critério secundário de diversificação)
  historicalScoring?: HistoricalScoringConfig;
  // Reforço Estatístico a partir de Simulações de Backtesting que acertaram Terno (3+ dezenas)
  useTernoStatsBoost?: boolean;
  ternoBoostProfile?: TernoBoostProfile;
}

export interface OfficialDrawResult {
  contestNumber: number;
  date: string;
  numbers: number[];
  trevos?: number[]; // Trevos para +Milionária (1 a 6)
  accumulated?: boolean;
  nextContestDate?: string;
  estimatedNextPrize?: string;
  prizeSena?: string;
  winnersSena?: number;
  lastUpdated?: number;
  source?: 'api' | 'official_archive' | 'manual';
  lottery?: LotteryType;
}

export interface ContestDraw {
  contestNumber: number;
  date: string;
  numbers: number[];
}

export interface CacheStats {
  isOnline: boolean;
  entriesCount: number;
  megaSenaDrawsCount: number;
  maisMilionariaDrawsCount: number;
  hasCachedMegaAnalytics: boolean;
  hasCachedMaisMilionariaAnalytics: boolean;
  hasCachedSequences: boolean;
  cachedBetsCount: number;
  estimatedSizeKb: number;
  lastUpdated: number;
  serviceWorkerActive: boolean;
  hitCount: number;
  missCount: number;
}

export interface AIRootResponse {
  numbers: number[];
  reasoning: string;
  groundingUrls?: Array<{ uri: string; title: string }>;
}

export interface AIBatchResponse {
  games: Array<{
    numbers: number[];
    reasoning: string;
  }>;
  groundingUrls?: Array<{ uri: string; title: string }>;
}

// ============================================================================
// CONSOLIDADOR INTELIGENTE DE CARTEIRAS (2ª CAMADA DE OTIMIZAÇÃO)
// ============================================================================

export type ConsolidatorSourceId =
  | 'hybrid_combinatorial'
  | 'combinatorial_cover'
  | 'ai'
  | 'smart_rules'
  | 'balanced'
  | 'momentum'
  | 'cycle_delay'
  | 'cooccurrence'
  | 'entropy_shannon'
  | 'saved_bets';

export type SumFilterMode = 'mandatory' | 'soft' | 'off';

export type HistoricalFrequencyOrientation =
  | 'balanced'
  | 'prioritize_frequent'
  | 'prioritize_infrequent'
  | 'off';

export interface ConsolidatorWeights {
  unseenPairsPct: number;
  unseenTriplesPct: number;
  numberBalancePct: number;
  duquesHistoryPct: number;
  ternosHistoryPct: number;
  quadrasHistoryPct: number;
  structuralSumPct: number;
  redundancyPenaltyPct: number;
}

export interface CandidateOriginRecord {
  sourceStrategy: ConsolidatorSourceId;
  generationId: string;
  seed?: number;
  createdAt: number;
  originalScore?: number;
  targetContest?: number;
  reasoning?: string;
}

export interface ConsolidatorCandidateInput {
  numbers: number[];
  sourceStrategy: ConsolidatorSourceId;
  generationId: string;
  seed?: number;
  createdAt?: number;
  originalScore?: number;
  targetContest?: number;
  reasoning?: string;
  stats?: Record<string, number | string | boolean>;
}

export interface ConsolidatedCandidate {
  id: string;
  key: string;
  numbers: number[];
  betSize: number;
  sum: number;
  evenCount: number;
  oddCount: number;
  origins: CandidateOriginRecord[];
  distinctSourceStrategies: ConsolidatorSourceId[];
  engineHitCount: number;
  bestOriginalScore: number;
  isRecomposed?: boolean;
  recompositionPatterns?: string[];
  recompositionSourceIds?: string[];
  outsideTargetSumRange?: boolean;
}

export interface ConsolidatorScoreBreakdown {
  unseenPairsScore: number;
  unseenTriplesScore: number;
  numberBalanceScore: number;
  duquesHistoryScore: number;
  ternosHistoryScore: number;
  quadrasHistoryScore: number;
  structuralSumScore: number;
  redundancyScore: number;
  multiEngineSecondaryBonus: number;
  weightedTotal: number;
}

export interface ConsolidatorConfig {
  selectedSources: ConsolidatorSourceId[];
  candidatesPerSource: number;
  targetPortfolioSize: number;
  betSize: number;
  sumFilterMode: SumFilterMode;
  minSum: number;
  maxSum: number;
  enableDuquesHistory: boolean;
  enableTernosHistory: boolean;
  enableQuadrasHistory: boolean;
  recentWindowSize: RecentHistoryWindowSize;
  frequencyOrientation: HistoricalFrequencyOrientation;
  enableRecomposition: boolean;
  recompositionMaxCandidates?: number;
  enableGlobalOptimization: boolean;
  globalOptimizationIterations?: number;
  historicalExclusionMode: HistoricalExclusionMode;
  seed: number;
  targetContest: number;
  weights: ConsolidatorWeights;
}

