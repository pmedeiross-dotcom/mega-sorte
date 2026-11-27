import assert from 'node:assert/strict';
import {
  applyConsolidatorSumFilter,
  collectConsolidatorCandidatesSync,
  compareConsolidatorPortfolios,
  createDefaultConsolidatorConfig,
  generateConsolidatedPortfolio,
  getDefaultConsolidatorSumRange,
  normalizeAndConsolidateCandidates,
  runConsolidatorWalkForwardComparison
} from '../utils/portfolioConsolidatorEngine';
import {
  analyzeGameDuques,
  buildHistoricalDuqueIndex,
  getDuqueUniverseSummary,
  pairCombinadicRank,
  TOTAL_POSSIBLE_DUQUES,
  unrankPair
} from '../utils/historicalDuqueEngine';
import { getMegaSenaHistoricalIndex } from '../utils/historicalTernoQuadraEngine';
import type { ConsolidatorCandidateInput } from '../types';

async function main() {
  console.log('=== SUITE DE VERIFICACAO: CONSOLIDADOR INTELIGENTE DE CARTEIRAS ===');

  const tqIndex = getMegaSenaHistoricalIndex();
  const duqueIndex = buildHistoricalDuqueIndex(tqIndex);

  // 1. Bijectividade C(60,2) = 1.770 e integridade do universo de duques
  const seenRanks = new Set<number>();
  for (let a = 1; a <= 60; a++) {
    for (let b = a + 1; b <= 60; b++) {
      const r = pairCombinadicRank(a, b);
      assert.ok(r >= 0 && r < TOTAL_POSSIBLE_DUQUES, `Rank fora do intervalo: ${r}`);
      seenRanks.add(r);
      const [ua, ub] = unrankPair(r);
      assert.equal(ua, a);
      assert.equal(ub, b);
    }
  }
  assert.equal(seenRanks.size, TOTAL_POSSIBLE_DUQUES, 'Deve cobrir exatamente 1.770 duques');

  const duqueUniverse = getDuqueUniverseSummary(duqueIndex, 10);
  const bucketSum =
    duqueUniverse.neverDrawn +
    duqueUniverse.lowFrequency +
    duqueUniverse.intermediateFrequency +
    duqueUniverse.frequent;
  assert.equal(bucketSum, TOTAL_POSSIBLE_DUQUES, 'Soma das classes de duques deve ser 1.770');

  // Conferencia exata das janelas recentes 10, 20, 30, 62 e 100 contra forca bruta
  const testPair: [number, number] = [10, 53];
  const testRank = pairCombinadicRank(testPair[0], testPair[1]);
  const windows = [10, 20, 30, 62, 100] as const;
  const arrays = [
    duqueIndex.recent10,
    duqueIndex.recent20,
    duqueIndex.recent30,
    duqueIndex.recent62,
    duqueIndex.recent100
  ];
  for (let w = 0; w < windows.length; w++) {
    const start = Math.max(0, tqIndex.drawsAsc.length - windows[w]);
    let brute = 0;
    for (let pos = start; pos < tqIndex.drawsAsc.length; pos++) {
      const nums = tqIndex.drawsAsc[pos].numbers;
      if (nums.includes(testPair[0]) && nums.includes(testPair[1])) brute++;
    }
    assert.equal(arrays[w][testRank], brute, `Janela ${windows[w]} de duques deve bater com forca bruta`);
  }
  console.log(
    `[OK] 1. Duques C(60,2)=1.770 + janelas 10/20/30/62/100 conferidas (${tqIndex.totalDraws} concursos, nunca=${duqueUniverse.neverDrawn}, freq=${duqueUniverse.frequent}).`
  );

  // 2. Normalizacao, desduplicacao preservando multiplas origens e descarte de invalidos
  const mockInputs: ConsolidatorCandidateInput[] = [
    { numbers: [37, 4, 28, 22, 19, 23], sourceStrategy: 'hybrid_combinatorial', generationId: 'g1', seed: 101, originalScore: 81, targetContest: 3090 }, // soma 133 fora da faixa!
    { numbers: [10, 20, 30, 40, 50, 55], sourceStrategy: 'hybrid_combinatorial', generationId: 'g2', seed: 101, originalScore: 79, targetContest: 3090 }, // soma 205
    { numbers: [55, 40, 10, 30, 20, 50], sourceStrategy: 'combinatorial_cover', generationId: 'g3', originalScore: 88, targetContest: 3090 }, // duplicata exata
    { numbers: [10, 20, 30, 40, 50, 55], sourceStrategy: 'momentum', generationId: 'g4', originalScore: 76, targetContest: 3090 }, // 3a origem
    { numbers: [1, 2, 3, 4, 5], sourceStrategy: 'smart_rules', generationId: 'bad_len' }, // tamanho invalido
    { numbers: [1, 2, 3, 4, 5, 65], sourceStrategy: 'smart_rules', generationId: 'bad_bound' }, // numero > 60
    { numbers: [1, 2, 3, 3, 5, 6], sourceStrategy: 'smart_rules', generationId: 'bad_dup' } // dezena repetida intra-jogo
  ];

  const norm = normalizeAndConsolidateCandidates(mockInputs, 6);
  assert.equal(norm.invalidDiscardedCount, 3, 'Deve descartar exatamente 3 candidatos invalidos');
  assert.equal(norm.candidates.length, 2, 'Deve resultar em 2 combinacoes unicas validas');
  assert.equal(norm.duplicatesMergedCount, 2, 'Deve registrar 2 duplicatas mescladas');

  const mergedGame = norm.candidates.find(c => c.key === '10-20-30-40-50-55');
  assert.ok(mergedGame, 'Combinacao mesclada deve estar presente');
  assert.equal(mergedGame!.engineHitCount, 3, 'Deve preservar exatamente as 3 estrategias distintas');
  assert.equal(mergedGame!.origins.length, 3, 'Deve manter os 3 registros de origem');
  assert.equal(mergedGame!.bestOriginalScore, 88);

  // 3. Filtro de Soma configuravel (160-240 obrigatorio rejeita soma 133; suave mantem; off desativa)
  const mandatoryFiltered = applyConsolidatorSumFilter(norm.candidates, 'mandatory', 160, 240);
  assert.equal(mandatoryFiltered.eliminatedBySumCount, 1, 'Jogo [04,19,22,23,28,37] soma 133 deve ser eliminado');
  assert.equal(mandatoryFiltered.surviving.length, 1);
  assert.equal(mandatoryFiltered.surviving[0].sum, 205);

  const softFiltered = applyConsolidatorSumFilter(norm.candidates, 'soft', 160, 240);
  assert.equal(softFiltered.eliminatedBySumCount, 0);
  assert.equal(softFiltered.outsideSumSoftCount, 1);
  assert.equal(softFiltered.surviving.length, 2);

  const offFiltered = applyConsolidatorSumFilter(norm.candidates, 'off', 160, 240);
  assert.equal(offFiltered.eliminatedBySumCount, 0);
  assert.equal(offFiltered.surviving.length, 2);

  // Faixa proporcional para apostas > 6 dezenas
  const range8 = getDefaultConsolidatorSumRange(8);
  assert.ok(range8.minSum > 160 && range8.maxSum > 240, 'Apostas de 8 dezenas nao devem usar 160-240 diretamente');
  console.log(
    `[OK] 2-3. Dedup multi-origem (3 origens preservadas) e Filtro de Soma (133 eliminado; 8 dez. usa ${range8.minSum}-${range8.maxSum}).`
  );

  // 4. Coleta multi-motor + Consolidador completo + Contagens C(n,2)/C(n,3)/C(n,4)
  const cfgA = createDefaultConsolidatorConfig({
    targetPortfolioSize: 12,
    candidatesPerSource: 10,
    betSize: 6,
    seed: 2026555,
    enableRecomposition: true,
    enableGlobalOptimization: true,
    globalOptimizationIterations: 140
  });

  const collected = collectConsolidatorCandidatesSync({
    selectedSources: cfgA.selectedSources,
    candidatesPerSource: cfgA.candidatesPerSource,
    betSize: cfgA.betSize,
    targetContest: cfgA.targetContest,
    seed: cfgA.seed
  });
  assert.ok(collected.length >= 60, 'Deve coletar candidatos de todos os motores selecionados');

  const res1 = generateConsolidatedPortfolio({
    candidates: collected,
    config: cfgA,
    includeGroupDetails: true
  });
  const res2 = generateConsolidatedPortfolio({
    candidates: collected,
    config: cfgA,
    includeGroupDetails: true
  });

  // Reprodutibilidade deterministica por seed
  assert.deepEqual(res1.gamesNumbers, res2.gamesNumbers, 'Mesma seed + base deve produzir exatamente a mesma carteira');
  assert.equal(res1.coverage.repeatedTickets, 0, 'Carteira consolidada nao pode conter jogos repetidos');
  assert.equal(res1.selectedGames.length, 12);

  // Verifica obrigatoriedade da soma 160-240 em toda a carteira final (incluindo recompostos e otimizacao global)
  for (const item of res1.selectedGames) {
    assert.ok(
      item.candidate.sum >= 160 && item.candidate.sum <= 240,
      `Soma fora de 160-240: ${item.candidate.sum}`
    );
    assert.equal(item.duquesSummary.total, 15, '6 dez. => C(6,2)=15 duques');
    assert.equal(item.ternosQuadrasReport.ternos.total, 20, '6 dez. => C(6,3)=20 ternos');
    assert.equal(item.ternosQuadrasReport.quadras.total, 15, '6 dez. => C(6,4)=15 quadras');
    assert.ok(item.scoreBreakdown.weightedTotal > 0 && item.scoreBreakdown.weightedTotal <= 100);
  }

  // Otimizacao global nao-regressiva
  assert.ok(
    res1.globalOptimizationMetrics.afterObjective >= res1.globalOptimizationMetrics.beforeObjective - 1e-9,
    'Otimizacao global deve preservar ou melhorar objetivo global'
  );

  // Teste para 8 dezenas: C(8,2)=28, C(8,3)=56, C(8,4)=70
  const cfg8 = createDefaultConsolidatorConfig({
    targetPortfolioSize: 6,
    candidatesPerSource: 6,
    betSize: 8,
    seed: 2026888,
    selectedSources: ['hybrid_combinatorial', 'combinatorial_cover', 'balanced'],
    globalOptimizationIterations: 80
  });
  const pool8 = collectConsolidatorCandidatesSync({
    selectedSources: cfg8.selectedSources,
    candidatesPerSource: cfg8.candidatesPerSource,
    betSize: 8,
    targetContest: 3090,
    seed: cfg8.seed
  });
  const res8 = generateConsolidatedPortfolio({
    candidates: pool8,
    config: cfg8,
    includeGroupDetails: true
  });
  assert.equal(res8.selectedGames[0].duquesSummary.total, 28);
  assert.equal(res8.selectedGames[0].ternosQuadrasReport.ternos.total, 56);
  assert.equal(res8.selectedGames[0].ternosQuadrasReport.quadras.total, 70);
  console.log(
    `[OK] 4. Consolidador reproduzivel (12x6: ${res1.coverage.uniquePairs} pares, ${res1.coverage.uniqueTriples} trincas, ${res1.pipelineStats.recomposedSelectedCount} recompostos; 6x8: 28/56/70 grupos).`
  );

  // 5. Comparacao 3 vias A x B x C & Backtest Walk-Forward Causal
  const cmp = compareConsolidatorPortfolios({
    candidates: collected,
    config: cfgA
  });
  assert.equal(cmp.A_selectionOnly.gamesCount, cmp.B_fullConsolidator.gamesCount);
  assert.equal(cmp.B_fullConsolidator.gamesCount, cmp.C_originalHybrid.gamesCount);
  assert.equal(cmp.A_selectionOnly.totalCost, cmp.B_fullConsolidator.totalCost);
  assert.equal(cmp.B_fullConsolidator.totalCost, cmp.C_originalHybrid.totalCost);

  const wf = await runConsolidatorWalkForwardComparison({
    contestsLimit: 6,
    portfolioSize: 8,
    betSize: 6,
    seed: 2026999
  });
  assert.equal(wf.contestsEvaluated, 6);
  assert.equal(wf.A_selectionOnly.contestsEvaluated, 6);
  assert.equal(wf.B_fullConsolidator.contestsEvaluated, 6);
  assert.equal(wf.C_originalHybrid.contestsEvaluated, 6);
  console.log(
    `[OK] 5. Comparacao A x B x C (Pares: A=${cmp.A_selectionOnly.coverage.uniquePairs}, B=${cmp.B_fullConsolidator.coverage.uniquePairs}, C=${cmp.C_originalHybrid.coverage.uniquePairs}) e Walk-Forward causal (6 concursos) verificados.`
  );

  // 6. Benchmark de performance com base grande (2.500 candidatos)
  const largePool: ConsolidatorCandidateInput[] = [];
  let state = 1234567;
  const nextRand = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const srcList = cfgA.selectedSources;
  for (let i = 0; i < 2500; i++) {
    const s = new Set<number>();
    while (s.size < 6) s.add(Math.floor(nextRand() * 60) + 1);
    largePool.push({
      numbers: Array.from(s).sort((a, b) => a - b),
      sourceStrategy: srcList[i % srcList.length],
      generationId: `perf_${i % 20}`,
      originalScore: 70 + (i % 25),
      targetContest: 3090
    });
  }

  const tPerf0 = performance.now();
  const perfRes = generateConsolidatedPortfolio({
    candidates: largePool,
    config: createDefaultConsolidatorConfig({
      targetPortfolioSize: 25,
      betSize: 6,
      seed: 987654,
      enableRecomposition: true,
      enableGlobalOptimization: true,
      globalOptimizationIterations: 150
    }),
    includeGroupDetails: false
  });
  const perfMs = Math.round((performance.now() - tPerf0) * 100) / 100;
  assert.equal(perfRes.selectedGames.length, 25);
  assert.equal(perfRes.coverage.repeatedTickets, 0);
  console.log(
    `[OK] 6. Performance 2.500 candidatos -> 25 selecionados em ${perfMs} ms (pos-dedup=${perfRes.pipelineStats.postDedupCount}, elimSoma=${perfRes.pipelineStats.eliminatedBySumCount}).`
  );

  // Verifica integridade dos detalhes de um jogo analisado individualmente
  const singleDuques = analyzeGameDuques(res1.gamesNumbers[0], duqueIndex, {
    recentWindowSize: 62,
    includeDetails: true
  });
  assert.equal(singleDuques.details?.length, 15);
  console.log('=== TODOS OS TESTES DO CONSOLIDADOR PASSARAM ===');
}

main().catch(err => {
  console.error('FALHA NA SUITE DO CONSOLIDADOR:', err);
  process.exit(1);
});
