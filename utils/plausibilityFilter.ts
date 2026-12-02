/**
 * Índice descritivo de conformidade histórica de combinações.
 *
 * IMPORTANTE: em um sorteio justo, toda combinação válida de uma modalidade
 * tem exatamente a mesma probabilidade individual. Frequências de padrões
 * históricos descrevem a distribuição observada dos resultados agregados;
 * não tornam um bilhete individual mais ou menos provável no próximo sorteio.
 *
 * O score deste módulo é apenas um resumo de características históricas
 * (sequências, soma, paridade e distribuição). Não é probabilidade, previsão,
 * vantagem matemática ou critério capaz de aumentar a chance de premiação.
 */

import { LotteryType } from '../types';
import { findConsecutiveGroups } from './sequenceAnalytics';

export interface PlausibilityCriterion {
  id: string;
  name: string;
  status: 'passed' | 'warning' | 'violated';
  scoreImpact: number; // -100 a +100
  title: string;
  description: string;
  observed: string;
  expected: string;
}

export interface PlausibilityAnalysis {
  numbers: number[];
  lottery: LotteryType;
  plausibilityScore: number; // 0 a 100
  classification: 'alta' | 'moderada' | 'anomala';
  badgeLabel: string;
  badgeColor: string;
  isPlausible: boolean; // >= 70
  summaryVerdict: string;
  detailedExplanation: string;
  criteria: PlausibilityCriterion[];
  recommendationToUser: string;
}

/**
 * Calcula um índice descritivo de conformidade com padrões históricos, sem valor preditivo.
 */
export function analyzeGamePlausibility(
  numbers: number[],
  lottery: LotteryType = 'megasena'
): PlausibilityAnalysis {
  const sorted = [...numbers].sort((a, b) => a - b);
  const count = sorted.length;
  const isLoto = lottery === 'lotofacil';
  const isMais = lottery === 'maismilionaria';
  const maxNumber = isLoto ? 25 : (isMais ? 50 : 60);

  if (count === 0) {
    return {
      numbers: [],
      lottery,
      plausibilityScore: 0,
      classification: 'anomala',
      badgeLabel: 'Vazio',
      badgeColor: 'bg-slate-100 text-slate-700',
      isPlausible: false,
      summaryVerdict: 'Selecione dezenas para avaliar a plausibilidade.',
      detailedExplanation: 'Nenhum número selecionado.',
      criteria: [],
      recommendationToUser: 'Escolha suas dezenas na cartela.'
    };
  }

  const criteria: PlausibilityCriterion[] = [];
  let score = 100;

  // 1. Critério de Sequências Consecutivas
  const consecutiveGroups = findConsecutiveGroups(sorted);
  const maxConsecutive = consecutiveGroups.length > 0 
    ? Math.max(...consecutiveGroups.map(g => g.length)) 
    : 1;

  if (isLoto) {
    // Na Lotofácil (15 de 25), sequências de 2, 3 ou 4 são normais
    if (maxConsecutive >= 6) {
      score -= 35;
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'violated',
        scoreImpact: -35,
        title: 'Sequência Muito Longa na Lotofácil (≥ 6 seguidos)',
        description: 'Sequências de 6 ou mais números seguidos ocorrem em menos de 1,8% dos concursos.',
        observed: `${maxConsecutive} números consecutivos seguidos`,
        expected: 'No máximo 4 números seguidos em blocos intercalados'
      });
    } else if (maxConsecutive === 5) {
      score -= 10;
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'warning',
        scoreImpact: -10,
        title: 'Sequência Longa (5 seguidos)',
        description: 'Sequência moderadamente longa. 100% dos concursos têm duplas e trincas intercaladas.',
        observed: '5 números consecutivos seguidos',
        expected: 'Duplas e trincas intercaladas'
      });
    } else {
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'passed',
        scoreImpact: 0,
        title: 'Sequências no Padrão Ouro Lotofácil',
        description: 'Distribuição harmoniosa de sequências curtas e dezenas vizinhas.',
        observed: `Máximo de ${maxConsecutive} seguidos`,
        expected: 'Duplas e trincas intercaladas (máx 4)'
      });
    }
  } else {
    // Mega-Sena e +Milionária (6 dezenas)
    if (maxConsecutive >= 4) {
      score -= 50;
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'violated',
        scoreImpact: -50,
        title: 'Sequência Extrema / Anômala (≥ 4 seguidos)',
        description: 'Sequências longas são raras no histórico agregado. Isso descreve a frequência da classe, não altera a probabilidade individual deste bilhete.'
        observed: `${maxConsecutive} números consecutivos seguidos (${consecutiveGroups.map(g => g.join('-')).join(', ')})`,
        expected: 'No máximo 1 dupla consecutiva (42,8% dos sorteios) ou dezenas isoladas (35,6%)'
      });
    } else if (maxConsecutive === 3) {
      score -= 25;
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'warning',
        scoreImpact: -25,
        title: 'Trinca Consecutiva (3 seguidos)',
        description: 'Trincas consecutivas são menos frequentes no histórico agregado; cada combinação válida continua com a mesma probabilidade individual no próximo sorteio.'
        observed: '1 trinca consecutiva encontrada',
        expected: 'No máximo 1 dupla consecutiva (ex: 14-15)'
      });
    } else {
      criteria.push({
        id: 'consecutives',
        name: 'Sequências Consecutivas',
        status: 'passed',
        scoreImpact: 0,
        title: 'Vizinhança dentro da Curva Histórica',
        description: 'O jogo possui no máximo 1 dupla consecutiva ou dezenas dispersas (padrão de 78,8% dos sorteios).',
        observed: maxConsecutive === 2 ? '1 dupla consecutiva' : 'Dezenas isoladas',
        expected: '0 ou 1 dupla consecutiva'
      });
    }
  }

  // 2. Critério de Paridade (Pares e Ímpares)
  const evens = sorted.filter(n => n % 2 === 0).length;
  const odds = count - evens;

  if (isLoto) {
    if ((evens === 7 && odds === 8) || (evens === 8 && odds === 7)) {
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'passed',
        scoreImpact: 0,
        title: 'Equilíbrio Ouro da Lotofácil (7P/8I ou 8P/7I)',
        description: 'Essa proporção abrange mais de 78% de todos os concursos da história da Lotofácil.',
        observed: `${evens} Pares / ${odds} Ímpares`,
        expected: '7P/8I ou 8P/7I'
      });
    } else if ((evens === 6 && odds === 9) || (evens === 9 && odds === 6)) {
      score -= 10;
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'warning',
        scoreImpact: -10,
        title: 'Paridade Moderada (6P/9I ou 9P/6I)',
        description: 'Proporção aceitável, presente em ~18% dos concursos.',
        observed: `${evens} Pares / ${odds} Ímpares`,
        expected: '7P/8I ou 8P/7I'
      });
    } else {
      score -= 30;
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'violated',
        scoreImpact: -30,
        title: 'Assimetria Extrema de Paridade',
        description: 'Jogos com menos de 6 ou mais de 9 pares representam menos de 4% dos resultados.',
        observed: `${evens} Pares / ${odds} Ímpares`,
        expected: '7P/8I ou 8P/7I'
      });
    }
  } else {
    const expectedBalancedText =
      count === 6
        ? '3P/3I, 4P/2I ou 2P/4I'
        : count === 7
        ? '4P/3I, 3P/4I, 5P/2I ou 2P/5I'
        : 'Distribuição equilibrada entre pares e ímpares';
    const maxBalancedDiff = count % 2 === 0 ? 2 : 3;

    if (evens === 0 || odds === 0) {
      score -= 35;
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'violated',
        scoreImpact: -35,
        title: '100% Pares ou 100% Ímpares (Raridade Crítica)',
        description: 'Resultados 100% pares ou ímpares ocorreram em apenas 1,2% de toda a história oficial da Caixa.',
        observed: evens === 0 ? '100% Ímpares' : '100% Pares',
        expected: expectedBalancedText
      });
    } else if (Math.abs(evens - odds) > maxBalancedDiff) {
      score -= 15;
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'warning',
        scoreImpact: -15,
        title: `Assimetria Leve (${evens}P/${odds}I)`,
        description: 'Combinação com predominância acentuada de pares ou ímpares.',
        observed: `${evens}P / ${odds}I`,
        expected: expectedBalancedText
      });
    } else {
      criteria.push({
        id: 'parity',
        name: 'Paridade (Pares / Ímpares)',
        status: 'passed',
        scoreImpact: 0,
        title: 'Equilíbrio Bayesiano de Paridade',
        description: 'Distribuição harmoniosa alinhada com os padrões históricos da Caixa.',
        observed: `${evens}P / ${odds}I`,
        expected: expectedBalancedText
      });
    }
  }

  // 3. Critério da Curva de Gauss da Soma (Teorema Central do Limite)
  const sum = sorted.reduce((a, b) => a + b, 0);
  const scaleFactor = !isLoto && count > 6 ? count / 6 : 1;
  const idealMin = isLoto ? 180 : Math.round((isMais ? 130 : 160) * scaleFactor);
  const idealMax = isLoto ? 220 : Math.round((isMais ? 175 : 240) * scaleFactor);
  const extremeMin = isLoto ? 150 : Math.round((isMais ? 100 : 120) * scaleFactor);
  const extremeMax = isLoto ? 245 : Math.round((isMais ? 210 : 280) * scaleFactor);

  if (sum < extremeMin || sum > extremeMax) {
    score -= 40;
    criteria.push({
      id: 'sum',
      name: 'Curva Normal da Soma',
      status: 'violated',
      scoreImpact: -40,
      title: sum < extremeMin ? 'Soma Excessivamente Baixa (Cauda Extrema)' : 'Soma Excessivamente Alta (Cauda Extrema)',
      description: `A Caixa concentra a maior densidade probabilística na faixa central (${idealMin} a ${idealMax} pontos para ${count} dezenas).`,
      observed: `Soma: ${sum} pontos`,
      expected: `Faixa Central: ${idealMin} a ${idealMax} pontos`
    });
  } else if (sum < idealMin || sum > idealMax) {
    score -= 15;
    criteria.push({
      id: 'sum',
      name: 'Curva Normal da Soma',
      status: 'warning',
      scoreImpact: -15,
      title: 'Soma Fora do Padrão Ouro',
      description: `A soma está ligeiramente fora da maior concentração probabilística (${idealMin} a ${idealMax}).`,
      observed: `Soma: ${sum} pontos`,
      expected: `${idealMin} a ${idealMax} pontos`
    });
  } else {
    criteria.push({
      id: 'sum',
      name: 'Curva Normal da Soma',
      status: 'passed',
      scoreImpact: 0,
      title: 'Zona de Ouro da Soma (Centro da Gaussiana)',
      description: `Soma perfeitamente centralizada na faixa ideal (${idealMin} a ${idealMax}) para ${count} dezenas.`,
      observed: `Soma: ${sum} pontos`,
      expected: `${idealMin} a ${idealMax} pontos`
    });
  }

  // 4. Critério Espacial: Decênios e Concentração
  if (!isLoto) {
    // Verifica se todas as dezenas estão na mesma linha ou mesma dezena (ex: 01,02,05,07,08,09)
    const decadesMap = new Map<number, number>();
    sorted.forEach(n => {
      const dec = Math.floor((n - 1) / 10);
      decadesMap.set(dec, (decadesMap.get(dec) || 0) + 1);
    });
    const maxInSingleDecade = Math.max(...Array.from(decadesMap.values()));

    if (maxInSingleDecade >= 5) {
      score -= 30;
      criteria.push({
        id: 'spatial',
        name: 'Dispersão por Dezenas',
        status: 'violated',
        scoreImpact: -30,
        title: 'Hiper-Concentração na Mesma Dezena',
        description: `Essa concentração é rara no histórico agregado. A frequência do padrão não altera a chance individual de uma combinação válida.`
        observed: `${maxInSingleDecade} números no mesmo decênio`,
        expected: 'Máximo 2 a 3 números por decênio'
      });
    } else if (maxInSingleDecade >= 4) {
      score -= 10;
      criteria.push({
        id: 'spatial',
        name: 'Dispersão por Dezenas',
        status: 'warning',
        scoreImpact: -10,
        title: 'Concentração Moderada em 1 Dezena',
        description: 'Quatro números no mesmo decênio são menos frequentes no histórico agregado, sem alterar a chance individual do bilhete.'
        observed: `4 números no mesmo decênio`,
        expected: 'Distribuição em pelo menos 3 decênios'
      });
    } else {
      criteria.push({
        id: 'spatial',
        name: 'Dispersão por Dezenas',
        status: 'passed',
        scoreImpact: 0,
        title: 'Excelente Espalhamento pelo Volante',
        description: 'Números distribuídos entre diferentes decênios do cartão.',
        observed: `${decadesMap.size} decênios contemplados`,
        expected: 'Pelo menos 3 a 4 decênios'
      });
    }

    // 5. Viés de Aniversário (Números 1 a 31)
    const lowCount = sorted.filter(n => n <= 31).length;
    if (count >= 6 && lowCount === count) {
      score -= 15;
      criteria.push({
        id: 'birthday_bias',
        name: 'Viés de Datas de Aniversário (1 a 31)',
        status: 'warning',
        scoreImpact: -15,
        title: 'Viés de Aniversário Detectado',
        description: 'Todos os números estão entre 01 e 31. Embora plausível, esse é o tipo de jogo mais apostado por pessoas físicas, gerando alto risco de dividir prêmios em caso de acerto.',
        observed: `${lowCount} de ${count} números são ≤ 31`,
        expected: 'Pelo menos 1 ou 2 dezenas acima de 31'
      });
    }
  } else {
    // Na Lotofácil: Moldura vs Centro
    const LOTOFACIL_FRAME = [1, 2, 3, 4, 5, 6, 10, 11, 15, 16, 20, 21, 22, 23, 24, 25];
    const frameCount = sorted.filter(n => LOTOFACIL_FRAME.includes(n)).length;
    if (frameCount >= 9 && frameCount <= 11) {
      criteria.push({
        id: 'frame_center',
        name: 'Moldura vs Centro',
        status: 'passed',
        scoreImpact: 0,
        title: 'Moldura Ouro da Lotofácil (9 a 11)',
        description: '81% dos concursos da Lotofácil concentram de 9 a 11 dezenas na moldura externa.',
        observed: `${frameCount} na Moldura e ${count - frameCount} no Centro`,
        expected: '9 a 11 na Moldura'
      });
    } else if (frameCount === 8 || frameCount === 12) {
      score -= 10;
      criteria.push({
        id: 'frame_center',
        name: 'Moldura vs Centro',
        status: 'warning',
        scoreImpact: -10,
        title: 'Leve Desvio da Moldura',
        description: 'Ocorre em cerca de 14% dos sorteios.',
        observed: `${frameCount} na Moldura`,
        expected: '9 a 11 na Moldura'
      });
    } else {
      score -= 25;
      criteria.push({
        id: 'frame_center',
        name: 'Moldura vs Centro',
        status: 'violated',
        scoreImpact: -25,
        title: 'Fora do Padrão da Moldura',
        description: 'Menos de 8 ou mais de 12 dezenas na moldura representam menos de 5% dos resultados.',
        observed: `${frameCount} na Moldura`,
        expected: '9 a 11 na Moldura'
      });
    }
  }

  // Normalização do score final (0 a 100)
  const finalScore = Math.max(5, Math.min(100, score));

  let classification: 'alta' | 'moderada' | 'anomala';
  let badgeLabel: string;
  let badgeColor: string;
  let summaryVerdict: string;
  let recommendationToUser: string;

  if (finalScore >= 80) {
    classification = 'alta';
    badgeLabel = '🟢 Alta conformidade histórica';
    badgeColor = 'bg-emerald-100 text-emerald-800 border-emerald-300';
    summaryVerdict = 'A combinação se aproxima dos padrões agregados mais frequentes no histórico. Isso não significa maior chance no próximo sorteio.';
    recommendationToUser = 'O jogo apresenta características comuns no histórico. O índice é descritivo e não representa vantagem probabilística.';
  } else if (finalScore >= 60) {
    classification = 'moderada';
    badgeLabel = '🟡 Conformidade histórica moderada';
    badgeColor = 'bg-amber-100 text-amber-800 border-amber-300';
    summaryVerdict = 'A combinação apresenta alguns padrões menos frequentes no histórico agregado, sem alteração da probabilidade individual.';
    recommendationToUser = 'A auto-otimização pode aproximar o jogo de padrões históricos, mas não aumenta sua probabilidade matemática de premiação.';
  } else {
    classification = 'anomala';
    badgeLabel = '🔴 Baixa conformidade histórica';
    badgeColor = 'bg-red-100 text-red-800 border-red-300';
    summaryVerdict = 'O padrão é raro no histórico agregado. Uma combinação válida, mesmo rara, tem a mesma chance individual que qualquer outra.';
    recommendationToUser = 'Não descarte o jogo por esse score. A auto-otimização altera apenas o padrão histórico, não a chance matemática de acerto.';
  }

  const detailedExplanation =
    `Este índice resume padrões observados em resultados anteriores (sequências, soma, paridade e distribuição). ` +
    `Ele não é uma probabilidade nem uma previsão. Em um sorteio justo, cada combinação válida tem exatamente a mesma chance individual; ` +
    `um padrão aparecer mais vezes no agregado ocorre porque essa classe contém mais combinações possíveis, não porque um bilhete específico seja favorecido.`;

  return {
    numbers: sorted,
    lottery,
    plausibilityScore: finalScore,
    classification,
    badgeLabel,
    badgeColor,
    isPlausible: finalScore >= 70,
    summaryVerdict,
    detailedExplanation,
    criteria,
    recommendationToUser
  };
}

/**
 * Compatibilidade legada: retorna se o jogo atende ao limite do índice histórico.
 * Não deve ser interpretado como teste de probabilidade ou de chance de prêmio.
 */
export function isGamePlausible(numbers: number[], lottery: LotteryType = 'megasena'): boolean {
  const analysis = analyzeGamePlausibility(numbers, lottery);
  return analysis.isPlausible;
}
