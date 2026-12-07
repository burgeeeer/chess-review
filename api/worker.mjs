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
        redirect: 'manual',
        signal: AbortSignal.timeout(8000),
      });
      if (!upstream.ok || !/^application\/json\b/i.test(upstream.headers.get('Content-Type') || '')) {
        await upstream.body?.cancel();
        if (upstream.status === 404) return error(404, 'Archive not found');
        if (upstream.status === 429) return error(429, 'Chess.com rate limit');
        return error(502, upstream.headers.get('cf-mitigated') === 'challenge'
          ? 'Chess.com returned a Cloudflare challenge'
          : `Chess.com did not return an archive (HTTP ${upstream.status})`);
      }
      const data = await upstream.json();
      if (url.pathname.endsWith('/archives') && Array.isArray(data.archives)) {
        return Response.json({ archives: data.archives }, { headers: { ...headers, 'Cache-Control': 'public, max-age=300' } });
      }
      if (!Array.isArray(data.games)) return error(502, 'Invalid Chess.com archive');
      const supportedRules = new Set(['chess', 'chess960', 'crazyhouse', 'kingofthehill', 'threecheck', 'oddschess', 'atomic']);
      const games = data.games.filter(g => supportedRules.has(g.rules) && g.end_time > 0 && g.pgn).slice(-20)
        .map(({ uuid, rules, url, end_time, time_class, time_control, white, black, pgn }) => ({
          uuid, rules, url, end_time, time_class, time_control, white, black,
          pgn: pgn.replace(/\s*\{\s*\[%clk [\d:.]+\]\s*\}/g, ''),
        }));
      return Response.json({ games }, { headers: { ...headers, 'Cache-Control': 'public, max-age=300' } });
    } catch (err) {
      console.warn('Chess.com archive fetch failed:', err.name, err.message);
      return error(502, 'Chess.com archive unavailable');
    }
  },
};
