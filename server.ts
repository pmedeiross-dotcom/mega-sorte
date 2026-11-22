import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type SupportedLottery = 'megasena' | 'lotofacil' | 'maismilionaria';

interface NormalizedDraw {
  contestNumber: number;
  date: string;
  nextContestDate?: string;
  numbers: number[];
  trevos?: number[];
  accumulated?: boolean;
  estimatedNextPrize?: string;
  prizeSena?: string;
  winnersSena?: number;
  lastUpdated: number;
  source: 'api';
  lottery: SupportedLottery;
}

const WEEKDAY_ALLOWED: Record<SupportedLottery, number[]> = {
  megasena: [2, 4, 6],
  maismilionaria: [3, 6],
  lotofacil: [1, 2, 3, 4, 5, 6]
};

function parseBrDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const m = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  const year = Number(m[3]);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null;
  return d;
}

function formatBrDate(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
}

function computeNextDrawDate(dateStr: string | undefined, lottery: SupportedLottery): string | undefined {
  const base = parseBrDate(dateStr);
  if (!base) return undefined;
  const allowed = new Set(WEEKDAY_ALLOWED[lottery]);
  const cursor = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  for (let i = 1; i <= 7; i++) {
    cursor.setDate(cursor.getDate() + 1);
    if (allowed.has(cursor.getDay())) return formatBrDate(cursor);
  }
  return undefined;
}

function normalizeDrawPayload(data: unknown, lottery: SupportedLottery): NormalizedDraw | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  const contestNumber = Number(obj.numero ?? obj.concurso);
  if (!Number.isInteger(contestNumber) || contestNumber <= 0) return null;

  const expectedCount = lottery === 'lotofacil' ? 15 : 6;
  const maxNumber = lottery === 'lotofacil' ? 25 : lottery === 'maismilionaria' ? 50 : 60;

  const rawNumbers = Array.isArray(obj.listaDezenas)
    ? obj.listaDezenas
    : Array.isArray(obj.dezenas)
    ? obj.dezenas
    : Array.isArray(obj.resultado)
    ? obj.resultado
    : [];

  const uniqueNums = Array.from(
    new Set(
      rawNumbers
        .map(v => Number(v))
        .filter(n => Number.isInteger(n) && n >= 1 && n <= maxNumber)
    )
  ).sort((a, b) => a - b);

  if (uniqueNums.length !== expectedCount) return null;

  let trevos: number[] | undefined;
  if (lottery === 'maismilionaria') {
    const rawTrevos = Array.isArray(obj.trevosSorteados)
      ? obj.trevosSorteados
      : Array.isArray(obj.trevos)
      ? obj.trevos
      : [];
    const parsedTrevos = Array.from(
      new Set(
        rawTrevos
          .map(v => Number(v))
          .filter(n => Number.isInteger(n) && n >= 1 && n <= 6)
      )
    ).sort((a, b) => a - b);
    if (parsedTrevos.length === 2) {
      trevos = parsedTrevos;
    }
  }

  const dateStr =
    typeof obj.dataApuracao === 'string' && obj.dataApuracao.trim()
      ? obj.dataApuracao.trim()
      : typeof obj.data === 'string' && obj.data.trim()
      ? obj.data.trim()
      : formatBrDate(new Date());

  const rawNextDate =
    (typeof obj.dataProximoConcurso === 'string' && obj.dataProximoConcurso.trim()) ||
    (typeof obj.data_proximo_concurso === 'string' && obj.data_proximo_concurso.trim()) ||
    (typeof obj.proximoConcursoData === 'string' && obj.proximoConcursoData.trim()) ||
    '';

  const accumulated = Boolean(obj.acumulado);

  let estimatedNextPrize: string | undefined;
  const rawEstimated = Number(obj.valorEstimadoProximoConcurso);
  if (Number.isFinite(rawEstimated) && rawEstimated > 0) {
    estimatedNextPrize = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL'
    }).format(rawEstimated);
  } else if (accumulated) {
    estimatedNextPrize = 'Acumulado para o próximo sorteio';
  }

  let winnersSena = accumulated ? 0 : 1;
  const rateio = Array.isArray(obj.listaRateioPremio)
    ? obj.listaRateioPremio
    : Array.isArray(obj.premiacoes)
    ? obj.premiacoes
    : [];
  if (rateio.length > 0 && rateio[0] && typeof rateio[0] === 'object') {
    const firstTier = rateio[0] as Record<string, unknown>;
    const ganhadores = Number(firstTier.numeroDeGanhadores ?? firstTier.ganhadores);
    if (Number.isFinite(ganhadores) && ganhadores >= 0) {
      winnersSena = ganhadores;
    }
  }

  const prizeLabel =
    lottery === 'lotofacil'
      ? accumulated
        ? 'Acumulou!'
        : '15 Acertos Premiado'
      : lottery === 'maismilionaria'
      ? accumulated
        ? 'Acumulou!'
        : 'Faixa Principal Premiada'
      : accumulated
      ? 'Acumulou!'
      : 'Sena Premiada';

  return {
    contestNumber,
    date: dateStr,
    nextContestDate: rawNextDate || computeNextDrawDate(dateStr, lottery),
    numbers: uniqueNums,
    trevos,
    accumulated,
    estimatedNextPrize,
    prizeSena: prizeLabel,
    winnersSena,
    lastUpdated: Date.now(),
    source: 'api',
    lottery
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4500): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache, no-store',
        Pragma: 'no-cache',
        'User-Agent': 'MegaSorte/1.0'
      }
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchContestDirect(lottery: SupportedLottery, contest?: number): Promise<NormalizedDraw | null> {
  const caixaUrl =
    contest && contest > 0
      ? `https://servicebus2.caixa.gov.br/portaldeloterias/api/${lottery}/${contest}`
      : `https://servicebus2.caixa.gov.br/portaldeloterias/api/${lottery}`;

  const herokuUrl =
    contest && contest > 0
      ? `https://loteriascaixa-api.herokuapp.com/api/${lottery}/${contest}`
      : `https://loteriascaixa-api.herokuapp.com/api/${lottery}/latest`;

  const caixaRaw = await fetchJsonWithTimeout(caixaUrl, 4200);
  const caixaParsed = normalizeDrawPayload(caixaRaw, lottery);
  if (caixaParsed) return caixaParsed;

  const herokuRaw = await fetchJsonWithTimeout(herokuUrl, 4200);
  return normalizeDrawPayload(herokuRaw, lottery);
}

async function fetchLatestWithAheadProbing(
  lottery: SupportedLottery,
  sinceContest: number
): Promise<{ draw: NormalizedDraw | null; missingDraws: NormalizedDraw[] }> {
  // Consulta paralela em ambas as fontes para o endpoint /latest
  const [caixaLatestRaw, herokuLatestRaw] = await Promise.all([
    fetchJsonWithTimeout(`https://servicebus2.caixa.gov.br/portaldeloterias/api/${lottery}`, 4500),
    fetchJsonWithTimeout(`https://loteriascaixa-api.herokuapp.com/api/${lottery}/latest`, 4500)
  ]);

  const candidates: NormalizedDraw[] = [];
  const p1 = normalizeDrawPayload(caixaLatestRaw, lottery);
  const p2 = normalizeDrawPayload(herokuLatestRaw, lottery);
  if (p1) candidates.push(p1);
  if (p2) candidates.push(p2);

  candidates.sort((a, b) => b.contestNumber - a.contestNumber);
  let best: NormalizedDraw | null = candidates[0] ?? null;

  // Anti-cache CDN da Caixa: verifica concursos à frente (contest + 1 .. + 5)
  const probeBase = Math.max(best?.contestNumber ?? 0, sinceContest);
  if (probeBase > 0) {
    for (let step = 1; step <= 5; step++) {
      const targetContest = probeBase + step;
      const ahead = await fetchContestDirect(lottery, targetContest);
      if (!ahead) break;
      if (!best || ahead.contestNumber > best.contestNumber) {
        best = ahead;
      }
    }
  }

  if (!best) {
    return { draw: null, missingDraws: [] };
  }

  // Busca concursos intermediários faltantes entre sinceContest e best.contestNumber (máximo 15)
  const missingDraws: NormalizedDraw[] = [];
  if (sinceContest > 0 && best.contestNumber > sinceContest + 1) {
    const startFetch = Math.max(sinceContest + 1, best.contestNumber - 15);
    const missingNumbers: number[] = [];
    for (let c = startFetch; c < best.contestNumber; c++) {
      missingNumbers.push(c);
    }
    const fetched = await Promise.all(
      missingNumbers.map(c => fetchContestDirect(lottery, c))
    );
    for (const item of fetched) {
      if (item) missingDraws.push(item);
    }
    missingDraws.sort((a, b) => b.contestNumber - a.contestNumber);
  }

  return { draw: best, missingDraws };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT || 3000);

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, timestamp: Date.now() });
  });

  app.get('/api/lottery/latest', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    const rawLottery = String(req.query.lottery || 'megasena').toLowerCase();
    const lottery: SupportedLottery =
      rawLottery === 'lotofacil' || rawLottery === 'maismilionaria' ? rawLottery : 'megasena';

    const sinceContestRaw = Number(req.query.sinceContest || 0);
    const sinceContest = Number.isInteger(sinceContestRaw) && sinceContestRaw > 0 ? sinceContestRaw : 0;

    try {
      const result = await fetchLatestWithAheadProbing(lottery, sinceContest);
      if (!result.draw) {
        res.status(502).json({
          ok: false,
          error: 'Não foi possível obter o resultado oficial da Caixa no momento.'
        });
        return;
      }
      res.json({
        ok: true,
        draw: result.draw,
        missingDraws: result.missingDraws
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erro interno ao sincronizar loteria';
      res.status(500).json({ ok: false, error: msg });
    }
  });

  const distDir = path.join(__dirname, 'dist');
  const isProd =
    process.env.NODE_ENV === 'production' ||
    (process.env.npm_lifecycle_event === 'start' && fs.existsSync(distDir));

  if (isProd) {
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('sw.js')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        }
      })
    );
    app.use((_req, res) => {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa'
    });
    app.use(vite.middlewares);

    app.use(async (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      try {
        const indexPath = path.join(__dirname, 'index.html');
        const template = fs.readFileSync(indexPath, 'utf-8');
        const html = await vite.transformIndexHtml(req.originalUrl, template);
        res.status(200).set({ 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }).end(html);
      } catch (e) {
        next(e);
      }
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Mega-Sorte server running on http://0.0.0.0:${port}`);
  });
}

startServer();
