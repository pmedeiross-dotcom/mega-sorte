import {
  getSingleTicketPrizeProbabilities,
  oddsOneIn,
  auditCombinatorialCoverage,
  combination
} from '../utils/lotteryMath';
import { generateWheeling, testWheelingAgainstDraw } from '../utils/wheelingEngine';
import { calculatePortfolioProbability } from '../utils/probabilityEngine';
import { Bet } from '../types';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAIL: ${message}`);
}
function near(actual: number, expected: number, tolerance: number, label: string): void {
  assert(Math.abs(actual - expected) <= tolerance, `${label}: esperado ${expected}, recebido ${actual}`);
}

const mega = getSingleTicketPrizeProbabilities('megasena');
assert(oddsOneIn(mega.tiers[0]) === 50063860, 'Mega-Sena sena');
assert(oddsOneIn(mega.tiers[1]) === 154518, 'Mega-Sena quina');
assert(oddsOneIn(mega.tiers[2]) === 2332, 'Mega-Sena quadra');
assert(oddsOneIn(mega.anyPrize) === 2298, 'Mega-Sena qualquer prêmio');

const lotofacil = getSingleTicketPrizeProbabilities('lotofacil');
assert(oddsOneIn(lotofacil.tiers[0]) === 3268760, 'Lotofácil 15 pontos');
assert(oddsOneIn(lotofacil.tiers[1]) === 21792, 'Lotofácil 14 pontos');
assert(oddsOneIn(lotofacil.tiers[2]) === 692, 'Lotofácil 13 pontos');
assert(oddsOneIn(lotofacil.tiers[3]) === 60, 'Lotofácil 12 pontos');
assert(oddsOneIn(lotofacil.tiers[4]) === 11, 'Lotofácil 11 pontos');
near(lotofacil.anyPrize * 100, 10.5889083322, 0.0000001, 'Lotofácil qualquer prêmio (%)');
assert(Number((1 / lotofacil.anyPrize).toFixed(1)) === 9.4, 'Lotofácil chance de qualquer prêmio preserva uma casa decimal');

const mais = getSingleTicketPrizeProbabilities('maismilionaria');
const expectedMaisOdds = [238360500, 17025750, 902881, 64491, 16798, 1200, 900, 112, 117, 15];
expectedMaisOdds.forEach((expected, index) => {
  assert(oddsOneIn(mais.tiers[index]) === expected, `+Milionária faixa ${index + 1}`);
});
near(mais.anyPrize * 100, 8.7796132329, 0.0000001, '+Milionária qualquer prêmio (%)');
assert(Number((1 / mais.anyPrize).toFixed(1)) === 11.4, '+Milionária odds de qualquer prêmio');

assert(combination(20, 4) === 4845, 'C(20,4)');
assert(combination(60, 6) === 50063860, 'C(60,6)');
const partial = auditCombinatorialCoverage([1,2,3,4,5,6,7,8], [[1,2,3,4,5,6]], 4);
assert(partial.total === 70 && partial.covered === 15 && !partial.complete, 'auditoria detecta cobertura parcial');
const fullTickets: number[][] = [];
for (let a = 1; a <= 8; a++) for (let b = a + 1; b <= 8; b++)
  for (let c = b + 1; c <= 8; c++) for (let d = c + 1; d <= 8; d++)
    for (let e = d + 1; e <= 8; e++) for (let f = e + 1; f <= 8; f++)
      fullTickets.push([a,b,c,d,e,f]);
const full = auditCombinatorialCoverage([1,2,3,4,5,6,7,8], fullTickets, 6);
assert(full.complete && full.covered === 28 && full.total === 28, 'auditoria reconhece fechamento total');

const megaWheel = generateWheeling(Array.from({length:20}, (_,i)=>i+1), 'quadra_if_4', 'megasena');
assert(megaWheel.guaranteeVerified === false, 'não declarar garantia para cobertura limitada da Mega-Sena');
assert((megaWheel.coverageAudit?.covered || 0) <= 900 && (megaWheel.coverageAudit?.covered || 0) < 4845, 'cobertura limitada não pode ser apresentada como total');
const millionariaWheelInvalid = generateWheeling([1,2,3,4,5,6,7,8], 'total', 'maismilionaria');
assert(millionariaWheelInvalid.gamesCount === 0 && millionariaWheelInvalid.guaranteeVerified === false, '+Milionária rejeita fechamento sem pool de trevos');
const millionariaWheel = generateWheeling([1,2,3,4,5,6,7], 'total', 'maismilionaria', [1,2,3]);
assert(millionariaWheel.gamesCount === 21, '+Milionária gera C(7,6) x C(3,2) bilhetes');
assert(millionariaWheel.trevoGames?.length === 21, '+Milionária associa dois trevos a cada bilhete');
assert(millionariaWheel.coverageAudit?.complete === true && millionariaWheel.guaranteeVerified === true, '+Milionária comprova cobertura total de dezenas e trevos');
near(millionariaWheel.economicWheelCost, 126, 0.000001, 'custo do fechamento +Milionária 7 dezenas e 3 trevos');
const millionariaJackpotTest = testWheelingAgainstDraw(
  millionariaWheel.games, [1,2,3,4,5,6], 'maismilionaria', millionariaWheel.trevoGames, [1,2]
);
assert(millionariaJackpotTest.maisMilionariaPrizeCounts?.[0] === 1, 'teste +Milionária identifica Faixa 1 (6+2)');
const millionariaTier2Test = testWheelingAgainstDraw(
  millionariaWheel.games, [1,2,3,4,5,6], 'maismilionaria', millionariaWheel.trevoGames, [4,5]
);
assert((millionariaTier2Test.maisMilionariaPrizeCounts?.[1] || 0) >= 1, 'teste +Milionária identifica Faixa 2 (6+0)');
const millionariaTier3Test = testWheelingAgainstDraw(
  millionariaWheel.games, [1,2,3,4,5,8], 'maismilionaria', millionariaWheel.trevoGames, [1,2]
);
assert((millionariaTier3Test.maisMilionariaPrizeCounts?.[2] || 0) >= 1, 'teste +Milionária identifica Faixa 3 (5+2)');
const singleMaisTicket = [[1,2,3,4,5,6]];
const singleMaisTrevos = [[1,2]];
const tierCases: Array<{ numbers: number[]; trevos: number[]; tier: number }> = [
  { numbers: [1,2,3,4,5,6], trevos: [1,2], tier: 1 },
  { numbers: [1,2,3,4,5,6], trevos: [1,3], tier: 2 },
  { numbers: [1,2,3,4,5,8], trevos: [1,2], tier: 3 },
  { numbers: [1,2,3,4,5,8], trevos: [1,3], tier: 4 },
  { numbers: [1,2,3,4,8,9], trevos: [1,2], tier: 5 },
  { numbers: [1,2,3,4,8,9], trevos: [1,3], tier: 6 },
  { numbers: [1,2,3,8,9,10], trevos: [1,2], tier: 7 },
  { numbers: [1,2,3,8,9,10], trevos: [1,3], tier: 8 },
  { numbers: [1,2,8,9,10,11], trevos: [1,2], tier: 9 },
  { numbers: [1,2,8,9,10,11], trevos: [1,3], tier: 10 }
];
for (const sample of tierCases) {
  const result = testWheelingAgainstDraw(
    singleMaisTicket, sample.numbers, 'maismilionaria', singleMaisTrevos, sample.trevos
  );
  assert(result.maisMilionariaPrizeCounts?.[sample.tier - 1] === 1, `classificação correta da Faixa ${sample.tier} +Milionária`);
}
const millionariaWheelTooLarge = generateWheeling(Array.from({length:12}, (_,i)=>i+1), 'total', 'maismilionaria', [1,2,3,4,5,6]);
assert(millionariaWheelTooLarge.gamesCount === 0 && millionariaWheelTooLarge.guaranteeVerified === false, '+Milionária bloqueia fechamento excessivo na interface');

const makeBet = (id: string, numbers: number[], trevos?: number[], lottery?: 'megasena' | 'lotofacil' | 'maismilionaria') => ({
  id, numbers, trevos, lottery, createdAt: 0, type: 'manual' as const,
  sum: numbers.reduce((a, b) => a + b, 0), sumStatus: 'ideal' as const
}) as Bet;

const megaPortfolio = calculatePortfolioProbability([makeBet('mega-1', [1,2,3,4,5,6], undefined, 'megasena')], 'megasena');
assert(megaPortfolio.totalGames === 1 && megaPortfolio.uniqueCombinations === 1, 'carteira Mega-Sena simples válida');
near(megaPortfolio.totalCost, 6, 0.000001, 'custo Mega-Sena simples');
const duplicatedMegaPortfolio = calculatePortfolioProbability([
  makeBet('mega-duplicate-1', [1,2,3,4,5,6], undefined, 'megasena'),
  makeBet('mega-duplicate-2', [1,2,3,4,5,6], undefined, 'megasena')
], 'megasena');
assert(duplicatedMegaPortfolio.totalGames === 2 && duplicatedMegaPortfolio.uniqueCombinations === 1, 'bilhetes repetidos contam como custo, não como combinações distintas');
near(duplicatedMegaPortfolio.tier1Probability, mega.tiers[0], 1e-15, 'duplicatas não dobram a chance da sena');
const invalidMega = calculatePortfolioProbability([
  makeBet('mega-dup', [1,2,3,4,5,5], undefined, 'megasena'),
  makeBet('mega-range', [1,2,3,4,5,61], undefined, 'megasena')
], 'megasena');
assert(invalidMega.totalGames === 0 && invalidMega.invalidGamesCount === 2, 'bilhetes Mega-Sena inválidos rejeitados');

const millionariaSimple = calculatePortfolioProbability([
  makeBet('mais-1', [1,2,3,4,5,6], [1,2], 'maismilionaria')
], 'maismilionaria');
assert(millionariaSimple.totalGames === 1 && millionariaSimple.uniqueCombinations === 1, '+Milionária exige e considera trevos');
near(millionariaSimple.totalCost, 6, 0.000001, 'custo +Milionária simples');
near(millionariaSimple.tier1Probability, 1 / 238360500, 1e-15, 'probabilidade de jackpot +Milionária');
assert(millionariaSimple.prizeTiers.length === 10, 'carteira +Milionária expõe as dez faixas');
millionariaSimple.prizeTiers.forEach((tier, index) => {
  near(tier.probability, mais.tiers[index], 1e-15, `probabilidade exata da Faixa ${index + 1} em uma combinação`);
});
const millionariaMultiple = calculatePortfolioProbability([
  makeBet('mais-multiple', [1,2,3,4,5,6,7], [1,2,3], 'maismilionaria')
], 'maismilionaria');
assert(millionariaMultiple.uniqueCombinations === 21, '7 dezenas e 3 trevos geram 21 combinações simples');
near(millionariaMultiple.totalCost, 126, 0.000001, 'custo múltiplo +Milionária');
const millionariaWithoutTrevos = calculatePortfolioProbability([
  makeBet('mais-no-trevos', [1,2,3,4,5,6], undefined, 'maismilionaria')
], 'maismilionaria');
assert(millionariaWithoutTrevos.totalGames === 0 && millionariaWithoutTrevos.invalidGamesCount === 1, '+Milionária sem trevos rejeitada');

const lotofacilPortfolio = calculatePortfolioProbability([
  makeBet('loto-1', Array.from({length:15}, (_,i)=>i+1), undefined, 'lotofacil')
], 'lotofacil');
assert(lotofacilPortfolio.totalGames === 1 && lotofacilPortfolio.uniqueCombinations === 1, 'carteira Lotofácil simples válida');
near(lotofacilPortfolio.totalCost, 3.5, 0.000001, 'custo Lotofácil simples');

console.log('PASS: núcleo matemático (3 modalidades), probabilidades exatas e auditoria de fechamentos.');
