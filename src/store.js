import { FEEDS, TOPICS } from './feeds.js';
import { parseFeed } from './parse.js';
import { EDITION_SIZE, ENCORE_SIZE, editionDay, pickStories } from './edition.js';

const MINUTE = 60e3;
const DAY = 24 * 60 * MINUTE;
const POLL_EVERY = 30 * MINUTE;
const KEEP_DAYS = 60;
const MAX_FEED_CHARS = 3_000_000;
// Generic on purpose: it says what this is without naming who runs it.
const USER_AGENT = 'DailyRiff/0.1 (personal feed reader)';

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS feeds (
    id TEXT PRIMARY KEY, next_at INTEGER NOT NULL DEFAULT 0, attempted_at INTEGER, ok_at INTEGER,
    etag TEXT, modified TEXT, fails INTEGER NOT NULL DEFAULT 0, error TEXT)`,
  `CREATE TABLE IF NOT EXISTS stories (
    id INTEGER PRIMARY KEY, url TEXT NOT NULL UNIQUE, title TEXT NOT NULL, summary TEXT NOT NULL,
    source TEXT NOT NULL, topic TEXT NOT NULL, published INTEGER NOT NULL, fetched INTEGER NOT NULL,
    saved_at INTEGER, opened_at INTEGER)`,
  'CREATE INDEX IF NOT EXISTS stories_topic ON stories (topic, published)',
  'CREATE INDEX IF NOT EXISTS stories_saved ON stories (saved_at) WHERE saved_at IS NOT NULL',
  `CREATE TABLE IF NOT EXISTS edition (
    day TEXT NOT NULL, position INTEGER NOT NULL, helping INTEGER NOT NULL, story_id INTEGER NOT NULL,
    PRIMARY KEY (day, position), UNIQUE (day, story_id))`,
  'CREATE INDEX IF NOT EXISTS edition_story ON edition (story_id)',
];

const ready = new WeakMap();

// Creates tables and lines the feeds table up with feeds.js, once per Worker instance.
export function prepare(db) {
  if (!ready.has(db)) {
    const ids = JSON.stringify(FEEDS.map((f) => f.id));
    const setup = db.batch([
      ...SCHEMA.map((sql) => db.prepare(sql)),
      db.prepare('INSERT OR IGNORE INTO feeds (id) SELECT value FROM json_each(?)').bind(ids),
      db.prepare('DELETE FROM feeds WHERE id NOT IN (SELECT value FROM json_each(?))').bind(ids),
    ]);
    ready.set(db, setup);
    setup.catch(() => ready.delete(db));
  }
  return ready.get(db);
}

// Fetches the one feed that has waited longest. Claiming it first means two runs never
// fetch the same feed, and a feed that crashes a run is not retried straight away.
export async function fetchNextFeed(db, now, { onlyNew = false, fetcher = fetch } = {}) {
  await prepare(db);
  const row = await db
    .prepare(
      `UPDATE feeds SET next_at = ?1, attempted_at = ?2 WHERE id = (
         SELECT id FROM feeds WHERE next_at <= ?2 ${onlyNew ? 'AND attempted_at IS NULL' : ''}
         ORDER BY next_at, rowid LIMIT 1) RETURNING *`,
    )
    .bind(now + POLL_EVERY, now)
    .first();
  if (!row) return null;
  const feed = FEEDS.find((f) => f.id === row.id);

  try {
    const headers = { 'user-agent': USER_AGENT, accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, */*;q=0.5' };
    if (row.etag) headers['if-none-match'] = row.etag;
    if (row.modified) headers['if-modified-since'] = row.modified;
    const response = await fetcher(feed.url, { headers, signal: AbortSignal.timeout(15000) });
    let added = 0;
    if (response.status !== 304) {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const xml = (await response.text()).slice(0, MAX_FEED_CHARS);
      const stories = parseFeed(xml, feed, now);
      // A feed can be healthy and still have every story filtered out.
      if (!stories.length && !/<(item|entry)[\s>]/.test(xml)) throw new Error('No stories found in the feed');
      const fresh = stories.filter((s) => s.published > now - TOPICS[s.topic].maxAgeDays * DAY);
      const result = await db
        .prepare(
          `INSERT OR IGNORE INTO stories (url, title, summary, source, topic, published, fetched)
           SELECT value->>'url', value->>'title', value->>'summary', value->>'source', value->>'topic', value->>'published', ?2
           FROM json_each(?1)`,
        )
        .bind(JSON.stringify(fresh), now)
        .run();
      added = result.meta.changes;
    }
    await db
      .prepare('UPDATE feeds SET ok_at = ?2, fails = 0, error = NULL, etag = ?3, modified = ?4, next_at = ?5 WHERE id = ?1')
      .bind(feed.id, now, response.headers.get('etag') ?? (response.status === 304 ? row.etag : null), response.headers.get('last-modified') ?? (response.status === 304 ? row.modified : null), now + (feed.everyHours ? feed.everyHours * 60 * MINUTE : POLL_EVERY))
      .run();
    return { id: feed.id, added };
  } catch (error) {
    // Back off: 1 hour, 2 hours, 4 hours, up to once a day for a source that keeps refusing.
    const fails = row.fails + 1;
    const wait = Math.min(DAY, POLL_EVERY * 2 ** fails);
    const message = String(error?.message ?? error).slice(0, 200);
    await db.prepare('UPDATE feeds SET fails = ?2, error = ?3, next_at = ?4 WHERE id = ?1').bind(feed.id, fails, message, now + wait).run();
    console.warn(`Feed ${feed.id} failed: ${message}`);
    return { id: feed.id, error: message };
  }
}

export async function prune(db, now) {
  await prepare(db);
  await db.batch([
    db.prepare('DELETE FROM stories WHERE fetched < ? AND saved_at IS NULL').bind(now - KEEP_DAYS * DAY),
    db.prepare('DELETE FROM edition WHERE day < ?').bind(editionDay(now - KEEP_DAYS * DAY)),
  ]);
}

const PUBLIC = 's.id, s.url, s.title, s.summary, s.source, s.topic, s.published, s.saved_at IS NOT NULL AS saved, s.opened_at IS NOT NULL AS opened';

async function readEdition(db, day) {
  const { results } = await db
    .prepare(`SELECT ${PUBLIC}, e.helping FROM edition e JOIN stories s ON s.id = e.story_id WHERE e.day = ? ORDER BY e.position`)
    .bind(day)
    .all();
  return results;
}

async function addHelping(db, now, { helping, size, already }) {
  const day = editionDay(now);
  const ages = JSON.stringify(Object.entries(TOPICS).map(([topic, t]) => ({ topic, since: now - t.maxAgeDays * DAY })));
  const { results } = await db
    .prepare(
      `SELECT id, topic, title FROM (
         SELECT s.id, s.topic, s.title, ROW_NUMBER() OVER (PARTITION BY s.topic ORDER BY s.published DESC) AS n
         FROM json_each(?) t JOIN stories s ON s.topic = t.value->>'topic' AND s.published > t.value->>'since'
         WHERE s.id NOT IN (SELECT story_id FROM edition))
       WHERE n <= 20 ORDER BY topic, n`,
    )
    .bind(ages)
    .all();
  const picked = pickStories(results, { day, size, topics: Object.keys(TOPICS), already });
  if (picked.length) {
    const rows = JSON.stringify(picked.map((s, i) => ({ id: s.id, position: (helping - 1) * EDITION_SIZE + i })));
    await db
      .prepare(`INSERT OR IGNORE INTO edition (day, position, helping, story_id) SELECT ?1, value->>'position', ?2, value->>'id' FROM json_each(?3)`)
      .bind(day, helping, rows)
      .run();
  }
  return readEdition(db, day);
}

// Once an edition is made it does not change until 4 am, so refreshing never brings more.
export async function today(db, now) {
  await prepare(db);
  const day = editionDay(now);
  let stories = await readEdition(db, day);
  if (!stories.length) {
    const progress = await db.prepare('SELECT COUNT(*) AS total, COUNT(attempted_at) AS done FROM feeds').first();
    if (progress.done < progress.total) return { day, warming: progress };
    stories = await addHelping(db, now, { helping: 1, size: EDITION_SIZE, already: [] });
  }
  return { day, stories, encoreUsed: stories.some((s) => s.helping === 2) };
}

export async function encore(db, now) {
  const edition = await today(db, now);
  if (edition.warming || edition.encoreUsed || !edition.stories.length) return edition;
  const stories = await addHelping(db, now, { helping: 2, size: ENCORE_SIZE, already: edition.stories });
  return { day: edition.day, stories, encoreUsed: true };
}

export async function saved(db) {
  await prepare(db);
  return (await db.prepare(`SELECT ${PUBLIC} FROM stories s WHERE s.saved_at IS NOT NULL ORDER BY s.saved_at DESC LIMIT 200`).all()).results;
}

export async function setSaved(db, id, isSaved, now) {
  await prepare(db);
  const result = await db.prepare('UPDATE stories SET saved_at = ?2 WHERE id = ?1').bind(id, isSaved ? now : null).run();
  return result.meta.changes > 0;
}

export async function setOpened(db, id, now) {
  await prepare(db);
  await db.prepare('UPDATE stories SET opened_at = ?2 WHERE id = ?1 AND opened_at IS NULL').bind(id, now).run();
}

export async function feedHealth(db) {
  await prepare(db);
  const { results } = await db.prepare('SELECT id, attempted_at, ok_at, fails, error FROM feeds ORDER BY fails DESC, id').all();
  return results.map((r) => ({ ...r, url: FEEDS.find((f) => f.id === r.id)?.url }));
}
