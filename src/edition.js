// PLACEHOLDER RANKING. Jesse and Claude will design the real algorithm together;
// pickStories is the one function it needs to replace.
//
// For now: shuffle the topics using the date as the seed, then deal one newest story
// per topic, going round again only if there are not enough topics with news.
export const EDITION_SIZE = 12;
export const ENCORE_SIZE = 6;

const HOUR = 3600e3;
const DAY_STARTS = 4; // A new edition arrives at 4 am.
const BRISBANE = 10; // UTC+10 all year, no daylight saving.

export function editionDay(now) {
  return new Date(now + (BRISBANE - DAY_STARTS) * HOUR).toISOString().slice(0, 10);
}

export function seededShuffle(list, seed) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const random = () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const key = (title) => title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

// candidates: unseen stories, newest first within each topic.
// already: stories in today's edition so far, so an encore favours the topics that missed out.
export function pickStories(candidates, { day, size, topics, already = [] }) {
  const used = new Map(topics.map((t) => [t, 0]));
  for (const s of already) used.set(s.topic, (used.get(s.topic) ?? 0) + 1);
  const order = seededShuffle(topics, day).sort((a, b) => used.get(a) - used.get(b));
  const queues = new Map(topics.map((t) => [t, []]));
  const seen = new Set(already.map((s) => key(s.title)));
  for (const s of candidates) {
    if (seen.has(key(s.title))) continue;
    seen.add(key(s.title));
    queues.get(s.topic)?.push(s);
  }
  const picked = [];
  while (picked.length < size) {
    const before = picked.length;
    for (const topic of order) {
      const story = queues.get(topic).shift();
      if (story) picked.push(story);
      if (picked.length === size) break;
    }
    if (picked.length === before) break;
  }
  return picked;
}
