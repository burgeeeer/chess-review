const archivePath = /^\/pub\/player\/[a-z0-9_-]{1,50}\/games\/(?:archives|\d{4}\/(?:0[1-9]|1[0-2]))$/;
const siteOrigin = 'https://burgeeeer.github.io';

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const headers = {
      'Access-Control-Allow-Origin': siteOrigin,
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    };
    const error = (status, message) => Response.json({ error: message }, { status, headers });
    if (request.method !== 'GET') return error(405, 'Only GET is supported');
    if (url.search || !archivePath.test(url.pathname)) return error(404, 'Unknown archive endpoint');

    try {
      const upstream = await fetch(`https://api.chess.com${url.pathname}`, {
        headers: { Accept: 'application/json', 'User-Agent': 'ChessReview/1.0 (https://github.com/burgeeeer/chess-review)' },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok || !/^application\/json\b/i.test(upstream.headers.get('Content-Type') || '')) {
        await upstream.body?.cancel();
        if (upstream.status === 404) return error(404, 'Archive not found');
        if (upstream.status === 429) return error(429, 'Chess.com rate limit');
        return error(502, 'Chess.com archive unavailable');
      }
      return new Response(upstream.body, { headers: { ...headers, 'Cache-Control': 'public, max-age=300' } });
    } catch {
      return error(502, 'Chess.com archive unavailable');
    }
  },
};
