# CLAUDE.md

Guidance for AI assistants working in this repository.

## Project overview

**AccessMatter** is a heuristic estimator for [RGAA 4.1.2](https://accessibilite.numerique.gouv.fr/) (the French web accessibility standard) compliance. A user pastes a URL or raw HTML; the app fetches the page, parses the DOM, and produces an approximate score against ~14 RGAA-aligned checks.

The score is **explicitly not an audit**. The footer disclaimer at `index.html:80-82` states that real RGAA conformance requires manual testing (keyboard, screen readers, multimedia, business workflows). Preserve that framing — the app is a quick indicator, not a validator.

The UI is entirely in French. Do not translate it without an explicit request.

## Tech stack & build philosophy

- Vanilla JavaScript, hand-written CSS, a single HTML page.
- **No build step, no bundler, no `package.json`, no npm dependencies.**
- Hosting: Netlify (static files at the root + one Netlify Function).
- Browser baseline: ES6+, `fetch`, `DOMParser`, `AbortController`, CSS variables, CSS Grid/Flexbox.

The no-build constraint is load-bearing. Do not introduce a framework, transpiler, or npm dependencies without explicit approval.

## Repository layout

| Path | Purpose |
|---|---|
| `index.html` | Entry point; hero, form, results section, footer (~92 lines). |
| `app.js` | All client-side logic: heuristics, fetch chain, rendering (~534 lines). |
| `style.css` | Design tokens, layout, responsive rules (~470 lines). |
| `netlify.toml` | Netlify build/publish config and the `/api/fetch` redirect. |
| `netlify/functions/fetch.js` | Serverless CORS proxy used by the frontend (59 lines). |
| `assets/access-matter-logo.svg` | Header logo. |
| `assets/card-01.png` | Footer card image. |
| `assets/fonts/STKBureauSans-{Book,Medium,Bold}.woff2` | Self-hosted display font. |
| `README.md` | Placeholder; intentionally minimal. |

There is no `.gitignore`, no test suite, no linter config, no formatter config, and no CI.

## `app.js` architecture

Orient by line ranges:

- **DOM selectors & state** — `app.js:1-12`
- **Constants** — `app.js:14-19`: `RGAA_CRITERIA_URL`, `APP_PROXY_PATH = "/api/fetch"`, `PROXY_BUILDERS` (two fallback public proxies: `allorigins.win`, `r.jina.ai`).
- **Heuristic rules** — `app.js:21-231`. An array of objects, each with:
  - `id` (kebab-case)
  - `match(criterion)` — regex/predicate against RGAA criterion text
  - `run(doc)` — returns `{ total, pass, note }`

  The 14 rule IDs are: `title`, `lang`, `images`, `links`, `buttons`, `forms`, `headings`, `lists`, `landmarks`, `skip-link`, `focusable-role`, `aria-expanded`, `required`, `contrast-inline`.
- **Form & event wiring** — `app.js:233-268` (submit, show-all toggle, paste-HTML toggle).
- **Fetch chain** — `app.js:270-291` (`fetchHtml`), `app.js:414-435` (`fetchViaAppProxy`, 20s timeout), `app.js:437-454` (`fetchWithTimeout`, 12s default). Order: app proxy → allorigins → r.jina.ai. The gate `canUseAppProxy()` at `app.js:410-412` only allows the app proxy on HTTPS or `localhost`.
- **Criteria caching** — `app.js:293-308`. RGAA criteria fetched once into `cachedCriteria`.
- **Evaluation & rendering** — `app.js:310-402` (`parseCriterion`, `evaluateCriteria`, `renderResults`, `renderCriteriaDetails`, `renderError`, `setLoading`).
- **Utilities** — `app.js:456-534`: `hasAccessibleName`, `hasLabel`, `normalize` (NFD + diacritic strip — use this whenever comparing French strings), `stripProtocol`, `extractInlineColors`, `parseColor`, `contrastRatio`, `relativeLuminance` (WCAG 2.1 luminance).

To add a heuristic rule: append to the rules array, give it a unique `id`, a `match()` that matches RGAA criterion text, and a `run(doc)` that returns `{ total, pass, note }`. Keep rule IDs lowercase kebab-case.

## Netlify Function: `netlify/functions/fetch.js`

A minimal server-side fetch proxy used to bypass browser CORS.

- Endpoint: `/api/fetch?url=<target>` (rewritten by `netlify.toml:5-9`).
- Validates that `url` is present, parseable, and uses `http:` or `https:`. Other schemes are rejected with 400.
- Sends `User-Agent: Accessmatter-RGAA-Checker/1.0`, `Accept: text/html,application/xhtml+xml`, follows redirects.
- Returns the upstream body with `Cache-Control: public, max-age=120`.
- 400 on validation errors, 502 on upstream failure.
- **No environment variables required.** Do not add `process.env` reads without first wiring config into `netlify.toml`.

## `netlify.toml`

```toml
[build]
functions = "netlify/functions"
publish = "."

[[redirects]]
from = "/api/fetch"
to = "/.netlify/functions/fetch"
status = 200
force = true
```

`status = 200` makes it a rewrite (URL stays `/api/fetch` in the browser). `force = true` applies even if a static file would otherwise match.

## Styling conventions

- Custom CSS only. Class names are kebab-case, loosely BEM (`.score-value`, `.footer-card`).
- Design tokens are CSS variables defined on `:root` at `style.css:25-43` (`--bg-1`, `--ink`, `--muted`, `--accent`, `--good`, `--warn`, `--bad`, `--radius`, `--radius-lg`, etc.). Reach for these instead of hardcoding colors.
- Self-hosted fonts via `@font-face` at `style.css:1-23` with `font-display: swap`.
- Mobile breakpoint at `max-width: 720px` (`style.css:428+`).

## HTML conventions

- `<html lang="fr">`. All copy is French; many strings deliberately omit diacritics — match that style when editing.
- Semantic landmarks (`<main>`, `<section>`, `<form>`, `<footer>`), `<label for>` associations, `rel="noopener"` on external links, `required` on the URL input, results section starts `hidden`.
- Keep all JS in `app.js`. Do not add inline `<script>` tags.

## Local development

There is no test/lint/build command. Verify changes manually in a browser.

- **Static-only preview** (no proxy function): open `index.html` directly, or `python3 -m http.server` from the repo root. `/api/fetch` will 404 — users must check the public CORS proxy box or paste raw HTML.
- **Full preview with the function**: `npx netlify dev` (Netlify CLI). Serves static files and runs `netlify/functions/fetch.js` so `/api/fetch` works end to end.

When making frontend changes, exercise both the URL flow and the paste-HTML flow before reporting done.

## Deployment

- Netlify auto-deploys on push to the production branch.
- Publish dir: repo root. Functions dir: `netlify/functions`.
- The `/api/fetch` rewrite is the only routing rule.

## Branch & PR workflow

- Develop on `claude/<task-slug>` branches.
- Push with `git push -u origin <branch>`.
- After pushing, open a draft PR if one does not already exist.
- Never push directly to `main` without explicit instruction.

## Gotchas

- The proxy fallback order in `PROXY_BUILDERS` is intentional. Don't reorder without considering rate limits and reliability.
- `normalize()` in `app.js` is the canonical way to compare French text — it strips diacritics. Use it instead of `toLowerCase()` alone.
- The app proxy only activates on HTTPS or `localhost`. Plain `file://` opens or `http://` previews fall straight through to the public proxies.
- No `.gitignore` exists; be deliberate about what you stage.
- The README is intentionally minimal — put project documentation here in `CLAUDE.md` (or a future dedicated docs file), not in the README, unless asked.
