# BizOps AI · Budget Variance Analyst

Paste budget vs actuals by category — get each line's **variance** computed and
explained in **plain English** an exec can act on, plus portfolio **totals**, the
top **risks**, and concrete **recommendations**. Powered by the Anthropic Claude API.

Part of the **BizOps** suite (dashboards + AI operator tools).

## How it works

- **Frontend** — a self-contained static page (`index.html` + `assets/`). No build step.
  Input is a monospace textarea where each line is `Category | Budget | Actual`.
- **Backend** — a single Vercel serverless function, `api/analyze.ts`, that calls
  Claude (`claude-opus-4-8`) with **structured outputs**, so the response is always
  valid, typed JSON the UI renders. Adaptive thinking is on; the call streams
  internally and returns once complete.

### Demo mode
A **"See sample"** button renders a polished example instantly (no API call), and
any live-call failure **gracefully falls back** to that sample — so the demo never
shows an error. The real **Analyze variance** button runs a genuine Claude call.

The API key lives only on the server (Vercel env var) — never exposed to the browser.
Budget data is sent per-request and is **not stored**.

## Deploy to Vercel

1. Import this repo in Vercel (**Add New → Project → Import Git Repository**). No
   build settings needed.
2. Add an environment variable:

   | Name | Value |
   |------|-------|
   | `ANTHROPIC_API_KEY` | your key from https://console.anthropic.com/ |

3. Deploy. The sample mode works even before the key is set.

## Run locally

```bash
npm install
echo "ANTHROPIC_API_KEY=sk-ant-..." > .env
npx vercel dev
```

## API

`POST /api/analyze` — body `{ "lines": "Marketing | 50000 | 68000\n…" }` →
`{ "result": { summary, totals{budget,actual,variance,variance_pct},
lines[{category,budget,actual,variance,variance_pct,direction,explanation,flag}],
risks[], recommendations[] }, "usage": {…}, "model": "claude-opus-4-8" }`

> AI-generated analysis. Verify figures before acting.
