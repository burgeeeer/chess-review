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

  function normalizeVariant(v) {
    const s = String(v || '').trim().toLowerCase();
    if (s === 'chess960' || s === 'fischerandom' || s === 'fischerrandom' || s === 'chess_960') return 'chess960';
    if (s === 'atomic') return 'atomic';
    return 'standard';
  }

  function detectVariantFromPgn(pgn) {
    if (!pgn) return 'standard';
    const vMatch = pgn.match(/\[Variant\s+"([^"]+)"\]/i);
    if (vMatch) return normalizeVariant(vMatch[1]);
    const fenMatch = pgn.match(/\[FEN\s+"([^"]+)"\]/i);
    if (fenMatch) {
      const castling = fenMatch[1].trim().split(/\s+/)[2] || '-';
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
    // Strip brace comments and semicolon comments
    body = body.replace(/\{[^}]*\}/g, ' ').replace(/;[^\r\n]*/g, ' ');
    // Strip recursive variations (...)
    let prev;
    do {
      prev = body;
      body = body.replace(/\([^()]*\)/g, ' ');
    } while (body !== prev);
    // Strip NAGs ($1, $2, etc.) and move numbers (1., 1...)
    body = body.replace(/\$\d+/g, ' ').replace(/\d+\.+/g, ' ');

    const tokens = body
      .trim()
      .split(/\s+/)
      .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));

    return {
      headers,
      startFen: headers.FEN || null,
      tokens,
    };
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
    const castling = (rookFiles[1].toUpperCase() + rookFiles[0].toUpperCase() + rookFiles[1] + rookFiles[0]);
    return `${blackRank}/pppppppp/8/8/8/8/PPPPPPPP/${whiteRank} w ${castling} - 0 1`;
  }

  function sqToRC(sq) {
    return { r: 8 - Number(sq[1]), c: sq.charCodeAt(0) - 97 };
  }

  function rcToSq(r, c) {
    return FILES[c] + String(8 - r);
  }

  // ---- Chess960 Wrapper ----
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
      const isWhite = ch >= 'A' && ch <= 'Z';
      const color = isWhite ? 'w' : 'b';
      const lower = ch.toLowerCase();
      const r = color === 'w' ? 7 : 0;
      const kc = findKingFile(color);
      if (kc < 0) continue;

      if (lower === 'k') {
        res[color].k = findOuterRook(color, 'k');
      } else if (lower === 'q') {
        res[color].q = findOuterRook(color, 'q');
      } else if (lower >= 'a' && lower <= 'h') {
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

  function stripFenCastling(fen) {
    const parts = fen.trim().split(/\s+/);
    parts[2] = '-';
    return parts.join(' ');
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
        const kMin = Math.min(kc, kingDestCol);
        const kMax = Math.max(kc, kingDestCol);
        for (let c = kMin; c <= kMax; c++) {
          if (c !== kc && c !== rc && board[r][c]) { blocked = true; break; }
          if (this.inner.isAttacked(FILES[c] + rankNum, opp)) { blocked = true; break; }
        }
        if (blocked) continue;

        const rMin = Math.min(rc, rookDestCol);
        const rMax = Math.max(rc, rookDestCol);
        for (let c = rMin; c <= rMax; c++) {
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
      const filteredCastles = opts.square
        ? castles.filter((c) => c.from === opts.square)
        : castles;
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

      const rows = [];
      for (let row = 0; row < 8; row++) {
        let str = '';
        let empty = 0;
        for (let col = 0; col < 8; col++) {
          const p = board[row][col];
          if (!p) {
            empty++;
          } else {
            if (empty) { str += empty; empty = 0; }
            str += p.color === 'w' ? p.type.toUpperCase() : p.type;
          }
        }
        if (empty) str += empty;
        rows.push(str);
      }

      const nextTurn = turn === 'w' ? 'b' : 'w';
      const half = Number(parts[4] || 0) + 1;
      const full = Number(parts[5] || 1) + (turn === 'b' ? 1 : 0);
      this.castling[turn] = { k: null, q: null };
      const nextFen = `${rows.join('/')} ${nextTurn} - - ${half} ${full}`;
      this.inner = new ChessCtor(nextFen, { skipValidation: true });

      const suffix = this.inner.isCheckmate() ? '#' : this.inner.isCheck() ? '+' : '';
      return {
        color: turn,
        from: cm.from,
        to: cm.to,
        piece: 'k',
        flags: cm.flags,
        san: cm.san + suffix,
        uci: cm.uci,
      };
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
      try {
        m = this.inner.move(arg);
      } catch {
        return null;
      }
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

      return {
        ...m,
        uci: m.from + m.to + (m.promotion || ''),
      };
    }
  }

  // ---- Atomic Chess Engine ----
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
    const rows = [];
    for (let r = 0; r < 8; r++) {
      let s = '';
      let empty = 0;
      for (let c = 0; c < 8; c++) {
        const p = st.board[r][c];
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
    let cast = '';
    if (st.castling.w.k) cast += 'K';
    if (st.castling.w.q) cast += 'Q';
    if (st.castling.b.k) cast += 'k';
    if (st.castling.b.q) cast += 'q';
    return `${rows.join('/')} ${st.turn} ${cast || '-'} ${st.ep || '-'} ${st.halfmove} ${st.fullmove}`;
  }

  function cloneState(st) {
    return {
      board: st.board.map((row) => row.map((p) => (p ? { ...p } : null))),
      turn: st.turn,
      castling: {
        w: { ...st.castling.w },
        b: { ...st.castling.b },
      },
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
    // Pawns
    const pDir = byColor === 'w' ? 1 : -1;
    for (const dc of [-1, 1]) {
      const pr = tr + pDir;
      const pc = tc + dc;
      if (pr >= 0 && pr < 8 && pc >= 0 && pc < 8) {
        const p = board[pr][pc];
        if (p && p.color === byColor && p.type === 'p') return true;
      }
    }
    // Knights
    for (const [dr, dc] of KNIGHT_DELTAS) {
      const nr = tr + dr, nc = tc + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === 'n') return true;
      }
    }
    // Bishops / Queens
    for (const [dr, dc] of BISHOP_DIRS) {
      let nr = tr + dr, nc = tc + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p) {
          if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
          break;
        }
        nr += dr; nc += dc;
      }
    }
    // Rooks / Queens
    for (const [dr, dc] of ROOK_DIRS) {
      let nr = tr + dr, nc = tc + dc;
      while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p) {
          if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
          break;
        }
        nr += dr; nc += dc;
      }
    }
    return false;
  }

  function isAtomicKingInCheck(board, color) {
    const opp = color === 'w' ? 'b' : 'w';
    const kSelf = findKing(board, color);
    if (!kSelf) return false;
    const kOpp = findKing(board, opp);
    if (kingsAdjacent(kSelf, kOpp)) return false;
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

    // Update castling rights on piece move/capture
    if (piece.type === 'k') {
      next.castling[turn] = { k: false, q: false };
    } else if (piece.type === 'r') {
      if (turn === 'w' && fr === 7 && fc === 7) next.castling.w.k = false;
      if (turn === 'w' && fr === 7 && fc === 0) next.castling.w.q = false;
      if (turn === 'b' && fr === 0 && fc === 7) next.castling.b.k = false;
      if (turn === 'b' && fr === 0 && fc === 0) next.castling.b.q = false;
    }

    if (m.flags === 'k' || m.flags === 'q') {
      b[tr][tc] = { type: 'k', color: turn };
      const rRow = turn === 'w' ? 7 : 0;
      if (m.flags === 'k') {
        b[rRow][7] = null;
        b[rRow][5] = { type: 'r', color: turn };
      } else {
        b[rRow][0] = null;
        b[rRow][3] = { type: 'r', color: turn };
      }
      return next;
    }

    if (m.captured) {
      if (m.flags === 'e') {
        b[fr][tc] = null;
      }
      b[tr][tc] = null;
      for (const [dr, dc] of KING_DELTAS) {
        const ar = tr + dr, ac = tc + dc;
        if (ar >= 0 && ar < 8 && ac >= 0 && ac < 8) {
          const adj = b[ar][ac];
          if (adj && adj.type !== 'p') {
            b[ar][ac] = null;
          }
        }
      }
      // Clear castling rights if corner rook exploded
      if (!b[7][7] || b[7][7].type !== 'r' || b[7][7].color !== 'w') next.castling.w.k = false;
      if (!b[7][0] || b[7][0].type !== 'r' || b[7][0].color !== 'w') next.castling.w.q = false;
      if (!b[0][7] || b[0][7].type !== 'r' || b[0][7].color !== 'b') next.castling.b.k = false;
      if (!b[0][0] || b[0][0].type !== 'r' || b[0][0].color !== 'b') next.castling.b.q = false;
    } else {
      b[tr][tc] = { type: m.promotion || piece.type, color: turn };
      if (piece.type === 'p' && Math.abs(tr - fr) === 2) {
        next.ep = rcToSq((fr + tr) / 2, fc);
      }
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
                for (const pr of ['q', 'r', 'b', 'n']) {
                  moves.push({ color: turn, from, to, piece: 'p', promotion: pr, flags: 'np' });
                }
              } else {
                moves.push({ color: turn, from, to, piece: 'p', flags: 'n' });
                if (r === startRow && !b[r + dir * 2][c]) {
                  moves.push({ color: turn, from, to: rcToSq(r + dir * 2, c), piece: 'p', flags: 'b' });
                }
              }
            }
            for (const dc of [-1, 1]) {
              const nc = c + dc;
              if (nc < 0 || nc >= 8) continue;
              const to = rcToSq(nr, nc);
              const target = b[nr][nc];
              if (target && target.color === opp) {
                if (nr === promoRow) {
                  for (const pr of ['q', 'r', 'b', 'n']) {
                    moves.push({ color: turn, from, to, piece: 'p', captured: target.type, promotion: pr, flags: 'cp' });
                  }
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
          // Kings can ONLY move to empty squares in Atomic (no captures)
          for (const [dr, dc] of KING_DELTAS) {
            const nr = r + dr, nc = c + dc;
            if (nr < 0 || nr >= 8 || nc < 0 || nc >= 8) continue;
            if (!b[nr][nc]) {
              moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: 'k', flags: 'n' });
            }
          }
          // Castling
          const rRow = turn === 'w' ? 7 : 0;
          if (r === rRow && c === 4 && !isAtomicKingInCheck(b, turn)) {
            if (st.castling[turn].k && !b[rRow][5] && !b[rRow][6] && b[rRow][7]?.type === 'r' && b[rRow][7]?.color === turn) {
              const kOpp = findKing(b, opp);
              const f1Safe = kingsAdjacent({ r: rRow, c: 5 }, kOpp) || !isSquareAttackedNonKing(b, rRow, 5, opp);
              if (f1Safe) {
                moves.push({ color: turn, from, to: rcToSq(rRow, 6), piece: 'k', flags: 'k' });
              }
            }
            if (st.castling[turn].q && !b[rRow][3] && !b[rRow][2] && !b[rRow][1] && b[rRow][0]?.type === 'r' && b[rRow][0]?.color === turn) {
              const kOpp = findKing(b, opp);
              const d1Safe = kingsAdjacent({ r: rRow, c: 3 }, kOpp) || !isSquareAttackedNonKing(b, rRow, 3, opp);
              if (d1Safe) {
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
              if (!t) {
                moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, flags: 'n' });
              } else {
                if (t.color === opp) {
                  moves.push({ color: turn, from, to: rcToSq(nr, nc), piece: p.type, captured: t.type, flags: 'c' });
                }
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
    const pseudo = generateAtomicPseudoMoves(st, onlySquare);
    const legal = [];
    for (const m of pseudo) {
      const next = applyAtomicMove(st, m);
      if (!findKing(next.board, turn)) continue; // Own king exploded -> illegal
      const oppAlive = Boolean(findKing(next.board, opp));
      if (oppAlive && isAtomicKingInCheck(next.board, turn)) continue;
      legal.push({ move: m, next, oppExploded: !oppAlive });
    }
    if (!withSan) return legal;

    // Build SANs (need all legal moves for disambiguation if onlySquare was set)
    const allForDisambig = onlySquare ? generateAtomicLegalMoves(st, null, false) : legal;
    for (const item of legal) {
      const m = item.move;
      let san;
      if (m.flags === 'k') san = 'O-O';
      else if (m.flags === 'q') san = 'O-O-O';
      else if (m.piece === 'p') {
        san = m.captured ? `${m.from[0]}x${m.to}` : m.to;
        if (m.promotion) san += `=${m.promotion.toUpperCase()}`;
      } else {
        const same = allForDisambig.filter(
          (o) => o.move.piece === m.piece && o.move.to === m.to && o.move.from !== m.from
        );
        let disambig = '';
        if (same.length) {
          const sameFile = same.some((o) => o.move.from[0] === m.from[0]);
          const sameRank = same.some((o) => o.move.from[1] === m.from[1]);
          if (!sameFile) disambig = m.from[0];
          else if (!sameRank) disambig = m.from[1];
          else disambig = m.from;
        }
        san = `${m.piece.toUpperCase()}${disambig}${m.captured ? 'x' : ''}${m.to}`;
      }

      if (item.oppExploded) {
        san += '#';
      } else if (isAtomicKingInCheck(item.next.board, opp)) {
        const oppReplies = generateAtomicLegalMoves(item.next, null, false);
        san += oppReplies.length === 0 ? '#' : '+';
      }
      m.san = san;
      m.uci = m.from + m.to + (m.promotion || '');
    }
    return legal;
  }

  class AtomicPosition {
    constructor(fen = START_FEN) {
      this.st = parseFenState(fen || START_FEN);
    }

    fen() { return serializeFenState(this.st); }
    turn() { return this.st.turn; }
    moveNumber() { return this.st.fullmove; }
    board() { return this.st.board.map((row) => row.map((p) => (p ? { ...p } : null))); }
    get(sq) {
      const { r, c } = sqToRC(sq);
      return this.st.board[r]?.[c] ? { ...this.st.board[r][c] } : null;
    }
    isAttacked(sq, color) {
      const { r, c } = sqToRC(sq);
      if (isSquareAttackedNonKing(this.st.board, r, c, color)) return true;
      const k = findKing(this.st.board, color);
      return Boolean(k && Math.abs(k.r - r) <= 1 && Math.abs(k.c - c) <= 1);
    }
    isCheck() {
      return isAtomicKingInCheck(this.st.board, this.st.turn);
    }
    isCheckmate() {
      const wK = findKing(this.st.board, 'w');
      const bK = findKing(this.st.board, 'b');
      if (!wK || !bK) return true;
      return this.isCheck() && generateAtomicLegalMoves(this.st, null, false).length === 0;
    }
    isStalemate() {
      const wK = findKing(this.st.board, 'w');
      const bK = findKing(this.st.board, 'b');
      if (!wK || !bK) return false;
      return !this.isCheck() && generateAtomicLegalMoves(this.st, null, false).length === 0;
    }
    isDraw() {
      if (this.isStalemate() || this.st.halfmove >= 100) return true;
      let nonKings = 0;
      for (let r = 0; r < 8; r++) {
        for (let c = 0; c < 8; c++) {
          const p = this.st.board[r][c];
          if (p && p.type !== 'k') nonKings++;
        }
      }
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
        found = legal.find((l) => l.move.san === arg.trim()) ||
          legal.find((l) => l.move.san.replace(/[+#?!]+$/, '') === norm);
      } else if (typeof arg === 'object') {
        found = legal.find(
          (l) => l.move.from === arg.from && l.move.to === arg.to &&
            (!l.move.promotion || !arg.promotion || l.move.promotion === arg.promotion)
        );
      }
      if (!found) return null;
      this.st = found.next;
      return found.move;
    }
  }

  // ---- Atomic Search Evaluator (for positions without Lichess serverAnalysis) ----
  function evalAtomicStatic(st) {
    const wK = findKing(st.board, 'w');
    const bK = findKing(st.board, 'b');
    if (!wK) return -20000;
    if (!bK) return 20000;

    let score = 0;
    for (let r = 0; r < 8; r++) {
      for (let c = 0; c < 8; c++) {
        const p = st.board[r][c];
        if (!p || p.type === 'k') continue;
        const val = ATOMIC_VALUES[p.type] || 0;
        const sign = p.color === 'w' ? 1 : -1;
        score += sign * val;

        // Threat/proximity to enemy king is huge in Atomic
        const enemyK = p.color === 'w' ? bK : wK;
        const dist = Math.max(Math.abs(r - enemyK.r), Math.abs(c - enemyK.c));
        if (dist <= 2) score += sign * (p.type === 'p' ? 20 : 45);
      }
    }
    // Slight tempo bonus
    score += st.turn === 'w' ? 15 : -15;
    return score;
  }

  function atomicAlphaBeta(st, depth, alpha, beta, maximizing) {
    const wK = findKing(st.board, 'w');
    const bK = findKing(st.board, 'b');
    if (!wK) return { score: -20000 - depth * 100, pv: [] };
    if (!bK) return { score: 20000 + depth * 100, pv: [] };
    if (depth <= 0) return { score: evalAtomicStatic(st), pv: [] };

    const legal = generateAtomicLegalMoves(st, null, false);
    if (!legal.length) {
      if (isAtomicKingInCheck(st.board, st.turn)) {
        return { score: st.turn === 'w' ? -19000 - depth * 100 : 19000 + depth * 100, pv: [] };
      }
      return { score: 0, pv: [] };
    }

    // Order captures and king-adjacent moves first
    legal.sort((a, b) => {
      if (a.oppExploded !== b.oppExploded) return a.oppExploded ? -1 : 1;
      const ac = a.move.captured ? ATOMIC_VALUES[a.move.captured] : 0;
      const bc = b.move.captured ? ATOMIC_VALUES[b.move.captured] : 0;
      return bc - ac;
    });

    let bestPv = [];
    if (maximizing) {
      let best = -Infinity;
      for (const item of legal) {
        const child = atomicAlphaBeta(item.next, depth - 1, alpha, beta, false);
        if (child.score > best) {
          best = child.score;
          bestPv = [item.move.from + item.move.to + (item.move.promotion || ''), ...child.pv];
        }
        if (best > alpha) alpha = best;
        if (alpha >= beta) break;
      }
      return { score: best, pv: bestPv };
    } else {
      let best = Infinity;
      for (const item of legal) {
        const child = atomicAlphaBeta(item.next, depth - 1, alpha, beta, true);
        if (child.score < best) {
          best = child.score;
          bestPv = [item.move.from + item.move.to + (item.move.promotion || ''), ...child.pv];
        }
        if (best < beta) beta = best;
        if (alpha >= beta) break;
      }
      return { score: best, pv: bestPv };
    }
  }

  function evaluateAtomic(fen, depth = 14) {
    const st = parseFenState(fen);
    const wK = findKing(st.board, 'w');
    const bK = findKing(st.board, 'b');
    if (!wK) return { cp: null, mate: -1, bestMove: null, pv: [] };
    if (!bK) return { cp: null, mate: 1, bestMove: null, pv: [] };

    const searchDepth = depth >= 18 ? 3 : 2;
    const legal = generateAtomicLegalMoves(st, null, false);
    if (!legal.length) {
      if (isAtomicKingInCheck(st.board, st.turn)) {
        return { cp: null, mate: st.turn === 'w' ? -1 : 1, bestMove: null, pv: [] };
      }
      return { cp: 0, mate: null, bestMove: null, pv: [] };
    }

    const maximizing = st.turn === 'w';
    const scored = [];
    for (const item of legal) {
      const uci = item.move.from + item.move.to + (item.move.promotion || '');
      if (item.oppExploded) {
        scored.push({ uci, score: maximizing ? 25000 : -25000, pv: [uci], mate: maximizing ? 1 : -1 });
        continue;
      }
      const res = atomicAlphaBeta(item.next, searchDepth - 1, -Infinity, Infinity, !maximizing);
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

  function createChess(variant = 'standard', fen = null) {
    const v = normalizeVariant(variant);
    if (v === 'chess960') return new Chess960Position(fen || START_FEN);
    if (v === 'atomic') return new AtomicPosition(fen || START_FEN);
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
    const pos = createChess(variant, startFen);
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
    normalizeVariant,
    detectVariantFromPgn,
    generateChess960Fen,
    createChess,
    parseGameMoves,
    evaluateAtomic,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ChessVariants = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
