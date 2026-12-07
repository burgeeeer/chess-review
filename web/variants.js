(function (root) {
  'use strict';

  let ChessCtor = (typeof globalThis !== 'undefined' && globalThis.Chess) ? globalThis.Chess : null;
  if (!ChessCtor && typeof require === 'function') {
    try {
      require('./vendor/chess.js');
      ChessCtor = globalThis.Chess;
    } catch {
      try { ChessCtor = require('chess.js').Chess; } catch {}
    }
  }

  const FILES = 'abcdefgh';
  const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const HORDE_FEN = 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1';
  const RACING_KINGS_FEN = '8/8/8/8/8/8/krbnNBRK/qrbnNBRQ w - - 0 1';
  const KOTH_HILL = new Set(['d4', 'd5', 'e4', 'e5']);

  const VARIANT_META = {
    standard:      { id: 'standard',      labelRu: 'Стандарт',        labelEn: 'Standard' },
    chess960:      { id: 'chess960',      labelRu: 'Chess960',        labelEn: 'Chess960' },
    crazyhouse:    { id: 'crazyhouse',    labelRu: 'Крейзихаус',      labelEn: 'Crazyhouse' },
    antichess:     { id: 'antichess',     labelRu: 'Антишахматы',     labelEn: 'Antichess' },
    atomic:        { id: 'atomic',        labelRu: 'Атомные',         labelEn: 'Atomic' },
    horde:         { id: 'horde',         labelRu: 'Орда',            labelEn: 'Horde' },
    kingOfTheHill: { id: 'kingOfTheHill', labelRu: 'Царь горы',       labelEn: 'King of the Hill' },
    racingKings:   { id: 'racingKings',   labelRu: 'Гонки королей',   labelEn: 'Racing Kings' },
    threeCheck:    { id: 'threeCheck',    labelRu: 'Три шаха',        labelEn: 'Three-check' },
  };

  function normalizeVariant(v) {
    const s = String(v || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (s === 'chess960' || s === 'fischerandom' || s === 'fischerrandom') return 'chess960';
    if (s === 'atomic') return 'atomic';
    if (s === 'crazyhouse' || s === 'zh') return 'crazyhouse';
    if (s === 'antichess' || s === 'suicide' || s === 'giveaway') return 'antichess';
    if (s === 'horde') return 'horde';
    if (s === 'kingofthehill' || s === 'koth') return 'kingOfTheHill';
    if (s === 'racingkings' || s === 'rk') return 'racingKings';
    if (s === 'threecheck' || s === '3check') return 'threeCheck';
    return 'standard';
  }

  function defaultFenForVariant(variant) {
    const v = normalizeVariant(variant);
    if (v === 'horde') return HORDE_FEN;
    if (v === 'racingKings') return RACING_KINGS_FEN;
    return START_FEN;
  }

  function getVariantLabel(variant, lang = 'ru') {
    const meta = VARIANT_META[normalizeVariant(variant)] || VARIANT_META.standard;
    return lang === 'ru' ? meta.labelRu : meta.labelEn;
  }

  function detectVariantFromPgn(pgn) {
    if (!pgn) return 'standard';
    const vMatch = pgn.match(/\[Variant\s+"([^"]+)"\]/i);
    if (vMatch) return normalizeVariant(vMatch[1]);
    const fenMatch = pgn.match(/\[FEN\s+"([^"]+)"\]/i);
    if (fenMatch) {
      const fen = fenMatch[1].trim();
      if (fen.includes('[')) return 'crazyhouse';
      const castling = fen.split(/\s+/)[2] || '-';
      if (castling !== '-' && /[^KQkq]/.test(castling)) return 'chess960';
    }
    return 'standard';
  }

  function extractPgnTokens(pgn) {
    if (!pgn) return { headers: {}, startFen: null, tokens: [] };
    const headers = {};
    const headerRe = /\[([A-Za-z0-9_]+)\s+"([^"]*)"\]/g;
    let hm;
    while ((hm = headerRe.exec(pgn)) !== null) {
      headers[hm[1]] = hm[2];
    }

    let body = pgn.replace(/\[[^\]]*\]/g, ' ');
    body = body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\r\n]*/g, ' ');
    let prev;
    do {
      prev = body;
      body = body.replace(/\([^()]*\)/g, ' ');
    } while (body !== prev);
    body = body.replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ');

    const tokens = body
      .trim()
      .split(/\s+/)
      .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));

    return { headers, startFen: headers.FEN || null, tokens };
  }

  // Scharnagl's Chess960 numbering (0..959)
  function generateChess960Fen(id) {
    const n = Number.isInteger(id) ? ((id % 960) + 960) % 960 : Math.floor(Math.random() * 960);
    const rank = new Array(8).fill(null);
    const n1 = Math.floor(n / 4);
    rank[(n % 4) * 2 + 1] = 'b';
    const n2 = Math.floor(n1 / 4);
    rank[(n1 % 4) * 2] = 'b';
    const n3 = Math.floor(n2 / 6);
    let qIdx = n2 % 6;
    for (let i = 0; i < 8; i++) {
      if (!rank[i]) {
        if (qIdx === 0) { rank[i] = 'q'; break; }
        qIdx--;
      }
    }
    const knightTable = [
      [0, 1], [0, 2], [0, 3], [0, 4],
      [1, 2], [1, 3], [1, 4],
      [2, 3], [2, 4],
      [3, 4],
    ];
    const [k1, k2] = knightTable[n3 % 10];
    let emptyIdx = 0;
    for (let i = 0; i < 8; i++) {
      if (!rank[i]) {
        if (emptyIdx === k1 || emptyIdx === k2) rank[i] = 'n';
        emptyIdx++;
      }
    }
    const rkr = ['r', 'k', 'r'];
    let rkrIdx = 0;
    const rookFiles = [];
    for (let i = 0; i < 8; i++) {
      if (!rank[i]) {
        const p = rkr[rkrIdx++];
        rank[i] = p;
        if (p === 'r') rookFiles.push(FILES[i]);
      }
    }
    const blackRank = rank.join('');
    const whiteRank = blackRank.toUpperCase();
    const castling = rookFiles[1].toUpperCase() + rookFiles[0].toUpperCase() + rookFiles[1] + rookFiles[0];
    return `${blackRank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteRank} w ${castling} - 0 1`;
  }

  function sqToRC(sq) {
    return { r: 8 - Number(sq[1]), c: sq.charCodeAt(0) - 97 };
  }

  function rcToSq(r, c) {
    return FILES[c] + String(8 - r);
  }

  function boardToFenPlacement(board) {
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let s = '';
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (!p) {
          empty++;
        } else {
          if (empty) { s += empty; empty = 0; }
          s += p.color === 'w' ? p.type.toUpperCase() : p.type;
        }
      }
      if (empty) s += empty;
      rows.push(s);
    }
    return rows.join('/');
  }

  // ---- Chess960 ----
  function parseChess960Castling(board, castlingStr) {
    const res = { w: { k: null, q: null }, b: { k: null, q: null } };
    if (!castlingStr || castlingStr === '-') return res;

    const findKingFile = (color) => {
      const r = color === 'w' ? 7 : 0;
      for (let c = 0; c < 8; c++) {
        if (board[r][c]?.type === 'k' && board[r][c]?.color === color) return c;
      }
      return -1;
    };

    const findOuterRook = (color, side) => {
      const r = color === 'w' ? 7 : 0;
      const kc = findKingFile(color);
      if (kc < 0) return null;
      if (side === 'k') {
        for (let c = 7; c > kc; c--) {
          if (board[r][c]?.type === 'r' && board[r][c]?.color === color) return FILES[c];
        }
      } else {
        for (let c = 0; c < kc; c++) {
          if (board[r][c]?.type === 'r' && board[r][c]?.color === color) return FILES[c];
        }
      }
      return null;
    };

    for (const ch of castlingStr) {
      const color = ch >= 'A' && ch <= 'Z' ? 'w' : 'b';
      const lower = ch.toLowerCase();
      const r = color === 'w' ? 7 : 0;
      const kc = findKingFile(color);
      if (kc < 0) continue;

      if (lower === 'k') res[color].k = findOuterRook(color, 'k');
      else if (lower === 'q') res[color].q = findOuterRook(color, 'q');
      else if (lower >= 'a' && lower <= 'h') {
        const fc = lower.charCodeAt(0) - 97;
        if (board[r][fc]?.type === 'r' && board[r][fc]?.color === color) {
          if (fc > kc) res[color].k = lower;
          else if (fc < kc) res[color].q = lower;
        }
      }
    }
    return res;
  }

  function formatChess960Castling(castling) {
    let s = '';
    if (castling.w.k) s += castling.w.k.toUpperCase();
    if (castling.w.q) s += castling.w.q.toUpperCase();
    if (castling.b.k) s += castling.b.k;
    if (castling.b.q) s += castling.b.q;
    return s || '-';
  }

  class Chess960Position {
    constructor(fen = START_FEN) {
      const parts = String(fen || START_FEN).trim().split(/\s+/);
      const rawCastling = parts[2] || '-';
      parts[2] = '-';
      this.inner = new ChessCtor(parts.join(' '), { skipValidation: true });
      this.castling = parseChess960Castling(this.inner.board(), rawCastling);
    }

    fen() {
      const parts = this.inner.fen().split(' ');
      parts[2] = formatChess960Castling(this.castling);
      return parts.join(' ');
    }

    turn() { return this.inner.turn(); }
    moveNumber() { return this.inner.moveNumber(); }
    board() { return this.inner.board(); }
    get(sq) { return this.inner.get(sq); }
    isAttacked(sq, color) { return this.inner.isAttacked(sq, color); }
    isCheck() { return this.inner.isCheck(); }
    isCheckmate() { return this.inner.isCheckmate(); }
    isStalemate() { return this.inner.isStalemate(); }
    isDraw() { return this.inner.isDraw(); }

    _castleMoves() {
      const turn = this.turn();
      const opp = turn === 'w' ? 'b' : 'w';
      const rankNum = turn === 'w' ? '1' : '8';
      const r = turn === 'w' ? 7 : 0;
      const board = this.inner.board();

      let kc = -1;
      for (let c = 0; c < 8; c++) {
        if (board[r][c]?.type === 'k' && board[r][c]?.color === turn) { kc = c; break; }
      }
      if (kc < 0) return [];
      const kingSq = FILES[kc] + rankNum;
      if (this.inner.isAttacked(kingSq, opp)) return [];

      const out = [];
      for (const side of ['k', 'q']) {
        const rookFile = this.castling[turn][side];
        if (!rookFile) continue;
        const rc = rookFile.charCodeAt(0) - 97;
        if (board[r][rc]?.type !== 'r' || board[r][rc]?.color !== turn) continue;
        const rookSq = rookFile + rankNum;
        const kingDestCol = side === 'k' ? 6 : 2;
        const rookDestCol = side === 'k' ? 5 : 3;
        const kingDest = FILES[kingDestCol] + rankNum;
        const rookDest = FILES[rookDestCol] + rankNum;

        let blocked = false;
        for (let c = Math.min(kc, kingDestCol); c <= Math.max(kc, kingDestCol); c++) {
          if (c !== kc && c !== rc && board[r][c]) { blocked = true; break; }
          if (this.inner.isAttacked(FILES[c] + rankNum, opp)) { blocked = true; break; }
        }
        if (blocked) continue;
        for (let c = Math.min(rc, rookDestCol); c <= Math.max(rc, rookDestCol); c++) {
          if (c !== kc && c !== rc && board[r][c]) { blocked = true; break; }
        }
        if (blocked) continue;

        out.push({
          color: turn,
          from: kingSq,
          to: kingDest,
          rookSq,
          rookDest,
          uci: kingSq + rookSq,
          piece: 'k',
          flags: side,
          san: side === 'k' ? 'O-O' : 'O-O-O',
          isCastle960: true,
        });
      }
      return out;
    }

    moves(opts = {}) {
      const stdMoves = this.inner.moves({ ...opts, verbose: true }).map((m) => ({
        ...m,
        uci: m.from + m.to + (m.promotion || ''),
      }));
      const castles = this._castleMoves();
      const filteredCastles = opts.square ? castles.filter((c) => c.from === opts.square) : castles;
      const all = [...stdMoves, ...filteredCastles];
      return opts.verbose ? all : all.map((m) => m.san);
    }

    _applyCastle(cm) {
      const turn = this.turn();
      const parts = this.inner.fen().split(' ');
      const board = this.inner.board();
      const r = turn === 'w' ? 7 : 0;
      const kc = cm.from.charCodeAt(0) - 97;
      const rc = cm.rookSq.charCodeAt(0) - 97;
      const kdc = cm.to.charCodeAt(0) - 97;
      const rdc = cm.rookDest.charCodeAt(0) - 97;

      board[r][kc] = null;
      board[r][rc] = null;
      board[r][kdc] = { type: 'k', color: turn };
      board[r][rdc] = { type: 'r', color: turn };

      const nextTurn = turn === 'w' ? 'b' : 'w';
      const half = Number(parts[4] || 0) + 1;
      const full = Number(parts[5] || 1) + (turn === 'b' ? 1 : 0);
      this.castling[turn] = { k: null, q: null };
      const nextFen = `${boardToFenPlacement(board)} ${nextTurn} - - ${half} ${full}`;
      this.inner = new ChessCtor(nextFen, { skipValidation: true });

      const suffix = this.inner.isCheckmate() ? '#' : this.inner.isCheck() ? '+' : '';
      return { color: turn, from: cm.from, to: cm.to, piece: 'k', flags: cm.flags, san: cm.san + suffix, uci: cm.uci };
    }

    move(arg) {
      if (!arg) return null;
      const castles = this._castleMoves();
      if (typeof arg === 'string') {
        const clean = arg.trim().replace(/[+#?!]+$/, '').replace(/0-0-0/g, 'O-O-O').replace(/0-0/g, 'O-O');
        if (clean === 'O-O' || clean === 'O-O-O') {
          const cm = castles.find((c) => c.san === clean);
          return cm ? this._applyCastle(cm) : null;
        }
      } else if (typeof arg === 'object') {
        const cm = castles.find(
          (c) => c.from === arg.from && (c.rookSq === arg.to || (c.to === arg.to && Math.abs(c.to.charCodeAt(0) - c.from.charCodeAt(0)) > 1))
        );
        if (cm) return this._applyCastle(cm);
      }

      const turn = this.turn();
      const opp = turn === 'w' ? 'b' : 'w';
      const selfRank = turn === 'w' ? '1' : '8';
      const oppRank = opp === 'w' ? '1' : '8';
      let m = null;
      try { m = this.inner.move(arg); } catch { return null; }
      if (!m) return null;

      if (m.piece === 'k') {
        this.castling[turn] = { k: null, q: null };
      } else if (m.piece === 'r') {
        if (m.from === (this.castling[turn].k || '') + selfRank) this.castling[turn].k = null;
        if (m.from === (this.castling[turn].q || '') + selfRank) this.castling[turn].q = null;
      }
      if (m.captured === 'r') {
        if (m.to === (this.castling[opp].k || '') + oppRank) this.castling[opp].k = null;
        if (m.to === (this.castling[opp].q || '') + oppRank) this.castling[opp].q = null;
      }
      return { ...m, uci: m.from + m.to + (m.promotion || '') };
    }
  }

  // ---- Shared Board State Helpers (Atomic & Antichess) ----
  const KNIGHT_DELTAS = [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]];
  const KING_DELTAS = [[-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]];
  const BISHOP_DIRS = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  const ROOK_DIRS = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  const QUEEN_DIRS = [...BISHOP_DIRS, ...ROOK_DIRS];
  const ATOMIC_VALUES = { p: 100, n: 310, b: 320, r: 500, q: 920, k: 0 };

  function parseFenState(fen) {
    const parts = String(fen || START_FEN).trim().split(/\s+/);
    const board = Array.from({ length: 8 }, () => new Array(8).fill(null));
    const rows = parts[0].split('/');
    for (let r = 0; r < 8 && r < rows.length; r++) {
      let c = 0;
      for (const ch of rows[r]) {
        if (ch >= '1' && ch <= '8') {
          c += Number(ch);
        } else {
          const color = ch >= 'A' && ch <= 'Z' ? 'w' : 'b';
          board[r][c] = { type: ch.toLowerCase(), color };
          c++;
        }
      }
    }
    const turn = parts[1] === 'b' ? 'b' : 'w';
    const castStr = parts[2] || '-';
    const castling = {
      w: { k: castStr.includes('K'), q: castStr.includes('Q') },
      b: { k: castStr.includes('k'), q: castStr.includes('q') },
    };
    const ep = parts[3] && parts[3] !== '-' ? parts[3] : null;
    const halfmove = Number(parts[4] || 0);
    const fullmove = Number(parts[5] || 1);
    return { board, turn, castling, ep, halfmove, fullmove };
  }

  function serializeFenState(st) {
    let cast = '';
    if (st.castling.w.k) cast += 'K';
    if (st.castling.w.q) cast += 'Q';
    if (st.castling.b.k) cast += 'k';
    if (st.castling.b.q) cast += 'q';
    return `${boardToFenPlacement(st.board)} ${st.turn} ${cast || '-'} ${st.ep || '-'} ${st.halfmove} ${st.fullmove}`;
  }

  function cloneState(st) {
    return {
      board: st.board.map((row) => row.map((p) => (p ? { ...p } : null))),
      turn: st.turn,
      castling: { w: { ...st.castling.w }, b: { ...st.castling.b } },
      ep: st.ep,
      halfmove: st.halfmove,
      fullmove: st.fullmove,
    };
  }

  function findKing(board, color) {
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = board[r][c];
        if (p && p.type === 'k' && p.color === color) return { r, c };
      }
    }
    return null;
  }

  function kingsAdjacent(k1, k2) {
    return Boolean(k1 && k2 && Math.abs(k1.r - k2.r) <= 1 && Math.abs(k1.c - k2.c) <= 1);
  }

  function isSquareAttackedNonKing(board, tr, tc, byColor) {
    const pDir = byColor === 'w' ? 1 : -1;
    for (const dc of [-1, 1]) {
      const pr = tr + pDir, pc = tc + dc;
      if (pr >= 0 && pr < 8 && pc >= 0 && pc < 8) {
        const p = board[pr][pc];
        if (p && p.color === byColor && p.type === 'p') return true;
      }
    }
    for (const [dr, dc] of KNIGHT_DELTAS) {
      const nr = tr + dr, nc = tc + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === 'n') return true;
      }
    }
    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = tr + dr, nc = tc + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p) { if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true; break; }
        nr += dr; nc += dc;
      }
    }
    for (const [dr, dc] of ROOK_DIRS) {
      let nr = tr + dr, nc = tc + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p) { if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true; break; }
        nr += dr; nc += dc;
      }
    }
    return false;
  }

  function buildSanForMove(m, allMoves, suffix = '') {
    if (m.flags === 'k') return 'O-O' + suffix;
    if (m.flags === 'q') return 'O-O-O' + suffix;
    if (m.piece === 'p') {
      return (m.captured ? `${m.from[0]}x${m.to}` : m.to) + (m.promotion ? `=${m.promotion.toUpperCase()}` : '') + suffix;
    }
    const same = allMoves.filter((o) => o.piece === m.piece && o.to === m.to && o.from !== m.from);
    let disambig = '';
    if (same.length) {
      const sameFile = same.some((o) => o.from[0] === m.from[0]);
      const sameRank = same.some((o) => o.from[1] === m.from[1]);
      if (!sameFile) disambig = m.from[0];
      else if (!sameRank) disambig = m.from[1];
      else disambig = m.from;
    }
    return `${m.piece.toUpperCase()}${disambig}${m.captured ? 'x' : ''}${m.to}${suffix}`;
  }

  // ---- Atomic Chess ----
  function isAtomicKingInCheck(board, color) {
    const opp = color === 'w' ? 'b' : 'w';
    const kSelf = findKing(board, color);
    if (!kSelf) return false;
    if (kingsAdjacent(kSelf, findKing(board, opp))) return false;
    return isSquareAttackedNonKing(board, kSelf.r, kSelf.c, opp);
  }

  function applyAtomicMove(st, m) {
    const next = cloneState(st);
    const b = next.board;
    const turn = st.turn;
    const opp = turn === 'w' ? 'b' : 'w';
    const { r: fr, c: fc } = sqToRC(m.from);
    const { r: tr, c: tc } = sqToRC(m.to);
    const piece = b[fr][fc];

    b[fr][fc] = null;
    next.ep = null;
    next.halfmove = (piece.type === 'p' || m.captured) ? 0 : st.halfmove + 1;
    if (turn === 'b') next.fullmove += 1;
    next.turn = opp;

    if (piece.type === 'k') next.castling[turn] = { k: false, q: false };
    else if (piece.type === 'r') {
      if (turn === 'w' && fr === 7 && fc === 7) next.castling.w.k = false;
      if (turn === 'w' && fr === 7 && fc === 0) next.castling.w.q = false;
      if (turn === 'b' && fr === 0 && fc === 7) next.castling.b.k = false;
      if (turn === 'b' && fr === 0 && fc === 0) next.castling.b.q = false;
    }

    if (m.flags === 'k' || m.flags === 'q') {
      b[tr][tc] = { type: 'k', color: turn };
      const rRow = turn === 'w' ? 7 : 0;
      if (m.flags === 'k') { b[rRow][7] = null; b[rRow][5] = { type: 'r', color: turn }; }
      else { b[rRow][0] = null; b[rRow][3] = { type: 'r', color: turn }; }
      return next;
    }

    if (m.captured) {
      if (m.flags === 'e') b[fr][tc] = null;
      b[tr][tc] = null;
      for (const [dr, dc] of KING_DELTAS) {
        const ar = tr + dr, ac = tc + dc;
        if (ar >= 0 && ar < 8 && ac >= 0 && ac < 8 && b[ar][ac] && b[ar][ac].type !== 'p') {
          b[ar][ac] = null;
        }
      }
      if (!b[7][7] || b[7][7].type !== 'r' || b[7][7].color !== 'w') next.castling.w.k = false;
      if (!b[7][0] || b[7][0].type !== 'r' || b[7][0].color !== 'w') next.castling.w.q = false;
      if (!b[0][7] || b[0][7].type !== 'r' || b[0][7].color !== 'b') next.castling.b.k = false;
      if (!b[0][0] || b[0][0].type !== 'r' || b[0][0].color !== 'b') next.castling.b.q = false;
    } else {
      b[tr][tc] = { type: m.promotion || piece.type, color: turn };
      if (piece.type === 'p' && Math.abs(tr - fr) === 2) next.ep = rcToSq((fr + tr) / 2, fc);
    }
    return next;
  }

  function generateAtomicPseudoMoves(st, onlySquare = null) {
    const b = st.board;
    const turn = st.turn;
    const opp = turn === 'w' ? 'b' : 'w';
    const moves = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = b[r][c];
        if (!p || p.color !== turn) continue;
        const from = rcToSq(r, c);
        if (onlySquare && from !== onlySquare) continue;

        if (p.type === 'p') {
          const dir = turn === 'w' ? -1 : 1;
          const startRow = turn === 'w' ? 6 : 1;
          const promoRow = turn === 'w' ? 0 : 7;
          const nr = r + dir;
          if (nr >= 0 && nr < 8) {
            if (!b[nr][c]) {
              const to = rcToSq(nr, c);
              if (nr === promoRow) {
                for (const pr of ['q', 'r', 'b', 'n']) moves.push({ color: turn, from, to, piece: 'p', promotion: pr, flags: 'np' });
              } else {
                moves.push({ color: turn, from, to, piece: 'p', flags: 'n' });
                if (r === startRow && !b[r + dir * 2][c]) moves.push({ color: turn, from, to: rcToSq(r + dir * 2, c), piece: 'p', flags: 'b' });
              }
            }
            for (const dc of [-1, 1]) {
              const nc = c + dc;
              if (nc < 0 || nc >= 8) continue;
              const to = rcToSq(nr, nc);
              const target = b[nr][nc];
              if (target && target.color === opp) {
                if (nr === promoRow) {
                  for (const pr of ['q', 'r', 'b', 'n']) moves.push({ color: turn, from, to, piece: 'p', captured: target.type, promotion: pr, flags: 'cp' });
                } else {
                  moves.push({ color: turn, from, to, piece: 'p', captured: target.type, flags: 'c' });
                }
              } else if (st.ep === to) {
                moves.push({ color: turn, from, to, piece: 'p', captured: 'p', flags: 'e' });
              }
            }
          }
        } else if (p.type === 'n') {
          for (const [dr, dc] of KNIGHT_DELTAS) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
            const t = b[nr][nc];
            if (!t) moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: 'n', flags: 'n' });
            else if (t.color === opp) moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: 'n', captured: t.type, flags: 'c' });
          }
        } else if (p.type === 'k') {
          for (const [dr, dc] of KING_DELTAS) {
            const nr = r + dr, nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && !b[nr][nc]) {
              moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: 'k', flags: 'n' });
            }
          }
          const rRow = turn === 'w' ? 7 : 0;
          if (r === rRow && c === 4 && !isAtomicKingInCheck(b, turn)) {
            if (st.castling[turn].k && !b[rRow][5] && !b[rRow][6] && b[rRow][7]?.type === 'r' && b[rRow][7]?.color === turn) {
              if (kingsAdjacent({ r: rRow, c: 5 }, findKing(b, opp)) || !isSquareAttackedNonKing(b, rRow, 5, opp)) {
                moves.push({ color: turn, from, to: rcToSq(rRow, 6), piece: 'k', flags: 'k' });
              }
            }
            if (st.castling[turn].q && !b[rRow][3] && !b[rRow][2] && !b[rRow][1] && b[rRow][0]?.type === 'r' && b[rRow][0]?.color === turn) {
              if (kingsAdjacent({ r: rRow, c: 3 }, findKing(b, opp)) || !isSquareAttackedNonKing(b, rRow, 3, opp)) {
                moves.push({ color: turn, from, to: rcToSq(rRow, 2), piece: 'k', flags: 'q' });
              }
            }
          }
        } else {
          const dirs = p.type === 'b' ? BISHOP_DIRS : p.type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
          for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              const t = b[nr][nc];
              if (!t) moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, flags: 'n' });
              else {
                if (t.color === opp) moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, captured: t.type, flags: 'c' });
                break;
              }
              nr += dr; nc += dc;
            }
          }
        }
      }
    }
    return moves;
  }

  function generateAtomicLegalMoves(st, onlySquare = null, withSan = true) {
    const turn = st.turn;
    const opp = turn === 'w' ? 'b' : 'w';
    if (!findKing(st.board, turn) || !findKing(st.board, opp)) return [];
    const legal = [];
    for (const m of generateAtomicPseudoMoves(st, onlySquare)) {
      const next = applyAtomicMove(st, m);
      if (!findKing(next.board, turn)) continue;
      const oppAlive = Boolean(findKing(next.board, opp));
      if (oppAlive && isAtomicKingInCheck(next.board, turn)) continue;
      legal.push({ move: m, next, oppExploded: !oppAlive });
    }
    if (!withSan) return legal;

    const allMoves = (onlySquare ? generateAtomicLegalMoves(st, null, false) : legal).map((l) => l.move);
    for (const item of legal) {
      let suffix = '';
      if (item.oppExploded) suffix = '#';
      else if (isAtomicKingInCheck(item.next.board, opp)) {
        suffix = generateAtomicLegalMoves(item.next, null, false).length === 0 ? '#' : '+';
      }
      item.move.san = buildSanForMove(item.move, allMoves, suffix);
      item.move.uci = item.move.from + item.move.to + (item.move.promotion || '');
    }
    return legal;
  }

  class AtomicPosition {
    constructor(fen = START_FEN) { this.st = parseFenState(fen || START_FEN); }
    fen() { return serializeFenState(this.st); }
    turn() { return this.st.turn; }
    moveNumber() { return this.st.fullmove; }
    board() { return this.st.board.map((row) => row.map((p) => (p ? { ...p } : null))); }
    get(sq) { const { r, c } = sqToRC(sq); return this.st.board[r]?.[c] ? { ...this.st.board[r][c] } : null; }
    isAttacked(sq, color) {
      const { r, c } = sqToRC(sq);
      if (isSquareAttackedNonKing(this.st.board, r, c, color)) return true;
      const k = findKing(this.st.board, color);
      return Boolean(k && Math.abs(k.r - r) <= 1 && Math.abs(k.c - c) <= 1);
    }
    isCheck() { return isAtomicKingInCheck(this.st.board, this.st.turn); }
    isCheckmate() {
      if (!findKing(this.st.board, 'w') || !findKing(this.st.board, 'b')) return true;
      return this.isCheck() && generateAtomicLegalMoves(this.st, null, false).length === 0;
    }
    isStalemate() {
      if (!findKing(this.st.board, 'w') || !findKing(this.st.board, 'b')) return false;
      return !this.isCheck() && generateAtomicLegalMoves(this.st, null, false).length === 0;
    }
    isDraw() {
      if (this.isStalemate() || this.st.halfmove >= 100) return true;
      let nonKings = 0;
      for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (this.st.board[r][c] && this.st.board[r][c].type !== 'k') nonKings++;
      return nonKings === 0;
    }
    moves(opts = {}) {
      const legal = generateAtomicLegalMoves(this.st, opts.square || null, true);
      return opts.verbose ? legal.map((l) => l.move) : legal.map((l) => l.move.san);
    }
    move(arg) {
      if (!arg) return null;
      const legal = generateAtomicLegalMoves(this.st, null, true);
      let found = null;
      if (typeof arg === 'string') {
        const norm = arg.trim().replace(/[+#?!]+$/, '');
        found = legal.find((l) => l.move.san === arg.trim()) || legal.find((l) => l.move.san.replace(/[+#?!]+$/, '') === norm);
      } else if (typeof arg === 'object') {
        found = legal.find((l) => l.move.from === arg.from && l.move.to === arg.to && (!l.move.promotion || !arg.promotion || l.move.promotion === arg.promotion));
      }
      if (!found) return null;
      this.st = found.next;
      return found.move;
    }
  }

  // ---- Antichess ----
  function countPieces(board, color) {
    let n = 0;
    for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) if (board[r][c]?.color === color) n++;
    return n;
  }

  function applyAntichessMove(st, m) {
    const next = cloneState(st);
    const b = next.board;
    const turn = st.turn;
    const { r: fr, c: fc } = sqToRC(m.from);
    const { r: tr, c: tc } = sqToRC(m.to);
    const piece = b[fr][fc];

    b[fr][fc] = null;
    if (m.flags === 'e') b[fr][tc] = null;
    b[tr][tc] = { type: m.promotion || piece.type, color: turn };
    next.ep = piece.type === 'p' && Math.abs(tr - fr) === 2 ? rcToSq((fr + tr) / 2, fc) : null;
    next.castling = { w: { k: false, q: false }, b: { k: false, q: false } };
    next.halfmove = (piece.type === 'p' || m.captured) ? 0 : st.halfmove + 1;
    if (turn === 'b') next.fullmove += 1;
    next.turn = turn === 'w' ? 'b' : 'w';
    return next;
  }

  function generateAntichessLegalMoves(st, onlySquare = null, withSan = true) {
    const b = st.board;
    const turn = st.turn;
    const opp = turn === 'w' ? 'b' : 'w';
    const all = [];

    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = b[r][c];
        if (!p || p.color !== turn) continue;
        const from = rcToSq(r, c);

        if (p.type === 'p') {
          const dir = turn === 'w' ? -1 : 1;
          const startRow = turn === 'w' ? 6 : 1;
          const promoRow = turn === 'w' ? 0 : 7;
          const nr = r + dir;
          if (nr >= 0 && nr < 8) {
            if (!b[nr][c]) {
              const to = rcToSq(nr, c);
              if (nr === promoRow) {
                for (const pr of ['q', 'r', 'b', 'n', 'k']) all.push({ color: turn, from, to, piece: 'p', promotion: pr, flags: 'np' });
              } else {
                all.push({ color: turn, from, to, piece: 'p', flags: 'n' });
                if (r === startRow && !b[r + dir * 2][c]) all.push({ color: turn, from, to: rcToSq(r + dir * 2, c), piece: 'p', flags: 'b' });
              }
            }
            for (const dc of [-1, 1]) {
              const nc = c + dc;
              if (nc < 0 || nc >= 8) continue;
              const to = rcToSq(nr, nc);
              const target = b[nr][nc];
              if (target && target.color === opp) {
                if (nr === promoRow) {
                  for (const pr of ['q', 'r', 'b', 'n', 'k']) all.push({ color: turn, from, to, piece: 'p', captured: target.type, promotion: pr, flags: 'cp' });
                } else {
                  all.push({ color: turn, from, to, piece: 'p', captured: target.type, flags: 'c' });
                }
              } else if (st.ep === to) {
                all.push({ color: turn, from, to, piece: 'p', captured: 'p', flags: 'e' });
              }
            }
          }
        } else if (p.type === 'n' || p.type === 'k') {
          const deltas = p.type === 'n' ? KNIGHT_DELTAS : KING_DELTAS;
          for (const [dr, dc] of deltas) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
            const t = b[nr][nc];
            if (!t) all.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, flags: 'n' });
            else if (t.color === opp) all.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, captured: t.type, flags: 'c' });
          }
        } else {
          const dirs = p.type === 'b' ? BISHOP_DIRS : p.type === 'r' ? ROOK_DIRS : QUEEN_DIRS;
          for (const [dr, dc] of dirs) {
            let nr = r + dr, nc = c + dc;
            while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              const t = b[nr][nc];
              if (!t) all.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, flags: 'n' });
              else {
                if (t.color === opp) all.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, captured: t.type, flags: 'c' });
                break;
              }
              nr += dr; nc += dc;
            }
          }
        }
      }
    }

    const captures = all.filter((m) => Boolean(m.captured));
    const mandatory = captures.length ? captures : all;
    const filtered = onlySquare ? mandatory.filter((m) => m.from === onlySquare) : mandatory;

    if (withSan) {
      for (const m of filtered) {
        m.san = buildSanForMove(m, mandatory, '');
        m.uci = m.from + m.to + (m.promotion || '');
      }
    }
    return filtered;
  }

  class AntichessPosition {
    constructor(fen = START_FEN) {
      this.st = parseFenState(fen || START_FEN);
      this.st.castling = { w: { k: false, q: false }, b: { k: false, q: false } };
    }
    fen() { return serializeFenState(this.st); }
    turn() { return this.st.turn; }
    moveNumber() { return this.st.fullmove; }
    board() { return this.st.board.map((row) => row.map((p) => (p ? { ...p } : null))); }
    get(sq) { const { r, c } = sqToRC(sq); return this.st.board[r]?.[c] ? { ...this.st.board[r][c] } : null; }
    isAttacked(sq, color) {
      const { r, c } = sqToRC(sq);
      if (isSquareAttackedNonKing(this.st.board, r, c, color)) return true;
      for (const [dr, dc] of KING_DELTAS) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8 && this.st.board[nr][nc]?.type === 'k' && this.st.board[nr][nc]?.color === color) return true;
      }
      return false;
    }
    isCheck() { return false; }
    isCheckmate() {
      const turn = this.st.turn;
      if (countPieces(this.st.board, 'w') === 0 || countPieces(this.st.board, 'b') === 0) return true;
      return generateAntichessLegalMoves(this.st, null, false).length === 0 && turn !== null;
    }
    isStalemate() { return false; }
    isDraw() { return this.st.halfmove >= 100; }
    moves(opts = {}) {
      const legal = generateAntichessLegalMoves(this.st, opts.square || null, true);
      return opts.verbose ? legal : legal.map((m) => m.san);
    }
    move(arg) {
      if (!arg) return null;
      const legal = generateAntichessLegalMoves(this.st, null, true);
      let found = null;
      if (typeof arg === 'string') {
        const norm = arg.trim().replace(/[+#?!]+$/, '');
        found = legal.find((m) => m.san === arg.trim()) || legal.find((m) => m.san.replace(/[+#?!]+$/, '') === norm);
      } else if (typeof arg === 'object') {
        found = legal.find((m) => m.from === arg.from && m.to === arg.to && (!m.promotion || !arg.promotion || m.promotion === arg.promotion));
      }
      if (!found) return null;
      this.st = applyAntichessMove(this.st, found);
      return found;
    }
  }

  // ---- Crazyhouse ----
  function parseCrazyhouseFen(fen) {
    const hand = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    const promoted = new Set();
    let clean = String(fen || START_FEN).trim();
    const m = clean.match(/\[([pnbrqPNBRQ]*)\]/);
    if (m) {
      for (const ch of m[1]) {
        const color = ch >= 'A' && ch <= 'Z' ? 'w' : 'b';
        const t = ch.toLowerCase();
        if (hand[color][t] !== undefined) hand[color][t]++;
      }
      clean = clean.replace(/\[[pnbrqPNBRQ]*\]/, '');
    }
    // Strip ~ markers from promoted pieces in FEN
    if (clean.includes('~')) {
      const parts = clean.split(/\s+/);
      const rows = parts[0].split('/');
      const cleanRows = [];
      for (let r = 0; r < rows.length; r++) {
        let c = 0;
        let out = '';
        for (const ch of rows[r]) {
          if (ch === '~') {
            if (c > 0) promoted.add(rcToSq(r, c - 1));
          } else if (ch >= '1' && ch <= '8') {
            c += Number(ch);
            out += ch;
          } else {
            c++;
            out += ch;
          }
        }
        cleanRows.push(out);
      }
      parts[0] = cleanRows.join('/');
      clean = parts.join(' ');
    }
    return { cleanFen: clean, hand, promoted };
  }

  class CrazyhousePosition {
    constructor(fen = START_FEN) {
      const parsed = parseCrazyhouseFen(fen);
      this.inner = new ChessCtor(parsed.cleanFen, { skipValidation: true });
      this.hand = parsed.hand;
      this.promoted = parsed.promoted;
    }

    fen() { return this.inner.fen(); }
    turn() { return this.inner.turn(); }
    moveNumber() { return this.inner.moveNumber(); }
    board() { return this.inner.board(); }
    get(sq) { return this.inner.get(sq); }
    isAttacked(sq, color) { return this.inner.isAttacked(sq, color); }
    isCheck() { return this.inner.isCheck(); }
    isCheckmate() { return this.inner.isCheckmate() && this._dropMoves().length === 0; }
    isStalemate() { return this.inner.isStalemate() && this._dropMoves().length === 0; }
    isDraw() { return this.inner.isDraw() && this._dropMoves().length === 0; }

    _dropMoves() {
      const turn = this.turn();
      const pocket = this.hand[turn];
      const types = ['p', 'n', 'b', 'r', 'q'].filter((t) => pocket[t] > 0);
      if (!types.length) return [];

      const board = this.inner.board();
      const parts = this.inner.fen().split(' ');
      const opp = turn === 'w' ? 'b' : 'w';
      const drops = [];

      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (board[r][c]) continue;
          const to = rcToSq(r, c);
          for (const t of types) {
            if (t === 'p' && (r === 0 || r === 7)) continue;
            // Test legality: does king remain in check after drop?
            board[r][c] = { type: t, color: turn };
            const testFen = `${boardToFenPlacement(board)} ${turn} ${parts[2]} - 0 ${parts[5]}`;
            const test = new ChessCtor(testFen, { skipValidation: true });
            const illegal = test.isCheck();
            board[r][c] = null;
            if (illegal) continue;

            const oppFen = `${boardToFenPlacement(board)}`;
            void oppFen;
            board[r][c] = { type: t, color: turn };
            const afterFen = `${boardToFenPlacement(board)} ${opp} ${parts[2]} - ${Number(parts[4] || 0) + 1} ${Number(parts[5] || 1) + (turn === 'b' ? 1 : 0)}`;
            const after = new ChessCtor(afterFen, { skipValidation: true });
            board[r][c] = null;
            const suffix = after.isCheck() ? (after.isCheckmate() ? '#' : '+') : '';
            const san = `${t.toUpperCase()}@${to}${suffix}`;
            drops.push({
              color: turn,
              from: `${t}@`,
              to,
              piece: t,
              flags: '@',
              san,
              uci: `${t}@${to}`,
              isDrop: true,
            });
          }
        }
      }
      return drops;
    }

    moves(opts = {}) {
      const std = this.inner.moves({ ...opts, verbose: true }).map((m) => ({
        ...m,
        uci: m.from + m.to + (m.promotion || ''),
      }));
      const drops = opts.square ? [] : this._dropMoves();
      const all = [...std, ...drops];
      return opts.verbose ? all : all.map((m) => m.san);
    }

    move(arg) {
      if (!arg) return null;
      const isDropStr = typeof arg === 'string' && /^[pnbrqPNBRQ]?@[a-h][1-8]/.test(arg.trim());
      const isDropObj = typeof arg === 'object' && typeof arg.from === 'string' && arg.from.includes('@');

      if (isDropStr || isDropObj) {
        const drops = this._dropMoves();
        let found = null;
        if (isDropStr) {
          const clean = arg.trim().replace(/[+#?!]+$/, '');
          const norm = clean.startsWith('@') ? `P${clean}` : clean[0].toUpperCase() + clean.slice(1);
          found = drops.find((d) => d.san.replace(/[+#?!]+$/, '') === norm);
        } else {
          const piece = arg.from[0].toLowerCase();
          found = drops.find((d) => d.piece === piece && d.to === arg.to);
        }
        if (!found) return null;
        const turn = this.turn();
        const opp = turn === 'w' ? 'b' : 'w';
        this.hand[turn][found.piece]--;
        const board = this.inner.board();
        const { r, c } = sqToRC(found.to);
        board[r][c] = { type: found.piece, color: turn };
        const parts = this.inner.fen().split(' ');
        const nextFen = `${boardToFenPlacement(board)} ${opp} ${parts[2]} - ${Number(parts[4] || 0) + 1} ${Number(parts[5] || 1) + (turn === 'b' ? 1 : 0)}`;
        this.inner = new ChessCtor(nextFen, { skipValidation: true });
        return found;
      }

      const turn = this.turn();
      let m = null;
      try { m = this.inner.move(arg); } catch { return null; }
      if (!m) return null;

      if (m.captured) {
        const capSq = m.flags.includes('e') ? (m.to[0] + m.from[1]) : m.to;
        const isPromoted = this.promoted.delete(capSq);
        const pocketPiece = isPromoted ? 'p' : m.captured;
        if (this.hand[turn][pocketPiece] !== undefined) this.hand[turn][pocketPiece]++;
      }
      if (this.promoted.delete(m.from)) {
        this.promoted.add(m.to);
      }
      if (m.promotion) {
        this.promoted.add(m.to);
      }
      return { ...m, uci: m.from + m.to + (m.promotion || '') };
    }
  }

  // ---- Standard-Move Variant Wrappers (KOTH, Three-check, Horde, Racing Kings) ----
  class StandardVariantPosition {
    constructor(variant, fen = null) {
      this.variant = variant;
      let cleanFen = String(fen || defaultFenForVariant(variant)).trim();
      this.checks = { w: 0, b: 0 };

      if (variant === 'threeCheck') {
        const chkMatch = cleanFen.match(/\s+\+(\d+)\+(\d+)$/);
        if (chkMatch) {
          this.checks = { w: Number(chkMatch[1]), b: Number(chkMatch[2]) };
          cleanFen = cleanFen.slice(0, chkMatch.index);
        }
      }
      this.inner = new ChessCtor(cleanFen, { skipValidation: true });
    }

    fen() { return this.inner.fen(); }
    turn() { return this.inner.turn(); }
    moveNumber() { return this.inner.moveNumber(); }
    board() { return this.inner.board(); }
    get(sq) { return this.inner.get(sq); }
    isAttacked(sq, color) { return this.inner.isAttacked(sq, color); }
    isCheck() { return this.inner.isCheck(); }

    _kingSquare(color) {
      const b = this.inner.board();
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          if (b[r][c]?.type === 'k' && b[r][c]?.color === color) return rcToSq(r, c);
        }
      }
      return null;
    }

    isCheckmate() {
      if (this.variant === 'kingOfTheHill') {
        const wk = this._kingSquare('w');
        const bk = this._kingSquare('b');
        if ((wk && KOTH_HILL.has(wk)) || (bk && KOTH_HILL.has(bk))) return true;
      } else if (this.variant === 'threeCheck') {
        if (this.checks.w >= 3 || this.checks.b >= 3) return true;
      } else if (this.variant === 'horde') {
        if (countPieces(this.inner.board(), 'w') === 0) return true;
      } else if (this.variant === 'racingKings') {
        const wk = this._kingSquare('w');
        const bk = this._kingSquare('b');
        const wGoal = wk?.[1] === '8';
        const bGoal = bk?.[1] === '8';
        if (bGoal && !wGoal) return true;
        if (wGoal && !bGoal && this.turn() === 'w') return true;
      }
      return this.inner.isCheckmate();
    }

    isStalemate() {
      if (this.variant === 'horde' && countPieces(this.inner.board(), 'w') === 0) return false;
      if (this.variant === 'racingKings') {
        return this.moves().length === 0;
      }
      return this.inner.isStalemate();
    }

    isDraw() {
      if (this.variant === 'racingKings') {
        const wk = this._kingSquare('w');
        const bk = this._kingSquare('b');
        if (wk?.[1] === '8' && bk?.[1] === '8') return true;
        return this.isStalemate() || this.inner.isDraw();
      }
      return this.isStalemate() || this.inner.isDraw();
    }

    _hordeRank1DoublePushes(onlySquare = null) {
      if (this.variant !== 'horde' || this.turn() !== 'w') return [];
      const b = this.inner.board();
      const out = [];
      for (let c = 0; c < 8; c++) {
        const from = FILES[c] + '1';
        if (onlySquare && from !== onlySquare) continue;
        if (b[7][c]?.type === 'p' && b[7][c]?.color === 'w' && !b[6][c] && !b[5][c]) {
          const to = FILES[c] + '3';
          b[7][c] = null;
          b[5][c] = { type: 'p', color: 'w' };
          const parts = this.inner.fen().split(' ');
          const nextFen = `${boardToFenPlacement(b)} b ${parts[2]} ${FILES[c]}2 0 ${parts[5]}`;
          b[5][c] = null;
          b[7][c] = { type: 'p', color: 'w' };
          const after = new ChessCtor(nextFen, { skipValidation: true });
          const suffix = after.isCheck() ? (after.isCheckmate() ? '#' : '+') : '';
          out.push({
            color: 'w',
            from,
            to,
            piece: 'p',
            flags: 'b',
            san: to + suffix,
            uci: from + to,
            isHordeRank1Push: true,
            nextFen,
          });
        }
      }
      return out;
    }

    moves(opts = {}) {
      let list = this.inner.moves({ ...opts, verbose: true }).map((m) => ({
        ...m,
        uci: m.from + m.to + (m.promotion || ''),
      }));
      if (this.variant === 'racingKings') {
        list = list.filter((m) => !m.san.includes('+') && !m.san.includes('#'));
      } else if (this.variant === 'horde') {
        list = [...list, ...this._hordeRank1DoublePushes(opts.square || null)];
      }
      return opts.verbose ? list : list.map((m) => m.san);
    }

    move(arg) {
      if (!arg) return null;
      if (this.variant === 'horde' && this.turn() === 'w') {
        const extra = this._hordeRank1DoublePushes();
        let found = null;
        if (typeof arg === 'string') {
          const norm = arg.trim().replace(/[+#?!]+$/, '');
          found = extra.find((m) => m.san.replace(/[+#?!]+$/, '') === norm);
        } else if (typeof arg === 'object') {
          found = extra.find((m) => m.from === arg.from && m.to === arg.to);
        }
        if (found) {
          this.inner = new ChessCtor(found.nextFen, { skipValidation: true });
          return found;
        }
      }
      if (this.variant === 'racingKings') {
        const legal = this.moves({ verbose: true });
        let found = null;
        if (typeof arg === 'string') {
          const norm = arg.trim().replace(/[+#?!]+$/, '');
          found = legal.find((m) => m.san === arg.trim() || m.san.replace(/[+#?!]+$/, '') === norm);
        } else if (typeof arg === 'object') {
          found = legal.find((m) => m.from === arg.from && m.to === arg.to && (!m.promotion || !arg.promotion || m.promotion === arg.promotion));
        }
        if (!found) return null;
        return this.inner.move({ from: found.from, to: found.to, promotion: found.promotion });
      }

      const turn = this.turn();
      let m = null;
      try { m = this.inner.move(arg); } catch { return null; }
      if (!m) return null;
      if (this.variant === 'threeCheck' && this.inner.isCheck()) {
        this.checks[turn]++;
      }
      return { ...m, uci: m.from + m.to + (m.promotion || '') };
    }
  }

  // ---- Generic Variant Evaluator (fallback when no Stockfish / serverAnalysis) ----
  function evalPositionStatic(pos, variant) {
    if (pos.isCheckmate()) {
      // In Antichess, side with 0 pieces or no moves won; otherwise previous mover won
      if (variant === 'antichess') {
        const wCount = countPieces(pos.board(), 'w');
        const bCount = countPieces(pos.board(), 'b');
        if (wCount === 0) return 20000;
        if (bCount === 0) return -20000;
        return pos.turn() === 'w' ? 20000 : -20000;
      }
      if (variant === 'racingKings') {
        const b = pos.board();
        for (let c = 0; c < 8; c++) {
          if (b[0][c]?.type === 'k') return b[0][c].color === 'w' ? 20000 : -20000;
        }
      }
      return pos.turn() === 'w' ? -20000 : 20000;
    }
    if (pos.isDraw()) return 0;

    const b = pos.board();
    let score = 0;
    const vals = variant === 'antichess'
      ? { p: -90, n: -260, b: -280, r: -450, q: -800, k: -150 }
      : { p: 100, n: 310, b: 325, r: 500, q: 920, k: 0 };

    let wK = null, bK = null;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = b[r][c];
        if (!p) continue;
        const sign = p.color === 'w' ? 1 : -1;
        score += sign * (vals[p.type] || 0);
        if (p.type === 'k') {
          if (p.color === 'w') wK = { r, c };
          else bK = { r, c };
        }
        if (variant === 'horde' && p.color === 'w' && p.type === 'p') {
          score += (7 - r) * 8;
        }
      }
    }

    if (variant === 'atomic') {
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = b[r][c];
          if (!p || p.type === 'k') continue;
          const enemyK = p.color === 'w' ? bK : wK;
          if (enemyK && Math.max(Math.abs(r - enemyK.r), Math.abs(c - enemyK.c)) <= 2) {
            score += (p.color === 'w' ? 1 : -1) * (p.type === 'p' ? 20 : 45);
          }
        }
      }
    } else if (variant === 'kingOfTheHill') {
      if (wK) score += Math.max(0, 4 - Math.abs(wK.r - 3.5) - Math.abs(wK.c - 3.5)) * 25;
      if (bK) score -= Math.max(0, 4 - Math.abs(bK.r - 3.5) - Math.abs(bK.c - 3.5)) * 25;
    } else if (variant === 'racingKings') {
      if (wK) score += (7 - wK.r) * 140;
      if (bK) score -= (7 - bK.r) * 140;
    } else if (variant === 'crazyhouse' && pos.hand) {
      for (const [t, val] of Object.entries({ p: 90, n: 280, b: 290, r: 440, q: 820 })) {
        score += (pos.hand.w[t] || 0) * val;
        score -= (pos.hand.b[t] || 0) * val;
      }
    }

    score += pos.turn() === 'w' ? 15 : -15;
    return score;
  }

  function variantAlphaBeta(pos, variant, depth, alpha, beta, maximizing) {
    if (pos.isCheckmate()) {
      const s = evalPositionStatic(pos, variant);
      return { score: s + (s > 0 ? depth * 100 : -depth * 100), pv: [] };
    }
    if (pos.isDraw() || depth <= 0) {
      return { score: evalPositionStatic(pos, variant), pv: [] };
    }

    const moves = pos.moves({ verbose: true });
    if (!moves.length) return { score: evalPositionStatic(pos, variant), pv: [] };

    moves.sort((a, b) => ((b.captured ? 1 : 0) + (b.san?.includes('+') ? 1 : 0)) - ((a.captured ? 1 : 0) + (a.san?.includes('+') ? 1 : 0)));
    const cap = moves.length > 35 ? moves.slice(0, 35) : moves;

    let bestPv = [];
    const baseFen = pos.fen();
    if (maximizing) {
      let best = -Infinity;
      for (const m of cap) {
        const childPos = createChess(variant, baseFen);
        if (variant === 'crazyhouse' && pos.hand) {
          childPos.hand = { w: { ...pos.hand.w }, b: { ...pos.hand.b } };
          childPos.promoted = new Set(pos.promoted);
        } else if (variant === 'threeCheck' && pos.checks) {
          childPos.checks = { ...pos.checks };
        }
        childPos.move(m.isDrop ? m.san : { from: m.from, to: m.to, promotion: m.promotion });
        const child = variantAlphaBeta(childPos, variant, depth - 1, alpha, beta, false);
        if (child.score > best) {
          best = child.score;
          bestPv = [m.uci || (m.from + m.to + (m.promotion || '')), ...child.pv];
        }
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return { score: best, pv: bestPv };
    } else {
      let best = Infinity;
      for (const m of cap) {
        const childPos = createChess(variant, baseFen);
        if (variant === 'crazyhouse' && pos.hand) {
          childPos.hand = { w: { ...pos.hand.w }, b: { ...pos.hand.b } };
          childPos.promoted = new Set(pos.promoted);
        } else if (variant === 'threeCheck' && pos.checks) {
          childPos.checks = { ...pos.checks };
        }
        childPos.move(m.isDrop ? m.san : { from: m.from, to: m.to, promotion: m.promotion });
        const child = variantAlphaBeta(childPos, variant, depth - 1, alpha, beta, true);
        if (child.score < best) {
          best = child.score;
          bestPv = [m.uci || (m.from + m.to + (m.promotion || '')), ...child.pv];
        }
        if (best < beta) beta = best;
        if (alpha >= beta) break;
      }
      return { score: best, pv: bestPv };
    }
  }

  function evaluateVariant(variant, fen, depth = 14) {
    const v = normalizeVariant(variant);
    const pos = createChess(v, fen);
    if (pos.isCheckmate()) {
      const s = evalPositionStatic(pos, v);
      return { cp: null, mate: s > 0 ? 1 : -1, bestMove: null, pv: [] };
    }
    if (pos.isDraw()) return { cp: 0, mate: null, bestMove: null, pv: [] };

    const moves = pos.moves({ verbose: true });
    if (!moves.length) return { cp: 0, mate: null, bestMove: null, pv: [] };

    const searchDepth = v === 'atomic' && depth >= 18 ? 3 : 2;
    const maximizing = pos.turn() === 'w';
    const scored = [];

    for (const m of moves.slice(0, 40)) {
      const uci = m.uci || (m.from + m.to + (m.promotion || ''));
      const childPos = createChess(v, pos.fen());
      if (v === 'crazyhouse' && pos.hand) {
        childPos.hand = { w: { ...pos.hand.w }, b: { ...pos.hand.b } };
        childPos.promoted = new Set(pos.promoted);
      } else if (v === 'threeCheck' && pos.checks) {
        childPos.checks = { ...pos.checks };
      }
      childPos.move(m.isDrop ? m.san : { from: m.from, to: m.to, promotion: m.promotion });
      const res = variantAlphaBeta(childPos, v, searchDepth - 1, -Infinity, Infinity, !maximizing);
      let mate = null;
      if (Math.abs(res.score) >= 18000) {
        const plies = Math.max(1, res.pv.length + 1);
        mate = res.score > 0 ? Math.ceil(plies / 2) : -Math.ceil(plies / 2);
      }
      scored.push({ uci, score: res.score, pv: [uci, ...res.pv], mate });
    }

    scored.sort((a, b) => (maximizing ? b.score - a.score : a.score - b.score));
    const best = scored[0];
    const second = scored[1];
    const third = scored[2];

    return {
      cp: best.mate !== null ? null : Math.round(best.score),
      mate: best.mate,
      bestMove: best.uci,
      pv: best.pv.slice(0, 5),
      secondMove: second?.uci,
      secondCp: second && second.mate === null ? Math.round(second.score) : undefined,
      secondMate: second?.mate ?? undefined,
      thirdMove: third?.uci,
      thirdCp: third && third.mate === null ? Math.round(third.score) : undefined,
      thirdMate: third?.mate ?? undefined,
    };
  }

  function evaluateAtomic(fen, depth = 14) {
    return evaluateVariant('atomic', fen, depth);
  }

  function createChess(variant = 'standard', fen = null) {
    const v = normalizeVariant(variant);
    if (v === 'chess960') return new Chess960Position(fen || START_FEN);
    if (v === 'atomic') return new AtomicPosition(fen || START_FEN);
    if (v === 'antichess') return new AntichessPosition(fen || START_FEN);
    if (v === 'crazyhouse') return new CrazyhousePosition(fen || START_FEN);
    if (v === 'horde' || v === 'kingOfTheHill' || v === 'racingKings' || v === 'threeCheck') {
      return new StandardVariantPosition(v, fen || defaultFenForVariant(v));
    }
    return fen ? new ChessCtor(fen) : new ChessCtor();
  }

  function parseGameMoves(game) {
    const variant = normalizeVariant(game?.variant || detectVariantFromPgn(game?.pgn));
    const { startFen, tokens } = extractPgnTokens(game?.pgn || '');
    if (variant === 'standard' && game?.pgn && !startFen && ChessCtor) {
      try {
        const chess = new ChessCtor();
        chess.loadPgn(game.pgn);
        const history = chess.history();
        const c2 = new ChessCtor();
        const fens = [c2.fen()];
        for (const s of history) {
          c2.move(s);
          fens.push(c2.fen());
        }
        return { variant, startFen: fens[0], sans: history, fens };
      } catch {
        // Fall through to token replay
      }
    }

    const rawTokens = tokens.length
      ? tokens
      : (game?.moves ? game.moves.trim().split(/\s+/).filter(Boolean) : []);
    const pos = createChess(variant, startFen || defaultFenForVariant(variant));
    const initialFen = pos.fen();
    const sans = [];
    const fens = [initialFen];

    for (const tok of rawTokens) {
      const m = pos.move(tok);
      if (!m) break;
      sans.push(m.san);
      fens.push(pos.fen());
    }

    return { variant, startFen: initialFen, sans, fens };
  }

  const api = {
    START_FEN,
    HORDE_FEN,
    RACING_KINGS_FEN,
    VARIANT_META,
    normalizeVariant,
    defaultFenForVariant,
    getVariantLabel,
    detectVariantFromPgn,
    generateChess960Fen,
    createChess,
    parseGameMoves,
    evaluateAtomic,
    evaluateVariant,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ChessVariants = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
