import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
require('../web/vendor/chess.js');
const variants = require('../web/variants.js');
globalThis.ChessVariants = variants;
const classifier = require('../web/classifier.js');

test('Chess960 Scharnagl 518 produces standard back rank with Shredder castling', () => {
  const fen = variants.generateChess960Fen(518);
  assert.equal(fen, 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w HAha - 0 1');
});

test('Chess960 parses Shredder-FEN, O-O, O-O-O, and UCI king-takes-rook moves', () => {
  const pgn = `[Variant "Chess960"]
[SetUp "1"]
[FEN "rkqbnnbr/pppppppp/8/8/8/8/PPPPPPPP/RKQBNNBR w HAha - 0 1"]

1. d4 d5 2. e3 e6 3. Qd2 Qd7 4. Be2 Be7 5. O-O-O Nd6 1-0`;

  const parsed = variants.parseGameMoves({ pgn });
  assert.equal(parsed.variant, 'chess960');
  assert.equal(parsed.sans.length, 10);
  assert.equal(parsed.sans[8], 'O-O-O');

  // Verify white king landed on c1 and rook on d1
  const afterWhiteCastle = variants.createChess('chess960', parsed.fens[9]);
  assert.equal(afterWhiteCastle.get('c1')?.type, 'k');
  assert.equal(afterWhiteCastle.get('d1')?.type, 'r');

  // Verify UCI castling (king-to-rook) works
  const beforeWhiteCastle = variants.createChess('chess960', parsed.fens[8]);
  const uciMove = beforeWhiteCastle.move({ from: 'b1', to: 'a1' });
  assert.equal(uciMove?.san, 'O-O-O');
  assert.equal(uciMove?.uci, 'b1a1');
});

test('Atomic chess explodes adjacent non-pawns, preserves pawns, and wins on king explosion', () => {
  const pos = variants.createChess('atomic');
  assert.ok(pos.move('Nf3'));
  assert.ok(pos.move('f6'));
  assert.ok(pos.move('Ne5'));
  assert.ok(pos.move('g5'));
  // Nxd7# explodes d7 pawn, e5 knight, and adjacent e8 king!
  const winMove = pos.move('Nxd7');
  assert.ok(winMove);
  assert.equal(winMove.san, 'Nxd7#');
  assert.equal(pos.isCheckmate(), true);
  // Adjacent pawns on c7 and e7 survive
  assert.equal(pos.get('c7')?.type, 'p');
  assert.equal(pos.get('e7')?.type, 'p');
  // Black king on e8 exploded
  assert.equal(pos.get('e8'), null);
});

test('Atomic chess allows adjacent kings and forbids king captures', () => {
  const pos = variants.createChess('atomic', '4k3/8/8/4K3/8/8/8/8 w - - 0 1');
  assert.ok(pos.move('Ke6'));
  // Kings are on e6 and e8 (not adjacent yet), now black moves Ke7 -> adjacent!
  assert.ok(pos.move('Ke7'));
  assert.equal(pos.isCheck(), false);

  // Kings cannot capture
  const capTest = variants.createChess('atomic', '4k3/8/8/4K3/4p3/8/8/8 w - - 0 1');
  const legal = capTest.moves({ square: 'e5', verbose: true });
  assert.equal(legal.some((m) => m.to === 'e4'), false);
});

test('Atomic evaluator finds immediate explosion mate-in-1', () => {
  const pos = variants.createChess('atomic');
  pos.move('Nf3');
  pos.move('f6');
  pos.move('Ne5');
  pos.move('g5');
  const ev = variants.evaluateAtomic(pos.fen(), 14);
  assert.equal(ev.bestMove, 'e5d7');
  assert.equal(ev.mate, 1);
});

test('classifier.analyzeGame works on Chess960 and Atomic games', () => {
  const pgn960 = `[Variant "Chess960"]
[SetUp "1"]
[FEN "rkqbnnbr/pppppppp/8/8/8/8/PPPPPPPP/RKQBNNBR w HAha - 0 1"]

1. d4 d5 2. e3 e6 3. Qd2 Qd7 4. Be2 Be7 5. O-O-O`;
  const p960 = variants.parseGameMoves({ pgn: pgn960 });
  const evals960 = p960.fens.map(() => ({ cp: 20, mate: null, bestMove: 'd2d4', pv: ['d2d4'] }));
  const r960 = classifier.analyzeGame({
    Chess: globalThis.Chess,
    variant: 'chess960',
    startFen: p960.startFen,
    sans: p960.sans,
    evals: evals960,
    lang: 'ru',
  });
  assert.equal(r960.moves.length, 9);
  assert.equal(r960.moves[8].san, 'O-O-O');

  const pAtomic = variants.parseGameMoves({
    variant: 'atomic',
    pgn: `[Variant "Atomic"]\n\n1. Nf3 f6 2. Ne5 g5 3. Nxd7# 1-0`,
  });
  const evalsAtomic = pAtomic.fens.map((f) => variants.evaluateAtomic(f, 10));
  const rAtomic = classifier.analyzeGame({
    Chess: globalThis.Chess,
    variant: 'atomic',
    startFen: pAtomic.startFen,
    sans: pAtomic.sans,
    evals: evalsAtomic,
    lang: 'ru',
  });
  assert.equal(rAtomic.moves.length, 5);
  assert.equal(rAtomic.moves[4].category, 'best');
});

test('Crazyhouse tracks captured pieces in pocket and allows piece drops', () => {
  const pos = variants.createChess('crazyhouse');
  assert.ok(pos.move('e4'));
  assert.ok(pos.move('d5'));
  assert.ok(pos.move('exd5'));
  // White captured a pawn, so White can drop P@e5
  assert.equal(pos.hand.w.p, 1);
  assert.ok(pos.move('Nf6'));
  const drop = pos.move('P@e5');
  assert.ok(drop);
  assert.equal(drop.san, 'P@e5');
  assert.equal(pos.get('e5')?.type, 'p');
  assert.equal(pos.hand.w.p, 0);
});

test('Antichess enforces mandatory captures and wins on 0 pieces', () => {
  const pos = variants.createChess('antichess');
  assert.ok(pos.move('e3'));
  assert.ok(pos.move('b5'));
  const legal = pos.moves();
  assert.deepEqual(legal, ['Bxb5']);

  const endPos = variants.createChess('antichess', '8/8/8/8/8/8/1p6/K7 w - - 0 1');
  assert.ok(endPos.move('Kxb2'));
  // White has 1 piece (king), Black has 0 pieces -> Black wins immediately!
  assert.equal(endPos.isCheckmate(), true);
});

test('Horde, King of the Hill, Racing Kings, and Three-check rules work', () => {
  // Horde (including 1st-rank 2-square pawn push when rank 2 is empty)
  const horde = variants.createChess('horde');
  assert.equal(horde.moves().length, 8);
  const hordeRank1 = variants.createChess('horde', '4k3/8/8/8/8/8/8/3P4 w - - 0 1');
  assert.ok(hordeRank1.move('d3'));
  const hordeEnd = variants.createChess('horde', '4k3/8/8/8/8/8/8/8 w - - 0 1');
  assert.equal(hordeEnd.isCheckmate(), true);

  // King of the Hill
  const koth = variants.createChess('kingOfTheHill', '4k3/8/8/8/8/4K3/8/8 w - - 0 1');
  assert.ok(koth.move('Ke4'));
  assert.equal(koth.isCheckmate(), true);

  // Racing Kings: checks are illegal, reaching rank 8 wins
  const rk = variants.createChess('racingKings');
  assert.equal(rk.moves().some((s) => s.includes('+')), false);
  const rkWin = variants.createChess('racingKings', '8/4K3/8/8/8/8/8/4k3 w - - 0 1');
  assert.ok(rkWin.move('Ke8'));
  // Black cannot reach rank 8 in 1 move, so on next check or after Black move White wins
  assert.ok(rkWin.move('Kf2'));
  assert.equal(rkWin.isCheckmate(), true);

  // Three-check: 3rd check ends game
  const tc = variants.createChess('threeCheck', '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1 +2+0');
  assert.ok(tc.move('Qe7'));
  assert.equal(tc.isCheckmate(), true);
});

