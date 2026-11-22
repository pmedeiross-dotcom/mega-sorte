import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import {
  analyzeGameTernosAndQuadras,
  appendDrawToHistoricalIndex,
  buildHistoricalTernoQuadraIndex,
  classifyOccurrenceCount,
  DEFAULT_HISTORICAL_SCORING_CONFIG,
  getHistoricalUniverseSummary,
  getMegaSenaHistoricalIndex,
  getRecentWindowCounts,
  lookupQuadraRecord,
  lookupTernoRecord,
  TOTAL_POSSIBLE_QUADRAS,
  TOTAL_POSSIBLE_TERNOS
} from '../utils/historicalTernoQuadraEngine';
import { generateHybridCoveragePortfolio } from '../utils/hybridCoverageStrategy';
import { runHistoricalFactorWalkForwardComparison } from '../utils/hybridBenchmarkEngine';
import { generatePortfolioWithRules } from '../utils/lotteryRules';
import { RECENT_OFFICIAL_DRAWS } from '../utils/megaSenaContestsData';
import type { CalculationStrategy, GeneratorLogic, HistoricalScoringConfig, RecentHistoryWindowSize } from '../types';

function nCr(n: number, r: number): number {
  if (r < 0 || r > n) return 0;
  let num = 1;
  let den = 1;
  for (let i = 1; i <= r; i++) {
    num *= n - i + 1;
    den *= i;
  }
  return Math.round(num / den);
}

function enumerateCombinations3(nums: number[]): string[] {
  const s = [...nums].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length - 2; i++) {
    for (let j = i + 1; j < s.length - 1; j++) {
      for (let k = j + 1; k < s.length; k++) {
        out.push(`${s[i]}-${s[j]}-${s[k]}`);
      }
    }
  }
  return out;
}

function enumerateCombinations4(nums: number[]): string[] {
  const s = [...nums].sort((a, b) => a - b);
  const out: string[] = [];
  for (let i = 0; i < s.length - 3; i++) {
    for (let j = i + 1; j < s.length - 2; j++) {
      for (let k = j + 1; k < s.length - 1; k++) {
        for (let l = k + 1; l < s.length; l++) {
          out.push(`${s[i]}-${s[j]}-${s[k]}-${s[l]}`);
        }
      }
    }
  }
  return out;
}

interface BruteStats {
  occurrences: number;
  distinctContests: number;
  firstContest: number | null;
  firstDate: string | null;
  lastContest: number | null;
  lastDate: string | null;
  lastIndex: number;
}

function buildBruteForceMaps() {
  const drawsAsc = [...RECENT_OFFICIAL_DRAWS].sort((a, b) => a.contest - b.contest);
  const tripleMap = new Map<string, BruteStats>();
  const quadMap = new Map<string, BruteStats>();

  drawsAsc.forEach((d, idx) => {
    const tKeys = enumerateCombinations3(d.numbers);
    assert.equal(new Set(tKeys).size, 20, `Draw #${d.contest} deve gerar 20 ternos distintos`);
    for (const k of tKeys) {
      const prev = tripleMap.get(k);
      if (!prev) {
        tripleMap.set(k, {
          occurrences: 1,
          distinctContests: 1,
          firstContest: d.contest,
          firstDate: d.date,
          lastContest: d.contest,
          lastDate: d.date,
          lastIndex: idx
        });
      } else {
        prev.occurrences += 1;
        prev.distinctContests += 1;
        prev.lastContest = d.contest;
        prev.lastDate = d.date;
        prev.lastIndex = idx;
      }
    }

    const qKeys = enumerateCombinations4(d.numbers);
    assert.equal(new Set(qKeys).size, 15, `Draw #${d.contest} deve gerar 15 quadras distintas`);
    for (const k of qKeys) {
      const prev = quadMap.get(k);
      if (!prev) {
        quadMap.set(k, {
          occurrences: 1,
          distinctContests: 1,
          firstContest: d.contest,
          firstDate: d.date,
          lastContest: d.contest,
          lastDate: d.date,
          lastIndex: idx
        });
      } else {
        prev.occurrences += 1;
        prev.distinctContests += 1;
        prev.lastContest = d.contest;
        prev.lastDate = d.date;
        prev.lastIndex = idx;
      }
    }
  });

  return { drawsAsc, tripleMap, quadMap };
}

function makeBaseLogic(overrides?: Partial<GeneratorLogic>): GeneratorLogic {
  return {
    repeat1to2: false,
    balanceEvenOdd: true,
    sum160to240: true,
    spreadDistribution: true,
    concentrate20to50: false,
    max2Consecutive: true,
    max2IdenticalEndings: true,
    preferHistoricalHotNumbers: false,
    useAdvancedDuques: false,
    frameAndCenterBalance: true,
    balancePrimesAndFibonacci: false,
    paretoTopSelection: false,
    includeCycleDezenas: false,
    multiplesOfThreeBalance: false,
    rowAndColDispersion: false,
    calculationStrategy: 'hybrid_combinatorial',
    strictPlausibilityFilter: true,
    historicalExclusionMode: 'off',
    portfolioSubPoolSize: 60,
    historicalScoring: { ...DEFAULT_HISTORICAL_SCORING_CONFIG },
    ...overrides
  };
}

async function main() {
  console.log('===============================================================');
  console.log('MEGA-SORTE — SUITE DE VERIFICAÇÃO INTEGRADA (TERNOS & QUADRAS)');
  console.log('===============================================================');

  const tIndexStart = performance.now();
  const baseIndex = getMegaSenaHistoricalIndex();
  const tIndexMs = performance.now() - tIndexStart;

  const { drawsAsc, tripleMap, quadMap } = buildBruteForceMaps();
  const latestDraw = drawsAsc[drawsAsc.length - 1];

  console.log(
    `\n[Auditoria da Base] Concursos=${baseIndex.totalDraws} | #${baseIndex.firstContest} (${baseIndex.firstDate}) .. #${baseIndex.latestContest} (${baseIndex.latestDate}) | Duplicados=${baseIndex.dataIntegrity.duplicateContestsCount} | Lacunas=${baseIndex.dataIntegrity.gapsCount} | Inválidos=${baseIndex.dataIntegrity.invalidDrawCount} | Tempo índice=${tIndexMs.toFixed(1)} ms`
  );
  assert.equal(baseIndex.dataIntegrity.isIntegrityValid, true, 'Integridade da base oficial falhou');
  assert.equal(baseIndex.totalDraws, drawsAsc.length);

  // Teste 1: 6 dezenas -> exatamente 20 ternos
  const bet6 = [4, 5, 10, 23, 33, 42];
  const rep6 = analyzeGameTernosAndQuadras(bet6, baseIndex, { includeGroupDetails: true });
  assert.equal(rep6.ternos.total, 20, 'Teste 1 falhou: aposta de 6 deve ter 20 ternos');
  console.log('[OK] Teste 1: Aposta de 6 dezenas -> 20 ternos');

  // Teste 2: 6 dezenas -> exatamente 15 quadras
  assert.equal(rep6.quadras.total, 15, 'Teste 2 falhou: aposta de 6 deve ter 15 quadras');
  console.log('[OK] Teste 2: Aposta de 6 dezenas -> 15 quadras');

  // Teste 3: Apostas de 7, 8, 10, 12 e 15 dezenas -> C(n,3) e C(n,4)
  for (const n of [7, 8, 10, 12, 15]) {
    const betN = Array.from({ length: n }, (_, i) => i * 3 + 2);
    const repN = analyzeGameTernosAndQuadras(betN, baseIndex);
    assert.equal(repN.ternos.total, nCr(n, 3), `Teste 3 falhou ternos para n=${n}`);
    assert.equal(repN.quadras.total, nCr(n, 4), `Teste 3 falhou quadras para n=${n}`);
  }
  console.log('[OK] Teste 3: Tamanhos 7, 8, 10, 12, 15 -> C(n,3) e C(n,4) exatos (35/35, 56/70, 120/210, 220/495, 455/1365)');

  // Teste 4: Detecção exata de ternos inéditos contra força bruta
  const bet8 = [4, 10, 17, 23, 33, 37, 42, 53];
  const rep8 = analyzeGameTernosAndQuadras(bet8, baseIndex, { includeGroupDetails: true });
  const bruteUnseenTernos8 = enumerateCombinations3(bet8).filter(k => !tripleMap.has(k)).length;
  assert.equal(rep8.ternos.unseen, bruteUnseenTernos8, 'Teste 4 falhou na contagem de ternos inéditos');
  console.log(`[OK] Teste 4: Ternos inéditos em 8 dez. validado contra força bruta (${rep8.ternos.unseen}/${rep8.ternos.total})`);

  // Teste 5: Detecção exata de quadras inéditas contra força bruta
  const bruteUnseenQuadras8 = enumerateCombinations4(bet8).filter(k => !quadMap.has(k)).length;
  assert.equal(rep8.quadras.unseen, bruteUnseenQuadras8, 'Teste 5 falhou na contagem de quadras inéditas');
  console.log(`[OK] Teste 5: Quadras inéditas em 8 dez. validado contra força bruta (${rep8.quadras.unseen}/${rep8.quadras.total})`);

  // Teste 6: Metadados, buckets e classificação (reincidência, 1ª/última data & concurso, intervalo)
  const sampleHistoricalBet = [...latestDraw.numbers, 10, 53].filter((v, i, a) => a.indexOf(v) === i);
  while (sampleHistoricalBet.length < 8) {
    for (let x = 1; x <= 60; x++) {
      if (!sampleHistoricalBet.includes(x)) {
        sampleHistoricalBet.push(x);
        break;
      }
    }
  }
  const repSample = analyzeGameTernosAndQuadras(sampleHistoricalBet, baseIndex, { includeGroupDetails: true });
  let bruteTOnce = 0;
  let bruteTReinc = 0;
  for (const tDetail of repSample.tripleDetails || []) {
    const key = tDetail.numbers.join('-');
    const b = tripleMap.get(key);
    const expectedOcc = b ? b.occurrences : 0;
    assert.equal(tDetail.occurrences, expectedOcc);
    assert.equal(tDetail.distinctContests, b ? b.distinctContests : 0);
    assert.equal(tDetail.repetitionsBeyondFirst, Math.max(0, expectedOcc - 1));
    assert.equal(tDetail.firstOccurrenceContest, b ? b.firstContest : null);
    assert.equal(tDetail.firstOccurrenceDate, b ? b.firstDate : null);
    assert.equal(tDetail.lastOccurrenceContest, b ? b.lastContest : null);
    assert.equal(tDetail.lastOccurrenceDate, b ? b.lastDate : null);
    assert.equal(tDetail.intervalSinceLastOccurrence, b ? drawsAsc.length - 1 - b.lastIndex : null);
    assert.equal(tDetail.classification, classifyOccurrenceCount(expectedOcc));
    if (expectedOcc === 1) bruteTOnce++;
    if (expectedOcc >= 2) bruteTReinc++;
  }
  assert.equal(repSample.ternos.once, bruteTOnce);
  assert.equal(repSample.ternos.reincident, bruteTReinc);

  for (const qDetail of repSample.quadraDetails || []) {
    const key = qDetail.numbers.join('-');
    const b = quadMap.get(key);
    const expectedOcc = b ? b.occurrences : 0;
    assert.equal(qDetail.occurrences, expectedOcc);
    assert.equal(qDetail.distinctContests, b ? b.distinctContests : 0);
    assert.equal(qDetail.firstOccurrenceContest, b ? b.firstContest : null);
    assert.equal(qDetail.lastOccurrenceContest, b ? b.lastContest : null);
    assert.equal(qDetail.intervalSinceLastOccurrence, b ? drawsAsc.length - 1 - b.lastIndex : null);
  }

  const universeSummary = getHistoricalUniverseSummary(baseIndex, 62);
  const tBucketSum =
    universeSummary.ternos.buckets.never +
    universeSummary.ternos.buckets.once +
    universeSummary.ternos.buckets.twice +
    universeSummary.ternos.buckets.three +
    universeSummary.ternos.buckets.four +
    universeSummary.ternos.buckets.fivePlus;
  const qBucketSum =
    universeSummary.quadras.buckets.never +
    universeSummary.quadras.buckets.once +
    universeSummary.quadras.buckets.twice +
    universeSummary.quadras.buckets.three +
    universeSummary.quadras.buckets.four +
    universeSummary.quadras.buckets.fivePlus;
  assert.equal(tBucketSum, TOTAL_POSSIBLE_TERNOS);
  assert.equal(qBucketSum, TOTAL_POSSIBLE_QUADRAS);
  assert.equal(universeSummary.ternos.drawnAtLeastOnce, tripleMap.size);
  assert.equal(universeSummary.quadras.drawnAtLeastOnce, quadMap.size);
  console.log('[OK] Teste 6: Metadados (1ª/última data & concurso, intervalo, repetições) e 6 buckets validados');

  // Teste 7: Sem contagem duplicada dentro do mesmo concurso
  const singleDrawIndex = buildHistoricalTernoQuadraIndex([
    { contest: 9999, date: '01/01/2026', numbers: [5, 12, 18, 27, 41, 58] },
    { contest: 9999, date: '01/01/2026', numbers: [5, 12, 18, 27, 41, 58] } // concurso duplicado bloqueado
  ]);
  assert.equal(singleDrawIndex.totalDraws, 1);
  assert.equal(singleDrawIndex.dataIntegrity.duplicateContestsCount, 1);
  const tRec = lookupTernoRecord(singleDrawIndex, [5, 12, 18]);
  const qRec = lookupQuadraRecord(singleDrawIndex, [5, 12, 18, 27]);
  assert.equal(tRec.occurrences, 1);
  assert.equal(qRec.occurrences, 1);
  console.log('[OK] Teste 7: Zero contagem duplicada no mesmo concurso');

  // Teste 8: Atualização incremental == Reconstrução completa em todas as janelas (10,20,30,62,100)
  const prefixDraws = drawsAsc.slice(0, drawsAsc.length - 1).map(d => ({
    contest: d.contest,
    date: d.date,
    numbers: d.numbers
  }));
  const incrementalIndex = buildHistoricalTernoQuadraIndex(prefixDraws);
  const windows: RecentHistoryWindowSize[] = [10, 20, 30, 62, 100];
  for (const w of windows) {
    getRecentWindowCounts(incrementalIndex, w); // aquece cache antes do append
  }
  appendDrawToHistoricalIndex(incrementalIndex, {
    contest: latestDraw.contest,
    date: latestDraw.date,
    numbers: latestDraw.numbers
  });
  assert.equal(incrementalIndex.totalDraws, baseIndex.totalDraws);
  for (const r of [0, 123, 5555, 34219]) {
    assert.equal(incrementalIndex.tripleTotalCounts[r], baseIndex.tripleTotalCounts[r]);
    assert.equal(incrementalIndex.tripleLastPos[r], baseIndex.tripleLastPos[r]);
  }
  for (const r of [0, 10000, 250000, 487634]) {
    assert.equal(incrementalIndex.quadTotalCounts[r], baseIndex.quadTotalCounts[r]);
    assert.equal(incrementalIndex.quadLastPos[r], baseIndex.quadLastPos[r]);
  }
  for (const w of windows) {
    const incWin = getRecentWindowCounts(incrementalIndex, w);
    const fullWin = getRecentWindowCounts(baseIndex, w);
    assert.equal(incWin.windowDrawsActual, fullWin.windowDrawsActual);
    let diffT = 0;
    let diffQ = 0;
    for (let i = 0; i < TOTAL_POSSIBLE_TERNOS; i++) {
      if (incWin.tripleRecent[i] !== fullWin.tripleRecent[i]) diffT++;
    }
    for (let i = 0; i < TOTAL_POSSIBLE_QUADRAS; i++) {
      if (incWin.quadRecent[i] !== fullWin.quadRecent[i]) diffQ++;
    }
    assert.equal(diffT, 0, `Divergência incremental em ternos janela ${w}`);
    assert.equal(diffQ, 0, `Divergência incremental em quadras janela ${w}`);
  }
  console.log('[OK] Teste 8: Atualização incremental idêntica à reconstrução nas 5 janelas (10, 20, 30, 62, 100)');

  // Teste 9: Reproducibilidade por seed na Híbrida com histórico ativado
  const hRun1 = generateHybridCoveragePortfolio({
    portfolioSize: 15,
    betSize: 6,
    seed: 771122,
    historicalExclusionMode: 'off',
    historicalScoring: DEFAULT_HISTORICAL_SCORING_CONFIG,
    historicalIndex: baseIndex
  });
  const hRun2 = generateHybridCoveragePortfolio({
    portfolioSize: 15,
    betSize: 6,
    seed: 771122,
    historicalExclusionMode: 'off',
    historicalScoring: DEFAULT_HISTORICAL_SCORING_CONFIG,
    historicalIndex: baseIndex
  });
  assert.deepEqual(hRun1.games, hRun2.games, 'Teste 9 falhou: mesma seed deve gerar carteira idêntica');
  console.log('[OK] Teste 9: Reproducibilidade determinística com mesma seed verificada');

  // Teste 10: Ambos indicadores históricos desativados
  const cfgOff: HistoricalScoringConfig = {
    ...DEFAULT_HISTORICAL_SCORING_CONFIG,
    enableTernoAnalysis: false,
    enableQuadraAnalysis: false
  };
  const repOff = analyzeGameTernosAndQuadras(bet6, baseIndex, { scoringConfig: cfgOff });
  assert.equal(repOff.scoreBreakdown.enabled, false);
  assert.equal(repOff.scoreBreakdown.historicalTotalScore, 0);
  const resOff = generateHybridCoveragePortfolio({
    portfolioSize: 12,
    betSize: 6,
    seed: 1001,
    historicalExclusionMode: 'off',
    historicalScoring: cfgOff,
    historicalIndex: baseIndex
  });
  assert.equal(resOff.games.length, 12);
  assert.equal(resOff.historicalScoringUsed?.enableTernoAnalysis, false);
  assert.equal(resOff.historicalScoringUsed?.enableQuadraAnalysis, false);
  assert.equal(resOff.historicalReport?.avgHistoricalScore, 0);
  console.log('[OK] Teste 10: Indicadores desativados -> pontuação zerada e carteira gerada normalmente');

  // Teste 11: Apenas ternos ativados
  const cfgTernoOnly: HistoricalScoringConfig = {
    ...DEFAULT_HISTORICAL_SCORING_CONFIG,
    enableTernoAnalysis: true,
    enableQuadraAnalysis: false
  };
  const repTOnly = analyzeGameTernosAndQuadras(bet6, baseIndex, { scoringConfig: cfgTernoOnly });
  assert.equal(repTOnly.scoreBreakdown.enabled, true);
  assert.equal(repTOnly.scoreBreakdown.normalizedTernoWeight, 1);
  assert.equal(repTOnly.scoreBreakdown.normalizedQuadraWeight, 0);
  const resTOnly = generateHybridCoveragePortfolio({
    portfolioSize: 12,
    betSize: 6,
    seed: 1001,
    historicalExclusionMode: 'off',
    historicalScoring: cfgTernoOnly,
    historicalIndex: baseIndex
  });
  assert.equal(resTOnly.games.length, 12);
  assert.equal(resTOnly.historicalScoringUsed?.enableTernoAnalysis, true);
  assert.equal(resTOnly.historicalScoringUsed?.enableQuadraAnalysis, false);
  console.log('[OK] Teste 11: Apenas Ternos ativado (peso normalizado 100% T / 0% Q)');

  // Teste 12: Apenas quadras ativadas
  const cfgQuadraOnly: HistoricalScoringConfig = {
    ...DEFAULT_HISTORICAL_SCORING_CONFIG,
    enableTernoAnalysis: false,
    enableQuadraAnalysis: true
  };
  const repQOnly = analyzeGameTernosAndQuadras(bet6, baseIndex, { scoringConfig: cfgQuadraOnly });
  assert.equal(repQOnly.scoreBreakdown.enabled, true);
  assert.equal(repQOnly.scoreBreakdown.normalizedTernoWeight, 0);
  assert.equal(repQOnly.scoreBreakdown.normalizedQuadraWeight, 1);
  const resQOnly = generateHybridCoveragePortfolio({
    portfolioSize: 12,
    betSize: 6,
    seed: 1001,
    historicalExclusionMode: 'off',
    historicalScoring: cfgQuadraOnly,
    historicalIndex: baseIndex
  });
  assert.equal(resQOnly.games.length, 12);
  console.log('[OK] Teste 12: Apenas Quadras ativado (peso normalizado 0% T / 100% Q)');

  // Teste 13: Ambos ativados (55% / 45%)
  const repBoth = analyzeGameTernosAndQuadras(bet6, baseIndex, { scoringConfig: DEFAULT_HISTORICAL_SCORING_CONFIG });
  assert.equal(repBoth.scoreBreakdown.enabled, true);
  assert.ok(Math.abs(repBoth.scoreBreakdown.normalizedTernoWeight - 0.55) < 1e-6);
  assert.ok(Math.abs(repBoth.scoreBreakdown.normalizedQuadraWeight - 0.45) < 1e-6);
  console.log('[OK] Teste 13: Ambos ativados com pesos 55% / 45% validados');

  // Teste 14: Preservação da prioridade combinatória + Benchmark de velocidade (78 jogos)
  const tStartA = performance.now();
  const benchA = generateHybridCoveragePortfolio({
    portfolioSize: 78,
    betSize: 6,
    seed: 202607,
    candidatesPerTicket: 320,
    historicalExclusionMode: 'off',
    historicalScoring: cfgOff,
    historicalIndex: baseIndex
  });
  const tMsA = performance.now() - tStartA;

  const tStartD = performance.now();
  const benchD = generateHybridCoveragePortfolio({
    portfolioSize: 78,
    betSize: 6,
    seed: 202607,
    candidatesPerTicket: 320,
    historicalExclusionMode: 'off',
    historicalScoring: DEFAULT_HISTORICAL_SCORING_CONFIG,
    historicalIndex: baseIndex
  });
  const tMsD = performance.now() - tStartD;

  const pairDiffPct = benchD.coverage.pairCoveragePct - benchA.coverage.pairCoveragePct;
  const tripleDiff = benchD.coverage.uniqueTriples - benchA.coverage.uniqueTriples;
  assert.ok(
    benchD.coverage.pairCoveragePct >= benchA.coverage.pairCoveragePct - 2.0,
    `Cobertura de pares caiu além do tolerável: A=${benchA.coverage.pairCoveragePct}% D=${benchD.coverage.pairCoveragePct}%`
  );
  console.log(
    `[OK] Teste 14 (Benchmark 78 jogos): A (sem hist)=${benchA.coverage.pairCoveragePct.toFixed(2)}% pares, ${benchA.coverage.uniqueTriples} trincas em ${tMsA.toFixed(1)}ms | D (55/45)=${benchD.coverage.pairCoveragePct.toFixed(2)}% pares (${pairDiffPct >= 0 ? '+' : ''}${pairDiffPct.toFixed(2)}pp), ${benchD.coverage.uniqueTriples} trincas (${tripleDiff >= 0 ? '+' : ''}${tripleDiff}) em ${tMsD.toFixed(1)}ms`
  );

  // Teste 15: Compatibilidade com todas as estratégias alternativas
  const altStrategies: CalculationStrategy[] = [
    'combinatorial_cover',
    'balanced',
    'momentum',
    'cycle_delay',
    'cooccurrence',
    'entropy_shannon'
  ];
  for (const strat of altStrategies) {
    const out = generatePortfolioWithRules(6, 6, makeBaseLogic({ calculationStrategy: strat }), latestDraw.numbers);
    assert.equal(out.games.length, 6, `Estratégia ${strat} não gerou 6 jogos`);
    assert.ok(out.historicalReport, `Estratégia ${strat} deve retornar historicalReport`);
  }
  console.log('[OK] Teste 15: Todas as 6 estratégias alternativas compatíveis e emitindo historicalReport');

  // Impressão do resumo real do universo (para conferência exata)
  console.log('\n[Universo Real — Ternos C(60,3) = 34.220 | Base:', universeSummary.totalDrawsAnalyzed, 'concursos]');
  console.log('Ternos:', JSON.stringify(universeSummary.ternos));
  console.log('Quadras:', JSON.stringify(universeSummary.quadras));
  console.log(
    'Top 3 Ternos:',
    universeSummary.topTernos.slice(0, 3).map(t => `${t.numbers.join('-')} (${t.occurrences}x, ult #${t.lastOccurrenceContest} ${t.lastOccurrenceDate})`).join(' | ')
  );
  console.log(
    'Top 3 Quadras:',
    universeSummary.topQuadras.slice(0, 3).map(q => `${q.numbers.join('-')} (${q.occurrences}x, ult #${q.lastOccurrenceContest} ${q.lastOccurrenceDate})`).join(' | ')
  );

  // Backtest cronológico comparativo A / B / C / D (120 concursos reais, causalidade estrita < t, 10 jogos de 6 dez)
  console.log('\n[Executando Walk-Forward Cronológico Comparativo A / B / C / D (120 concursos reais, 10 jogos x 6 dez)...]');
  const wfStart = performance.now();
  const abcd = await runHistoricalFactorWalkForwardComparison({
    ticketCount: 10,
    betSize: 6,
    maxContests: 120,
    candidatesPerTicket: 120,
    recentWindowSize: 62,
    enableRecentAnalysis: true,
    penalizeReincidence: true
  });
  const wfElapsedMs = performance.now() - wfStart;
  console.log(
    `[Walk-Forward A/B/C/D] Concursos=#${abcd.startContest}..#${abcd.endContest} (${abcd.contestsEvaluated} conc.) | Seed=${abcd.baseSeed} | Tempo=${wfElapsedMs.toFixed(0)}ms`
  );
  const variantList = [
    abcd.variants.A_no_hist,
    abcd.variants.B_ternos_only,
    abcd.variants.C_quadras_only,
    abcd.variants.D_integrated_55_45
  ];
  for (const s of variantList) {
    console.log(
      `  [${s.variantId}] ${s.strategyName}: pairCov=${s.avgPairCoveragePct.toFixed(2)}% | tripleCov=${s.avgTripleCoveragePct.toFixed(2)}% | TernosInéd=${s.avgUnseenTernosPct.toFixed(2)}% | QuadrasInéd=${s.avgUnseenQuadrasPct.toFixed(2)}% | 3+=${s.contestsWith3Plus} (${s.rate3PlusPct.toFixed(2)}% IC95:[${s.ci95_3Plus.lowPct.toFixed(1)}%,${s.ci95_3Plus.highPct.toFixed(1)}%]) | Ternos=${s.ternos} | Quadras=${s.quadras} | Quinas=${s.quinas} | Jaccard=${s.avgMeanJaccard.toFixed(4)} | OverlapMax=${s.avgMaxOverlap.toFixed(2)} | ${s.avgExecutionMsPerContest.toFixed(1)}ms/conc`
    );
  }
  const mcn = abcd.comparisons.dVsA.mcnemar3Plus;
  console.log(
    `[McNemar D vs A (3+)] D=1/A=0: ${mcn.aOnlyWin}, D=0/A=1: ${mcn.bOnlyWin}, both=${mcn.bothWin}, p=${mcn.pValue.toFixed(4)}, sig05=${mcn.significantAt05}`
  );
  console.log(`[Conclusão Científica]: ${abcd.scientificConclusion}`);
  console.log('ALL_15_TESTS_AND_WALKFORWARD_PASSED');
}

main().catch(err => {
  console.error('SUITE_FAILED:', err);
  process.exit(1);
});
