# 97. Being found by search engines

Decisions D-490 to D-492. SEO is short for search engine optimization.

## What it does

It lets people find Movetrace when they search for something like "chess puzzles from my own games". They land on a page that answers their question, and from there they open the app.

## How a search engine works, step by step

1. **Crawl.** A program (the crawler) fetches a page and follows its links. `robots.txt` says where it may go, and `sitemap.xml` lists the pages.
2. **Render.** Google also runs the page's JavaScript, but later. Many other crawlers don't.
3. **Index.** The text is stored under one address, the canonical one.
4. **Rank.** For each search the engine sorts the pages that fit. Links from other sites count a lot here.

We control steps 1 to 3 in the code. For step 4 other people have to link to the site.

## What was wrong

- The app's pages have addresses like `/#/puzzles`. The part after `#` never leaves the browser, so a server doesn't see it and Google ignores it. The site had two pages: home and privacy.
- The HTML of the home page was an empty `<div id="root">`.
- The sitemap listed `/privacy.html`, which redirects to `/privacy`.

## Files to read, in this order

1. `apps/web/index.html`: the title, the description, the JSON-LD and the `<noscript>` block
2. `apps/web/public/chess-puzzles-from-your-games.html`: one of the four pages
3. `apps/web/public/sitemap.xml` and `robots.txt`
4. `apps/web/test/seo.test.ts`: the rules, as tests
5. `e2e/guides.spec.ts`: a visitor's way from the home page to a guide and back

## Behind the scenes

Cloudflare Pages serves `x.html` as `/x`. The security policy (note 93) allows scripts only by their hash. The JSON-LD needs no hash, because its type is `application/ld+json`: the browser treats it as data and never runs it.

## Common mistakes

- Thinking that a perfect Lighthouse score means people find you. The old site had 100 for SEO too. Lighthouse checks one page. It doesn't know that the other pages can't be seen.
- One page per keyword with nearly the same text. Google calls these doorway pages and can remove the whole site.
- Writing something in the JSON-LD that is not on the page, like ratings.
- Expecting results the next day. A new site needs weeks.

## Try it

1. Turn off JavaScript in the browser and open the home page.
2. Copy one of the four pages under a new name and run `pnpm --filter @movetrace/web test seo`. Read what the test complains about, and fix it one by one.
3. Search Google for `site:movetrace-54w.pages.dev`. It lists the pages that Google knows.
