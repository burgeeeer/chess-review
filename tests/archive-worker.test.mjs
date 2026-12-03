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
  assert.equal(options.redirect, 'error');
  assert.equal(new Headers(options.headers).get('Cookie'), null);
});

test('does not serve a Cloudflare challenge as an archive', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => new Response('<html>challenge</html>', {
    status: 403, headers: { 'Content-Type': 'text/html' },
  }));
  assert.equal((await worker.fetch(new Request(url))).status, 502);
});
