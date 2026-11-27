import React, { useEffect, useMemo, useState } from 'react';
import {
  Layers,
  Sparkles,
  Sliders,
  ShieldCheck,
  GitCompare,
  History,
  ChevronDown,
  ChevronUp,
  Lock,
  Save,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  BarChart3,
  Zap,
  Info
} from 'lucide-react';
import type {
  Bet,
  ConsolidatorConfig,
  ConsolidatorSourceId,
  GeneratorLogic,
  HistoricalExclusionMode,
  HistoricalFrequencyOrientation,
  OfficialDrawResult,
  RecentHistoryWindowSize,
  SumFilterMode
} from '../types';
import {
  collectConsolidatorCandidates,
  compareConsolidatorPortfolios,
  CONSOLIDATOR_SOURCE_CATALOG,
  ConsolidatorGameReport,
  ConsolidatorResult,
  ConsolidatorThreeWayComparisonReport,
  ConsolidatorWalkForwardReport,
  createDefaultConsolidatorConfig,
  DEFAULT_CONSOLIDATOR_WEIGHTS,
  generateConsolidatedPortfolio,
  getConsolidatorSourceLabel,
  getDefaultConsolidatorSumRange,
  runConsolidatorWalkForwardComparison
} from '../utils/portfolioConsolidatorEngine';
import {
  analyzePortfolioCoverage,
  computeCommitmentHash,
  generateRandomDistinctPortfolio,
  ProspectiveAuditEntry
} from '../utils/portfolioOptimizer';
import {
  analyzePortfolioStructuralMetrics,
  createExplicitRandomSeed,
  deriveDeterministicSeed,
  SeededRng
} from '../utils/hybridCoverageStrategy';
import { BET_COST_BY_SIZE_MEGA } from '../utils/probabilityEngine';

const PROSPECTIVE_STORAGE_KEY = 'mega_sorte_prospective_ledger_v1';

interface SmartConsolidatorPanelProps {
  betCount: number;
  latestOfficialDraw: OfficialDrawResult;
  logicOptions: GeneratorLogic;
  savedBets: Bet[];
  onSaveConsolidatedGames: (games: Array<{ numbers: number[]; reasoning: string; score?: number }>) => void;
  onRegisteredProspective?: (targetContest: number) => void;
  onToast?: (message: string, type?: 'success' | 'info' | 'error') => void;
}

export const SmartConsolidatorPanel: React.FC<SmartConsolidatorPanelProps> = ({
  betCount,
  latestOfficialDraw,
  logicOptions,
  savedBets,
  onSaveConsolidatedGames,
  onRegisteredProspective,
  onToast
}) => {
  const safeBetSize = Math.max(6, Math.min(15, betCount || 6));
  const initialRange = getDefaultConsolidatorSumRange(safeBetSize);

  const [selectedSources, setSelectedSources] = useState<ConsolidatorSourceId[]>([
    'hybrid_combinatorial',
    'combinatorial_cover',
    'smart_rules',
    'balanced',
    'momentum',
    'cycle_delay',
    'cooccurrence',
    'entropy_shannon'
  ]);
  const [candidatesPerSource, setCandidatesPerSource] = useState<number>(15);
  const [targetPortfolioSize, setTargetPortfolioSize] = useState<number>(12);
  const [sumFilterMode, setSumFilterMode] = useState<SumFilterMode>('mandatory');
  const [minSum, setMinSum] = useState<number>(initialRange.minSum);
  const [maxSum, setMaxSum] = useState<number>(initialRange.maxSum);
  const [enableDuquesHistory, setEnableDuquesHistory] = useState<boolean>(true);
  const [enableTernosHistory, setEnableTernosHistory] = useState<boolean>(true);
  const [enableQuadrasHistory, setEnableQuadrasHistory] = useState<boolean>(true);
  const [recentWindowSize, setRecentWindowSize] = useState<RecentHistoryWindowSize>(62);
  const [frequencyOrientation, setFrequencyOrientation] = useState<HistoricalFrequencyOrientation>('balanced');
  const [enableRecomposition, setEnableRecomposition] = useState<boolean>(true);
  const [enableGlobalOptimization, setEnableGlobalOptimization] = useState<boolean>(true);
  const [historicalExclusionMode, setHistoricalExclusionMode] = useState<HistoricalExclusionMode>('off');
  const [seedInput, setSeedInput] = useState<string>(() => String(createExplicitRandomSeed()));
  const [targetContest, setTargetContest] = useState<number>(() => (latestOfficialDraw?.contestNumber || 3089) + 1);
  const [weights, setWeights] = useState(DEFAULT_CONSOLIDATOR_WEIGHTS);
  const [showWeightsConfig, setShowWeightsConfig] = useState<boolean>(false);

  // Atualiza automaticamente a faixa recomendada ao alterar a quantidade de dezenas por jogo
  useEffect(() => {
    const rng = getDefaultConsolidatorSumRange(safeBetSize);
    setMinSum(rng.minSum);
    setMaxSum(rng.maxSum);
  }, [safeBetSize]);

  useEffect(() => {
    if (latestOfficialDraw?.contestNumber) {
      setTargetContest(latestOfficialDraw.contestNumber + 1);
    }
  }, [latestOfficialDraw?.contestNumber]);

  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [isComparing, setIsComparing] = useState<boolean>(false);
  const [isWalkForwarding, setIsWalkForwarding] = useState<boolean>(false);
  const [walkProgress, setWalkProgress] = useState<{ done: number; total: number }>({ done: 0, total: 25 });
  const [isRegisteringAudit, setIsRegisteringAudit] = useState<boolean>(false);

  const [result, setResult] = useState<ConsolidatorResult | null>(null);
  const [comparisonReport, setComparisonReport] = useState<ConsolidatorThreeWayComparisonReport | null>(null);
  const [walkForwardReport, setWalkForwardReport] = useState<ConsolidatorWalkForwardReport | null>(null);

  const [expandedGameKey, setExpandedGameKey] = useState<string | null>(null);
  const [expandedGameTab, setExpandedGameTab] = useState<'scores' | 'duques' | 'ternos' | 'quadras' | 'pool'>('scores');
  const [activeSubView, setActiveSubView] = useState<'games' | 'rankings' | 'comparison'>('games');

  const resolvedSeed = useMemo(() => {
    const parsed = Number(seedInput);
    if (Number.isFinite(parsed) && parsed >= 1) return Math.trunc(parsed);
    return deriveDeterministicSeed({
      contestNumber: targetContest,
      portfolioSize: targetPortfolioSize,
      betSize: safeBetSize
    });
  }, [seedInput, targetContest, targetPortfolioSize, safeBetSize]);

  const buildConfig = (): ConsolidatorConfig =>
    createDefaultConsolidatorConfig({
      selectedSources,
      candidatesPerSource,
      targetPortfolioSize,
      betSize: safeBetSize,
      sumFilterMode,
      minSum,
      maxSum,
      enableDuquesHistory,
      enableTernosHistory,
      enableQuadrasHistory,
      recentWindowSize,
      frequencyOrientation,
      enableRecomposition,
      enableGlobalOptimization,
      historicalExclusionMode,
      seed: resolvedSeed,
      targetContest,
      weights
    });

  const toggleSource = (srcId: ConsolidatorSourceId) => {
    setSelectedSources(prev =>
      prev.includes(srcId) ? prev.filter(s => s !== srcId) : [...prev, srcId]
    );
  };

  const handleRunConsolidation = async () => {
    if (selectedSources.length === 0) {
      onToast?.('Selecione pelo menos um motor de origem para consolidar.', 'error');
      return;
    }
    setIsRunning(true);
    try {
      const cfg = buildConfig();
      const candidates = await collectConsolidatorCandidates({
        selectedSources: cfg.selectedSources,
        candidatesPerSource: cfg.candidatesPerSource,
        betSize: cfg.betSize,
        targetContest: cfg.targetContest,
        seed: cfg.seed,
        logicOptions,
        latestDraw: latestOfficialDraw,
        savedBets,
        historicalExclusionMode: cfg.historicalExclusionMode,
        allowRemoteAI: cfg.selectedSources.includes('ai')
      });

      const res = generateConsolidatedPortfolio({
        candidates,
        config: cfg,
        latestDraw: latestOfficialDraw,
        includeGroupDetails: true
      });
      setResult(res);
      setActiveSubView('games');
      setExpandedGameKey(res.selectedGames[0]?.candidate.key || null);
      onToast?.(
        `Consolidador gerou ${res.pipelineStats.selectedCount} jogos otimizados de ${res.pipelineStats.postDedupCount} combinações únicas (${res.coverage.pairCoveragePct.toFixed(1)}% pares).`,
        'success'
      );
    } catch (err) {
      console.error('Erro no Consolidador:', err);
      onToast?.('Falha ao executar consolidação de carteiras.', 'error');
    } finally {
      setIsRunning(false);
    }
  };

  const handleRunThreeWayComparison = async () => {
    if (selectedSources.length === 0) {
      onToast?.('Selecione pelo menos um motor de origem para comparar.', 'error');
      return;
    }
    setIsComparing(true);
    try {
      const cfg = buildConfig();
      const candidates = await collectConsolidatorCandidates({
        selectedSources: cfg.selectedSources,
        candidatesPerSource: cfg.candidatesPerSource,
        betSize: cfg.betSize,
        targetContest: cfg.targetContest,
        seed: cfg.seed,
        logicOptions,
        latestDraw: latestOfficialDraw,
        savedBets,
        historicalExclusionMode: cfg.historicalExclusionMode,
        allowRemoteAI: false
      });

      const cmp = compareConsolidatorPortfolios({
        candidates,
        config: cfg,
        latestDraw: latestOfficialDraw
      });
      setComparisonReport(cmp);
      setActiveSubView('comparison');
      onToast?.('Comparação 3 vias (A × B × C) concluída com mesmo orçamento e seed.', 'success');
    } finally {
      setIsComparing(false);
    }
  };

  const handleRunWalkForward = async () => {
    setIsWalkForwarding(true);
    setWalkProgress({ done: 0, total: 25 });
    try {
      const report = await runConsolidatorWalkForwardComparison({
        contestsLimit: 25,
        portfolioSize: Math.min(20, Math.max(6, targetPortfolioSize)),
        betSize: safeBetSize,
        seed: resolvedSeed,
        configOverrides: {
          sumFilterMode,
          minSum,
          maxSum,
          enableDuquesHistory,
          enableTernosHistory,
          enableQuadrasHistory,
          recentWindowSize,
          frequencyOrientation
        },
        latestOfficialDraw,
        onProgress: (done, total) => setWalkProgress({ done, total })
      });
      setWalkForwardReport(report);
      setActiveSubView('comparison');
      onToast?.(`Backtest Walk-Forward causal concluído (${report.contestsEvaluated} concursos).`, 'success');
    } finally {
      setIsWalkForwarding(false);
    }
  };

  const handleSaveToHistory = () => {
    if (!result || result.selectedGames.length === 0) return;
    onSaveConsolidatedGames(
      result.selectedGames.map(item => ({
        numbers: item.candidate.numbers,
        reasoning: `[Consolidador Inteligente · Score ${item.scoreBreakdown.weightedTotal.toFixed(1)}] ${item.explanation}`,
        score: Math.round(item.scoreBreakdown.weightedTotal)
      }))
    );
  };

  const handleRegisterProspectiveAudit = async () => {
    if (!result || result.gamesNumbers.length === 0) return;
    setIsRegisteringAudit(true);
    try {
      const optimizedGames = result.gamesNumbers;
      const ticketCount = optimizedGames.length;
      const randomSeed = deriveDeterministicSeed({
        contestNumber: result.targetContest,
        portfolioSize: ticketCount,
        betSize: result.config.betSize,
        salt: result.seedUsed + 997
      });
      const randRng = new SeededRng(randomSeed);
      const randomBaselineGames = generateRandomDistinctPortfolio(
        ticketCount,
        result.config.betSize,
        60,
        () => randRng.next()
      );
      const createdAt = Date.now();
      const commitmentHash = await computeCommitmentHash({
        targetContest: result.targetContest,
        createdAt,
        optimizedGames,
        randomBaselineGames,
        strategyKey: 'consolidator',
        seed: result.seedUsed,
        randomSeed
      });

      const unitPrice = BET_COST_BY_SIZE_MEGA[result.config.betSize] || 5;
      const entry: ProspectiveAuditEntry = {
        id: `prosp_cons_${result.targetContest}_${createdAt}`,
        targetContest: result.targetContest,
        createdAt,
        strategyLabel: `Consolidador Inteligente (${result.config.betSize} dez. · ${result.config.selectedSources.length} motores · Seed ${result.seedUsed})`,
        strategyKey: 'consolidator',
        seed: result.seedUsed,
        randomSeed,
        hashVersion: 2,
        ticketCount,
        betSize: result.config.betSize,
        ticketPrice: unitPrice,
        totalCost: ticketCount * unitPrice,
        optimizedGames,
        randomBaselineGames,
        commitmentHash,
        locked: true,
        isSyntheticTest: false,
        optimizedCoverage: analyzePortfolioCoverage(optimizedGames, 60),
        randomCoverage: analyzePortfolioCoverage(randomBaselineGames, 60),
        structuralMetrics: analyzePortfolioStructuralMetrics(optimizedGames),
        consolidatorMeta: {
          sourceStrategies: result.config.selectedSources.map(getConsolidatorSourceLabel),
          initialCandidatesCount: result.pipelineStats.initialCandidatesCount,
          postDedupCount: result.pipelineStats.postDedupCount,
          eliminatedBySumCount: result.pipelineStats.eliminatedBySumCount,
          recomposedSelectedCount: result.pipelineStats.recomposedSelectedCount,
          globalOptimizationApplied: result.globalOptimizationMetrics.applied,
          portfolioScore: Math.round(result.portfolioOverallScore * 10) / 10
        }
      };

      const existingRaw = localStorage.getItem(PROSPECTIVE_STORAGE_KEY);
      const existing: ProspectiveAuditEntry[] = existingRaw ? JSON.parse(existingRaw) : [];
      localStorage.setItem(PROSPECTIVE_STORAGE_KEY, JSON.stringify([entry, ...existing]));
      onRegisteredProspective?.(result.targetContest);
      onToast?.(
        `Carteira consolidada travada na Auditoria Prospectiva (Concurso #${result.targetContest} · SHA-256).`,
        'success'
      );
    } catch (e) {
      console.error('Erro ao registrar na auditoria:', e);
      onToast?.('Não foi possível registrar na Auditoria Prospectiva.', 'error');
    } finally {
      setIsRegisteringAudit(false);
    }
  };

  const activeWeightTotal =
    weights.unseenPairsPct +
    weights.unseenTriplesPct +
    weights.numberBalancePct +
    weights.duquesHistoryPct +
    weights.ternosHistoryPct +
    weights.quadrasHistoryPct +
    weights.structuralSumPct +
    weights.redundancyPenaltyPct;

  const renderExpandedDetails = (item: ConsolidatorGameReport) => {
    return (
      <div className="mt-3 pt-3 border-t border-slate-200 space-y-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'scores' as const, label: 'Pontuação (8 Critérios)' },
            { id: 'duques' as const, label: `Duques C(${item.candidate.betSize},2) = ${item.duquesSummary.total}` },
            { id: 'ternos' as const, label: `Ternos C(${item.candidate.betSize},3) = ${item.ternosQuadrasReport.ternos.total}` },
            { id: 'quadras' as const, label: `Quadras C(${item.candidate.betSize},4) = ${item.ternosQuadrasReport.quadras.total}` },
            { id: 'pool' as const, label: 'Base de Candidatos & Origens' }
          ].map(t => (
            <button
              key={t.id}
              type="button"
              onClick={() => setExpandedGameTab(t.id)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                expandedGameTab === t.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {expandedGameTab === 'scores' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            {[
              { name: 'Pares Inéditos', val: item.scoreBreakdown.unseenPairsScore, w: weights.unseenPairsPct },
              { name: 'Trincas Inéditas', val: item.scoreBreakdown.unseenTriplesScore, w: weights.unseenTriplesPct },
              { name: 'Equilíbrio Dezenas', val: item.scoreBreakdown.numberBalanceScore, w: weights.numberBalancePct },
              { name: 'Duques Hist.', val: item.scoreBreakdown.duquesHistoryScore, w: weights.duquesHistoryPct },
              { name: 'Ternos Hist.', val: item.scoreBreakdown.ternosHistoryScore, w: weights.ternosHistoryPct },
              { name: 'Quadras Hist.', val: item.scoreBreakdown.quadrasHistoryScore, w: weights.quadrasHistoryPct },
              { name: 'Estrutura/Soma', val: item.scoreBreakdown.structuralSumScore, w: weights.structuralSumPct },
              { name: 'Baixa Redundância', val: item.scoreBreakdown.redundancyScore, w: weights.redundancyPenaltyPct }
            ].map(c => (
              <div key={c.name} className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                <div className="flex items-center justify-between text-slate-600">
                  <span className="truncate font-semibold">{c.name}</span>
                  <span className="text-[10px] font-mono">p.{c.w}%</span>
                </div>
                <div className="text-sm font-black text-slate-900 tabular-nums mt-0.5">
                  {c.val.toFixed(1)} / 100
                </div>
              </div>
            ))}
          </div>
        )}

        {expandedGameTab === 'duques' && item.duqueDetails && (
          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-100 text-slate-700 sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5 font-black">Duque</th>
                  <th className="px-2 py-1.5 font-black">Ocorr.</th>
                  <th className="px-2 py-1.5 font-black">10/20/30/62/100</th>
                  <th className="px-2 py-1.5 font-black">1ª / Última</th>
                  <th className="px-2 py-1.5 font-black">Intervalo</th>
                  <th className="px-2 py-1.5 font-black">Classe</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {item.duqueDetails.map(d => (
                  <tr key={d.numbers.join('-')} className="hover:bg-slate-50">
                    <td className="px-2.5 py-1.5 font-black text-slate-900">
                      {d.numbers.map(n => String(n).padStart(2, '0')).join('-')}
                    </td>
                    <td className="px-2 py-1.5 font-bold">{d.occurrences}x</td>
                    <td className="px-2 py-1.5 font-mono text-[10px]">
                      {d.freqLast10}/{d.freqLast20}/{d.freqLast30}/{d.freqLast62}/{d.freqLast100}
                    </td>
                    <td className="px-2 py-1.5 text-[10px] text-slate-600">
                      {d.firstOccurrenceContest ? `#${d.firstOccurrenceContest}` : '—'} → {d.lastOccurrenceContest ? `#${d.lastOccurrenceContest}` : '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      {d.intervalSinceLastOccurrence !== null ? `${d.intervalSinceLastOccurrence} conc.` : 'Inédito'}
                    </td>
                    <td className="px-2 py-1.5">
                      <span className={`font-bold ${
                        d.classification === 'frequent'
                          ? 'text-emerald-700'
                          : d.classification === 'never'
                          ? 'text-slate-500'
                          : 'text-amber-700'
                      }`}>
                        {d.classification === 'frequent'
                          ? 'Frequente'
                          : d.classification === 'intermediate'
                          ? 'Intermediário'
                          : d.classification === 'low'
                          ? 'Pouco freq.'
                          : 'Nunca'}
                        {d.highRecentReincidence ? ' · Recente+' : ''}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {expandedGameTab === 'ternos' && item.tripleDetails && (
          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-100 text-slate-700 sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5 font-black">Terno</th>
                  <th className="px-2 py-1.5 font-black">Ocorr.</th>
                  <th className="px-2 py-1.5 font-black">Conc. Distintos</th>
                  <th className="px-2 py-1.5 font-black">1ª Ocorrência</th>
                  <th className="px-2 py-1.5 font-black">Última Ocorrência</th>
                  <th className="px-2 py-1.5 font-black">Recente ({recentWindowSize})</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {item.tripleDetails.map(t => (
                  <tr key={t.numbers.join('-')} className="hover:bg-slate-50">
                    <td className="px-2.5 py-1.5 font-black text-slate-900">
                      {t.numbers.map(n => String(n).padStart(2, '0')).join('-')}
                    </td>
                    <td className="px-2 py-1.5 font-bold">{t.occurrences}x</td>
                    <td className="px-2 py-1.5">{t.distinctContests}</td>
                    <td className="px-2 py-1.5 text-[10px] text-slate-600">
                      {t.firstOccurrenceContest ? `#${t.firstOccurrenceContest} (${t.firstOccurrenceDate})` : 'Nunca sorteado'}
                    </td>
                    <td className="px-2 py-1.5 text-[10px] text-slate-600">
                      {t.lastOccurrenceContest ? `#${t.lastOccurrenceContest} (${t.lastOccurrenceDate})` : '—'}
                    </td>
                    <td className="px-2 py-1.5">{t.recentOccurrences}x</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {expandedGameTab === 'quadras' && item.quadraDetails && (
          <div className="max-h-56 overflow-y-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-slate-100 text-slate-700 sticky top-0">
                <tr>
                  <th className="px-2.5 py-1.5 font-black">Quadra</th>
                  <th className="px-2 py-1.5 font-black">Ocorr.</th>
                  <th className="px-2 py-1.5 font-black">1ª Ocorrência</th>
                  <th className="px-2 py-1.5 font-black">Última Ocorrência</th>
                  <th className="px-2 py-1.5 font-black">Intervalo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {item.quadraDetails.map(q => (
                  <tr key={q.numbers.join('-')} className="hover:bg-slate-50">
                    <td className="px-2.5 py-1.5 font-black text-slate-900">
                      {q.numbers.map(n => String(n).padStart(2, '0')).join('-')}
                    </td>
                    <td className="px-2 py-1.5 font-bold">{q.occurrences}x</td>
                    <td className="px-2 py-1.5 text-[10px] text-slate-600">
                      {q.firstOccurrenceContest ? `#${q.firstOccurrenceContest} (${q.firstOccurrenceDate})` : 'Inédita na história'}
                    </td>
                    <td className="px-2 py-1.5 text-[10px] text-slate-600">
                      {q.lastOccurrenceContest ? `#${q.lastOccurrenceContest} (${q.lastOccurrenceDate})` : '—'}
                    </td>
                    <td className="px-2 py-1.5">
                      {q.intervalSinceLastOccurrence !== null ? `${q.intervalSinceLastOccurrence} conc.` : 'Inédita'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {expandedGameTab === 'pool' && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
              <p className="font-black text-slate-800">Rastreabilidade de Origem</p>
              <p className="text-slate-600">
                Produzido por <strong>{item.candidate.engineHitCount}</strong> estratégia(s) distinta(s):{' '}
                {item.candidate.distinctSourceStrategies.map(getConsolidatorSourceLabel).join(', ') || 'Consolidador'}
              </p>
              {item.candidate.isRecomposed && item.candidate.recompositionPatterns && (
                <p className="text-indigo-700 font-semibold">
                  Padrões da Recomposição: {item.candidate.recompositionPatterns.join(' • ')}
                </p>
              )}
              <p className="text-slate-500 font-mono text-[10px]">
                IDs de geração: {item.candidate.origins.map(o => o.generationId).slice(0, 3).join(', ')}
              </p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 tabular-nums">
              <p className="font-black text-slate-800">Métricas na Base de Candidatos (Ranking B)</p>
              <p className="text-slate-600">
                Repetição média das dezenas na base: <strong>{item.poolMetrics.avgNumberRepetitionInPool.toFixed(1)}x</strong> · Duques recorrentes no pool: <strong>{item.poolMetrics.recurrentDuquesInPoolCount}</strong>
              </p>
              <p className="text-slate-600">
                Sobreposição na carteira final: média <strong>{item.poolMetrics.overlapWithPortfolioAvg.toFixed(2)}</strong> dez. · máxima <strong>{item.poolMetrics.overlapWithPortfolioMax}</strong> dez.
              </p>
              <p className="text-slate-600">
                Faixas (01–10 .. 51–60): <span className="font-mono">{item.bandCounts.join('-')}</span>
              </p>
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-sm overflow-hidden">
      {/* Cabeçalho do Consolidador */}
      <div className="p-5 sm:p-6 bg-slate-900 text-white border-b border-slate-800 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-md text-[10px] font-black uppercase tracking-wider bg-cyan-500/20 text-cyan-200 border border-cyan-400/30">
                Camada 2 de Inteligência Combinatória
              </span>
              <span className="text-xs text-slate-300 font-semibold">
                Mega-Sena · {safeBetSize} dezenas/jogo · Conc. Alvo #{targetContest}
              </span>
            </div>
            <h3 className="text-lg sm:text-xl font-black tracking-tight flex items-center gap-2">
              <Layers size={20} className="text-cyan-400" />
              <span>Consolidador Inteligente de Carteiras</span>
            </h3>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Reúne candidatos dos motores originais do Mega-Sorte, preserva todas as origens após desduplicação, aplica o filtro de soma e otimiza cobertura marginal de pares, trincas e diversidade histórica.
            </p>
          </div>
          <div className="bg-slate-800/90 border border-slate-700 rounded-2xl px-4 py-2.5 text-right shrink-0">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">Orçamento Alvo</span>
            <span className="text-base font-black text-emerald-400 tabular-nums">
              R$ {(targetPortfolioSize * (BET_COST_BY_SIZE_MEGA[safeBetSize] || 5)).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}
            </span>
            <span className="text-[10px] text-slate-300 block tabular-nums">
              {targetPortfolioSize} jogos × {safeBetSize} dez.
            </span>
          </div>
        </div>

        <div className="p-2.5 rounded-xl bg-slate-800/80 border border-slate-700 text-[11px] text-slate-300 flex items-start gap-2">
          <Info size={14} className="text-cyan-400 shrink-0 mt-0.5" />
          <span>
            <strong>Nota científica:</strong> a análise histórica de duques (1.770), ternos (34.220) e quadras (487.635) atua exclusivamente como instrumento descritivo de equilíbrio e diversificação — frequência passada não altera a probabilidade matemática de sorteios futuros.
          </span>
        </div>
      </div>

      {/* Painel de Configuração */}
      <div className="p-5 sm:p-6 space-y-5 border-b border-slate-200 bg-slate-50/50">
        {/* 1. Seleção de Motores Participantes */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-black uppercase tracking-wider text-slate-800">
              1. Motores Participantes ({selectedSources.length} selecionados)
            </span>
            <div className="flex items-center gap-2 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setSelectedSources(CONSOLIDATOR_SOURCE_CATALOG.map(s => s.id))}
                className="text-cyan-700 hover:underline cursor-pointer"
              >
                Selecionar todos
              </button>
              <span className="text-slate-300">|</span>
              <button
                type="button"
                onClick={() =>
                  setSelectedSources(['hybrid_combinatorial', 'combinatorial_cover', 'smart_rules', 'balanced'])
                }
                className="text-slate-600 hover:underline cursor-pointer"
              >
                Padrão recomendado
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
            {CONSOLIDATOR_SOURCE_CATALOG.map(src => {
              const checked = selectedSources.includes(src.id);
              const savedDisabled = src.id === 'saved_bets' && savedBets.filter(b => (!b.lottery || b.lottery === 'megasena') && b.numbers.length === safeBetSize).length === 0;
              return (
                <label
                  key={src.id}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer flex items-start gap-2 ${
                    checked
                      ? 'bg-cyan-50/80 border-cyan-400 text-slate-900 shadow-2xs'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  } ${savedDisabled ? 'opacity-60' : ''}`}
                  title={src.description}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSource(src.id)}
                    className="mt-0.5 rounded text-cyan-700 w-3.5 h-3.5 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <span className="text-[11px] font-black block truncate">{src.shortLabel}</span>
                    <span className="text-[10px] text-slate-500 block truncate">{src.description}</span>
                  </div>
                </label>
              );
            })}
          </div>
        </div>

        {/* 2. Parâmetros de Volume, Soma, Histórico e Recomposição */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Bloco Volume e Seed */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              2. Volume &amp; Reprodutibilidade
            </h4>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Candidatos / Motor</label>
                <input
                  type="number"
                  min={3}
                  max={100}
                  value={candidatesPerSource}
                  onChange={e => setCandidatesPerSource(Math.max(3, Math.min(100, Number(e.target.value) || 15)))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-black text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Carteira Final (Jogos)</label>
                <input
                  type="number"
                  min={3}
                  max={100}
                  value={targetPortfolioSize}
                  onChange={e => setTargetPortfolioSize(Math.max(3, Math.min(100, Number(e.target.value) || 12)))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-black text-slate-900 tabular-nums"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Concurso Alvo</label>
                <input
                  type="number"
                  min={1}
                  value={targetContest}
                  onChange={e => setTargetContest(Math.max(1, Number(e.target.value) || 1))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-black text-slate-900 tabular-nums"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Seed</label>
                <div className="flex items-center gap-1">
                  <input
                    type="number"
                    min={1}
                    value={seedInput}
                    onChange={e => setSeedInput(e.target.value)}
                    className="w-full px-2 py-2 rounded-xl border border-slate-200 text-xs font-mono font-bold text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => setSeedInput(String(createExplicitRandomSeed()))}
                    className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 cursor-pointer"
                    title="Gerar nova seed"
                  >
                    <RefreshCw size={13} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Bloco Filtro de Soma */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                3. Filtro de Soma ({safeBetSize} dez.)
              </h4>
              <button
                type="button"
                onClick={() => {
                  const def = getDefaultConsolidatorSumRange(safeBetSize);
                  setMinSum(def.minSum);
                  setMaxSum(def.maxSum);
                }}
                className="text-[10px] font-bold text-cyan-700 hover:underline cursor-pointer"
              >
                Restaurar padrão
              </button>
            </div>
            <div className="grid grid-cols-3 gap-1">
              {[
                { id: 'mandatory' as const, label: 'Obrigatório' },
                { id: 'soft' as const, label: 'Suave' },
                { id: 'off' as const, label: 'Desativado' }
              ].map(m => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setSumFilterMode(m.id)}
                  className={`py-1.5 rounded-lg text-[11px] font-black border cursor-pointer transition-colors ${
                    sumFilterMode === m.id
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Soma Mínima</label>
                <input
                  type="number"
                  min={21}
                  max={800}
                  value={minSum}
                  disabled={sumFilterMode === 'off'}
                  onChange={e => setMinSum(Math.max(21, Number(e.target.value) || 160))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-black text-slate-900 tabular-nums disabled:opacity-50"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 block mb-1">Soma Máxima</label>
                <input
                  type="number"
                  min={21}
                  max={800}
                  value={maxSum}
                  disabled={sumFilterMode === 'off'}
                  onChange={e => setMaxSum(Math.max(minSum, Number(e.target.value) || 240))}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-200 text-xs font-black text-slate-900 tabular-nums disabled:opacity-50"
                />
              </div>
            </div>
            <p className="text-[10px] text-slate-500 leading-snug">
              {safeBetSize === 6
                ? 'Padrão inicial obrigatório: 160 a 240 pontos.'
                : `Ajuste proporcional automático para ${safeBetSize} dezenas: ${initialRange.minSum}–${initialRange.maxSum}.`}
            </p>
          </div>

          {/* Bloco Histórico & Otimização */}
          <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
            <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
              4. Histórico &amp; Otimização
            </h4>
            <div className="flex flex-wrap gap-2 text-[11px]">
              {[
                { label: 'Duques', val: enableDuquesHistory, set: setEnableDuquesHistory },
                { label: 'Ternos', val: enableTernosHistory, set: setEnableTernosHistory },
                { label: 'Quadras', val: enableQuadrasHistory, set: setEnableQuadrasHistory }
              ].map(t => (
                <label key={t.label} className="inline-flex items-center gap-1.5 font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={t.val}
                    onChange={e => t.set(e.target.checked)}
                    className="rounded text-emerald-700 w-3.5 h-3.5"
                  />
                  <span>{t.label}</span>
                </label>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Orientação Histórica</label>
                <select
                  value={frequencyOrientation}
                  onChange={e => setFrequencyOrientation(e.target.value as HistoricalFrequencyOrientation)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold bg-white text-slate-800"
                >
                  <option value="balanced">Equilibrar (Padrão)</option>
                  <option value="prioritize_frequent">Priorizar frequentes</option>
                  <option value="prioritize_infrequent">Priorizar inéditos/raros</option>
                  <option value="off">Desativar histórico</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-600 block mb-0.5">Janela Recente</label>
                <select
                  value={recentWindowSize}
                  onChange={e => setRecentWindowSize(Number(e.target.value) as RecentHistoryWindowSize)}
                  className="w-full px-2 py-1.5 rounded-lg border border-slate-200 text-[11px] font-bold bg-white text-slate-800"
                >
                  {[10, 20, 30, 62, 100].map(w => (
                    <option key={w} value={w}>{w} concursos</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1 pt-0.5 text-[11px]">
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableRecomposition}
                  onChange={e => setEnableRecomposition(e.target.checked)}
                  className="rounded text-cyan-700 w-3.5 h-3.5"
                />
                <span>Recomposição Inteligente (padrões do pool)</span>
              </label>
              <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableGlobalOptimization}
                  onChange={e => setEnableGlobalOptimization(e.target.checked)}
                  className="rounded text-cyan-700 w-3.5 h-3.5"
                />
                <span>Otimização Global (Simulated Annealing)</span>
              </label>
            </div>
          </div>
        </div>

        {/* Ajuste fino de Pesos e Filtro Anti-Repetição */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowWeightsConfig(s => !s)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-black text-slate-700 flex items-center gap-1.5 cursor-pointer"
            >
              <Sliders size={13} />
              <span>Pesos da Pontuação ({activeWeightTotal}%)</span>
              {showWeightsConfig ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            <select
              aria-label="Filtro anti-repetição histórica"
              value={historicalExclusionMode}
              onChange={e => setHistoricalExclusionMode(e.target.value as HistoricalExclusionMode)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-[11px] font-bold text-slate-700"
            >
              <option value="off">Anti-Repetição Hist.: Desativado</option>
              <option value="no_quadra_all">Anti-Repetição: Bloquear Quadra/Quina/Sena antiga</option>
              <option value="no_quadra_no_terno_recent">Anti-Repetição: Bloquear Quadra+ &amp; Terno Recente</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRunConsolidation}
              disabled={isRunning || isComparing || isWalkForwarding}
              className="px-5 py-2.5 rounded-2xl bg-cyan-700 hover:bg-cyan-800 text-white font-black text-xs sm:text-sm shadow-sm flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Zap size={16} />
              <span>{isRunning ? 'Consolidando...' : 'Consolidar Carteira Inteligente'}</span>
            </button>

            <button
              type="button"
              onClick={handleRunThreeWayComparison}
              disabled={isRunning || isComparing || isWalkForwarding}
              className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <GitCompare size={15} className="text-emerald-400" />
              <span>{isComparing ? 'Comparando...' : 'Comparar A × B × C'}</span>
            </button>

            <button
              type="button"
              onClick={handleRunWalkForward}
              disabled={isRunning || isComparing || isWalkForwarding}
              className="px-4 py-2.5 rounded-2xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 font-bold text-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <History size={15} className="text-cyan-700" />
              <span>
                {isWalkForwarding
                  ? `Walk-Forward (${walkProgress.done}/${walkProgress.total})`
                  : 'Backtest Causal (25 conc.)'}
              </span>
            </button>
          </div>
        </div>

        {showWeightsConfig && (
          <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-800">
                Configuração de Pesos da Função de Avaliação (Normalizados Automaticamente)
              </span>
              <button
                type="button"
                onClick={() => setWeights(DEFAULT_CONSOLIDATOR_WEIGHTS)}
                className="text-[11px] font-bold text-cyan-700 hover:underline cursor-pointer"
              >
                Restaurar 25/25/15/10/10/5/5/5
              </button>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
              {[
                { key: 'unseenPairsPct' as const, label: 'Pares Inéditos' },
                { key: 'unseenTriplesPct' as const, label: 'Trincas Inéditas' },
                { key: 'numberBalancePct' as const, label: 'Equilíbrio Dezenas' },
                { key: 'duquesHistoryPct' as const, label: 'Duques Históricos' },
                { key: 'ternosHistoryPct' as const, label: 'Ternos Históricos' },
                { key: 'quadrasHistoryPct' as const, label: 'Quadras Históricas' },
                { key: 'structuralSumPct' as const, label: 'Estrutura & Soma' },
                { key: 'redundancyPenaltyPct' as const, label: 'Anti-Redundância' }
              ].map(item => (
                <div key={item.key} className="space-y-1">
                  <div className="flex justify-between font-bold text-slate-700">
                    <span>{item.label}</span>
                    <span className="tabular-nums">{weights[item.key]}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={50}
                    value={weights[item.key]}
                    onChange={e =>
                      setWeights(prev => ({ ...prev, [item.key]: Number(e.target.value) }))
                    }
                    className="w-full accent-cyan-700"
                  />
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Área de Resultados */}
      {(result || comparisonReport || walkForwardReport) && (
        <div className="p-5 sm:p-6 space-y-5">
          {/* Barra de Sub-Visualizações + Salvar/Auditar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
            <div className="flex flex-wrap gap-2">
              {result && (
                <>
                  <button
                    type="button"
                    onClick={() => setActiveSubView('games')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer ${
                      activeSubView === 'games'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Carteira Consolidada ({result.selectedGames.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveSubView('rankings')}
                    className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer ${
                      activeSubView === 'rankings'
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Rankings (Oficial × Candidatos)
                  </button>
                </>
              )}
              {(comparisonReport || walkForwardReport) && (
                <button
                  type="button"
                  onClick={() => setActiveSubView('comparison')}
                  className={`px-3.5 py-2 rounded-xl text-xs font-black cursor-pointer ${
                    activeSubView === 'comparison'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Comparação A × B × C &amp; Walk-Forward
                </button>
              )}
            </div>

            {result && result.selectedGames.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleSaveToHistory}
                  className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Save size={14} />
                  <span>Salvar {result.selectedGames.length} Jogos no Histórico</span>
                </button>
                <button
                  type="button"
                  onClick={handleRegisterProspectiveAudit}
                  disabled={isRegisteringAudit}
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-black flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Lock size={14} className="text-emerald-400" />
                  <span>{isRegisteringAudit ? 'Registrando...' : `Travar na Auditoria (#${result.targetContest})`}</span>
                </button>
              </div>
            )}
          </div>

          {/* Sumário Executivo do Pipeline */}
          {result && activeSubView === 'games' && (
            <div className="space-y-5">
              {result.pipelineStats.allEliminatedBySumWarning && (
                <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 text-xs flex items-center gap-2">
                  <AlertTriangle size={16} className="text-amber-600 shrink-0" />
                  <span>
                    O filtro obrigatório de soma ({minSum}–{maxSum}) eliminou todos os candidatos originais ({result.pipelineStats.eliminatedBySumCount}). Ajuste a faixa de soma ou ative a recomposição inteligente.
                  </span>
                </div>
              )}

              {/* Funil Combinatório */}
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 tabular-nums">
                {[
                  { label: 'Candidatos Iniciais', value: result.pipelineStats.initialCandidatesCount, sub: `${selectedSources.length} motores` },
                  { label: 'Pós-Deduplicação', value: result.pipelineStats.postDedupCount, sub: `${result.pipelineStats.duplicatesMergedCount} mesclados` },
                  { label: 'Eliminados (Soma)', value: result.pipelineStats.eliminatedBySumCount, sub: sumFilterMode === 'mandatory' ? `${minSum}–${maxSum}` : sumFilterMode },
                  { label: 'Recompostos Criados', value: result.pipelineStats.recomposedGeneratedCount, sub: `${result.pipelineStats.recomposedSelectedCount} na carteira` },
                  { label: 'Cobertura de Pares', value: `${result.coverage.pairCoveragePct.toFixed(1)}%`, sub: `${result.coverage.uniquePairs} únicos` },
                  { label: 'Trincas Únicas', value: result.coverage.uniqueTriples.toLocaleString('pt-BR'), sub: `Gini ${result.coverage.giniCoefficient.toFixed(3)}` },
                  { label: 'Score Médio', value: result.portfolioOverallScore.toFixed(1), sub: `${result.pipelineStats.pipelineExecutionMs} ms` }
                ].map(card => (
                  <div key={card.label} className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">
                      {card.label}
                    </span>
                    <span className="text-base font-black text-slate-900 block mt-0.5">{card.value}</span>
                    <span className="text-[10px] text-slate-600 block">{card.sub}</span>
                  </div>
                ))}
              </div>

              {/* Distribuição de Contribuição e Otimização Global */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <BarChart3 size={14} className="text-cyan-700" />
                    <span>Contribuição das Estratégias na Carteira Final</span>
                  </h4>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px] tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-1.5 font-bold">Estratégia de Origem</th>
                          <th className="py-1.5 font-bold">Gerados</th>
                          <th className="py-1.5 font-bold">Após Filtros</th>
                          <th className="py-1.5 font-bold">Selecionados</th>
                          <th className="py-1.5 font-bold">Participação</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {result.sourceContributions.map(sc => (
                          <tr key={sc.sourceId}>
                            <td className="py-1.5 font-bold text-slate-900">{sc.label}</td>
                            <td className="py-1.5">{sc.rawSupplied}</td>
                            <td className="py-1.5">{sc.survivedFilter}</td>
                            <td className="py-1.5 font-black text-cyan-800">{sc.selectedFinal}</td>
                            <td className="py-1.5 font-bold">{sc.sharePct.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs tabular-nums">
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-800 flex items-center gap-1.5">
                    <Sparkles size={14} className="text-emerald-700" />
                    <span>Resumo Histórico &amp; Otimização</span>
                  </h4>
                  <p className="text-slate-700">
                    <strong>Duques / jogo:</strong> {result.duquesAggregate.avgFrequent.toFixed(1)} freq. · {result.duquesAggregate.avgIntermediate.toFixed(1)} interm. · {result.duquesAggregate.avgLow.toFixed(1)} baixos · {result.duquesAggregate.avgNever.toFixed(1)} inéditos
                  </p>
                  <p className="text-slate-700">
                    <strong>Ternos inéditos:</strong> {result.historicalReport.pctUnseenTernos.toFixed(1)}% · <strong>Quadras inéditas:</strong> {result.historicalReport.pctUnseenQuadras.toFixed(1)}%
                  </p>
                  <p className="text-slate-700">
                    <strong>Soma 160–240:</strong> {result.structuralMetrics.pctSum160to240.toFixed(1)}% · Média {result.structuralMetrics.avgSum.toFixed(1)}
                  </p>
                  {result.globalOptimizationMetrics.applied && (
                    <div className="p-2.5 rounded-xl bg-white border border-emerald-200 text-[11px] space-y-0.5">
                      <span className="font-black text-emerald-900 block">
                        Otimização Global ({result.globalOptimizationMetrics.swapsAccepted} trocas aceitas)
                      </span>
                      <span className="text-slate-600 block">
                        Pares: {result.globalOptimizationMetrics.beforeUniquePairs} → <strong>{result.globalOptimizationMetrics.afterUniquePairs}</strong> · Trincas: {result.globalOptimizationMetrics.beforeUniqueTriples} → <strong>{result.globalOptimizationMetrics.afterUniqueTriples}</strong>
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {/* Lista de Jogos Selecionados + Relatório Individual */}
              <div className="space-y-2.5">
                <h4 className="text-xs font-black uppercase tracking-wider text-slate-800">
                  Relatório Individual por Jogo ({result.selectedGames.length} selecionados)
                </h4>

                {result.selectedGames.map(item => {
                  const isOpen = expandedGameKey === item.candidate.key;
                  return (
                    <div
                      key={item.candidate.key}
                      className="p-4 rounded-2xl border border-slate-200 bg-white hover:border-slate-300 transition-colors"
                    >
                      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-xs font-black text-slate-900 tabular-nums">
                              #{item.rank}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              {item.candidate.numbers.map(n => (
                                <span
                                  key={n}
                                  className="w-8 h-8 rounded-full bg-emerald-700 text-white font-black text-xs flex items-center justify-center tabular-nums shadow-2xs"
                                >
                                  {String(n).padStart(2, '0')}
                                </span>
                              ))}
                            </div>
                            <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-800 text-[10px] font-black">
                              {item.candidate.isRecomposed
                                ? 'Recomposto'
                                : item.candidate.engineHitCount > 1
                                ? `${item.candidate.engineHitCount} motores`
                                : getConsolidatorSourceLabel(item.candidate.distinctSourceStrategies[0] || 'hybrid_combinatorial')}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 leading-snug">
                            {item.explanation}
                          </p>
                        </div>

                        <div className="flex items-center gap-3 shrink-0 tabular-nums">
                          <div className="text-right">
                            <span className="text-[10px] font-bold uppercase text-slate-500 block">Pontuação</span>
                            <span className="text-base font-black text-cyan-800">
                              {item.scoreBreakdown.weightedTotal.toFixed(1)}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setExpandedGameKey(isOpen ? null : item.candidate.key)}
                            className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-[11px] font-black text-slate-800 flex items-center gap-1 cursor-pointer"
                          >
                            <span>{isOpen ? 'Ocultar' : 'Detalhes 2/3/4'}</span>
                            {isOpen ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                          </button>
                        </div>
                      </div>

                      {isOpen && renderExpandedDetails(item)}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Sub-aba: Rankings Independentes */}
          {result && activeSubView === 'rankings' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 tabular-nums">
              <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Ranking A — Base Oficial da Mega-Sena (C(60,2) = 1.770 Duques)
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    {result.duqueUniverseSummary.totalDrawsAnalyzed} concursos · Never: {result.duqueUniverseSummary.neverDrawn} · Baixos: {result.duqueUniverseSummary.lowFrequency} · Interm.: {result.duqueUniverseSummary.intermediateFrequency} · Freq.: {result.duqueUniverseSummary.frequent} · Reinc. recente: {result.duqueUniverseSummary.highRecentReincidenceCount}
                  </p>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="py-1.5 font-bold">Duque</th>
                        <th className="py-1.5 font-bold">Ocorr.</th>
                        <th className="py-1.5 font-bold">10/20/30/62/100</th>
                        <th className="py-1.5 font-bold">Último Conc.</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.officialRanking.topDuques.map(d => (
                        <tr key={d.numbers.join('-')}>
                          <td className="py-1.5 font-black text-slate-900">
                            {d.numbers.map(n => String(n).padStart(2, '0')).join('-')}
                          </td>
                          <td className="py-1.5 font-bold">{d.occurrences}x</td>
                          <td className="py-1.5 font-mono text-[10px]">
                            {d.freqLast10}/{d.freqLast20}/{d.freqLast30}/{d.freqLast62}/{d.freqLast100}
                          </td>
                          <td className="py-1.5 text-slate-600">
                            {d.lastOccurrenceContest ? `#${d.lastOccurrenceContest} (${d.intervalSinceLastOccurrence} atrás)` : '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                <div>
                  <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                    Ranking B — Frequência Interna da Base Consolidada de Candidatos
                  </h4>
                  <p className="text-[11px] text-slate-500">
                    Calculado exclusivamente sobre as {result.pipelineStats.postDedupCount} combinações candidatas (independente do histórico oficial).
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <p className="text-[11px] font-black text-slate-700 mb-1">Top Dezenas no Pool</p>
                    <div className="space-y-1">
                      {result.poolRanking.topDezenas.slice(0, 10).map(item => (
                        <div key={item.number} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-slate-50">
                          <span className="font-black text-slate-900">Dez. {String(item.number).padStart(2, '0')}</span>
                          <span className="text-slate-600">{item.count}x ({item.pctOfPool.toFixed(1)}%)</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div>
                    <p className="text-[11px] font-black text-slate-700 mb-1">Top Duques no Pool</p>
                    <div className="space-y-1">
                      {result.poolRanking.topDuques.slice(0, 10).map(item => (
                        <div key={item.numbers.join('-')} className="flex items-center justify-between text-[11px] px-2 py-1 rounded bg-slate-50">
                          <span className="font-black text-slate-900">
                            {item.numbers.map(n => String(n).padStart(2, '0')).join('-')}
                          </span>
                          <span className="text-slate-600">{item.count}x ({item.pctOfPool.toFixed(1)}%)</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Sub-aba: Comparação A x B x C & Walk-Forward */}
          {activeSubView === 'comparison' && (
            <div className="space-y-5 tabular-nums">
              {comparisonReport && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900">
                      Comparação Pareada A × B × C (Mesmo Orçamento: R$ {comparisonReport.totalCost.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} · {comparisonReport.portfolioSize} jogos de {comparisonReport.betSize} dez.)
                    </h4>
                    <span className="text-[11px] text-slate-500 font-mono">Seed {comparisonReport.seed}</span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 font-black">Variante</th>
                          <th className="py-2 font-black">Pares Únicos</th>
                          <th className="py-2 font-black">Trincas Únicas</th>
                          <th className="py-2 font-black">Gini</th>
                          <th className="py-2 font-black">Soma 160–240</th>
                          <th className="py-2 font-black">Ternos Inéd.</th>
                          <th className="py-2 font-black">Quadras Inéd.</th>
                          <th className="py-2 font-black">Tempo</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {[
                          comparisonReport.A_selectionOnly,
                          comparisonReport.B_fullConsolidator,
                          comparisonReport.C_originalHybrid
                        ].map(v => (
                          <tr key={v.variantId} className={v.variantId === 'B_selection_recomp_opt' ? 'bg-cyan-50/50 font-semibold' : ''}>
                            <td className="py-2 font-black text-slate-900">{v.label}</td>
                            <td className="py-2">{v.coverage.uniquePairs} ({v.coverage.pairCoveragePct.toFixed(1)}%)</td>
                            <td className="py-2">{v.coverage.uniqueTriples.toLocaleString('pt-BR')}</td>
                            <td className="py-2">{v.coverage.giniCoefficient.toFixed(3)}</td>
                            <td className="py-2">{v.structural.pctSum160to240.toFixed(1)}% (μ {v.structural.avgSum.toFixed(0)})</td>
                            <td className="py-2">{v.historical.pctUnseenTernos.toFixed(1)}%</td>
                            <td className="py-2">{v.historical.pctUnseenQuadras.toFixed(1)}%</td>
                            <td className="py-2">{v.executionMs} ms</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {walkForwardReport && (
                <div className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h4 className="text-xs font-black uppercase tracking-wider text-slate-900 flex items-center gap-1.5">
                      <CheckCircle2 size={14} className="text-emerald-700" />
                      <span>Backtest Cronológico Walk-Forward Causal (#{walkForwardReport.startContest} a #{walkForwardReport.endContest})</span>
                    </h4>
                    <span className="text-[11px] text-slate-500">
                      {walkForwardReport.contestsEvaluated} concursos reais · {walkForwardReport.portfolioSize} jogos/conc.
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-500">
                          <th className="py-2 font-black">Variante</th>
                          <th className="py-2 font-black">Conc. 3+ pts</th>
                          <th className="py-2 font-black">Conc. 4+ pts</th>
                          <th className="py-2 font-black">Ternos / Quadras / Quinas / Senas</th>
                          <th className="py-2 font-black">Média Pares</th>
                          <th className="py-2 font-black">Média Trincas</th>
                          <th className="py-2 font-black">Soma 160–240</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {[
                          walkForwardReport.A_selectionOnly,
                          walkForwardReport.B_fullConsolidator,
                          walkForwardReport.C_originalHybrid
                        ].map(w => (
                          <tr key={w.variantId}>
                            <td className="py-2 font-black text-slate-900">{w.label}</td>
                            <td className="py-2">{w.contestsWith3Plus} ({w.rate3PlusPct.toFixed(1)}%)</td>
                            <td className="py-2">{w.contestsWith4Plus} ({w.rate4PlusPct.toFixed(1)}%)</td>
                            <td className="py-2">{w.ternos} / {w.quadras} / {w.quinas} / {w.senas}</td>
                            <td className="py-2">{w.avgUniquePairs.toFixed(1)}</td>
                            <td className="py-2">{w.avgUniqueTriples.toFixed(1)}</td>
                            <td className="py-2">{w.avgPctSumTarget.toFixed(1)}%</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-slate-500">{walkForwardReport.causalNote}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
