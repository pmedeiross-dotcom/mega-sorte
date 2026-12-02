import {
  getSingleTicketPrizeProbabilities,
  oddsOneIn,
  auditCombinatorialCoverage,
  combination
} from '../utils/lotteryMath';
import { generateWheeling } from '../utils/wheelingEngine';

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
const millionariaWheel = generateWheeling([1,2,3,4,5,6,7,8], 'quadra_if_4', 'maismilionaria');
assert(millionariaWheel.gamesCount === 0 && millionariaWheel.guaranteeVerified === false, '+Milionária falha de forma segura sem trevos');

console.log('PASS: núcleo matemático (3 modalidades), probabilidades exatas e auditoria de fechamentos.');
