import html from '../ui/index.html';
import css from '../ui/app.css';
import script from '../ui/app.client.txt';
import icon from '../ui/icon.svg';
import touchIcon from '../ui/icon-180.png';
import bigIcon from '../ui/icon-512.png';
import masthead from '@fontsource-variable/grenze-gotisch/files/grenze-gotisch-latin-wght-normal.woff2';
import headline from '@fontsource-variable/bricolage-grotesque/files/bricolage-grotesque-latin-wght-normal.woff2';
import body from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-400-normal.woff2';
import bodyBold from '@fontsource/atkinson-hyperlegible/files/atkinson-hyperlegible-latin-700-normal.woff2';
import { TOPICS } from './feeds.js';
import * as store from './store.js';

const SECURITY = {
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

const MANIFEST = JSON.stringify({
  name: 'The Daily Riff',
  short_name: 'Daily Riff',
  start_url: '/',
  display: 'standalone',
  background_color: '#14211f',
  theme_color: '#14211f',
  icons: [
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
    { src: '/icon.svg', sizes: 'any', type: 'image/svg+xml' },
  ],
});

const FILES = {
  '/': [html, 'text/html; charset=utf-8'],
  '/app.css': [css, 'text/css; charset=utf-8'],
  '/app.js': [script, 'text/javascript; charset=utf-8'],
  '/icon.svg': [icon, 'image/svg+xml'],
  '/icon-180.png': [touchIcon, 'image/png'],
  '/icon-512.png': [bigIcon, 'image/png'],
  '/manifest.webmanifest': [MANIFEST, 'application/manifest+json'],
  '/fonts/masthead.woff2': [masthead, 'font/woff2'],
  '/fonts/headline.woff2': [headline, 'font/woff2'],
  '/fonts/body.woff2': [body, 'font/woff2'],
  '/fonts/body-bold.woff2': [bodyBold, 'font/woff2'],
};

const LOCKED = `The Daily Riff is locked.

It only opens behind Cloudflare Access, because some feeds allow personal use only.
In the Cloudflare dashboard, open this Worker, turn on Access and allow your own email address.
`;

const json = (data, status = 200) => Response.json(data, { status, headers: { ...SECURITY, 'cache-control': 'no-store' } });

async function api(request, env, path) {
  const now = Date.now();
  const db = env.DB;
  if (request.method === 'GET') {
    if (path === '/api/today') return json({ ...(await store.today(db, now)), topics: TOPICS });
    if (path === '/api/saved') return json({ stories: await store.saved(db), topics: TOPICS });
    if (path === '/api/feeds') return json({ feeds: await store.feedHealth(db) });
    return json({ error: 'Not found' }, 404);
  }
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  // Another site cannot send this header without a CORS preflight, which is never granted.
  if (request.headers.get('x-riff') !== '1') return json({ error: 'Forbidden' }, 403);
  if (path === '/api/warm') return json({ fetched: await store.fetchNextFeed(db, now, { onlyNew: true }) });
  if (path === '/api/encore') return json({ ...(await store.encore(db, now)), topics: TOPICS });
  if (path === '/api/save' || path === '/api/open') {
    const input = await request.json().catch(() => null);
    if (!Number.isSafeInteger(input?.id)) return json({ error: 'Bad request' }, 400);
    if (path === '/api/open') {
      await store.setOpened(db, input.id, now);
      return json({ ok: true });
    }
    if (typeof input.saved !== 'boolean') return json({ error: 'Bad request' }, 400);
    return (await store.setSaved(db, input.id, input.saved, now)) ? json({ ok: true }) : json({ error: 'Not found' }, 404);
  }
  return json({ error: 'Not found' }, 404);
}

export default {
  async fetch(request, env, ctx) {
    // Fail closed: no Access sign-in, no app.
    if (!ctx.access) return new Response(LOCKED, { status: 403, headers: { ...SECURITY, 'content-type': 'text/plain; charset=utf-8' } });
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/api/')) {
      try {
        return await api(request, env, pathname);
      } catch (error) {
        console.error(error);
        return json({ error: 'Something went wrong' }, 500);
      }
    }
    const file = FILES[pathname];
    if (!file) return new Response('Not found', { status: 404, headers: SECURITY });
    const keep = pathname.startsWith('/fonts/') ? 'private, max-age=31536000, immutable' : 'private, no-cache';
    return new Response(file[0], { headers: { ...SECURITY, 'content-type': file[1], 'cache-control': keep } });
  },

  async scheduled(event, env) {
    const time = new Date(event.scheduledTime);
    // 17:00 UTC is 3 am in Brisbane, an hour before the new edition.
    if (time.getUTCHours() === 17 && time.getUTCMinutes() === 0) await store.prune(env.DB, event.scheduledTime);
    else await store.fetchNextFeed(env.DB, event.scheduledTime);
  },
};
