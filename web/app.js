(function () {
  'use strict';

  const C = window.GameReviewClassifier;
  const V = window.ChessVariants;
  const ChessCtor = window.Chess;
  const BADGES = window.CHESSCOM_BADGES || {};
  const PIECE_KEYS = ['wp', 'wn', 'wb', 'wr', 'wq', 'wk', 'bp', 'bn', 'bb', 'br', 'bq', 'bk'];

  let state = {
    platform: 'lichess',
    username: '',
    depth: 14,
    lang: 'ru',
    langMode: 'auto',
    flipped: false,
    games: [],
    activeGame: null,
    variant: 'standard',
    startFen: null,
    sans: [],
    fens: [],
    ply: 0,
    review: null,
    opening: null,
    analyzing: false,
    cancelFlag: false,
    selectedSq: null,
    legalMoves: [],
    sandboxMode: false,
    isLab: false,
    sandboxSans: [],
    sandboxFens: [],
    sandboxPly: 0,
    liveEval: null,
    liveEvalJob: 0,
  };

  const STORAGE_KEY = 'chess-review-settings-v1';
  function loadSavedSettings() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); } catch { return {}; }
  }
  function saveSettings(extra = {}) {
    try {
      const saved = loadSavedSettings();
      const payload = {
        ...saved,
        platform: state.platform,
        username: state.username,
        depth: state.depth,
        lang: state.lang,
        langMode: state.langMode,
        flipped: state.flipped,
        lastGamePgn: state.activeGame?.pgn || saved.lastGamePgn || '',
        lastGameWhite: state.activeGame?.white?.name || saved.lastGameWhite || '',
        lastGameBlack: state.activeGame?.black?.name || saved.lastGameBlack || '',
        lastPly: state.ply,
        ...extra,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) { /* Storage may be unavailable or full; keep the app usable. */ }
  }
  const savedSettings = loadSavedSettings();
  if (savedSettings.platform === 'chesscom' || savedSettings.platform === 'lichess') state.platform = savedSettings.platform;
  if (typeof savedSettings.username === 'string') state.username = savedSettings.username;
  if ([10, 14, 18].includes(Number(savedSettings.depth))) state.depth = Number(savedSettings.depth);
  function detectLanguage() {
    const langs = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language || ''];

    // Prefer explicit browser language. If it is unavailable or generic,
    // use the locale region, then timezone as a privacy-friendly fallback.
    const normalized = langs.map(l => String(l || '').toLowerCase());
    if (normalized.some(l => l.startsWith('ru'))) return 'ru';

    const russianRegion = new Set(['ru', 'by', 'kz', 'kg']);
    const regions = normalized.map(l => {
      const match = l.match(/[-_]([a-z]{2})$/i);
      return match ? match[1].toLowerCase() : '';
    });
    if (regions.some(region => russianRegion.has(region))) return 'ru';

    const timezone = (() => {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; }
      catch (_) { return ''; }
    })();
    if (/^(Europe\/Moscow|Europe\/Minsk|Asia\/(Almaty|Bishkek|Qostanay|Oral|Aqtobe|Aqtau|Atyrau|Kyzylorda|Astana|Karaganda|Pavlodar|Taraz|Shymkent|Ust-Kamenogorsk|Novosibirsk|Omsk|Tomsk|Barnaul|Krasnoyarsk|Irkutsk|Yakutsk|Vladivostok|Magadan|Kamchatka))$/i.test(timezone)) {
      return 'ru';
    }
    return 'en';
  }
  if (savedSettings.langMode === 'manual' && (savedSettings.lang === 'ru' || savedSettings.lang === 'en')) {
    state.lang = savedSettings.lang;
    state.langMode = 'manual';
  } else {
    state.lang = detectLanguage();
    state.langMode = 'auto';
  }
  if (typeof savedSettings.flipped === 'boolean') state.flipped = savedSettings.flipped;

  let sfWorker = null;
  let sfReady = null;
  let sfChess960 = null;
  let pieceImagesCache = null;
  let videoRecording = false;
  let videoCancelFlag = false;

  const el = (id) => document.getElementById(id);

  function escapeHtml(s) {
    return String(s || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function ensureStockfish() {
    if (sfReady) return sfReady;
    sfReady = new Promise((resolve, reject) => {
      try {
        sfWorker = new Worker('vendor/stockfish-19-single.js');
        let uciOk = false;
        const onInit = (e) => {
          const line = String(e.data || '');
          if (line === 'uciok' && !uciOk) {
            uciOk = true;
            sfWorker.postMessage('setoption name MultiPV value 3');
            sfWorker.postMessage('setoption name Hash value 32');
            sfWorker.postMessage('isready');
          } else if (line === 'readyok') {
            sfWorker.removeEventListener('message', onInit);
            resolve(sfWorker);
          }
        };
        sfWorker.addEventListener('message', onInit);
        sfWorker.addEventListener('error', (err) => reject(err));
        sfWorker.postMessage('uci');
      } catch (err) {
        reject(err);
      }
    });
    return sfReady;
  }


  // GitHub Pages static mode: use public APIs directly from the browser.
  async function fetchWithTimeout(url, options = {}, timeoutMs = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try { return await fetch(url, { ...options, signal: controller.signal }); }
    finally { clearTimeout(timer); }
  }

  let extRequestId = 0;
  function extRequest(type, expectedType, payload, timeoutMs) {
    return new Promise((resolve) => {
      const reqId = ++extRequestId;
      const origin = window.location.origin;
      function finish(data) {
        clearTimeout(timer);
        window.removeEventListener('message', onMessage);
        resolve(data);
      }
      function onMessage(event) {
        const data = event.data;
        if (event.source === window && event.origin === origin && data?.source === 'chess-rf-extension' &&
            data.type === expectedType && data.reqId === reqId) finish(data);
      }
      const timer = setTimeout(() => finish(null), timeoutMs);
      window.addEventListener('message', onMessage);
      window.postMessage({ source: 'chess-review-page', type, reqId, ...payload }, origin);
    });
  }

  function createChessComClient() {
    const serverOrigin = document.querySelector('meta[name="chesscom-api-origin"]')?.content;
    let transport = 'direct';
    async function readArchive(url) {
      const res = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(12000) });
      if (res.status === 403 || res.status >= 500 || res.headers.get('cf-mitigated') === 'challenge') return null;
      return { status: res.status, data: res.ok ? await res.json() : null };
    }
    return async (url) => {
      if (transport === 'direct') {
        try {
          const result = await readArchive(url);
          if (result) return result;
        } catch { /* Try another transport on network or non-JSON responses. */ }
        transport = 'server';
      }
      if (transport === 'server') {
        if (serverOrigin) {
          try {
            const result = await readArchive(`${serverOrigin}${new URL(url).pathname}`);
            if (result) return result;
          } catch { /* The desktop extension may still be available. */ }
        }
        const pong = await extRequest('PING', 'PONG', {}, 1000);
        if (!pong) throw new Error('Не удалось загрузить архив Chess.com. Попробуйте позже или импортируйте PGN из завершённой партии.');
        transport = 'extension';
      }
      const result = await extRequest('CHESSCOM_FETCH', 'CHESSCOM_FETCH_RESULT', { url }, 22000);
      if (Number.isInteger(result?.status)) return result;
      if (result?.error === 'proxy-off') throw new Error('Нажмите «Включить Chess.com» в расширении и повторите поиск.');
      if (result?.error === 'challenge') throw new Error('Chess.com вернул проверку Cloudflare вместо архива. Попробуйте позже или вставьте PGN вручную.');
      throw new Error('Расширению не удалось получить архив Chess.com. Попробуйте позже или вставьте PGN вручную.');
    };
  }

  async function fetchLichessGamesStatic(username, max = 20) {
    const url = `https://lichess.org/api/games/user/${encodeURIComponent(username)}?max=${max}&pgnInJson=true&evals=1&opening=true`;
    const res = await fetchWithTimeout(url, { headers: { Accept: 'application/x-ndjson' } }, 20000);
    if (res.status === 404) throw new Error('Игрок на Lichess не найден');
    if (!res.ok) throw new Error(`Lichess API: HTTP ${res.status}`);
    const raw = await res.text();
    if (/^\s*<!doctype html|^\s*<html/i.test(raw)) throw new Error('Lichess вернул HTML вместо PGN/JSON. API недоступно или запрос блокируется.');
    const records = raw.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => { try { return JSON.parse(line); } catch { throw new Error('Некорректный ответ Lichess API'); } });
    return records
      .map(g => {
        const w = g.players?.white, b = g.players?.black;
        const variant = V.normalizeVariant(g.variant || 'standard');
        return {
          id: `lichess_${g.id}`, platform: 'lichess', url: `https://lichess.org/${g.id}`,
          variant,
          createdAt: g.createdAt || Date.now(), speed: g.speed || g.perf || 'standard',
          timeControl: g.clock ? `${Math.round(g.clock.initial / 60)}+${g.clock.increment}` : g.perf || '',
          white: { name: w?.user?.name || 'White', rating: w?.rating || null },
          black: { name: b?.user?.name || 'Black', rating: b?.rating || null },
          winner: g.winner || null, status: g.status || '', opening: g.opening?.name || '',
          pgn: g.pgn || '', moves: g.moves || '', serverAnalysis: Array.isArray(g.analysis) ? g.analysis : null,
        };
      });
  }

  async function fetchChessComGamesStatic(username, max = 20) {
    const user = username.trim().toLowerCase();
    if (!/^[a-z0-9_-]{1,50}$/.test(user)) throw new Error('Проверьте ник игрока на Chess.com.');
    const base = `https://api.chess.com/pub/player/${user}`;
    const chessComFetchJson = createChessComClient();
    const archiveRes = await chessComFetchJson(`${base}/games/archives`);
    if (archiveRes.status === 404) throw new Error('Игрок на Chess.com не найден');
    if (archiveRes.status !== 200) throw new Error(`Chess.com API: HTTP ${archiveRes.status}`);
    if (!Array.isArray(archiveRes.data?.archives)) throw new Error('Chess.com API вернул некорректный список архивов.');
    const archives = archiveRes.data.archives;
    const supportedRules = new Set(['chess', 'chess960', 'crazyhouse', 'kingofthehill', 'threecheck', 'oddschess', 'atomic']);
    const collected = [];
    for (let i = archives.length - 1; i >= 0 && collected.length < max; i--) {
      const url = archives[i];
      if (typeof url !== 'string' || !url.startsWith(`${base}/games/`) ||
          !/^\d{4}\/(?:0[1-9]|1[0-2])$/.test(url.slice(`${base}/games/`.length))) {
        throw new Error('Chess.com API вернул некорректную ссылку на архив.');
      }
      const res = await chessComFetchJson(url);
      if (res.status !== 200) throw new Error(`Не удалось загрузить архив Chess.com: HTTP ${res.status}`);
      if (!Array.isArray(res.data?.games)) throw new Error('Chess.com API вернул некорректный список партий.');
      collected.push(...res.data.games.filter(g => supportedRules.has(g.rules) && g.pgn && g.end_time > 0).reverse());
    }
    return collected.slice(0, max).map((g, idx) => {
      let winner = null;
      if (g.white?.result === 'win') winner = 'white'; else if (g.black?.result === 'win') winner = 'black';
      const rawRule = g.rules === 'oddschess' ? 'standard' : g.rules;
      const variant = rawRule === 'chess960' ? 'chess960'
        : rawRule === 'crazyhouse' ? 'crazyhouse'
        : rawRule === 'kingofthehill' ? 'kingOfTheHill'
        : rawRule === 'threecheck' ? 'threeCheck'
        : rawRule === 'atomic' ? 'atomic'
        : 'standard';
      return {
        id: `chesscom_${g.uuid || idx}_${g.end_time || 0}`, platform: 'chesscom', url: g.url || '',
        variant,
        createdAt: (g.end_time || 0) * 1000, speed: g.time_class || 'standard', timeControl: g.time_control || '',
        white: { name: g.white?.username || 'White', rating: g.white?.rating || null },
        black: { name: g.black?.username || 'Black', rating: g.black?.rating || null },
        winner, status: winner ? 'decisive' : (g.white?.result || 'draw'), opening: '',
        pgn: g.pgn || '', moves: '', serverAnalysis: null,
      };
    });
  }

  async function fetchExplorerPosition(fen, source = 'masters') {
    const endpoint = source === 'masters' ? 'https://explorer.lichess.ovh/masters' : 'https://explorer.lichess.ovh/lichess';
    const res = await fetchWithTimeout(`${endpoint}?fen=${encodeURIComponent(fen)}&moves=0&topGames=0`, {}, 1800);
    if (!res.ok) throw new Error(`Opening Explorer HTTP ${res.status}`);
    return res.json();
  }

  async function detectBookAndOpeningStatic(fens, variant = 'standard') {
    const bookFlags = new Array(fens.length).fill(false);
    if (variant !== 'standard') return { bookFlags, opening: null };
    let opening = null;
    const maxCheck = Math.min(Math.max(0, fens.length - 1), 20);
    for (let i = 1; i <= maxCheck; i++) {
      let isBookMove = false;
      try {
        const data = await fetchExplorerPosition(fens[i], 'masters');
        if (data.opening?.name) opening = { eco: data.opening.eco || '', name: data.opening.name };
        const count = (data.white || 0) + (data.draws || 0) + (data.black || 0);
        if (count >= 5) isBookMove = true;
      } catch { }
      if (!isBookMove && i <= 10) {
        try {
          const lData = await fetchExplorerPosition(fens[i], 'lichess');
          if (!opening && lData.opening?.name) opening = { eco: lData.opening.eco || '', name: lData.opening.name };
          const lCount = (lData.white || 0) + (lData.draws || 0) + (lData.black || 0);
          if (lCount >= 50) isBookMove = true;
        } catch { }
      }
      if (isBookMove) bookFlags[i] = true; else break;
    }
    if (!opening && fens.length > 1) {
      for (const idx of [Math.min(fens.length - 1, 8), Math.min(fens.length - 1, 4), 2]) {
        if (idx <= 0 || idx >= fens.length) continue;
        try {
          const data = await fetchExplorerPosition(fens[idx], 'lichess');
          if (data.opening?.name) { opening = { eco: data.opening.eco || '', name: data.opening.name }; break; }
        } catch { }
      }
    }
    return { bookFlags, opening };
  }

  function parseInfoLine(line) {
    const depthMatch = line.match(/\bdepth (\d+)/);
    const pvIdxMatch = line.match(/\bmultipv (\d+)/);
    const cpMatch = line.match(/\bscore cp (-?\d+)/);
    const mateMatch = line.match(/\bscore mate (-?\d+)/);
    const pvMatch = line.match(/\bpv ([a-h][1-8][a-h][1-8][qrbn]?(?:\s+[a-h][1-8][a-h][1-8][qrbn]?)*)/);
    if (!depthMatch || (!cpMatch && !mateMatch)) return null;
    const pvMoves = pvMatch ? pvMatch[1].trim().split(/\s+/).slice(0, 5) : [];
    return {
      depth: Number(depthMatch[1]),
      multipv: pvIdxMatch ? Number(pvIdxMatch[1]) : 1,
      cp: cpMatch ? Number(cpMatch[1]) : null,
      mate: mateMatch ? Number(mateMatch[1]) : null,
      move: pvMoves[0] || null,
      pv: pvMoves,
    };
  }

  function evaluateFen(engine, fen, depth, variant = 'standard') {
    if (variant !== 'standard' && variant !== 'chess960') {
      return Promise.resolve(V.evaluateVariant(variant, fen, depth));
    }
    return new Promise((resolve) => {
      const want960 = variant === 'chess960';
      if (sfChess960 !== want960) {
        sfChess960 = want960;
        engine.postMessage(`setoption name UCI_Chess960 value ${want960 ? 'true' : 'false'}`);
      }
      const turn = fen.split(' ')[1] || 'w';
      const sign = turn === 'w' ? 1 : -1;
      const lines = {
        1: { depth: -1, cp: 0, mate: null, move: null, pv: [] },
        2: { depth: -1, cp: undefined, mate: undefined, move: null, pv: [] },
        3: { depth: -1, cp: undefined, mate: undefined, move: null, pv: [] },
      };
      let settled = false;

      const finish = (bestFromLine) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        engine.removeEventListener('message', onMsg);
        const pv1 = lines[1];
        const pv2 = lines[2];
        const pv3 = lines[3];
        const bestMove = bestFromLine && bestFromLine !== '(none)' ? bestFromLine : pv1.move;
        resolve({
          cp: pv1.cp,
          mate: pv1.mate,
          bestMove,
          pv: pv1.pv,
          secondMove: pv2.move,
          secondCp: pv2.cp,
          secondMate: pv2.mate,
          thirdMove: pv3.move,
          thirdCp: pv3.cp,
          thirdMate: pv3.mate,
        });
      };

      const onMsg = (e) => {
        const line = String(e.data || '');
        if (line.startsWith('info ') && !line.includes('lowerbound') && !line.includes('upperbound')) {
          const parsed = parseInfoLine(line);
          if (!parsed || !lines[parsed.multipv]) return;
          const target = lines[parsed.multipv];
          if (parsed.depth >= target.depth) {
            target.depth = parsed.depth;
            target.cp = parsed.cp !== null ? parsed.cp * sign : null;
            target.mate = parsed.mate !== null ? parsed.mate * sign : null;
            target.move = parsed.move;
            target.pv = parsed.pv;
          }
        } else if (line.startsWith('bestmove ')) {
          finish(line.split(/\s+/)[1]);
        }
      };

      const timer = setTimeout(() => {
        try { engine.postMessage('stop'); } catch {}
        setTimeout(() => finish(lines[1].move), 250);
      }, 15000);

      engine.addEventListener('message', onMsg);
      engine.postMessage(`position fen ${fen}`);
      engine.postMessage(`go depth ${depth}`);
    });
  }

  function parseGameMoves(game) {
    return V.parseGameMoves(game);
  }

  function squareToCoords(sq, flipped) {
    const file = sq.charCodeAt(0) - 97;
    const rank = Number(sq[1]) - 1;
    return {
      col: flipped ? 7 - file : file,
      row: flipped ? rank : 7 - rank,
    };
  }

  function renderPlayers() {
    const g = state.activeGame;
    const wName = g?.white?.name || (state.lang === 'ru' ? 'Белые' : 'White');
    const bName = g?.black?.name || (state.lang === 'ru' ? 'Чёрные' : 'Black');
    const wRat = g?.white?.rating ? `(${g.white.rating})` : '';
    const bRat = g?.black?.rating ? `(${g.black.rating})` : '';

    if (state.flipped) {
      el('topSwatch').className = 'swatch swatch-w';
      el('topName').textContent = wName;
      el('topRating').textContent = wRat;
      el('bottomSwatch').className = 'swatch swatch-b';
      el('bottomName').textContent = bName;
      el('bottomRating').textContent = bRat;
    } else {
      el('topSwatch').className = 'swatch swatch-b';
      el('topName').textContent = bName;
      el('topRating').textContent = bRat;
      el('bottomSwatch').className = 'swatch swatch-w';
      el('bottomName').textContent = wName;
      el('bottomRating').textContent = wRat;
    }

    const variantLabel = state.variant !== 'standard' ? V.getVariantLabel(state.variant, state.lang) : '';
    el('gameMetaTop').textContent = g ? [variantLabel, g.speed, g.timeControl].filter(Boolean).join(' · ') : '';
    renderOpeningBanner();
  }

  function parseOpeningFromPgn(pgn) {
    if (!pgn) return null;
    const eco = pgn.match(/\[ECO\s+"([^"]+)"\]/)?.[1] || '';
    const openingName = pgn.match(/\[Opening\s+"([^"]+)"\]/)?.[1] || '';
    if (openingName) return { eco, name: openingName };
    const ecoUrl = pgn.match(/\[ECOUrl\s+"https?:\/\/[^"]*\/openings\/([^"?#]+)"\]/)?.[1];
    if (ecoUrl) {
      const cleaned = decodeURIComponent(ecoUrl).replace(/\.\.\..*$/, '').replace(/-/g, ' ').trim();
      return { eco, name: cleaned };
    }
    return null;
  }

  function renderOpeningBanner() {
    const banner = el('openingBanner');
    if (!banner) return;
    if (!state.opening?.name) {
      banner.classList.add('hidden');
      banner.innerHTML = '';
      return;
    }
    banner.classList.remove('hidden');
    const ecoHtml = state.opening.eco ? `<span class="opening-eco">${escapeHtml(state.opening.eco)}</span>` : '';
    banner.innerHTML = `${ecoHtml}<span>${escapeHtml(state.opening.name)}</span>`;
  }

  function getActiveFens() {
    return state.sandboxMode ? state.sandboxFens : state.fens;
  }

  function getActivePly() {
    return state.sandboxMode ? state.sandboxPly : state.ply;
  }

  function getCurrentFen() {
    const fens = getActiveFens();
    const ply = getActivePly();
    return fens[ply] || V.START_FEN;
  }

  function formatPvSan(fen, pvUcis, variant = state.variant) {
    if (!Array.isArray(pvUcis) || !pvUcis.length) return '';
    try {
      const c = V.createChess(variant, fen);
      const out = [];
      for (let i = 0; i < Math.min(pvUcis.length, 5); i++) {
        const u = pvUcis[i];
        const moveNo = c.moveNumber();
        const turn = c.turn();
        const m = u.includes('@')
          ? c.move(u)
          : c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] || undefined });
        if (!m) break;
        out.push(turn === 'w' ? `${moveNo}. ${m.san}` : (i === 0 ? `${moveNo}... ${m.san}` : m.san));
      }
      return out.join(' ');
    } catch {
      return '';
    }
  }

  async function runLiveEval() {
    if (!state.sandboxMode) return;
    const job = ++state.liveEvalJob;
    const fen = getCurrentFen();
    const variant = state.variant;
    state.liveEval = null;
    renderSandboxBar();
    renderEvalBar();

    try {
      const engine = (variant === 'standard' || variant === 'chess960') ? await ensureStockfish() : null;
      if (job !== state.liveEvalJob || !state.sandboxMode) return;
      const ev = await evaluateFen(engine, fen, Math.min(state.depth, 14), variant);
      if (job !== state.liveEvalJob || !state.sandboxMode) return;
      state.liveEval = {
        ...ev,
        pvSan: formatPvSan(fen, ev.pv, variant),
      };
      renderBoard();
      renderSandboxBar();
    } catch {
      // Ignore cancelled live eval
    }
  }

  function renderSandboxBar() {
    const bar = el('sandboxBar');
    if (!bar) return;
    if (!state.sandboxMode) {
      bar.classList.add('hidden');
      bar.innerHTML = '';
      return;
    }
    bar.classList.remove('hidden');
    const isRu = state.lang === 'ru';
    const title = state.isLab
      ? (isRu ? 'Лаборатория (создание партии)' : 'Lab (Board Editor)')
      : (isRu ? 'Проба варианта' : 'Analysis Variation');
    const evalLabel = (state.variant === 'standard' || state.variant === 'chess960')
      ? (isRu ? 'Расчёт Stockfish 19...' : 'Calculating Stockfish 19...')
      : (isRu ? `Расчёт ${V.getVariantLabel(state.variant, 'ru')}...` : `Calculating ${V.getVariantLabel(state.variant, 'en')}...`);
    const evalText = state.liveEval
      ? `${C.formatEvalText(state.liveEval)}${state.liveEval.pvSan ? ` · ${state.liveEval.pvSan}` : ''}`
      : evalLabel;

    const backBtn = !state.isLab && state.fens.length > 0
      ? `<button type="button" class="btn btn-sm" id="sbBackBtn">${isRu ? 'Вернуться к партии' : 'Back to game'}</button>`
      : '';
    const analyzeLabBtn = state.isLab && state.sandboxSans.length > 0
      ? `<button type="button" class="btn btn-sm btn-primary" id="sbAnalyzeBtn">${isRu ? 'Обзор партии' : 'Full Review'}</button>`
      : '';
    const variantSelect = state.isLab
      ? `<select class="select mono" id="sbVariantSelect" aria-label="${isRu ? 'Вариант' : 'Variant'}" style="height:28px;font-size:12px;">
          ${Object.values(V.VARIANT_META).map((m) => `<option value="${m.id}"${state.variant === m.id ? ' selected' : ''}>${isRu ? m.labelRu : m.labelEn}</option>`).join('')}
        </select>`
      : '';
    const rnd960Btn = state.isLab && state.variant === 'chess960'
      ? `<button type="button" class="btn btn-sm mono" id="sb960Btn" title="${isRu ? 'Случайная позиция Chess960' : 'Random Chess960 position'}">960</button>`
      : '';

    bar.innerHTML = `
      <div class="sandbox-head">
        <strong>${title}</strong>
        <span class="mono" style="color:var(--accent);">${escapeHtml(evalText)}</span>
      </div>
      <div class="sandbox-actions">
        ${variantSelect}
        ${rnd960Btn}
        ${analyzeLabBtn}
        ${backBtn}
        <button type="button" class="btn btn-sm" id="sbFenBtn">FEN</button>
        <button type="button" class="btn btn-sm" id="sbResetBtn">${isRu ? 'Сброс' : 'Reset'}</button>
      </div>
    `;

    el('sbVariantSelect')?.addEventListener('change', (e) => {
      enterLab(e.target.value);
    });

    el('sb960Btn')?.addEventListener('click', () => {
      enterLab('chess960');
    });

    el('sbBackBtn')?.addEventListener('click', () => {
      state.sandboxMode = false;
      state.selectedSq = null;
      state.legalMoves = [];
      state.liveEval = null;
      renderBoard();
      renderReview();
      renderSandboxBar();
    });

    el('sbAnalyzeBtn')?.addEventListener('click', () => {
      state.isLab = false;
      state.sandboxMode = false;
      state.sans = [...state.sandboxSans];
      state.fens = [...state.sandboxFens];
      state.startFen = state.fens[0] || V.START_FEN;
      state.ply = 0;
      state.selectedSq = null;
      state.legalMoves = [];
      state.liveEval = null;
      state.activeGame = {
        id: `lab_${Date.now()}`,
        platform: 'lab',
        variant: state.variant,
        speed: 'Lab',
        timeControl: '',
        white: { name: 'Белые', rating: null },
        black: { name: 'Чёрные', rating: null },
      };
      renderPlayers();
      renderBoard();
      renderSandboxBar();
      startAnalysis();
    });

    el('sbFenBtn')?.addEventListener('click', () => {
      const cur = getCurrentFen();
      const nextFen = window.prompt(isRu ? 'Текущий FEN (вставьте новый, чтобы загрузить):' : 'Current FEN (paste new to load):', cur);
      if (!nextFen || nextFen.trim() === cur) return;
      try {
        const test = V.createChess(state.variant, nextFen.trim());
        state.isLab = true;
        state.sandboxMode = true;
        state.sandboxSans = [];
        state.sandboxFens = [test.fen()];
        state.startFen = test.fen();
        state.sandboxPly = 0;
        state.selectedSq = null;
        state.legalMoves = [];
        renderBoard();
        renderSandboxBar();
        runLiveEval();
      } catch {
        window.alert(isRu ? 'Некорректный FEN' : 'Invalid FEN');
      }
    });

    el('sbResetBtn')?.addEventListener('click', () => {
      enterLab(state.variant);
    });
  }

  function enterLab(variant = 'standard') {
    const v = V.normalizeVariant(variant);
    state.cancelFlag = true;
    state.analyzing = false;
    state.isLab = true;
    state.sandboxMode = true;
    state.variant = v;
    const initFen = v === 'chess960' ? V.generateChess960Fen() : V.defaultFenForVariant(v);
    state.startFen = initFen;
    state.activeGame = {
      id: `lab_${Date.now()}`,
      platform: 'lab',
      variant: v,
      speed: 'Lab',
      timeControl: '',
      white: { name: 'Белые', rating: null },
      black: { name: 'Чёрные', rating: null },
    };
    state.sans = [];
    state.fens = [];
    state.review = null;
    state.opening = null;
    state.sandboxSans = [];
    state.sandboxFens = [initFen];
    state.sandboxPly = 0;
    state.selectedSq = null;
    state.legalMoves = [];
    state.liveEval = null;

    renderGamesList();
    renderPlayers();
    renderBoard();
    renderReview();
    renderSandboxBar();
    runLiveEval();
  }

  function onSquareClick(sqName) {
    if (state.analyzing || videoRecording) return;
    const fen = getCurrentFen();
    const chess = V.createChess(state.variant, fen);

    if (state.selectedSq) {
      const targetMove = state.legalMoves.find((m) => m.rookSq === sqName || (m.to === sqName && (!m.isCastle960 || Math.abs(m.to.charCodeAt(0) - m.from.charCodeAt(0)) > 1)));
      if (targetMove) {
        const played = chess.move({ from: targetMove.from, to: targetMove.rookSq || targetMove.to, promotion: 'q' });
        if (played) {
          state.selectedSq = null;
          state.legalMoves = [];

          // If in main game and move matches the next game move, just step forward
          if (!state.sandboxMode && state.sans[state.ply] === played.san) {
            goToPly(state.ply + 1);
            return;
          }

          if (!state.sandboxMode) {
            state.sandboxMode = true;
            state.isLab = false;
            state.sandboxSans = state.sans.slice(0, state.ply);
            state.sandboxFens = state.fens.length ? state.fens.slice(0, state.ply + 1) : [state.startFen || V.START_FEN];
            state.sandboxPly = state.ply;
          } else {
            state.sandboxSans = state.sandboxSans.slice(0, state.sandboxPly);
            state.sandboxFens = state.sandboxFens.slice(0, state.sandboxPly + 1);
          }

          state.sandboxSans.push(played.san);
          state.sandboxFens.push(chess.fen());
          state.sandboxPly = state.sandboxFens.length - 1;

          renderBoard();
          renderSandboxBar();
          runLiveEval();
          return;
        }
      }
    }

    const piece = chess.get(sqName);
    if (piece && piece.color === chess.turn()) {
      if (state.selectedSq === sqName) {
        state.selectedSq = null;
        state.legalMoves = [];
      } else {
        state.selectedSq = sqName;
        state.legalMoves = chess.moves({ square: sqName, verbose: true });
      }
    } else {
      state.selectedSq = null;
      state.legalMoves = [];
    }
    renderBoard();
  }

  function renderBoard() {
    const grid = el('boardGrid');
    const overlay = el('boardOverlay');
    const activeFens = getActiveFens();
    const activePly = getActivePly();
    const fen = activeFens[activePly] || state.startFen || V.START_FEN;
    const chess = V.createChess(state.variant, fen);
    const board = chess.board();
    const curMove = !state.sandboxMode && activePly > 0 && state.review ? state.review.moves[activePly - 1] : null;
    const lastSquares = new Set();
    if (curMove) {
      lastSquares.add(curMove.from);
      lastSquares.add(curMove.to);
    } else if (activePly > 0) {
      const san = state.sandboxMode ? state.sandboxSans[activePly - 1] : state.sans[activePly - 1];
      if (san && activeFens[activePly - 1]) {
        const prev = V.createChess(state.variant, activeFens[activePly - 1]);
        const m = prev.move(san);
        if (m) {
          lastSquares.add(m.from);
          lastSquares.add(m.to);
        }
      }
    }

    const legalTargets = new Set();
    for (const m of state.legalMoves) {
      if (m.rookSq) legalTargets.add(m.rookSq);
      if (!m.isCastle960 || Math.abs(m.to.charCodeAt(0) - m.from.charCodeAt(0)) > 1) {
        legalTargets.add(m.to);
      }
    }

    // Keep square and piece DOM nodes stable between renders to avoid board flicker.
    if (grid.children.length !== 64) {
      grid.innerHTML = '';
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const sq = document.createElement('div');
          sq.className = 'sq';
          sq.dataset.sq = '';
          grid.appendChild(sq);
        }
      }
    }

    let index = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const boardRow = state.flipped ? 7 - r : r;
        const boardCol = state.flipped ? 7 - c : c;
        const sqName = String.fromCharCode(97 + boardCol) + String(8 - boardRow);
        const isLight = (boardRow + boardCol) % 2 === 0;
        const isLast = lastSquares.has(sqName);
        const isSel = state.selectedSq === sqName;
        const piece = board[boardRow][boardCol];
        const pieceKey = piece ? `${piece.color}${piece.type}` : '';
        const sqEl = grid.children[index++];
        sqEl.className = `sq ${isLight ? 'light' : 'dark'}${isLast ? ' last' : ''}${isSel ? ' selected' : ''}`;
        sqEl.dataset.sq = sqName;
        sqEl.onclick = () => onSquareClick(sqName);

        // Coordinates are static for the square; only rebuild when needed.
        const coordRank = c === 0 ? `<span class="coord-rank">${8 - boardRow}</span>` : '';
        const coordFile = r === 7 ? `<span class="coord-file">${String.fromCharCode(97 + boardCol)}</span>` : '';
        const legalHtml = legalTargets.has(sqName)
          ? (piece ? '<span class="legal-capture"></span>' : '<span class="legal-dot"></span>')
          : '';
        const previousPiece = sqEl.dataset.piece || '';
        const previousLegal = sqEl.dataset.legal || '';
        const previousCoords = sqEl.dataset.coords || '';
        const coordsKey = `${coordRank}${coordFile}`;
        if (previousPiece !== pieceKey || previousLegal !== legalHtml || previousCoords !== coordsKey) {
          sqEl.innerHTML = `${coordRank}${coordFile}${pieceKey ? `<div class="sq-piece"><img src="assets/pieces/${pieceKey}.png" alt="${pieceKey}" draggable="false" /></div>` : ''}${legalHtml}`;
          sqEl.dataset.piece = pieceKey;
          sqEl.dataset.legal = legalHtml;
          sqEl.dataset.coords = coordsKey;
        }
      }
    }

    // Overlay: badge + best move arrow
    overlay.innerHTML = '';
    const arrowUci = state.sandboxMode
      ? state.liveEval?.bestMove
      : (curMove && curMove.bestUci && curMove.bestUci !== curMove.uci && ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(curMove.category) ? curMove.bestUci : null);

    if (arrowUci && !arrowUci.includes('@')) {
      const p1 = squareToCoords(arrowUci.slice(0, 2), state.flipped);
      const p2 = squareToCoords(arrowUci.slice(2, 4), state.flipped);
      const x1 = (p1.col + 0.5) * 12.5;
      const y1 = (p1.row + 0.5) * 12.5;
      const x2 = (p2.col + 0.5) * 12.5;
      const y2 = (p2.row + 0.5) * 12.5;
      overlay.innerHTML += `
        <svg class="board-arrows" viewBox="0 0 100 100">
          <defs>
            <marker id="web-arrow" markerWidth="4" markerHeight="4" refX="2.5" refY="2" orient="auto">
              <polygon points="0 0, 4 2, 0 4" fill="rgba(164, 244, 116, 0.92)" />
            </marker>
          </defs>
          <line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="rgba(164, 244, 116, 0.88)" stroke-width="1.9" stroke-linecap="round" marker-end="url(#web-arrow)" />
        </svg>
      `;
    }

    if (curMove) {
      const cat = C.CATEGORIES[curMove.category];
      if (cat) {
        const { col, row } = squareToCoords(curMove.to, state.flipped);
        const badge = document.createElement('div');
        badge.className = 'board-badge';
        badge.style.left = `${(col + 1) * 12.5}%`;
        badge.style.top = `${row * 12.5}%`;
        badge.dataset.symbol = cat.symbol;
        badge.innerHTML = BADGES[curMove.category] || cat.symbol;
        overlay.appendChild(badge);
      }
    }

    renderEvalBar();
  }

  function renderEvalBar() {
    const fill = el('evalBarFill');
    const topLbl = el('evalTop');
    const botLbl = el('evalBottom');

    let ev = { cp: 0, mate: null };
    if (state.sandboxMode && state.liveEval) {
      ev = state.liveEval;
    } else if (!state.sandboxMode && state.review) {
      if (state.ply === 0 && state.review.moves[0]) ev = state.review.moves[0].evalBefore;
      else if (state.ply > 0 && state.review.moves[state.ply - 1]) ev = state.review.moves[state.ply - 1].evalAfter;
    }

    const winW = C.evalToWinPercent(ev, 'w');
    const txt = C.formatEvalText(ev);
    fill.style.height = `${winW}%`;
    if (winW >= 50) {
      topLbl.textContent = '';
      botLbl.textContent = txt;
    } else {
      botLbl.textContent = '';
      topLbl.textContent = txt;
    }
  }

  function renderReview() {
    const isRu = state.lang === 'ru';
    el('lblWhite').textContent = isRu ? 'Белые' : 'White';
    el('lblBlack').textContent = isRu ? 'Чёрные' : 'Black';

    if (state.analyzing) {
      el('reviewEmpty').classList.add('hidden');
      el('reviewProgress').classList.remove('hidden');
      el('reviewBody').classList.add('hidden');
      el('analyzeBtn').classList.add('hidden');
      el('cancelBtn').classList.remove('hidden');
      return;
    }

    el('cancelBtn').classList.add('hidden');
    el('analyzeBtn').classList.remove('hidden');
    el('analyzeBtn').disabled = state.sans.length === 0;
    el('reviewProgress').classList.add('hidden');

    if (!state.review) {
      el('reviewEmpty').classList.remove('hidden');
      el('reviewBody').classList.add('hidden');
      return;
    }

    el('reviewEmpty').classList.add('hidden');
    el('reviewBody').classList.remove('hidden');

    const r = state.review;
    el('accWhite').textContent = `${r.accuracy.w.toFixed(1)}%`;
    el('accBlack').textContent = `${r.accuracy.b.toFixed(1)}%`;
    if (el('ratingWhite')) {
      el('ratingWhite').textContent = r.gameRating ? `${isRu ? 'Рейтинг' : 'Rating'} ${r.gameRating.w}` : '';
    }
    if (el('ratingBlack')) {
      el('ratingBlack').textContent = r.gameRating ? `${isRu ? 'Рейтинг' : 'Rating'} ${r.gameRating.b}` : '';
    }

    // Graph
    const w = 360;
    const h = 76;
    const pts = [{ x: 0, y: h * (1 - C.evalToWinPercent(r.moves[0]?.evalBefore, 'w') / 100) }];
    r.moves.forEach((m, i) => {
      pts.push({
        x: ((i + 1) / r.moves.length) * w,
        y: h * (1 - C.evalToWinPercent(m.evalAfter, 'w') / 100),
        cat: m.category,
      });
    });
    const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const areaPath = `${linePath} L${w},${h} L0,${h} Z`;
    const curX = r.moves.length ? (state.ply / r.moves.length) * w : 0;
    const dots = pts
      .filter((p) => ['brilliant', 'great', 'mistake', 'miss', 'blunder'].includes(p.cat))
      .map((p) => `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="2.7" fill="${C.CATEGORIES[p.cat].color}" />`)
      .join('');

    el('graphBox').innerHTML = `
      <svg class="graph-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">
        <rect width="${w}" height="${h}" fill="#101211" />
        <path d="${areaPath}" fill="rgba(242,245,240,0.82)" />
        <line x1="0" y1="${h / 2}" x2="${w}" y2="${h / 2}" stroke="rgba(147,156,148,0.45)" stroke-width="0.8" stroke-dasharray="2,2" />
        <path d="${linePath}" fill="none" stroke="#a4f474" stroke-width="1.4" />
        ${dots}
        <line x1="${curX.toFixed(1)}" y1="0" x2="${curX.toFixed(1)}" y2="${h}" stroke="#f7c631" stroke-width="1.5" />
      </svg>
    `;

    // Move explanation card
    const curMove = state.ply > 0 ? r.moves[state.ply - 1] : null;
    if (!curMove) {
      el('moveExplain').innerHTML = `<div class="muted">${isRu ? 'Начальная позиция. Выберите ход в списке или на графике.' : 'Starting position. Select a move below.'}</div>`;
    } else {
      const cat = C.CATEGORIES[curMove.category];
      const prefix = curMove.color === 'w' ? `${curMove.moveNumber}.` : `${curMove.moveNumber}...`;
      const pvHtml = curMove.bestLineSan && ['inaccuracy', 'mistake', 'miss', 'blunder', 'brilliant', 'great'].includes(curMove.category)
        ? `<div class="move-pv mono">${isRu ? 'Лучшая линия:' : 'Best line:'} ${escapeHtml(curMove.bestLineSan)}</div>`
        : '';
      el('moveExplain').innerHTML = `
        <span class="badge-pill" data-symbol="${cat.symbol}">${BADGES[curMove.category] || cat.symbol}</span>
        <div style="flex:1;min-width:0;">
          <div class="move-explain-head">
            <span>${prefix} ${escapeHtml(curMove.san)} — ${isRu ? cat.labelRu : cat.labelEn}</span>
            <span class="muted mono">${C.formatEvalText(curMove.evalAfter)}</span>
          </div>
          <div class="move-explain-text">${escapeHtml(curMove.comment)}</div>
          ${pvHtml}
        </div>
      `;
    }

    // Moves table
    let tableHtml = '';
    for (let i = 0; i < r.moves.length; i += 2) {
      const wm = r.moves[i];
      const bm = r.moves[i + 1];
      const renderCell = (m) => {
        if (!m) return '<div></div>';
        const notable = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'].includes(m.category);
        const badge = notable
          ? `<span class="inline-badge">${BADGES[m.category] || C.CATEGORIES[m.category].symbol}</span>`
          : '';
        return `<div class="move-cell${state.ply === m.ply ? ' active' : ''}" data-ply="${m.ply}"><span>${escapeHtml(m.san)}</span>${badge}</div>`;
      };
      tableHtml += `<div class="move-num">${wm.moveNumber}.</div>${renderCell(wm)}${renderCell(bm)}`;
    }
    const movesTable = el('movesTable');
    movesTable.innerHTML = tableHtml;
    movesTable.querySelectorAll('.move-cell').forEach((cell) => {
      cell.addEventListener('click', () => goToPly(Number(cell.getAttribute('data-ply'))));
    });
    const activeCell = movesTable.querySelector('.move-cell.active');
    if (activeCell) {
      const top = activeCell.offsetTop - movesTable.offsetTop;
      const bottom = top + activeCell.offsetHeight;
      if (top < movesTable.scrollTop) movesTable.scrollTop = top;
      else if (bottom > movesTable.scrollTop + movesTable.clientHeight) {
        movesTable.scrollTop = bottom - movesTable.clientHeight;
      }
    }

    // Stats grid
    el('statsGrid').innerHTML = C.CATEGORY_ORDER
      .filter((id) => r.counts.w[id] > 0 || r.counts.b[id] > 0)
      .map((id) => {
        const cat = C.CATEGORIES[id];
        return `
          <div class="stat-row" data-cat="${id}">
            <span class="stat-dot">${BADGES[id] || cat.symbol}</span>
            <span>${isRu ? cat.labelRu : cat.labelEn}</span>
            <span class="stat-num mono">${r.counts.w[id]}</span>
            <span class="stat-num mono">${r.counts.b[id]}</span>
          </div>
        `;
      })
      .join('');

    el('statsGrid').querySelectorAll('.stat-row').forEach((row) => {
      row.addEventListener('click', () => jumpToCategory(row.getAttribute('data-cat')));
    });
    if (el('phaseGrid')) {
      if (r.phases) {
        const phaseRows = [
          { key: 'opening', label: isRu ? 'Дебют' : 'Opening' },
          { key: 'middlegame', label: isRu ? 'Миттельшпиль' : 'Middlegame' },
          { key: 'endgame', label: isRu ? 'Эндшпиль' : 'Endgame' },
          { key: 'tactics', label: isRu ? 'Комбинации' : 'Tactics' },
          { key: 'strategy', label: isRu ? 'Стратегия' : 'Strategy' },
        ];
        const fmt = (v) => (v === null || v === undefined ? '—' : `${v.toFixed(1)}%`);
        el('phaseGrid').innerHTML = `
          <div class="phase-head mono">${isRu ? 'Точность по фазам игры' : 'Accuracy by phase'}</div>
          ${phaseRows.map((p) => {
            const pw = r.phases[p.key]?.w;
            const pb = r.phases[p.key]?.b;
            return `
              <div class="phase-row">
                <span>${p.label}</span>
                <span class="phase-num mono${pw == null ? ' is-empty' : ''}">${fmt(pw)}</span>
                <span class="phase-num mono${pb == null ? ' is-empty' : ''}">${fmt(pb)}</span>
              </div>
            `;
          }).join('')}
        `;
      } else {
        el('phaseGrid').innerHTML = '';
      }
    }
    window.__chessReviewTranslate?.(state.lang);
  }

  function jumpToCategory(catId) {
    if (!state.review) return;
    const moves = state.review.moves;
    for (let off = 1; off <= moves.length; off++) {
      const idx = (state.ply - 1 + off + moves.length) % moves.length;
      if (moves[idx].category === catId) {
        goToPly(idx + 1);
        return;
      }
    }
  }

  function goToPly(nextPly) {
    state.selectedSq = null;
    state.legalMoves = [];
    if (state.sandboxMode) {
      state.sandboxPly = Math.max(0, Math.min(state.sandboxFens.length - 1, nextPly));
      renderBoard();
      renderSandboxBar();
      runLiveEval();
      return;
    }
    state.ply = Math.max(0, Math.min(state.fens.length - 1, nextPly));
    saveSettings();
    renderBoard();
    renderReview();
  }

  function getGameAnalysisMeta() {
    const g = state.activeGame;
    const pgn = g?.pgn || '';
    const wMatch = pgn.match(/\[WhiteElo\s+"(\d+)"\]/);
    const bMatch = pgn.match(/\[BlackElo\s+"(\d+)"\]/);
    const rMatch = pgn.match(/\[Result\s+"([^"]+)"\]/);
    const whiteElo = g?.white?.rating || (wMatch ? Number(wMatch[1]) : null);
    const blackElo = g?.black?.rating || (bMatch ? Number(bMatch[1]) : null);
    let result = rMatch ? rMatch[1] : null;
    if (!result && g?.winner) {
      result = g.winner === 'white' ? '1-0' : g.winner === 'black' ? '0-1' : null;
    }
    return { whiteElo, blackElo, result };
  }

  function selectGame(game, autoRun = true) {
    state.cancelFlag = true;
    state.analyzing = false;
    state.sandboxMode = false;
    state.isLab = false;
    state.selectedSq = null;
    state.legalMoves = [];
    state.liveEval = null;
    state.activeGame = game;
    saveSettings();
    const { variant, startFen, sans, fens } = parseGameMoves(game);
    state.variant = variant || 'standard';
    state.startFen = startFen || V.START_FEN;
    state.sans = sans;
    state.fens = fens;
    state.ply = 0;
    state.review = null;
    state.opening = game.opening
      ? { eco: parseOpeningFromPgn(game.pgn)?.eco || '', name: game.opening }
      : (state.variant === 'standard' ? parseOpeningFromPgn(game.pgn) : null);

    // Auto-orient board to searched player if playing black
    if (state.username && game.black?.name?.toLowerCase() === state.username.toLowerCase()) {
      state.flipped = true;
    } else {
      state.flipped = false;
    }

    renderGamesList();
    renderPlayers();
    renderBoard();
    renderReview();
    renderSandboxBar();

    if (state.variant === 'standard' && !state.opening && fens.length > 1) {
      detectBookAndOpeningStatic(fens.slice(0, 16), state.variant)
        .then((d) => {
          if (state.activeGame?.id === game.id && d.opening?.name) {
            state.opening = d.opening;
            renderOpeningBanner();
          }
        })
        .catch(() => {});
    }

    if (autoRun && sans.length > 0) {
      startAnalysis();
    }
  }

  async function startAnalysis() {
    if (state.analyzing || !state.sans.length) return;
    state.analyzing = true;
    state.cancelFlag = false;
    renderReview();

    try {
      const variant = state.variant || 'standard';
      const useSf = variant === 'standard' || variant === 'chess960';
      const serverAn = !useSf && Array.isArray(state.activeGame?.serverAnalysis)
        ? state.activeGame.serverAnalysis
        : null;
      const engine = useSf ? await ensureStockfish() : null;
      if (engine) engine.postMessage('ucinewgame');
      const evals = new Array(state.fens.length);

      for (let i = 0; i < state.fens.length; i++) {
        if (state.cancelFlag) return;
        if (serverAn && i > 0 && serverAn[i - 1]) {
          const sa = serverAn[i - 1];
          evals[i] = {
            cp: sa.mate !== undefined ? null : (sa.eval ?? 0),
            mate: sa.mate ?? null,
            bestMove: sa.best || null,
            pv: sa.variation ? sa.variation.trim().split(/\s+/).slice(0, 5) : [],
          };
        } else {
          evals[i] = await evaluateFen(engine, state.fens[i], state.depth, variant);
        }
        el('progressNums').textContent = `${i + 1} / ${state.fens.length}`;
        el('progressFill').style.width = `${Math.round(((i + 1) / state.fens.length) * 100)}%`;
      }

      if (state.cancelFlag) return;
      state.analyzing = false;
      state.review = C.analyzeGame({
        Chess: ChessCtor,
        variant,
        startFen: state.startFen,
        sans: state.sans,
        evals,
        lang: state.lang,
        ...getGameAnalysisMeta(),
      });
      renderBoard();
      renderReview();

      // Background book detection (standard chess only)
      if (variant === 'standard') {
        detectBookAndOpeningStatic(state.fens, variant)
          .then((d) => {
            if (state.cancelFlag) return;
            if (d.opening?.name && !state.opening?.name) {
              state.opening = d.opening;
              renderOpeningBanner();
            }
            if (!Array.isArray(d.bookFlags)) return;
            let changed = false;
            d.bookFlags.forEach((b, idx) => {
              if (b && evals[idx]) { evals[idx].isBook = true; changed = true; }
            });
            if (changed) {
              state.review = C.analyzeGame({
                Chess: ChessCtor,
                variant,
                startFen: state.startFen,
                sans: state.sans,
                evals,
                lang: state.lang,
                ...getGameAnalysisMeta(),
              });
              renderBoard();
              renderReview();
            }
          })
          .catch(() => {});
      }
    } catch (err) {
      state.analyzing = false;
      const errTarget = el('reviewEmptyText') || el('reviewEmpty');
      errTarget.textContent = `Ошибка анализа: ${err.message || err}`;
      el('reviewEmpty').classList.remove('hidden');
      renderReview();
    }
  }

  function renderGamesList() {
    const list = el('gamesList');
    if (!state.games.length) {
      list.innerHTML = '';
      return;
    }
    const uLower = state.username.toLowerCase();
    list.innerHTML = state.games.map((g, idx) => {
      const isActive = state.activeGame?.id === g.id;
      const wName = g.white?.name || 'White';
      const bName = g.black?.name || 'Black';
      const wRat = g.white?.rating ? ` (${g.white.rating})` : '';
      const bRat = g.black?.rating ? ` (${g.black.rating})` : '';

      let resText = '½–½';
      let resCls = 'draw';
      if (g.winner === 'white') {
        resText = '1–0';
        resCls = uLower && wName.toLowerCase() === uLower ? 'win' : (uLower && bName.toLowerCase() === uLower ? 'loss' : 'win');
      } else if (g.winner === 'black') {
        resText = '0–1';
        resCls = uLower && bName.toLowerCase() === uLower ? 'win' : (uLower && wName.toLowerCase() === uLower ? 'loss' : 'win');
      }

      const dateStr = g.createdAt ? new Date(g.createdAt).toLocaleDateString('ru-RU') : '';
      const vTag = g.variant && g.variant !== 'standard' ? `${V.getVariantLabel(g.variant, state.lang)} · ` : '';
      return `
        <button type="button" class="game-item${isActive ? ' active' : ''}" data-idx="${idx}">
          <div>
            <div class="game-players">${escapeHtml(wName)}${wRat} vs ${escapeHtml(bName)}${bRat}</div>
            <div class="game-meta mono">${vTag}${escapeHtml(g.speed)} · ${escapeHtml(g.timeControl)} · ${dateStr}</div>
          </div>
          <span class="game-result mono ${resCls}">${resText}</span>
        </button>
      `;
    }).join('');

    list.querySelectorAll('.game-item').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.getAttribute('data-idx'));
        if (state.games[idx]) selectGame(state.games[idx], true);
      });
    });
  }

  async function searchPlayerGames(e) {
    e.preventDefault();
    const username = el('usernameInput').value.trim();
    if (!username) return;
    state.username = username;
    saveSettings();
    el('gamesStatus').textContent = 'Загрузка...';
    el('searchBtn').disabled = true;

    try {
      state.games = state.platform === 'lichess'
        ? await fetchLichessGamesStatic(username, 20)
        : await fetchChessComGamesStatic(username, 20);
      el('gamesStatus').textContent = state.games.length
        ? `Найдено: ${state.games.length}`
        : 'Партии не найдены';
      renderGamesList();
      if (state.games.length > 0) {
        selectGame(state.games[0], false);
      }
    } catch (err) {
      const msg = err.name === 'AbortError' ? 'Запрос к API истёк по времени' : (err.message || 'Ошибка загрузки');
      el('gamesStatus').textContent = msg.includes('Failed to fetch')
        ? 'API недоступно из браузера. Попробуйте позже или вставьте PGN вручную.'
        : msg;
    } finally {
      el('searchBtn').disabled = false;
    }
  }

  // Event bindings
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.seg-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      state.platform = btn.getAttribute('data-platform');
      saveSettings();
    });
  });

  el('searchForm').addEventListener('submit', searchPlayerGames);
  el('depthSelect').addEventListener('change', (e) => { state.depth = Number(e.target.value); saveSettings(); });
  el('langSelect').addEventListener('change', (e) => {
    state.lang = e.target.value;
    state.langMode = 'manual';
    saveSettings();
    if (state.review) {
      const evals = [state.review.moves[0]?.evalBefore, ...state.review.moves.map((m) => m.evalAfter)];
      state.review = C.analyzeGame({
        Chess: ChessCtor,
        variant: state.variant,
        startFen: state.startFen,
        sans: state.sans,
        evals,
        lang: state.lang,
        ...getGameAnalysisMeta(),
      });
      renderReview();
    }
    renderPlayers();
    renderGamesList();
    window.__chessReviewTranslate?.(state.lang);
  });

  el('btnFirst').addEventListener('click', () => goToPly(0));
  el('btnPrev').addEventListener('click', () => goToPly(getActivePly() - 1));
  el('btnNext').addEventListener('click', () => goToPly(getActivePly() + 1));
  el('btnLast').addEventListener('click', () => goToPly(getActiveFens().length - 1));
  el('btnFlip').addEventListener('click', () => {
    state.flipped = !state.flipped;
    saveSettings();
    renderPlayers();
    renderBoard();
  });

  async function ensureCanvasAssets() {
    if (pieceImagesCache) return pieceImagesCache;
    const pieceEntries = await Promise.all(
      PIECE_KEYS.map((key) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve([key, img]);
        img.onerror = () => resolve([key, null]);
        img.src = `assets/pieces/${key}.png`;
      }))
    );
    const badgeEntries = await Promise.all(
      Object.entries(BADGES).map(([key, svg]) => new Promise((resolve) => {
        const sizedSvg = svg.replace('<svg ', '<svg width="256" height="263" ');
        const url = URL.createObjectURL(new Blob([sizedSvg], { type: 'image/svg+xml;charset=utf-8' }));
        const img = new Image();
        img.onload = () => { URL.revokeObjectURL(url); resolve([key, img]); };
        img.onerror = () => { URL.revokeObjectURL(url); resolve([key, null]); };
        img.src = url;
      }))
    );
    pieceImagesCache = {
      pieces: Object.fromEntries(pieceEntries),
      badges: Object.fromEntries(badgeEntries),
    };
    return pieceImagesCache;
  }

  function renderFrameToCanvas(ctx, width, height, ply, assets, state, anim = null) {
    const u = width / 1000;
    const padX = 54 * u;
    const boardSize = width - padX * 2;
    const boardX = Math.round((width - boardSize) / 2);
    const boardY = 174 * u;
    const boardBottom = boardY + boardSize;
    const sqSize = boardSize / 8;
    const isRu = state.lang === 'ru';
    const mono = '"JetBrains Mono", Consolas, monospace';
    const sans = '"Plus Jakarta Sans", "Segoe UI", sans-serif';
    const ink = '#f2f5f0', muted = '#aeb7ac', accent = '#a4f474';
    function text(value, x, y, size, color = ink, align = 'left', maxWidth = boardSize, font = sans) {
      ctx.font = `700 ${size * u}px ${font}`;
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      let label = String(value);
      if (ctx.measureText(label).width > maxWidth) {
        while (label.length && ctx.measureText(`${label}…`).width > maxWidth) label = label.slice(0, -1);
        label += '…';
      }
      ctx.fillText(label, x, y);
    }
    function line(x, y, w, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, Math.max(1, u));
    }

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#141515';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#1e211f';
    for (let x = 0; x < width; x += 32 * u) ctx.fillRect(Math.round(x), 0, u, height);
    for (let y = 0; y < height; y += 32 * u) ctx.fillRect(0, Math.round(y), width, u);
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, width, 4 * u);
    text('CHESS REVIEW', boardX, 68 * u, 43, accent, 'left', boardSize * 0.68, mono);
    text(isRu ? 'РАЗБОР ПАРТИИ' : 'GAME REVIEW', width - boardX, 68 * u, 18, muted, 'right', boardSize * 0.31, mono);
    line(boardX, 107 * u, boardSize, '#434b44');

    const g = state.activeGame;
    const wName = g?.white?.name || (isRu ? 'Белые' : 'White');
    const bName = g?.black?.name || (isRu ? 'Чёрные' : 'Black');
    const wRat = g?.white?.rating ? ` (${g.white.rating})` : '';
    const bRat = g?.black?.rating ? ` (${g.black.rating})` : '';
    const topLabel = state.flipped ? `${wName}${wRat}` : `${bName}${bRat}`;
    const botLabel = state.flipped ? `${bName}${bRat}` : `${wName}${wRat}`;

    const curMove = ply > 0 && state.review ? state.review.moves[ply - 1] : null;
    const ev = curMove
      ? curMove.evalAfter
      : (ply === 0 && state.review?.moves[0] ? state.review.moves[0].evalBefore : { cp: 0, mate: null });
    const evalTxt = state.review ? C.formatEvalText(ev) : '';

    const player = (label, y, white) => {
      ctx.fillStyle = white ? ink : '#303730';
      ctx.fillRect(boardX, y - 8 * u, 16 * u, 16 * u);
      ctx.strokeStyle = muted;
      ctx.lineWidth = u;
      ctx.strokeRect(boardX, y - 8 * u, 16 * u, 16 * u);
      text(label, boardX + 28 * u, y, 27, ink, 'left', boardSize * 0.62);
    };
    player(topLabel, 141 * u, state.flipped);
    if (evalTxt) text(`SF19  ${evalTxt}`, width - boardX, 141 * u, 24, accent, 'right', boardSize * 0.3, mono);

    const fen = state.fens[ply] || state.startFen || V.START_FEN;
    const chess = V.createChess(state.variant || 'standard', fen);
    const board = chess.board();

    const lastSquares = new Set();
    if (curMove) {
      lastSquares.add(curMove.from);
      lastSquares.add(curMove.to);
    } else if (ply > 0 && state.sans[ply - 1]) {
      const prev = V.createChess(state.variant || 'standard', state.fens[ply - 1]);
      const m = prev.move(state.sans[ply - 1]);
      if (m) {
        lastSquares.add(m.from);
        lastSquares.add(m.to);
      }
    }

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const bRow = state.flipped ? 7 - r : r;
        const bCol = state.flipped ? 7 - c : c;
        const sqName = String.fromCharCode(97 + bCol) + String(8 - bRow);
        const isLight = (bRow + bCol) % 2 === 0;
        const isLast = lastSquares.has(sqName);
        ctx.fillStyle = isLast
          ? (isLight ? '#d7ec7b' : '#9eb948')
          : (isLight ? '#dce2d6' : '#5b7359');
        const x = boardX + c * sqSize;
        const y = boardY + r * sqSize;
        ctx.fillRect(x, y, sqSize + 0.5, sqSize + 0.5);

        const piece = board[bRow][bCol];
        if (piece && !(anim && anim.to === sqName)) {
          const img = assets.pieces[`${piece.color}${piece.type}`];
          if (img) ctx.drawImage(img, x + sqSize * 0.05, y + sqSize * 0.05, sqSize * 0.9, sqSize * 0.9);
        }
        const coordInk = isLight ? '#303e30' : '#f2f5f0';
        if (c === 0) text(String(8 - bRow), x + 5 * u, y + 9 * u, 13, coordInk, 'left', sqSize, mono);
        if (r === 7) text(sqName[0], x + sqSize - 5 * u, y + sqSize - 9 * u, 13, coordInk, 'right', sqSize, mono);
      }
    }

    // Animated sliding piece
    if (anim && anim.from && anim.to && !anim.from.includes('@')) {
      const p1 = squareToCoords(anim.from, state.flipped);
      const p2 = squareToCoords(anim.to, state.flipped);
      const t = 1 - Math.pow(1 - Math.max(0, Math.min(1, anim.progress)), 3);
      const col = p1.col + (p2.col - p1.col) * t;
      const row = p1.row + (p2.row - p1.row) * t;
      const destSq = squareToCoords(anim.to, state.flipped);
      const bRowDest = state.flipped ? 7 - destSq.row : destSq.row;
      const bColDest = state.flipped ? 7 - destSq.col : destSq.col;
      const movingPiece = board[bRowDest]?.[bColDest];
      const img = movingPiece ? assets.pieces[`${movingPiece.color}${movingPiece.type}`] : null;
      if (img) {
        const px = boardX + col * sqSize + sqSize * 0.05;
        const py = boardY + row * sqSize + sqSize * 0.05;
        ctx.drawImage(img, px, py, sqSize * 0.9, sqSize * 0.9);
      }
    }

    // Best move arrow on mistakes/blunders
    if (
      curMove?.bestUci &&
      !curMove.bestUci.includes('@') &&
      curMove.bestUci !== curMove.uci &&
      ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(curMove.category)
    ) {
      const p1 = squareToCoords(curMove.bestUci.slice(0, 2), state.flipped);
      const p2 = squareToCoords(curMove.bestUci.slice(2, 4), state.flipped);
      const x1 = boardX + (p1.col + 0.5) * sqSize;
      const y1 = boardY + (p1.row + 0.5) * sqSize;
      const x2 = boardX + (p2.col + 0.5) * sqSize;
      const y2 = boardY + (p2.row + 0.5) * sqSize;
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const headLen = sqSize * 0.25;

      ctx.save();
      ctx.strokeStyle = 'rgba(164, 244, 116, 0.9)';
      ctx.fillStyle = 'rgba(164, 244, 116, 0.9)';
      ctx.lineWidth = Math.max(5, sqSize * 0.095);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2 - Math.cos(angle) * headLen * 0.5, y2 - Math.sin(angle) * headLen * 0.5);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(x2 - headLen * Math.cos(angle - Math.PI / 6), y2 - headLen * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2 - headLen * Math.cos(angle + Math.PI / 6), y2 - headLen * Math.sin(angle + Math.PI / 6));
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Chess.com SVG classification badge on canvas
    if (curMove && C.CATEGORIES[curMove.category] && (!anim || anim.progress >= 0.9)) {
      const cat = C.CATEGORIES[curMove.category];
      const { col, row } = squareToCoords(curMove.to, state.flipped);
      const badgeSize = sqSize * 0.42;
      const bx = boardX + (col + 1) * sqSize - badgeSize * 0.72;
      const by = boardY + row * sqSize - badgeSize * 0.22;
      const bImg = assets.badges[curMove.category];
      if (bImg) {
        ctx.drawImage(bImg, bx, by, badgeSize, badgeSize * (18.5 / 18));
      }
    }

    // Keep attribution inside a board-only crop without covering the pieces.
    const markY = boardY + boardSize / 2;
    ctx.save();
    ctx.font = `700 ${13 * u}px ${mono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2 * u;
    ctx.strokeStyle = 'rgba(20, 21, 21, 0.32)';
    ctx.fillStyle = 'rgba(242, 245, 240, 0.58)';
    ctx.strokeText('chess-review', width / 2, markY);
    ctx.fillText('chess-review', width / 2, markY);
    ctx.restore();

    player(botLabel, boardBottom + 34 * u, !state.flipped);
    const cat = C.CATEGORIES[curMove?.category];
    if (ply > 0 && state.sans[ply - 1]) {
      const label = `${Math.ceil(ply / 2)}${ply % 2 ? '.' : '...'} ${state.sans[ply - 1]}${cat ? `  /  ${isRu ? cat.labelRu : cat.labelEn}` : ''}`;
      text(label, width - boardX, boardBottom + 34 * u, 22, cat?.color || ink, 'right', boardSize * 0.34, mono);
    }
    line(boardX, height - 98 * u, boardSize, '#434b44');
    const caption = curMove?.comment || [g?.speed === 'Saved' ? '' : g?.speed, g?.timeControl].filter(Boolean).join(' · ');
    if (caption) {
      ctx.font = `700 ${21 * u}px ${sans}`;
      const words = caption.split(/\s+/);
      let first = words.shift();
      while (words.length && ctx.measureText(`${first} ${words[0]}`).width <= boardSize) first += ` ${words.shift()}`;
      text(first, boardX, height - 81 * u, 21);
      if (words.length) text(words.join(' '), boardX, height - 55 * u, 21);
    }
    text('burgeeeer.github.io/chess-review', boardX, height - 23 * u, 16, accent, 'left', boardSize * 0.8, mono);
    text(`${ply} / ${Math.max(0, state.fens.length - 1)}`, width - boardX, height - 23 * u, 16, muted, 'right', boardSize * 0.18, mono);
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  async function savePositionPng() {
    const snapshot = { ...state };
    const assets = await ensureCanvasAssets();
    const canvas = document.createElement('canvas');
    canvas.width = 2400;
    canvas.height = 3000;
    const ctx = canvas.getContext('2d');
    renderFrameToCanvas(ctx, canvas.width, canvas.height, snapshot.ply, assets, snapshot);
    canvas.toBlob((blob) => {
      if (blob) triggerDownload(blob, `chess-review-ply-${snapshot.ply}.png`);
    }, 'image/png');
  }

  async function recordGameVideo() {
    const btn = el('btnMakeVideo');
    if (videoRecording) {
      videoCancelFlag = true;
      return;
    }
    if (!state.fens.length) return;

    const snapshot = { ...state };
    const isRu = snapshot.lang === 'ru';
    const originalLabel = btn.textContent;
    videoRecording = true;
    videoCancelFlag = false;
    btn.textContent = isRu ? 'Стоп…' : 'Stop…';

    let stream, recorder;
    try {
      if (typeof MediaRecorder === 'undefined') throw new Error('MediaRecorder unavailable');
      const assets = await ensureCanvasAssets();
      if (videoCancelFlag) return;
      const canvas = document.createElement('canvas');
      canvas.width = 1920;
      canvas.height = 2400;
      const ctx = canvas.getContext('2d');

      const mime = [
        'video/mp4;codecs=avc1.4d002a',
        'video/mp4;codecs=avc1.42E01E',
        'video/mp4;codecs=avc1',
        'video/mp4',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ].find((m) => MediaRecorder.isTypeSupported(m)) || '';
      stream = canvas.captureStream(30);
      const opts = { videoBitsPerSecond: 18000000 };
      if (mime) opts.mimeType = mime;
      recorder = new MediaRecorder(stream, opts);
      const chunks = [];
      recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      let recordingError;
      const stopped = new Promise((resolve) => {
        recorder.onstop = resolve;
        recorder.onerror = (event) => { recordingError = event.error || new Error('Recording failed'); resolve(); };
      });
      recorder.start(100);

      const last = snapshot.fens.length - 1;
      const animMs = 240;
      const frameMs = 33;
      for (let i = 0; i <= last; i++) {
        if (videoCancelFlag || recordingError) break;
        btn.textContent = `${isRu ? 'Видео' : 'Video'} ${i + 1}/${last + 1}`;

        if (i > 0) {
          let moveInfo = snapshot.review?.moves[i - 1];
          if (!moveInfo && snapshot.sans[i - 1] && snapshot.fens[i - 1]) {
            try {
              const tmp = V.createChess(snapshot.variant || 'standard', snapshot.fens[i - 1]);
              moveInfo = tmp.move(snapshot.sans[i - 1]);
            } catch { }
          }
          if (moveInfo?.from && moveInfo?.to && !moveInfo.from.includes('@')) {
            const steps = Math.max(4, Math.round(animMs / frameMs));
            for (let sIdx = 1; sIdx < steps; sIdx++) {
              if (videoCancelFlag || recordingError) break;
              renderFrameToCanvas(ctx, canvas.width, canvas.height, i, assets, snapshot, {
                from: moveInfo.from,
                to: moveInfo.to,
                progress: sIdx / steps,
              });
              await new Promise((r) => setTimeout(r, frameMs));
            }
          }
        }

        const cat = snapshot.review?.moves[i - 1]?.category;
        const holdMs = i === 0 || i === last
          ? 1500
          : ['brilliant', 'great', 'miss', 'mistake', 'blunder'].includes(cat) ? 1800 : 1200;
        renderFrameToCanvas(ctx, canvas.width, canvas.height, i, assets, snapshot);
        await new Promise((r) => setTimeout(r, holdMs - (i === last ? 150 : 0)));
        if (i === last && !videoCancelFlag && !recordingError) {
          renderFrameToCanvas(ctx, canvas.width, canvas.height, i, assets, snapshot);
          await new Promise((r) => setTimeout(r, 150));
        }
      }

      if (recorder.state !== 'inactive') recorder.stop();
      await stopped;
      if (recordingError) throw recordingError;

      if (!videoCancelFlag) {
        if (!chunks.length) throw new Error('Empty recording');
        const type = recorder.mimeType || chunks[0].type || mime || 'video/webm';
        const blob = new Blob(chunks, { type });
        triggerDownload(blob, `chess-review-${Date.now()}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`);
      }
    } catch (err) {
      console.warn('Video export failed:', err);
      if (!videoCancelFlag) window.alert(isRu ? 'Не удалось записать видео в этом браузере.' : 'This browser could not record the video.');
    } finally {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
      stream?.getTracks().forEach(track => track.stop());
      videoRecording = false;
      videoCancelFlag = false;
      btn.textContent = originalLabel;
    }
  }

  async function copyGamePgn() {
    const activeSans = state.sandboxMode ? state.sandboxSans : state.sans;
    if (!activeSans.length && !state.sandboxMode) return;
    let pgn = !state.sandboxMode ? (state.activeGame?.pgn || '') : '';
    if (!pgn) {
      const startFen = (state.sandboxMode ? state.sandboxFens[0] : state.fens[0]) || state.startFen || V.START_FEN;
      if (state.variant === 'standard') {
        const c = new ChessCtor(startFen);
        for (const s of activeSans) c.move(s);
        pgn = c.pgn();
      } else {
        const vTag = V.getVariantLabel(state.variant, 'en');
        const headers = [`[Variant "${vTag}"]`];
        if (startFen !== V.START_FEN) headers.push(`[SetUp "1"]`, `[FEN "${startFen}"]`);
        const moveText = [];
        for (let i = 0; i < activeSans.length; i++) {
          if (i % 2 === 0) moveText.push(`${Math.floor(i / 2) + 1}. ${activeSans[i]}`);
          else moveText.push(activeSans[i]);
        }
        pgn = `${headers.join('\n')}\n\n${moveText.join(' ')}`;
      }
    }
    try {
      await navigator.clipboard.writeText(pgn);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = pgn;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    const btn = el('btnCopyPgn');
    const prev = btn.textContent;
    btn.textContent = 'Скопировано';
    setTimeout(() => { btn.textContent = prev; }, 1500);
  }

  el('btnCopyPgn').addEventListener('click', copyGamePgn);
  el('btnSavePng').addEventListener('click', savePositionPng);
  el('btnMakeVideo').addEventListener('click', recordGameVideo);

  el('analyzeBtn').addEventListener('click', startAnalysis);
  el('cancelBtn').addEventListener('click', () => {
    state.cancelFlag = true;
    state.analyzing = false;
    if (sfWorker) sfWorker.postMessage('stop');
    renderReview();
  });

  el('graphBox').addEventListener('click', (e) => {
    if (!state.review) return;
    const rect = el('graphBox').getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    goToPly(Math.round(ratio * state.review.moves.length));
  });

  const DEMO_OPERA_PGN = `[Event "Paris Opera"]
[Site "Paris FRA"]
[Date "1858.??.??"]
[White "Paul Morphy"]
[Black "Duke Karl / Count Isouard"]
[ECO "C41"]
[Opening "Philidor Defense"]
[Result "1-0"]

1. e4 e5 2. Nf3 d6 3. d4 Bg4 4. dxe5 Bxf3 5. Qxf3 dxe5 6. Bc4 Nf6 7. Qb3 Qe7 8. Nc3 c6 9. Bg5 b5 10. Nxb5 cxb5 11. Bxb5+ Nbd7 12. O-O-O Rd8 13. Rxd7 Rxd7 14. Rd1 Qe6 15. Bxd7+ Nxd7 16. Qb8+ Nxb8 17. Rd8# 1-0`;

  function openPgnModal() {
    el('pgnModal').classList.remove('hidden');
    el('pgnInput').focus();
  }

  function closePgnModal() {
    el('pgnModal').classList.add('hidden');
  }

  function loadPgnString(rawPgn, autoRun = true, meta = {}) {
    const pgn = String(rawPgn || '').trim();
    if (!pgn) return;
    const white = pgn.match(/\[White\s+"([^"]+)"\]/)?.[1] || meta.white || 'Белые';
    const black = pgn.match(/\[Black\s+"([^"]+)"\]/)?.[1] || meta.black || 'Чёрные';
    const variant = meta.variant && meta.variant !== 'auto'
      ? V.normalizeVariant(meta.variant)
      : V.detectVariantFromPgn(pgn);
    selectGame({
      id: `pgn_${Date.now()}`,
      platform: 'pgn',
      variant,
      speed: meta.speed || 'PGN',
      timeControl: '',
      white: { name: white, rating: null },
      black: { name: black, rating: null },
      pgn,
    }, autoRun);
  }

  function readExternalPgnFromUrl() {
    try {
      const hash = window.location.hash.startsWith('#') ? window.location.hash.slice(1) : '';
      const hashParams = new URLSearchParams(hash);
      const searchParams = new URLSearchParams(window.location.search);
      const raw = hashParams.get('pgn') || searchParams.get('pgn');
      if (raw) return raw;
      const b64 = hashParams.get('pgnb64') || searchParams.get('pgnb64');
      if (b64) {
        const norm = b64.replace(/-/g, '+').replace(/_/g, '/');
        const bin = atob(norm);
        const bytes = Uint8Array.from(bin, (ch) => ch.charCodeAt(0));
        return new TextDecoder().decode(bytes);
      }
    } catch {
      return '';
    }
    return '';
  }

  el('openPgnBtn').addEventListener('click', openPgnModal);
  el('emptyPgnBtn')?.addEventListener('click', openPgnModal);
  el('demoBtn')?.addEventListener('click', () => loadPgnString(DEMO_OPERA_PGN, true, { speed: 'Opera 1858' }));
  el('btnLab').addEventListener('click', () => enterLab('standard'));
  el('closePgnBtn').addEventListener('click', closePgnModal);
  el('pgnModal').addEventListener('click', (e) => {
    if (e.target === el('pgnModal')) closePgnModal();
  });
  el('loadPgnBtn').addEventListener('click', () => {
    const pgn = el('pgnInput').value.trim();
    if (!pgn) return;
    const variant = el('pgnVariantSelect')?.value || 'auto';
    closePgnModal();
    loadPgnString(pgn, true, { variant });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !el('pgnModal').classList.contains('hidden')) {
      closePgnModal();
      return;
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowLeft') { e.preventDefault(); goToPly(getActivePly() - 1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); goToPly(getActivePly() + 1); }
    else if (e.key === 'Home') { e.preventDefault(); goToPly(0); }
    else if (e.key === 'End') { e.preventDefault(); goToPly(getActiveFens().length - 1); }
    else if (e.key.toLowerCase() === 'f') {
      state.flipped = !state.flipped;
      saveSettings();
      renderPlayers();
      renderBoard();
    }
  });

  // Restore preferences and URL / saved PGN
  if (![10, 14, 18].includes(Number(state.depth))) state.depth = 14;
  el('usernameInput').value = state.username;
  el('depthSelect').value = String(state.depth);
  el('langSelect').value = state.lang;
  document.querySelectorAll('.seg-btn').forEach((btn) => {
    const active = btn.getAttribute('data-platform') === state.platform;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  // Initial render
  renderPlayers();
  renderBoard();
  renderReview();
  const externalPgn = readExternalPgnFromUrl();
  if (externalPgn) {
    loadPgnString(externalPgn, true, { speed: 'Chess.com' });
  } else if (savedSettings.lastGamePgn) {
    const restored = {
      id: 'restored_last_game',
      platform: 'pgn',
      speed: 'Saved',
      timeControl: '',
      white: { name: savedSettings.lastGameWhite || 'Белые', rating: null },
      black: { name: savedSettings.lastGameBlack || 'Чёрные', rating: null },
      pgn: savedSettings.lastGamePgn,
    };
    selectGame(restored, false);
    if (Number.isFinite(Number(savedSettings.lastPly))) goToPly(Number(savedSettings.lastPly));
  }
})();
