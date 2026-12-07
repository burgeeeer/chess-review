import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../api/worker.mjs';

const url = 'https://archives.test/pub/player/hikaru/games/archives';

test('only forwards public archive paths to Chess.com, without credentials', async (t) => {
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({ archives: [] }));
  assert.equal((await worker.fetch(new Request(`${url}?target=example.org`))).status, 404);
  assert.equal((await worker.fetch(new Request('https://archives.test/pub/player/hikaru'))).status, 404);
  assert.equal((await worker.fetch(new Request(url, { method: 'POST' }))).status, 405);
  assert.equal(fetch.mock.callCount(), 0);
  const response = await worker.fetch(new Request(url, { headers: { Cookie: 'test=secret' } }));
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://burgeeeer.github.io');
  assert.deepEqual(await response.json(), { archives: [] });
  const [upstream, options] = fetch.mock.calls[0].arguments;
  assert.equal(upstream, 'https://api.chess.com/pub/player/hikaru/games/archives');
  assert.equal(options.redirect, 'manual');
  assert.equal(new Headers(options.headers).get('Cookie'), null);
});

test('does not serve a Cloudflare challenge as an archive', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>challenge</html>', {
    status: 403, headers: { 'Content-Type': 'text/html' },
  }));
  assert.equal((await worker.fetch(new Request(url))).status, 502);
});

test('monthly response retains only the latest 20 completed supported games with compact PGNs', async (t) => {
  const games = Array.from({ length: 20 }, (_, i) => ({
    uuid: String(i), rules: 'chess', end_time: i + 1, pgn: '1. e4 {[%clk 0:05:00]} e5 1-0', unused: 'discard',
  }));
  games.push({ uuid: '20', rules: 'chess960', pgn: '1. e4 e5 1-0', end_time: 21 });
  games.push({ rules: 'chess', pgn: '*' }, { rules: 'bughouse', pgn: '1-0', end_time: 22 });
  t.mock.method(globalThis, 'fetch', async () => Response.json({ games }));
  const response = await worker.fetch(new Request(url.replace(/\/archives$/, '/2026/12')));
  const data = await response.json();
  assert.equal(data.games.length, 20);
  assert.equal(data.games[0].uuid, '1');
  assert.equal(data.games[0].pgn, '1. e4 e5 1-0');
  assert.equal(data.games[0].unused, undefined);
  assert.equal(data.games[19].rules, 'chess960');
});
