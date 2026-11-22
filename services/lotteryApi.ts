import { LotteryType, OfficialDrawResult } from '../types';
import { RECENT_OFFICIAL_DRAWS } from '../utils/megaSenaContestsData';
import { LATEST_LOTOFACIL_DRAW } from '../utils/lotofacilContestsData';
import { LATEST_MAIS_MILIONARIA_DRAW } from '../utils/maisMilionariaContestsData';
import { getSyncedExtraDraws, saveSyncedExtraDraws } from '../utils/syncedDrawsStorage';

const STORAGE_LATEST_KEYS: Record<LotteryType, string> = {
  megasena: 'mega_sorte_latest_official_draw',
  lotofacil: 'mega_sorte_latest_lotofacil_draw',
  maismilionaria: 'mega_sorte_latest_maismilionaria_draw'
};

const WEEKDAY_NAMES_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export const parseBrDate = (dateStr?: string): Date | null => {
  if (!dateStr) return null;
  const match = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const year = parseInt(match[3], 10);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
};

export const formatBrDate = (d: Date): string => {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
};

export const formatBrDateWithWeekday = (dateStr?: string): string => {
  if (!dateStr) return '';
  const parsed = parseBrDate(dateStr);
  if (!parsed) return dateStr;
  return `${formatBrDate(parsed)} (${WEEKDAY_NAMES_SHORT[parsed.getDay()]})`;
};

/**
 * Calcula a próxima data prevista de sorteio conforme o calendário oficial da Caixa:
 * - Mega-Sena: Terça (2), Quinta (4), Sábado (6)
 * - +Milionária: Quarta (3), Sábado (6)
 * - Lotofácil: Segunda (1) a Sábado (6)
 */
export const computeNextOfficialDrawDate = (
  baseDateStr?: string,
  lottery: LotteryType = 'megasena'
): string | undefined => {
  const base = parseBrDate(baseDateStr);
  if (!base) return undefined;

  const allowedDays =
    lottery === 'maismilionaria'
      ? new Set([3, 6])
      : lottery === 'lotofacil'
      ? new Set([1, 2, 3, 4, 5, 6])
      : new Set([2, 4, 6]);

  const candidate = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  for (let step = 1; step <= 7; step++) {
    candidate.setDate(candidate.getDate() + 1);
    if (allowedDays.has(candidate.getDay())) {
      return formatBrDate(candidate);
    }
  }
  return undefined;
};

export const DEFAULT_OFFICIAL_DRAW: OfficialDrawResult = {
  contestNumber: RECENT_OFFICIAL_DRAWS[0].contest,
  date: RECENT_OFFICIAL_DRAWS[0].date,
  nextContestDate: computeNextOfficialDrawDate(RECENT_OFFICIAL_DRAWS[0].date, 'megasena'),
  numbers: [...RECENT_OFFICIAL_DRAWS[0].numbers],
  accumulated: true,
  estimatedNextPrize: 'R$ 38.000.000,00',
  prizeSena: 'Acumulado',
  winnersSena: 0,
  lastUpdated: Date.now(),
  source: 'official_archive',
  lottery: 'megasena'
};

export const getDefaultOfficialDraw = (lottery: LotteryType = 'megasena'): OfficialDrawResult => {
  if (lottery === 'lotofacil') {
    return {
      contestNumber: LATEST_LOTOFACIL_DRAW.contest,
      date: LATEST_LOTOFACIL_DRAW.date,
      nextContestDate: computeNextOfficialDrawDate(LATEST_LOTOFACIL_DRAW.date, 'lotofacil'),
      numbers: [...LATEST_LOTOFACIL_DRAW.numbers],
      accumulated: false,
      estimatedNextPrize: 'R$ 1.700.000,00',
      prizeSena: '15 Acertos Premiado',
      lastUpdated: Date.now(),
      source: 'official_archive',
      lottery: 'lotofacil'
    };
  }
  if (lottery === 'maismilionaria') {
    return {
      contestNumber: LATEST_MAIS_MILIONARIA_DRAW.contest,
      date: LATEST_MAIS_MILIONARIA_DRAW.date,
      nextContestDate: computeNextOfficialDrawDate(LATEST_MAIS_MILIONARIA_DRAW.date, 'maismilionaria'),
      numbers: [...LATEST_MAIS_MILIONARIA_DRAW.numbers],
      trevos: [...(LATEST_MAIS_MILIONARIA_DRAW.trevos || [1, 2])],
      accumulated: true,
      estimatedNextPrize: 'R$ 10.000.000,00',
      prizeSena: 'Acumulado',
      lastUpdated: Date.now(),
      source: 'official_archive',
      lottery: 'maismilionaria'
    };
  }
  return DEFAULT_OFFICIAL_DRAW;
};

const getArchiveBaselineContest = (lottery: LotteryType): number => {
  if (lottery === 'lotofacil') return LATEST_LOTOFACIL_DRAW.contest;
  if (lottery === 'maismilionaria') return LATEST_MAIS_MILIONARIA_DRAW.contest;
  return RECENT_OFFICIAL_DRAWS[0]?.contest ?? 0;
};

/**
 * Obtém o último resultado oficial armazenado em cache ou o padrão inicial da loteria
 */
export const getStoredLatestOfficialDraw = (lottery: LotteryType = 'megasena'): OfficialDrawResult => {
  const fallback = getDefaultOfficialDraw(lottery);
  const expectedCount = lottery === 'lotofacil' ? 15 : 6;
  try {
    const raw = localStorage.getItem(STORAGE_LATEST_KEYS[lottery]);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.numbers) && parsed.numbers.length === expectedCount) {
        if (typeof parsed.contestNumber === 'number' && parsed.contestNumber >= fallback.contestNumber) {
          return {
            ...parsed,
            lottery,
            nextContestDate: parsed.nextContestDate || computeNextOfficialDrawDate(parsed.date, lottery),
            numbers: parsed.numbers.map((n: unknown) => Number(n)).sort((a: number, b: number) => a - b),
            trevos:
              lottery === 'maismilionaria' && Array.isArray(parsed.trevos) && parsed.trevos.length === 2
                ? parsed.trevos.map((t: unknown) => Number(t)).sort((a: number, b: number) => a - b)
                : fallback.trevos
          };
        }
      }
    }
  } catch (err) {
    console.warn('Erro ao ler último concurso do cache local:', err);
  }
  return fallback;
};

/**
 * Salva o resultado do último concurso oficial no cache local (por loteria)
 */
export const saveStoredLatestOfficialDraw = (draw: OfficialDrawResult): void => {
  const lottery: LotteryType = draw.lottery || 'megasena';
  try {
    const cleanDraw: OfficialDrawResult = {
      ...draw,
      lottery,
      nextContestDate: draw.nextContestDate || computeNextOfficialDrawDate(draw.date, lottery),
      numbers: [...draw.numbers].sort((a, b) => a - b),
      trevos:
        lottery === 'maismilionaria' && Array.isArray(draw.trevos) && draw.trevos.length === 2
          ? [...draw.trevos].sort((a, b) => a - b)
          : draw.trevos,
      lastUpdated: Date.now()
    };
    localStorage.setItem(STORAGE_LATEST_KEYS[lottery], JSON.stringify(cleanDraw));
    saveSyncedExtraDraws(lottery, [
      {
        contest: cleanDraw.contestNumber,
        date: cleanDraw.date,
        numbers: cleanDraw.numbers,
        trevos: cleanDraw.trevos
      }
    ]);
  } catch (err) {
    console.warn('Erro ao salvar último concurso no cache local:', err);
  }
};

function parseExternalApiDraw(data: any, lottery: LotteryType): OfficialDrawResult | null {
  if (!data || typeof data !== 'object') return null;
  const contestNumber = Number(data.numero || data.concurso || data.contestNumber);
  if (!Number.isInteger(contestNumber) || contestNumber <= 0) return null;

  const expectedCount = lottery === 'lotofacil' ? 15 : 6;
  const maxNum = lottery === 'lotofacil' ? 25 : lottery === 'maismilionaria' ? 50 : 60;

  const rawDezenas = data.listaDezenas || data.dezenas || data.resultado || data.numbers || [];
  const numbers: number[] = Array.from(
    new Set<number>(
      (Array.isArray(rawDezenas) ? rawDezenas : [])
        .map((d: unknown) => Number(d))
        .filter((n: number) => Number.isInteger(n) && n >= 1 && n <= maxNum)
    )
  ).sort((a, b) => a - b);

  if (numbers.length !== expectedCount) return null;

  let trevos: number[] | undefined;
  if (lottery === 'maismilionaria') {
    const rawTrevos = data.trevosSorteados || data.trevos || [];
    const parsedTrevos = Array.from(
      new Set<number>(
        (Array.isArray(rawTrevos) ? rawTrevos : [])
          .map((t: unknown) => Number(t))
          .filter((t: number) => Number.isInteger(t) && t >= 1 && t <= 6)
      )
    ).sort((a, b) => a - b);
    if (parsedTrevos.length === 2) trevos = parsedTrevos;
  }

  const dateStr =
    (typeof data.dataApuracao === 'string' && data.dataApuracao.trim()) ||
    (typeof data.data === 'string' && data.data.trim()) ||
    (typeof data.date === 'string' && data.date.trim()) ||
    new Date().toLocaleDateString('pt-BR');

  const rawNextDate =
    (typeof data.dataProximoConcurso === 'string' && data.dataProximoConcurso.trim()) ||
    (typeof data.data_proximo_concurso === 'string' && data.data_proximo_concurso.trim()) ||
    (typeof data.proximoConcursoData === 'string' && data.proximoConcursoData.trim()) ||
    (typeof data.nextContestDate === 'string' && data.nextContestDate.trim()) ||
    '';

  const accumulated = Boolean(data.acumulado ?? data.accumulated);
  let estimatedNextPrize = typeof data.estimatedNextPrize === 'string' ? data.estimatedNextPrize : '';
  if (!estimatedNextPrize && data.valorEstimadoProximoConcurso) {
    estimatedNextPrize = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(
      Number(data.valorEstimadoProximoConcurso)
    );
  }

  return {
    contestNumber,
    date: dateStr,
    nextContestDate: rawNextDate || computeNextOfficialDrawDate(dateStr, lottery),
    numbers,
    trevos,
    accumulated,
    estimatedNextPrize: estimatedNextPrize || (accumulated ? 'Acumulado para o próximo sorteio' : undefined),
    prizeSena:
      typeof data.prizeSena === 'string'
        ? data.prizeSena
        : accumulated
        ? 'Acumulou!'
        : lottery === 'lotofacil'
        ? '15 Acertos Premiado'
        : lottery === 'maismilionaria'
        ? 'Faixa Principal Premiada'
        : 'Sena Premiada',
    winnersSena: data.premiacoes?.[0]?.ganhadores ?? data.winnersSena ?? (accumulated ? 0 : 1),
    lastUpdated: Date.now(),
    source: 'api',
    lottery
  };
}

async function fetchJsonWithIndividualTimeout(url: string, timeoutMs = 5500): Promise<any | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function getHighestKnownContest(lottery: LotteryType): number {
  const archiveTop = getArchiveBaselineContest(lottery);
  const stored = getStoredLatestOfficialDraw(lottery);
  const synced = getSyncedExtraDraws(lottery);
  let maxKnown = Math.max(archiveTop, stored.contestNumber);
  // Se houver lacuna entre archiveTop e stored.contestNumber, mantém archiveTop como sinceContest
  // para que o backend possa preencher concursos intermediários faltantes!
  const syncedSet = new Set(synced.map(s => s.contest));
  let contiguous = archiveTop;
  while (syncedSet.has(contiguous + 1)) {
    contiguous++;
  }
  maxKnown = Math.max(archiveTop, contiguous);
  return maxKnown;
}

const LOTTERY_LABEL: Record<LotteryType, string> = {
  megasena: 'Mega-Sena',
  lotofacil: 'Lotofácil',
  maismilionaria: '+Milionária'
};

/**
 * Busca o resultado mais recente da Caixa (Mega-Sena, Lotofácil ou +Milionária).
 * 1) Usa o proxy server-side (/api/lottery/latest) sem bloqueio CORS e com probing anti-cache CDN (ex: #3089 quando /latest ainda retorna #3088).
 * 2) Preenche automaticamente concursos intermediários faltantes no cache local.
 * 3) Faz fallback CORS-safe caso o proxy não esteja ativo, com timeout individual por tentativa.
 */
export const fetchLatestOfficialDraw = async (
  lottery: LotteryType = 'megasena'
): Promise<{ draw: OfficialDrawResult; isLive: boolean; message: string }> => {
  const sinceContest = getHighestKnownContest(lottery);

  // 1) Proxy backend sem CORS + anti-cache CDN forward probing
  const proxyPayload = await fetchJsonWithIndividualTimeout(
    `/api/lottery/latest?lottery=${encodeURIComponent(lottery)}&sinceContest=${sinceContest}&_t=${Date.now()}`,
    9500
  );

  if (proxyPayload && proxyPayload.ok && proxyPayload.draw) {
    const liveDraw = parseExternalApiDraw(proxyPayload.draw, lottery);
    if (liveDraw) {
      const missing = Array.isArray(proxyPayload.missingDraws)
        ? proxyPayload.missingDraws
            .map((item: unknown) => parseExternalApiDraw(item, lottery))
            .filter((item: OfficialDrawResult | null): item is OfficialDrawResult => item !== null)
        : [];

      saveSyncedExtraDraws(
        lottery,
        [liveDraw, ...missing].map(d => ({
          contest: d.contestNumber,
          date: d.date,
          numbers: d.numbers,
          trevos: d.trevos
        }))
      );
      saveStoredLatestOfficialDraw(liveDraw);

      return {
        draw: liveDraw,
        isLive: true,
        message: `${LOTTERY_LABEL[lottery]} — Concurso #${liveDraw.contestNumber} (${liveDraw.date}) sincronizado diretamente da Caixa!`
      };
    }
  }

  // 2) Fallback direto CORS-compatível com AbortController individual por requisição
  const mirrorBase = `https://loteriascaixa-api.herokuapp.com/api/${lottery}`;
  const mirrorLatest = await fetchJsonWithIndividualTimeout(`${mirrorBase}/latest`, 5000);
  let bestFallback = parseExternalApiDraw(mirrorLatest, lottery);

  if (bestFallback) {
    for (let step = 1; step <= 3; step++) {
      const nextJson = await fetchJsonWithIndividualTimeout(
        `${mirrorBase}/${bestFallback.contestNumber + 1}`,
        4000
      );
      const nextParsed = parseExternalApiDraw(nextJson, lottery);
      if (!nextParsed) break;
      bestFallback = nextParsed;
    }

    saveStoredLatestOfficialDraw(bestFallback);
    return {
      draw: bestFallback,
      isLive: true,
      message: `${LOTTERY_LABEL[lottery]} — Concurso #${bestFallback.contestNumber} (${bestFallback.date}) sincronizado!`
    };
  }

  // 3) Fallback local consolidado
  const cachedDraw = getStoredLatestOfficialDraw(lottery);
  return {
    draw: cachedDraw,
    isLive: false,
    message: `${LOTTERY_LABEL[lottery]} — Base local carregada (Concurso #${cachedDraw.contestNumber}).`
  };
};
