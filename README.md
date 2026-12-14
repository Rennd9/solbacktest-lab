# SolBacktest Lab — Solana Strategy & Risk Simulator

Live demo: https://rennd9.github.io/solbacktest-lab/

Backtest three classic strategies — **buy & hold**, **DCA**, and a long/flat
**moving-average crossover** — on live CoinGecko price history for
Solana-ecosystem tokens, with adjustable fees and slippage, equity curves,
max drawdown, volatility, Sharpe, trade log and win rate.

> **Simulation only.** No real trading, no wallet connection, no signing, no
> seed phrase. Past performance does not guarantee future results. This is an
> education/research tool, not financial advice, and it makes no profit claims.

## Why it exists

Solana token marketing is full of cherry-picked strategy screenshots.
SolBacktest Lab lets anyone re-run the claim themselves in seconds: pick a
token and window, set realistic trading costs, and see whether the "strategy"
actually beat simply holding or DCA-ing — and how deep the drawdown was on
the way. Often the honest answer is "it didn't", which is the point.

## Features

- Token picker: top 50 Solana-ecosystem tokens by 24h volume (CoinGecko
  `coins/markets?category=solana-ecosystem`), SOL by default.
- Periods 30 / 90 / 180 / 365 days from CoinGecko `coins/{id}/market_chart`,
  resampled to daily closes (keyless granularity is hourly ≤90d, daily beyond).
- Configurable capital, fee (bps), slippage (bps), fast/slow MA, DCA interval.
- Equity-curve chart comparing all three strategies on the same capital/costs.
- Metrics per strategy: final value, return, annualized return (30d+ windows
  only, labelled as scaling, not a forecast), max drawdown, annualized
  volatility, Sharpe (0% risk-free), trade count, closed-trade win rate.
- Full MA-crossover trade log with per-trade closed P&L.
- Honest failure states: rate limits/API errors are shown as errors; missing
  metrics are labelled "unavailable"/"n/a", never invented.

## Methodology & limitations

- Signals fill at the signal day's close (simplification; real fills differ).
- Fee + slippage charged on every buy/sell, including DCA and initial buys.
- DCA uninvested cash counts in equity, flattering early drawdown.
- Not modelled: taxes, funding, order-book depth beyond the slippage setting,
  delisting/liquidity rugs, survivorship bias. Small-cap tokens can go to zero.

## Run locally

Static site, no build step, no dependencies:

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Tests

```bash
node tests/core.test.js
```

Unit tests cover daily resampling, SMA, buy-and-hold/DCA/MA-crossover logic
(including cost drag and the falling-market DCA sanity check), drawdown,
metrics null-safety, and formatting.

## Architecture

`index.html` + `styles.css` (UI) · `core.js` (pure backtest/metrics logic,
shared by browser and Node tests) · `app.js` (CoinGecko fetch, canvas chart,
tables). No backend, no secrets; optional API key placeholder in
`config.example.js` (works keyless; public rate limits apply).

## Attribution

Market data by [CoinGecko](https://www.coingecko.com). Built for the
Superteam Long Tail hackathon, Trading & Financial Markets track.
