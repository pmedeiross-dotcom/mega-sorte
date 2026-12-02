/**
 * Núcleo combinatório determinístico para Mega-Sena, Lotofácil e +Milionária.
 * As probabilidades abaixo são calculadas a partir dos espaços amostrais oficiais,
 * sem aproximações de Poisson.
 */

export function combination(n: number, k: number): number {
  if (!Number.isInteger(n) || !Number.isInteger(k) || n < 0 || k < 0 || k > n) return 0;
  const r = Math.min(k, n - k);
  let value = 1;
  for (let i = 1; i <= r; i++) value = (value * (n - r + i)) / i;
  return Math.round(value);
}

export function hypergeometricExactProbability(
  population: number,
  drawn: number,
  selected: number,
  exactHits: number
): number {
  const misses = selected - exactHits;
  if (exactHits < 0 || misses < 0 || exactHits > drawn || misses > population - drawn) return 0;
  const denominator = combination(population, drawn);
  if (!denominator) return 0;
  return (combination(drawn, exactHits) * combination(population - drawn, misses)) / denominator;
}

export interface SingleTicketPrizeProbabilities {
  tiers: number[];
  anyPrize: number;
}

function sum(values: number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function getSingleTicketPrizeProbabilities(
  lottery: 'megasena' | 'lotofacil' | 'maismilionaria'
): SingleTicketPrizeProbabilities {
  if (lottery === 'megasena') {
    const tiers = [6, 5, 4].map(hits => hypergeometricExactProbability(60, 6, 6, hits));
    return { tiers, anyPrize: sum(tiers) };
  }

  if (lottery === 'lotofacil') {
    const tiers = [15, 14, 13, 12, 11].map(hits =>
      hypergeometricExactProbability(25, 15, 15, hits)
    );
    return { tiers, anyPrize: sum(tiers) };
  }

  // +Milionária: 6 dezenas entre 50 e 2 trevos entre 6.
  const numberHits = (hits: number) => hypergeometricExactProbability(50, 6, 6, hits);
  const trevoHits = (hits: number) => hypergeometricExactProbability(6, 2, 2, hits);
  const tierConditions: Array<[number, number[]]> = [
    [6, [2]], [6, [1, 0]], [5, [2]], [5, [1, 0]], [4, [2]],
    [4, [1, 0]], [3, [2]], [3, [1]], [2, [2]], [2, [1]]
  ];
  const tiers = tierConditions.map(([numbers, trevos]) =>
    sum(trevos.map(t => numberHits(numbers) * trevoHits(t)))
  );
  return { tiers, anyPrize: sum(tiers) };
}

export function oddsOneIn(probability: number): number {
  return probability > 0 ? Math.round(1 / probability) : 0;
}

export const OFFICIAL_SIMPLE_TICKET_PRICE = {
  megasena: 6,
  lotofacil: 3.5,
  maismilionaria: 6
} as const;

export interface CoverageAudit {
  covered: number;
  total: number;
  percentage: number;
  complete: boolean;
}

/** Audita se cada subconjunto-alvo do pool aparece em pelo menos um bilhete. */
export function auditCombinatorialCoverage(
  pool: number[],
  tickets: number[][],
  requiredHits: number
): CoverageAudit {
  const uniquePool = [...new Set(pool)].sort((a, b) => a - b);
  if (!Number.isInteger(requiredHits) || requiredHits < 0 || requiredHits > uniquePool.length) {
    return { covered: 0, total: 0, percentage: 0, complete: false };
  }
  const poolSet = new Set(uniquePool);
  const covered = new Set<string>();
  const enumerateTicket = (values: number[], size: number, visit: (subset: number[]) => void) => {
    const current: number[] = [];
    const walk = (start: number) => {
      if (current.length === size) { visit([...current]); return; }
      for (let i = start; i <= values.length - (size - current.length); i++) {
        current.push(values[i]);
        walk(i + 1);
        current.pop();
      }
    };
    if (size === 0) visit([]);
    else if (size <= values.length) walk(0);
  };
  for (const ticket of tickets) {
    const valid = [...new Set(ticket)].filter(n => poolSet.has(n));
    enumerateTicket(valid, requiredHits, subset => covered.add(subset.join('-')));
  }
  const total = combination(uniquePool.length, requiredHits);
  const count = Math.min(total, covered.size);
  return {
    covered: count,
    total,
    percentage: total ? (count / total) * 100 : 100,
    complete: count === total
  };
}
