import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';

const app = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
const base = 'https://api.chess.com/pub/player/hikaru/games';
const origin = 'https://burgeeeer.github.io';

function setup({ fetch, relay, serverOrigin = '' }) {
  const window = new EventTarget();
  window.location = { origin };
  window.postMessage = (request, target) => {
    assert.equal(target, origin);
    queueMicrotask(() => {
      const result = relay(request);
      window.dispatchEvent(Object.assign(new Event('message'), {
        source: window, origin,
        data: { source: 'chess-rf-extension', reqId: request.reqId, ...result },
      }));
    });
  };
  const client = app.slice(app.indexOf('  let extRequestId'), app.indexOf('  async function fetchLichessGamesStatic'));
  const search = app.slice(app.indexOf('  async function fetchChessComGamesStatic'), app.indexOf('  async function fetchExplorerPosition'));
  return vm.runInNewContext(`${client}\n${search}\nfetchChessComGamesStatic`, {
    window, fetch, URL, AbortSignal, setTimeout, clearTimeout,
    document: { querySelector: () => ({ content: serverOrigin }) },
  });
}

test('search works without an extension when the archive server is configured', async () => {
  const serverOrigin = 'https://archive.test';
  const urls = [];
  const search = setup({ serverOrigin, fetch: async (url) => {
    urls.push(url);
    if (url.startsWith('https://api.chess.com')) throw new TypeError('Failed to fetch');
    return Response.json(url.endsWith('/archives') ? { archives: [`${base}/2026/01`] }
      : { games: [{ rules: 'chess', pgn: 'finished', end_time: 100 }] });
  } });
  assert.equal((await search('hikaru')).length, 1);
  const path = '/pub/player/hikaru/games';
  assert.deepEqual(urls, [`${base}/archives`, `${serverOrigin}${path}/archives`, `${serverOrigin}${path}/2026/01`]);
});

test('direct search returns completed standard and chess960 games and skips unsupported variants', async () => {
  const urls = [];
  const search = setup({ fetch: async (url) => {
    urls.push(url);
    const data = url.endsWith('/archives') ? { archives: [`${base}/2026/01`] } : { games: [
      { rules: 'chess', pgn: 'finished', end_time: 100 },
      { rules: 'chess', pgn: 'unfinished' },
      { rules: 'chess960', pgn: 'variant960', end_time: 101 },
      { rules: 'bughouse', pgn: 'unsupported', end_time: 102 },
    ] };
    return new Response(JSON.stringify(data));
  } });
  const games = await search(' Hikaru ');
  assert.deepEqual(urls, [`${base}/archives`, `${base}/2026/01`]);
  assert.equal(games.length, 2);
  assert.equal(games[0].pgn, 'variant960');
  assert.equal(games[0].variant, 'chess960');
  assert.equal(games[1].pgn, 'finished');
  assert.equal(games[1].variant, 'standard');
});

test('failed direct fetch uses the extension for both archive requests', async () => {
  let directCalls = 0;
  const urls = [];
  const search = setup({
    fetch: async () => { directCalls++; throw new TypeError('Failed to fetch'); },
    relay: ({ type, url }) => {
      if (type === 'PING') return { type: 'PONG' };
      assert.equal(type, 'CHESSCOM_FETCH');
      urls.push(url);
      return { type: 'CHESSCOM_FETCH_RESULT', status: 200, data: url.endsWith('/archives')
        ? { archives: [`${base}/2026/01`] }
        : { games: [{ rules: 'chess', pgn: 'finished', end_time: 100 }] } };
    },
  });
  assert.equal((await search('hikaru')).length, 1);
  assert.equal(directCalls, 1);
  assert.deepEqual(urls, [`${base}/archives`, `${base}/2026/01`]);
});

test('extension reports Cloudflare on a monthly archive instead of returning zero games', async () => {
  const search = setup({
    fetch: async () => new Response(null, { status: 403 }),
    relay: ({ type, url }) => type === 'PING' ? { type: 'PONG' }
      : { type: 'CHESSCOM_FETCH_RESULT', ...(url.endsWith('/archives')
        ? { status: 200, data: { archives: [`${base}/2026/01`] } }
        : { error: 'challenge' }) },
  });
  await assert.rejects(search('hikaru'), /Cloudflare/);
});
