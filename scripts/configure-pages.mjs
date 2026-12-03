import { readFile, writeFile } from 'node:fs/promises';

const configured = process.env.CHESSCOM_API_ORIGIN?.trim();
if (configured) {
  const url = new URL(configured);
  if (!/^https:\/\/[a-z0-9.-]+\/?$/i.test(configured) || url.protocol !== 'https:') {
    throw new Error('CHESSCOM_API_ORIGIN must be an HTTPS origin without a path');
  }
  const index = new URL('../web/index.html', import.meta.url);
  const html = await readFile(index, 'utf8');
  await writeFile(index, html
    .replace('name="chesscom-api-origin" content=""', `name="chesscom-api-origin" content="${url.origin}"`)
    .replace("connect-src 'self' ", `connect-src 'self' ${url.origin} `));
}
