# The Daily Riff

A phone-first news reader for one person. It reads publishers' RSS feeds, picks 12 stories a day and links out to the original articles. It never fetches or stores article pages.

## How it works

- A Cloudflare Worker checks one feed each minute, so every feed is checked about twice an hour and each run stays small enough for the free plan.
- Stories live in a D1 database in your Cloudflare account. None are kept in this repository. Unsaved stories are deleted after 60 days.
- The first visit after 4 am (Brisbane) makes that day's edition of 12 stories. It does not change until the next day. One encore of 6 more is allowed.
- The app refuses every request that has not been through Cloudflare Access, because some feeds allow personal use only.

## Where things are

| To change | Edit |
| --- | --- |
| Topics and feeds | `src/feeds.js` |
| How stories are chosen (a placeholder for now) | `pickStories` in `src/edition.js` |
| Edition size and start time | the top of `src/edition.js` |
| Look and wording | `ui/` |

`/api/feeds` lists each feed with its last error, if any.

## Run it

```sh
npm install
npm test
npm run dev
```

Local development pretends you are signed in. See the `access` block in `wrangler.jsonc`.

## Put it on Cloudflare

1. In the dashboard, open **Workers & Pages**, create a Worker by importing this repository, and keep the Worker name `daily-riff`. The deploy command is `npm run deploy`. The first deploy creates the database.
2. Open the Worker, turn on **Cloudflare Access** for it, and allow only your own email address. Until then the app shows a "locked" message.
3. Open the Worker's address on your phone, sign in, and add it to your home screen.
