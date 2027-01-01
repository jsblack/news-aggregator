// Topics and the feeds behind them. This is the file to edit to add a source.
//
// maxAgeDays: how old a story may be and still appear. Slow topics get longer.
// colour: the topic label in the app.
export const TOPICS = {
  tech: { name: 'Science & tech', colour: '#7fd4e8', maxAgeDays: 4 },
  education: { name: 'Education', colour: '#f2c063', maxAgeDays: 14 },
  maths: { name: 'Mathematics', colour: '#b9b2ff', maxAgeDays: 30 },
  gifted: { name: 'Gifted learners', colour: '#ffb3c7', maxAgeDays: 30 },
  games: { name: 'Video games', colour: '#8ee6a4', maxAgeDays: 3 },
  printing: { name: '3D printing', colour: '#ff9f6b', maxAgeDays: 14 },
  space: { name: 'Spaceflight', colour: '#9cc4ff', maxAgeDays: 5 },
  australia: { name: 'Australia', colour: '#e8d06a', maxAgeDays: 2 },
  drawing: { name: 'Drawing', colour: '#e3b6f0', maxAgeDays: 21 },
  homeauto: { name: 'Home automation', colour: '#79dcc4', maxAgeDays: 30 },
  homeimp: { name: 'Home improvement', colour: '#d9b892', maxAgeDays: 10 },
  corvette: { name: 'Classic Corvettes', colour: '#ff8a80', maxAgeDays: 21 },
  guitar: { name: 'Guitar', colour: '#ffc48a', maxAgeDays: 5 },
  metal: { name: 'Metal & prog', colour: '#c9d1d6', maxAgeDays: 5 },
};

const SHOPPING = /\b(deals?|sale|% off|discount|coupon|best .* (to buy|for|of 20\d\d)|we tested|buying guide|black friday|prime day)\b/i;
const PRODUCTS = new RegExp(`${SHOPPING.source}|\\b(reviews?|tested|testing|hands-on|free .* tool)\\b`, 'i');
const GIVEAWAYS = /\b(giveaway|last chance|hours (left|remain)|win (both|two|a|this)|enter to win)\b/i;

// route: pick a topic per story from its categories.
// exclude: drop stories whose title matches.
// include: keep only stories whose title matches.
// everyHours: check less often than the usual half hour. Google refuses frequent requests.
// google: a Google News search feed. Headlines only, and the real source is named per story.
export const FEEDS = [
  { id: 'abc-justin', source: 'ABC News', topic: 'australia', url: 'https://www.abc.net.au/news/feed/10719976/rss.xml' },
  { id: 'abc-qld', source: 'ABC Queensland', topic: 'australia', url: 'https://www.abc.net.au/news/feed/5555988/rss.xml' },
  { id: 'sbs-latest', source: 'SBS News', topic: 'australia', url: 'https://www.sbs.com.au/news/topic/latest/feed' },
  { id: 'guardian-au', source: 'The Guardian', topic: 'australia', url: 'https://www.theguardian.com/australia-news/rss' },

  { id: 'conv-tech', source: 'The Conversation', topic: 'tech', url: 'https://theconversation.com/au/technology/articles.atom' },
  { id: 'nyt-science', source: 'NYT', topic: 'tech', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Science.xml' },
  { id: 'nyt-tech', source: 'NYT', topic: 'tech', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml' },

  { id: 'conv-edu', source: 'The Conversation', topic: 'education', url: 'https://theconversation.com/au/education/articles.atom' },

  { id: 'quanta', source: 'Quanta', topic: 'tech', url: 'https://www.quantamagazine.org/feed/', route: (categories) => (/math/i.test(categories) ? 'maths' : 'tech') },

  { id: 'davidson', source: 'Davidson Institute', topic: 'gifted', url: 'https://guiding.davidsongifted.org/feed' },
  { id: 'aaegt', source: 'AAEGT', topic: 'gifted', url: 'https://www.aaegt.net.au/feed/rss2' },
  { id: 'gn-gifted', source: 'Google News', topic: 'gifted', google: true, everyHours: 6, include: /gifted|high.potential|selective school|talented/i, url: 'https://news.google.com/rss/search?q=%22gifted+students%22+OR+%22high+potential+and+gifted%22+when:30d&hl=en-AU&gl=AU&ceid=AU:en' },

  { id: 'kotaku', source: 'Kotaku', topic: 'games', url: 'https://kotaku.com/feed', exclude: SHOPPING },

  { id: 'hackaday-3dp', source: 'Hackaday', topic: 'printing', url: 'https://hackaday.com/category/3d-printer-hacks/feed/' },

  { id: 'nasa', source: 'NASA', topic: 'space', url: 'https://www.nasa.gov/feed/', exclude: /^APOD:/ },
  { id: 'nyt-space', source: 'NYT', topic: 'space', url: 'https://rss.nytimes.com/services/xml/rss/nyt/Space.xml' },

  { id: 'lines-colors', source: 'Lines and Colors', topic: 'drawing', url: 'https://linesandcolors.com/feed/' },

  { id: 'home-assistant', source: 'Home Assistant', topic: 'homeauto', url: 'https://www.home-assistant.io/atom.xml' },

  { id: 'bobvila', source: 'Bob Vila', topic: 'homeimp', url: 'https://www.bobvila.com/feed/', exclude: PRODUCTS },

  { id: 'vette-c2', source: 'CorvetteBlogger', topic: 'corvette', url: 'https://www.corvetteblogger.com/category/corvettes/c2-corvette/feed/', exclude: GIVEAWAYS },
  { id: 'vette-c3', source: 'CorvetteBlogger', topic: 'corvette', url: 'https://www.corvetteblogger.com/category/corvettes/c3-corvette/feed/', exclude: GIVEAWAYS },

  { id: 'guitarworld', source: 'Guitar World', topic: 'guitar', url: 'https://www.guitarworld.com/feeds.xml', exclude: SHOPPING },

  { id: 'blabbermouth', source: 'Blabbermouth', topic: 'metal', url: 'https://blabbermouth.net/feed' },
  { id: 'progreport', source: 'The Prog Report', topic: 'metal', url: 'https://progreport.com/feed/' },
];
