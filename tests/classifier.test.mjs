import test from 'node:test';
import assert from 'node:assert/strict';
import classifier from '../web/classifier.js';
import '../web/vendor/chess.js';

test('evaluation converts centipawns to readable scores', () => {
  assert.equal(classifier.formatEvalText({ cp: 125 }), '+1.3');
  assert.equal(classifier.formatEvalText({ cp: -80 }), '-0.8');
  assert.equal(classifier.formatEvalText({ cp: 0 }), '0.0');
});

test('mate evaluations are formatted', () => {
  assert.equal(classifier.formatEvalText({ mate: 3 }), '+M3');
  assert.equal(classifier.formatEvalText({ mate: -2 }), '-M2');
  assert.equal(classifier.formatEvalText({ mate: 0 }), '-M0');
});

test('win probability stays bounded and handles mate', () => {
  assert.equal(classifier.evalToWinPercent({ cp: 0 }, 'w'), 50);
  assert.equal(classifier.evalToWinPercent({ mate: 4 }, 'w'), 100);
  assert.equal(classifier.evalToWinPercent({ mate: -4 }, 'w'), 0);
  assert.equal(classifier.evalToWinPercent({ mate: 4 }, 'b'), 0);
  assert.ok(classifier.evalToWinPercent({ cp: 100000 }, 'w') <= 100);
});

test('move accuracy decreases with larger loss and is bounded', () => {
  assert.equal(classifier.moveAccuracyFromLoss(0), 100);
  assert.ok(classifier.moveAccuracyFromLoss(10) < classifier.moveAccuracyFromLoss(2));
  assert.equal(classifier.moveAccuracyFromLoss(1000), 0);
});

test('classifier exposes stable move categories', () => {
  assert.deepEqual(classifier.CATEGORY_ORDER, [
    'brilliant', 'great', 'best', 'excellent', 'good', 'book',
    'inaccuracy', 'mistake', 'miss', 'blunder'
  ]);
  for (const category of classifier.CATEGORY_ORDER) {
    assert.ok(classifier.CATEGORIES[category], `missing category: ${category}`);
  }
});

test('book comments distinguish development and captures in both languages', () => {
  const sans = ['e4', 'd5', 'exd5', 'Nf6'];
  const evals = Array.from({ length: sans.length + 1 }, () => ({ cp: 0, isBook: true }));
  for (const lang of ['ru', 'en']) {
    const { moves } = classifier.analyzeGame({ Chess: globalThis.Chess, sans, evals, lang });
    assert.equal(moves[2].category, 'book');
    assert.match(moves[2].comment, /exd5/);
    assert.match(moves[3].comment, lang === 'ru' ? /развивает/ : /develops/);
    assert.notEqual(moves[2].comment, moves[3].comment);
  }
});

test('analyzeGame returns rounded gameRating and per-phase accuracy', () => {
  const sans = ['e4', 'e5', 'Nf3', 'Nc6'];
  const evals = Array.from({ length: sans.length + 1 }, () => ({ cp: 15 }));
  const res = classifier.analyzeGame({
    Chess: globalThis.Chess,
    sans,
    evals,
    whiteElo: 1200,
    blackElo: 1200,
    result: '1-0',
  });
  assert.equal(res.gameRating.w % 50, 0);
  assert.equal(res.gameRating.b % 50, 0);
  assert.ok(res.gameRating.w > res.gameRating.b);
  assert.ok(res.phases.opening.w >= 90);
  assert.equal(res.phases.endgame.w, null);
  assert.equal(res.phases.endgame.b, null);
});
