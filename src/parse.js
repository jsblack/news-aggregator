// A small RSS and Atom reader. It scans with indexOf and stops after MAX_ITEMS
// because the free plan gives each run about 10 ms of CPU.
const MAX_ITEMS = 40;
const SUMMARY_LENGTH = 220;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é', pound: '£' };

function decode(text) {
  if (!text.includes('&')) return text;
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code) => {
    if (code[0] !== '#') return NAMED[code.toLowerCase()] ?? whole;
    const point = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : whole;
  });
}

// Finds <name ...>inner</name>, skipping longer names such as <linkfoo>.
function element(xml, name, from = 0) {
  let at = from;
  while ((at = xml.indexOf('<' + name, at)) !== -1) {
    const next = xml[at + name.length + 1];
    if (next === '>' || next === '/' || next <= ' ') break;
    at += name.length + 1;
  }
  if (at === -1) return null;
  const open = xml.indexOf('>', at);
  if (open === -1) return null;
  const attributes = xml.slice(at + name.length + 1, open);
  if (attributes.endsWith('/')) return { attributes, inner: '', end: open + 1 };
  const close = xml.indexOf('</' + name + '>', open);
  if (close === -1) return { attributes, inner: '', end: open + 1 };
  return { attributes, inner: xml.slice(open + 1, close), end: close };
}

function raw(inner) {
  const text = inner.trim();
  if (!text.startsWith('<![CDATA[')) return decode(text);
  const end = text.indexOf(']]>');
  return text.slice(9, end === -1 ? undefined : end);
}

function plain(inner, limit = 4000) {
  return decode(raw(inner.slice(0, limit)).replace(/<\/?[a-z!][^>]*(>|$)/gi, ' ')).replace(/\s+/g, ' ').trim();
}

function shorten(text) {
  if (text.length <= SUMMARY_LENGTH) return text;
  const cut = text.slice(0, SUMMARY_LENGTH);
  return cut.slice(0, cut.lastIndexOf(' ')).replace(/[\s,;:.–—-]+$/, '') + '…';
}

export function cleanUrl(value, base) {
  let url;
  try {
    url = new URL(value, base);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  for (const key of [...url.searchParams.keys()]) {
    if (/^(utm_|at_|fbclid|cmpid)/i.test(key)) url.searchParams.delete(key);
  }
  url.hash = '';
  return url.href;
}

function findLink(block, isAtom) {
  let at = 0;
  let fallback = null;
  for (let link; (link = element(block, 'link', at)); at = link.end) {
    if (!isAtom && link.inner) return raw(link.inner).trim();
    const href = /\bhref\s*=\s*["']([^"']+)/.exec(link.attributes)?.[1];
    if (!href) continue;
    const rel = /\brel\s*=\s*["']([^"']+)/.exec(link.attributes)?.[1];
    if (!rel || rel === 'alternate') return decode(href);
    fallback ??= decode(href);
  }
  return fallback;
}

export function parseFeed(xml, feed, now) {
  const isAtom = !/<item[\s>]/.test(xml);
  const tag = isAtom ? 'entry' : 'item';
  const stories = [];
  let at = 0;
  for (let n = 0; n < MAX_ITEMS; n++) {
    const item = element(xml, tag, at);
    if (!item) break;
    at = item.end;
    const block = item.inner;
    const first = (...names) => {
      for (const name of names) {
        const found = element(block, name);
        if (found?.inner) return found.inner;
      }
      return '';
    };

    let title = plain(first('title'));
    const url = cleanUrl(findLink(block, isAtom) ?? '', feed.url);
    if (!title || !url || feed.exclude?.test(title) || (feed.include && !feed.include.test(title))) continue;

    let source = feed.source;
    let summary = '';
    if (feed.google) {
      source = plain(first('source')) || source;
      if (title.endsWith(' - ' + source)) title = title.slice(0, -source.length - 3);
    } else {
      summary = shorten(plain(first('description', 'summary', 'content')).replace(/\s*The post .{0,300} appeared first on .*$/, ''));
      if (summary === title) summary = '';
    }

    let topic = feed.topic;
    if (feed.route) {
      const categories = [];
      let from = 0;
      for (let c; (c = element(block, 'category', from)); from = c.end) categories.push(plain(c.inner) || c.attributes);
      topic = feed.route(categories.join('|'));
    }

    const date = Date.parse(raw(first('pubDate', 'published', 'dc:date', 'updated')).trim());
    stories.push({ url, title, summary, source, topic, published: Number.isFinite(date) ? Math.min(date, now) : now });
  }
  return stories;
}
