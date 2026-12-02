/**
 * Motor Matemático de Fechamentos e Desdobramentos Econômicos (Wheeling System)
 * Implementa matrizes de cobertura combinatorial com garantia matemática de premiação
 * para Mega-Sena, +Milionária e Lotofácil.
 */

import { combinations, OFFICIAL_TICKET_PRICE_MEGA_SENA, OFFICIAL_TICKET_PRICE_LOTOFACIL, OFFICIAL_TICKET_PRICE_MAIS_MILIONARIA } from './probabilityEngine';
import { auditCombinatorialCoverage, CoverageAudit } from './lotteryMath';
import { LotteryType } from '../types';

export type WheelingGuarantee = 
  | 'quadra_if_4' // Garante Quadra se acertar 4 (Mega/Milionária) ou 13 se 14 (Lotofácil)
  | 'quadra_if_6' // Garante Quadra se acertar 6 (Super Econômico) ou 14 se 15 (Lotofácil)
  | 'quina_if_5'  // Garante Quina se acertar 5 (Mega/Milionária) ou 14 se 14 (Lotofácil)
  | 'quina_if_6'  // Garante Quina se acertar 6
  | 'total';      // Fechamento Total (todas as combinações)

export interface WheelingPlan {
  id: WheelingGuarantee;
  name: string;
  shortLabel: string;
  targetGuarantee: 'Quadra' | 'Quina' | 'Sena' | 'Faixa 1' | '14 Acertos' | '13 Acertos' | '15 Acertos';
  requiredHits: number;
  guaranteedHits: number;
  description: string;
  recommended: boolean;
}

export const WHEELING_PLANS_MEGA: WheelingPlan[] = [
  {
    id: 'quadra_if_6',
    name: 'Cobertura de Quadra (condição: 6 dezenas no pool)',
    shortLabel: 'Meta: Quadra (6 no pool)',
    targetGuarantee: 'Quadra',
    requiredHits: 6,
    guaranteedHits: 4,
    description: 'Objetivo: cobrir todos os subconjuntos de 4 dezenas. A garantia só existe se a auditoria confirmar 100% de cobertura.',
    recommended: true
  },
  {
    id: 'quadra_if_4',
    name: 'Cobertura de Quadra (condição: 4 dezenas no pool)',
    shortLabel: 'Meta: Quadra (4 no pool)',
    targetGuarantee: 'Quadra',
    requiredHits: 4,
    guaranteedHits: 4,
    description: 'Objetivo: cobrir todos os subconjuntos de 4 dezenas do pool. A garantia depende da auditoria confirmar 100%.',
    recommended: false
  },
  {
    id: 'quina_if_6',
    name: 'Cobertura de Quina (condição: 6 dezenas no pool)',
    shortLabel: 'Meta: Quina (6 no pool)',
    targetGuarantee: 'Quina',
    requiredHits: 6,
    guaranteedHits: 5,
    description: 'Objetivo: cobrir todos os subconjuntos de 5 dezenas. A garantia depende da auditoria confirmar 100%.',
    recommended: false
  },
  {
    id: 'quina_if_5',
    name: 'Cobertura de Quina (condição: 5 dezenas no pool)',
    shortLabel: 'Meta: Quina (5 no pool)',
    targetGuarantee: 'Quina',
    requiredHits: 5,
    guaranteedHits: 5,
    description: 'Objetivo: cobrir todos os subconjuntos de 5 dezenas do pool. A garantia depende da auditoria confirmar 100%.',
    recommended: false
  },
  {
    id: 'total',
    name: 'Desdobramento Total Caixa (100% Cobertura)',
    shortLabel: 'Fechamento Total C(n, 6)',
    targetGuarantee: 'Sena',
    requiredHits: 6,
    guaranteedHits: 6,
    description: 'Gera todas as combinações matemáticas possíveis do grupo. Equivalente à aposta múltipla oficial da Caixa.',
    recommended: false
  }
];

export const WHEELING_PLANS_MAIS_MILIONARIA: WheelingPlan[] = [
  {
    id: 'total',
    name: 'Desdobramento total de dezenas e trevos',
    shortLabel: 'Fechamento total (6 dezenas + 2 trevos)',
    targetGuarantee: 'Faixa 1',
    requiredHits: 6,
    guaranteedHits: 6,
    description: 'Gera todas as combinações de 6 dezenas combinadas com todos os pares de trevos selecionados. A cobertura total é auditada.',
    recommended: true
  }
];

export const WHEELING_PLANS_LOTOFACIL: WheelingPlan[] = [
  {
    id: 'quadra_if_6',
    name: 'Cobertura de 14 pontos (condição: 15 dezenas no pool)',
    shortLabel: 'Meta: 14 pontos (15 no pool)',
    targetGuarantee: '14 Acertos',
    requiredHits: 15,
    guaranteedHits: 14,
    description: 'Objetivo: cobrir todos os subconjuntos de 14 dezenas. A garantia depende da auditoria confirmar 100%.',
    recommended: true
  },
  {
    id: 'quadra_if_4',
    name: 'Cobertura de 13 pontos (condição: 14 dezenas no pool)',
    shortLabel: 'Meta: 13 pontos (14 no pool)',
    targetGuarantee: '13 Acertos',
    requiredHits: 14,
    guaranteedHits: 13,
    description: 'Objetivo: cobrir todos os subconjuntos de 13 dezenas. A garantia depende da auditoria confirmar 100%.',
    recommended: false
  },
  {
    id: 'quina_if_5',
    name: 'Cobertura de 14 pontos (condição: 14 dezenas no pool)',
    shortLabel: 'Meta: 14 pontos (14 no pool)',
    targetGuarantee: '14 Acertos',
    requiredHits: 14,
    guaranteedHits: 14,
    description: 'Objetivo: cobrir todos os subconjuntos de 14 dezenas do pool. A garantia depende da auditoria confirmar 100%.',
    recommended: false
  },
  {
    id: 'total',
    name: 'Desdobramento Total Lotofácil (100% C(n, 15))',
    shortLabel: 'Fechamento Total C(n, 15)',
    targetGuarantee: '15 Acertos',
    requiredHits: 15,
    guaranteedHits: 15,
    description: 'Gera todas as combinações de 15 dezenas do grupo.',
    recommended: false
  }
];

export interface WheelingResult {
  poolNumbers: number[];
  poolSize: number;
  guarantee: WheelingGuarantee;
  games: number[][];
  gamesCount: number;
  officialMultipleCost: number; // Custo se fizesse aposta única na Caixa
  economicWheelCost: number;    // Custo real dos bilhetes de 6 dezenas gerados
  savingsAmount: number;        // Economia em R$
  savingsPercent: number;       // % de economia
  lottery: LotteryType;
  trevoGames?: number[][];
  trevoPoolNumbers?: number[];
  coverageAudit?: CoverageAudit;
  guaranteeVerified?: boolean;
  guaranteeMessage?: string;
}

/**
 * Gera subcombinações de tamanho k
 */
function getCombinations(arr: number[], k: number): number[][] {
  const result: number[][] = [];
  function backtrack(start: number, current: number[]) {
    if (current.length === k) {
      result.push([...current]);
      return;
    }
    for (let i = start; i < arr.length; i++) {
      current.push(arr[i]);
      backtrack(i + 1, current);
      current.pop();
    }
  }
  backtrack(0, []);
  return result;
}

/**
 * Algoritmo Guloso Otimizado de Cobertura de Design Combinatorial (Set Cover / Wheeling)
 */
function buildCoveringWheel(
  pool: number[],
  ticketSize: number,
  requiredSubSize: number,
  maxGamesLimit: number = 80
): number[][] {
  const n = pool.length;
  if (n <= ticketSize) return [pool.slice(0, ticketSize)];

  // Gera todas as combinações de tamanho ticketSize
  const allTicketCombos = getCombinations(pool, ticketSize);

  if (allTicketCombos.length <= maxGamesLimit && requiredSubSize === ticketSize) {
    return allTicketCombos;
  }

  // Gera os subconjuntos alvos
  const targetSubsets = getCombinations(pool, requiredSubSize);
  const targetKeyToIndex = new Map<string, number>();
  targetSubsets.forEach((sub, idx) => {
    targetKeyToIndex.set(sub.sort((a, b) => a - b).join('-'), idx);
  });

  const uncoveredTargets = new Set<number>(targetSubsets.map((_, i) => i));

  // Mapa de cada jogo para os subconjuntos que ele cobre
  const comboToTargetIndices: number[][] = allTicketCombos.map(combo => {
    const subs = getCombinations(combo, requiredSubSize);
    const indices: number[] = [];
    subs.forEach(s => {
      const key = s.sort((a, b) => a - b).join('-');
      const idx = targetKeyToIndex.get(key);
      if (idx !== undefined) indices.push(idx);
    });
    return indices;
  });

  const selectedGames: number[][] = [];
  const selectedComboIndices = new Set<number>();

  while (uncoveredTargets.size > 0 && selectedGames.length < maxGamesLimit) {
    let bestComboIdx = -1;
    let maxCoverCount = -1;

    for (let i = 0; i < allTicketCombos.length; i++) {
      if (selectedComboIndices.has(i)) continue;
      const targets = comboToTargetIndices[i];
      let coverCount = 0;
      for (const t of targets) {
        if (uncoveredTargets.has(t)) coverCount++;
      }

      if (coverCount > maxCoverCount) {
        maxCoverCount = coverCount;
        bestComboIdx = i;
      }
    }

    if (bestComboIdx === -1 || maxCoverCount <= 0) {
      break;
    }

    selectedComboIndices.add(bestComboIdx);
    selectedGames.push(allTicketCombos[bestComboIdx]);

    for (const t of comboToTargetIndices[bestComboIdx]) {
      uncoveredTargets.delete(t);
    }
  }

  // Se por limite ainda faltar, garante que o primeiro ticket foi adicionado
  if (selectedGames.length === 0 && allTicketCombos.length > 0) {
    selectedGames.push(allTicketCombos[0]);
  }

  return selectedGames;
}

/**
 * Gera o fechamento matemático a partir das dezenas escolhidas e da garantia desejada
 */
export function generateWheeling(
  poolNumbers: number[],
  guarantee: WheelingGuarantee,
  lottery: LotteryType = 'megasena',
  trevoPoolNumbers: number[] = []
): WheelingResult {
  const sortedPool = Array.from(new Set(poolNumbers)).sort((a, b) => a - b);
  const poolSize = sortedPool.length;
  const isLotofacil = lottery === 'lotofacil';
  const isMaisMilionaria = lottery === 'maismilionaria';
  
  const ticketSize = isLotofacil ? 15 : 6;
  const singleTicketPrice = isLotofacil ? OFFICIAL_TICKET_PRICE_LOTOFACIL : (isMaisMilionaria ? OFFICIAL_TICKET_PRICE_MAIS_MILIONARIA : OFFICIAL_TICKET_PRICE_MEGA_SENA);

  // Custo oficial da aposta múltipla na Caixa Econômica (C(n, ticketSize) * preço)
  const totalPossibleCombos = combinations(poolSize, ticketSize);
  const officialMultipleCost = totalPossibleCombos * singleTicketPrice;

  let games: number[][] = [];

  const maxNumber = isLotofacil ? 25 : (isMaisMilionaria ? 50 : 60);
  const validPool = sortedPool.every(n => Number.isInteger(n) && n >= 1 && n <= maxNumber);
  if (!validPool) {
    return {
      poolNumbers: sortedPool, poolSize, guarantee, games: [], gamesCount: 0,
      officialMultipleCost: 0, economicWheelCost: 0, savingsAmount: 0,
      savingsPercent: 0, lottery, guaranteeVerified: false,
      guaranteeMessage: `Pool inválido: informe dezenas inteiras entre 1 e ${maxNumber}.`
    };
  }

  // +Milionária: cada bilhete é o produto cartesiano de 6 dezenas por 2 trevos.
  if (isMaisMilionaria) {
    const trevoPool = [...new Set(trevoPoolNumbers)].sort((a, b) => a - b);
    const validTrevos = trevoPool.length >= 2 && trevoPool.length <= 6 &&
      trevoPool.every(t => Number.isInteger(t) && t >= 1 && t <= 6);
    if (poolSize < 6 || poolSize > 12 || !validTrevos) {
      return {
        poolNumbers: sortedPool, poolSize, guarantee, games: [], trevoGames: [],
        trevoPoolNumbers: trevoPool, gamesCount: 0,
        officialMultipleCost: 0, economicWheelCost: 0, savingsAmount: 0,
        savingsPercent: 0, lottery, guaranteeVerified: false,
        guaranteeMessage: 'Para a +Milionária, selecione de 6 a 12 dezenas e de 2 a 6 trevos válidos (1 a 6).'
      };
    }
    if (guarantee !== 'total') {
      return {
        poolNumbers: sortedPool, poolSize, guarantee, games: [], trevoGames: [],
        trevoPoolNumbers: trevoPool, gamesCount: 0,
        officialMultipleCost: 0, economicWheelCost: 0, savingsAmount: 0,
        savingsPercent: 0, lottery, guaranteeVerified: false,
        guaranteeMessage: 'Na +Milionária, este simulador oferece fechamento total: todas as combinações de 6 dezenas e 2 trevos do grupo selecionado.'
      };
    }
    const numberCombinations = getCombinations(sortedPool, 6);
    const trevoCombinations = getCombinations(trevoPool, 2);
    const totalTickets = numberCombinations.length * trevoCombinations.length;
    const maxMaisMilionariaTickets = 2000;
    if (totalTickets > maxMaisMilionariaTickets) {
      return {
        poolNumbers: sortedPool, poolSize, guarantee, games: [], trevoGames: [],
        trevoPoolNumbers: trevoPool, gamesCount: 0,
        officialMultipleCost: 0, economicWheelCost: 0, savingsAmount: 0,
        savingsPercent: 0, lottery, guaranteeVerified: false,
        guaranteeMessage: `O fechamento total geraria ${totalTickets.toLocaleString('pt-BR')} bilhetes. O limite seguro desta tela é ${maxMaisMilionariaTickets}; reduza o grupo de dezenas ou trevos.`
      };
    }
    const games: number[][] = [];
    const trevoGames: number[][] = [];
    for (const numbers of numberCombinations) {
      for (const trevos of trevoCombinations) {
        games.push(numbers);
        trevoGames.push(trevos);
      }
    }
    const uniqueTickets = new Set(games.map((numbers, index) =>
      `${numbers.join('-')}|${(trevoGames[index] || []).join('-')}`
    ));
    const total = totalTickets;
    const covered = uniqueTickets.size;
    const coverageAudit: CoverageAudit = {
      covered,
      total,
      percentage: total ? (covered / total) * 100 : 100,
      complete: covered === total
    };
    const cost = totalTickets * singleTicketPrice;
    return {
      poolNumbers: sortedPool, poolSize, guarantee, games, trevoGames,
      trevoPoolNumbers: trevoPool, gamesCount: totalTickets,
      officialMultipleCost: cost, economicWheelCost: cost,
      savingsAmount: 0, savingsPercent: 0, lottery,
      coverageAudit, guaranteeVerified: coverageAudit.complete,
      guaranteeMessage: coverageAudit.complete
        ? `Fechamento total comprovado: ${covered.toLocaleString('pt-BR')} de ${total.toLocaleString('pt-BR')} combinações distintas de dezenas + trevos (100%).`
        : `Fechamento incompleto: ${covered} de ${total} combinações cobertas.`
    };
  }

  if (poolSize < ticketSize) {
    return {
      poolNumbers: sortedPool,
      poolSize,
      guarantee,
      games: [],
      gamesCount: 0,
      officialMultipleCost: 0,
      economicWheelCost: 0,
      savingsAmount: 0,
      savingsPercent: 0,
      lottery,
      guaranteeVerified: false,
      guaranteeMessage: `Pool insuficiente: são necessárias pelo menos ${ticketSize} dezenas.`
    };
  }

  if (poolSize === ticketSize) {
    games = [sortedPool];
  } else if (guarantee === 'total') {
    games = getCombinations(sortedPool, ticketSize);
  } else if (isLotofacil) {
    if (guarantee === 'quadra_if_6') {
      // Garante 14 se acertar 15
      games = buildCoveringWheel(sortedPool, 15, 14, Math.min(24, Math.ceil(totalPossibleCombos * 0.18)));
    } else if (guarantee === 'quadra_if_4') {
      // Garante 13 se acertar 14
      games = buildCoveringWheel(sortedPool, 15, 13, Math.min(18, Math.ceil(totalPossibleCombos * 0.12)));
    } else {
      games = buildCoveringWheel(sortedPool, 15, 14, 30);
    }
  } else {
    // Mega-Sena ou +Milionária (ticket de 6 números)
    if (guarantee === 'quadra_if_6') {
      games = buildCoveringWheel(sortedPool, 6, 4, Math.min(25, Math.ceil(totalPossibleCombos * 0.15)));
    } else if (guarantee === 'quadra_if_4') {
      games = buildCoveringWheel(sortedPool, 6, 4, 60);
    } else if (guarantee === 'quina_if_6') {
      games = buildCoveringWheel(sortedPool, 6, 5, Math.min(40, Math.ceil(totalPossibleCombos * 0.35)));
    } else if (guarantee === 'quina_if_5') {
      games = buildCoveringWheel(sortedPool, 6, 5, 80);
    }
  }

  const requiredSubSize = guarantee === 'total'
    ? ticketSize
    : isLotofacil
      ? (guarantee === 'quadra_if_4' ? 13 : 14)
      : (guarantee === 'quina_if_6' || guarantee === 'quina_if_5' ? 5 : 4);
  const coverageAudit = auditCombinatorialCoverage(sortedPool, games, requiredSubSize);
  const guaranteeVerified = coverageAudit.complete;
  const guaranteeMessage = guaranteeVerified
    ? `Cobertura comprovada: ${coverageAudit.covered}/${coverageAudit.total} subconjuntos (${coverageAudit.percentage.toFixed(2)}%).`
    : `Garantia não comprovada: cobertura de ${coverageAudit.covered}/${coverageAudit.total} subconjuntos (${coverageAudit.percentage.toFixed(2)}%). O fechamento é parcial.`;

  const gamesCount = games.length;
  const economicWheelCost = gamesCount * singleTicketPrice;
  const savingsAmount = Math.max(0, officialMultipleCost - economicWheelCost);
  const savingsPercent = officialMultipleCost > 0
    ? +((savingsAmount / officialMultipleCost) * 100).toFixed(1)
    : 0;

  return {
    poolNumbers: sortedPool,
    poolSize,
    guarantee,
    games,
    gamesCount,
    officialMultipleCost,
    economicWheelCost,
    savingsAmount,
    savingsPercent,
    lottery,
    coverageAudit,
    guaranteeVerified,
    guaranteeMessage
  };
}

/**
 * Testa um resultado oficial contra os jogos gerados pelo fechamento
 */
export function testWheelingAgainstDraw(
  wheelGames: number[][],
  drawnNumbers: number[],
  lottery: LotteryType = 'megasena',
  wheelTrevoGames: number[][] = [],
  drawnTrevos: number[] = []
) {
  const drawnSet = new Set(drawnNumbers);
  const drawnTrevoSet = new Set(drawnTrevos);
  const isLotofacil = lottery === 'lotofacil';
  const isMaisMilionaria = lottery === 'maismilionaria';
  const maisMilionariaPrizeCounts = isMaisMilionaria ? Array(10).fill(0) as number[] : undefined;

  let tier1Count = 0; // Sena ou 15 acertos
  let tier2Count = 0; // Quina ou 14 acertos
  let tier3Count = 0; // Quadra ou 13 acertos
  let tier4Count = 0; // Terno ou 12 acertos
  let tier5Count = 0; // 11 acertos
  let maxHits = 0;

  const hitsPerGame = wheelGames.map((game, idx) => {
    const hits = game.filter(n => drawnSet.has(n));
    const count = hits.length;
    if (count > maxHits) maxHits = count;

    if (isMaisMilionaria && maisMilionariaPrizeCounts) {
      const trevoHits = (wheelTrevoGames[idx] || []).filter(t => drawnTrevoSet.has(t)).length;
      let prizeTier = -1;
      if (count === 6 && trevoHits === 2) prizeTier = 0;
      else if (count === 6 && trevoHits <= 1) prizeTier = 1;
      else if (count === 5 && trevoHits === 2) prizeTier = 2;
      else if (count === 5 && trevoHits <= 1) prizeTier = 3;
      else if (count === 4 && trevoHits === 2) prizeTier = 4;
      else if (count === 4 && trevoHits <= 1) prizeTier = 5;
      else if (count === 3 && trevoHits === 2) prizeTier = 6;
      else if (count === 3 && trevoHits === 1) prizeTier = 7;
      else if (count === 2 && trevoHits === 2) prizeTier = 8;
      else if (count === 2 && trevoHits === 1) prizeTier = 9;
      if (prizeTier >= 0) maisMilionariaPrizeCounts[prizeTier]++;
      return {
        gameIndex: idx, game, hits, count, trevoHits,
        trevos: wheelTrevoGames[idx] || [], prizeTier: prizeTier >= 0 ? prizeTier + 1 : null
      };
    }

    if (isLotofacil) {
      if (count === 15) tier1Count++;
      else if (count === 14) tier2Count++;
      else if (count === 13) tier3Count++;
      else if (count === 12) tier4Count++;
      else if (count === 11) tier5Count++;
    } else {
      if (count === 6) tier1Count++;
      else if (count === 5) tier2Count++;
      else if (count === 4) tier3Count++;
      else if (count === 3) tier4Count++;
    }

    return {
      gameIndex: idx,
      game,
      hits,
      count
    };
  });

  return {
    maxHits,
    senaCount: tier1Count,
    quinaCount: tier2Count,
    quadraCount: tier3Count,
    ternoCount: tier4Count,
    elevenCount: tier5Count,
    totalPrized: maisMilionariaPrizeCounts
      ? maisMilionariaPrizeCounts.reduce((total, count) => total + count, 0)
      : tier1Count + tier2Count + tier3Count + (isLotofacil ? tier4Count + tier5Count : 0),
    maisMilionariaPrizeCounts,
    hitsPerGame
  };
}

// Export default WHEELING_PLANS adaptável
export const WHEELING_PLANS = WHEELING_PLANS_MEGA;
