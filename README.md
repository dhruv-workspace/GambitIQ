# GambitIQ

A responsive, mobile-first chess review web app. Enter your Chess.com username, pick any standard game, and run a private, in-browser Stockfish analysis to learn from your mistakes.

No backend, no login, and no tracking.

## Features

- **Chess.com archive browser** — Fetches the newest month first via the public API with sequential one-at-a-time requests, **Load older games**, standard chess filtering, time-control filters (bullet, blitz, rapid, daily), and clear error handling (not found, no games, HTTP 429 rate limits, network errors).
- **Board replay & keyboard navigation** — Powered by `chess.js` and `react-chessboard`, oriented to your colour, with previous/next/first/last buttons and arrow key shortcuts (`←` `→` `↑` `↓`).
- **Local Stockfish 19 WASM** — Runs in a Web Worker using the **lite single-threaded** build (`public/stockfish/`) so it works on any basic static host without requiring `COOP`/`COEP` headers. Supports adjustable depth (10–20, default 14), `MultiPV 2`, live progress bar, and cancel.
- **Interactive "what if" analysis** — Drag or tap legal pieces for either side right inside the Review screen, with legal-move dots, promotion picker, live Stockfish 19 evaluation, suggested opponent reply arrow, **Play engine reply**, **Auto reply** toggle, indented variation tree with delete, **Back to game**, and transposition **Rejoin game**.
- **Scoring, labels & verifiable reasons** — All thresholds and formula constants live in [`src/config/analysis.ts`](src/config/analysis.ts).
  - Normalized evaluations (White perspective) with mate and terminal position handling.
  - Win% = `50 + 50 * (2 / (1 + exp(-0.00368208 * cp)) - 1)`
  - Move accuracy = `103.1668 * exp(-0.04354 * winPercentLost) - 3.1669` (clamped 0–100).
  - Labels: **Theory**, **Brilliant**, **Only move**, **Best**, **Excellent**, **Good**, **Inaccuracy**, **Mistake**, **Missed chance**, **Blunder** (strictly one label per move).
  - Short plain-English reasons shown only when verifiable (missed/allowed checkmate, hung piece, missed capture, allowed fork).
- **Summary screen** — Dark side-by-side accuracy percentages and colour-coded move label counts with **Start review** and **Practice mistakes**.
- **Interactive Practice mode** — Replay each mistake, missed chance, or blunder and try to find the better move with **Hint** and **Reveal** options.
- **IndexedDB caching** — Completed analyses are cached locally by game and depth.

## Getting Started

```bash
npm install
npm run dev
```

`npm install` automatically runs `scripts/copy-stockfish.mjs` (via `postinstall`) to copy the Stockfish lite single-threaded JS/WASM files and `manifest.json` into `public/stockfish/`.

## Tests & Build

```bash
# Run unit tests (score conversion, UCI parser, move labelling, tactical reasons)
npm test

# Type-check and build production bundle into dist/
npm run build

# Preview production build locally
npm run preview
```

## Deploying to Static Hosting

Because GambitIQ uses the **single-threaded lite** Stockfish WASM build, it works on standard static hosts (GitHub Pages, Netlify, Vercel, Cloudflare Pages, S3 + CloudFront) with **no special cross-origin isolation headers** required.

1. Run `npm run build`.
2. Deploy the contents of `dist/`.
3. Make sure your host serves `.wasm` files with MIME type `application/wasm` (most modern static hosts do this automatically).
4. If deploying under a subpath (e.g. `https://user.github.io/gambitiq/`), set `base: '/gambitiq/'` in `vite.config.ts` before building.

## Disclaimer

GambitIQ is an independent learning tool and is not affiliated with or endorsed by Chess.com.
