import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { parseFeed, cleanUrl } from '../src/parse.js';
import { editionDay, pickStories } from '../src/edition.js';
import { FEEDS, TOPICS } from '../src/feeds.js';
import * as store from '../src/store.js';

const NOW = Date.parse('2027-01-01T02:00:00Z');
const MINUTE = 60e3;
const DAY = 864e5;

// Just enough of the D1 interface to run the real SQL against SQLite.
function d1() {
  const db = new DatabaseSync(':memory:');
  const prepare = (sql, args = []) => {
    const numbered = Object.fromEntries(args.map((a, i) => [`?${i + 1}`, a]));
    const run = (method) => (/\?\d/.test(sql) ? db.prepare(sql)[method](numbered) : db.prepare(sql)[method](...args));
    return {
      bind: (...next) => prepare(sql, next),
      first: async () => run('get') ?? null,
      all: async () => ({ results: run('all').map((r) => ({ ...r })) }),
      run: async () => ({ meta: { changes: Number(run('run').changes) } }),
    };
  };
  return { prepare, batch: async (list) => { for (const s of list) await s.run(); }, raw: db };
}

const rss = (items) => `<?xml version="1.0"?><rss><channel><title>Feed</title>${items.join('')}</channel></rss>`;
const item = (title, { url = `https://example.com/${encodeURIComponent(title)}`, at = NOW - 3600e3, extra = '' } = {}) =>
  `<item><title>${title}</title><link>${url}</link><description>About ${title}</description><pubDate>${new Date(at).toUTCString()}</pubDate>${extra}</item>`;
const feed = { id: 'x', source: 'X', topic: 'tech', url: 'https://example.com/feed' };

test('reads RSS with CDATA, markup, entities and tracking links', () => {
  const [story] = parseFeed(
    rss([`<item><title><![CDATA[Bolts &amp; <b>nuts</b>]]></title><atom:link href="https://no.example/"/><link>https://example.com/a?utm_source=rss&amp;id=2#top</link>
      <description>&lt;p&gt;It&amp;#8217;s &lt;em&gt;here&lt;/em&gt;.&lt;/p&gt;&lt;p&gt;The post Bolts appeared first on X.&lt;/p&gt;</description><pubDate>Thu, 31 Dec 2026 10:00:00 +1000</pubDate></item>`]),
    feed, NOW);
  assert.deepEqual(story, { url: 'https://example.com/a?id=2', title: 'Bolts & nuts', summary: 'It’s here .', source: 'X', topic: 'tech', published: Date.parse('2026-12-31T00:00:00Z') });
});

test('reads Atom and prefers the alternate link', () => {
  const [story] = parseFeed(`<feed><link href="https://example.com/"/><entry><title type="html">Hi</title><link rel="self" href="https://example.com/self"/><link rel="alternate" href="/hi"/><updated>2026-12-31T00:00:00Z</updated><summary>Yo</summary></entry></feed>`, feed, NOW);
  assert.equal(story.url, 'https://example.com/hi');
  assert.equal(story.summary, 'Yo');
});

test('rejects unsafe links and survives broken feeds', () => {
  assert.equal(cleanUrl('javascript:alert(1)', 'https://example.com'), null);
  assert.deepEqual(parseFeed(rss([item('Bad', { url: 'javascript:alert(1)' })]), feed, NOW), []);
  assert.deepEqual(parseFeed('<html>blocked</html>', feed, NOW), []);
  assert.deepEqual(parseFeed('<rss><item><title>Cut off', feed, NOW), []);
});

test('future dates are treated as now', () => {
  assert.equal(parseFeed(rss([item('Soon', { at: NOW + DAY })]), feed, NOW)[0].published, NOW);
});

test('Quanta maths stories go to mathematics, and Google News names the real source', () => {
  const quanta = FEEDS.find((f) => f.id === 'quanta');
  const topics = parseFeed(rss([item('Primes', { extra: '<category><![CDATA[Mathematics]]></category>' }), item('Cells', { extra: '<category>Biology</category>' })]), quanta, NOW).map((s) => s.topic);
  assert.deepEqual(topics, ['maths', 'tech']);
  const google = FEEDS.find((f) => f.google);
  const [story] = parseFeed(rss([item('New gifted program - The Age', { extra: '<source url="https://x">The Age</source>' })]), google, NOW);
  assert.equal(story.title, 'New gifted program');
  assert.equal(story.source, 'The Age');
  assert.equal(story.summary, '');
});

test('every feed has a known topic and a unique id', () => {
  assert.equal(new Set(FEEDS.map((f) => f.id)).size, FEEDS.length);
  for (const f of FEEDS) assert.ok(TOPICS[f.topic], f.id);
});

test('a new edition starts at 4 am in Brisbane', () => {
  assert.equal(editionDay(Date.parse('2027-01-01T17:59:00Z')), '2027-01-01');
  assert.equal(editionDay(Date.parse('2027-01-01T18:00:00Z')), '2027-01-02');
});

test('an edition spreads across topics, drops repeats and varies by day', () => {
  const topics = Object.keys(TOPICS);
  const pool = topics.flatMap((topic) => [1, 2, 3].map((n) => ({ id: `${topic}${n}`, topic, title: n === 3 ? 'Same story everywhere' : `${topic} ${n}` })));
  const monday = pickStories(pool, { day: '2027-01-04', size: 12, topics });
  assert.equal(new Set(monday.map((s) => s.topic)).size, 12);
  assert.deepEqual(monday, pickStories(pool, { day: '2027-01-04', size: 12, topics }));
  assert.notDeepEqual(monday, pickStories(pool, { day: '2027-01-05', size: 12, topics }));
  const all = pickStories(pool, { day: '2027-01-04', size: 99, topics });
  assert.equal(all.filter((s) => s.title === 'Same story everywhere').length, 1);
});

async function warmed(now = NOW) {
  const db = d1();
  let n = 0;
  const fetcher = async () => new Response(rss(Array.from({ length: 5 }, () => item(`Story ${++n}`))));
  while (await store.fetchNextFeed(db, now, { onlyNew: true, fetcher }));
  return db;
}

test('warms up, then freezes one edition for the day with a single encore', async () => {
  const empty = d1();
  assert.deepEqual({ ...(await store.today(empty, NOW)).warming }, { total: FEEDS.length, done: 0 });

  const db = await warmed();
  const first = await store.today(db, NOW);
  assert.equal(first.stories.length, 12);
  await store.fetchNextFeed(db, NOW + 31 * MINUTE, { fetcher: async () => new Response(rss([item('Brand new', { at: NOW + 30 * MINUTE })])) });
  const ids = (e) => e.stories.map((s) => s.id);
  assert.deepEqual(ids(await store.today(db, NOW + 32 * MINUTE)), ids(first));

  const more = await store.encore(db, NOW);
  assert.equal(more.stories.length, 18);
  assert.equal(new Set(ids(more)).size, 18);
  assert.deepEqual(ids(await store.encore(db, NOW)), ids(more));

  const tomorrow = await store.today(db, NOW + DAY);
  assert.ok(tomorrow.stories.length > 0);
  assert.ok(ids(tomorrow).every((id) => !ids(more).includes(id)));
});

test('saved stories outlive the clean-up', async () => {
  const db = await warmed();
  const [a, b] = (await store.today(db, NOW)).stories;
  assert.equal(await store.setSaved(db, a.id, true, NOW), true);
  assert.equal(await store.setSaved(db, 999999, true, NOW), false);
  await store.prune(db, NOW + 61 * DAY);
  assert.deepEqual((await store.saved(db)).map((s) => s.id), [a.id]);
  assert.equal(db.raw.prepare('SELECT COUNT(*) AS n FROM stories WHERE id = ?').get(b.id).n, 0);
});

test('a source that refuses is left alone for longer each time', async () => {
  const db = d1();
  const refuse = async () => new Response('no', { status: 403 });
  const { id } = await store.fetchNextFeed(db, NOW, { fetcher: refuse });
  const wait = () => db.raw.prepare('SELECT next_at, fails, error FROM feeds WHERE id = ?').get(id);
  assert.deepEqual({ ...wait() }, { next_at: NOW + 60 * MINUTE, fails: 1, error: 'HTTP 403' });
  db.raw.prepare('UPDATE feeds SET fails = 10, next_at = -1 WHERE id = ?').run(id);
  await store.fetchNextFeed(db, NOW, { fetcher: refuse });
  assert.equal(wait().next_at, NOW + DAY);
});

test('sends the saved ETag and keeps it after a 304', async () => {
  const db = d1();
  await store.fetchNextFeed(db, NOW, { fetcher: async () => new Response(rss([item('One')]), { headers: { etag: '"v1"' } }) });
  db.raw.prepare('UPDATE feeds SET next_at = -1 WHERE etag IS NOT NULL').run();
  let sent;
  await store.fetchNextFeed(db, NOW, { fetcher: async (url, init) => { sent = init.headers; return new Response(null, { status: 304 }); } });
  assert.equal(sent['if-none-match'], '"v1"');
  assert.equal(db.raw.prepare('SELECT etag FROM feeds WHERE etag IS NOT NULL').get().etag, '"v1"');
});

test('giveaways and off-topic search results are dropped without marking the feed as broken', async () => {
  const vette = FEEDS.find((f) => f.id === 'vette-c2');
  assert.deepEqual(parseFeed(rss([item('LAST CHANCE! Win Two Corvettes'), item('A 1967 convertible restored')]), vette, NOW).map((s) => s.title), ['A 1967 convertible restored']);
  const google = FEEDS.find((f) => f.google);
  assert.equal(parseFeed(rss([item('Local football results')]), google, NOW).length, 0);
  const db = d1();
  await store.prepare(db);
  db.raw.prepare("UPDATE feeds SET next_at = -1 WHERE id = 'gn-gifted'").run();
  assert.deepEqual(await store.fetchNextFeed(db, NOW, { fetcher: async () => new Response(rss([item('Local football results')])) }), { id: 'gn-gifted', added: 0 });
  assert.equal(db.raw.prepare("SELECT next_at FROM feeds WHERE id = 'gn-gifted'").get().next_at, NOW + 6 * 60 * MINUTE);
});
