// SolBacktest Lab — pure backtest logic (no DOM, no network). UMD-ish for browser + Node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SolBacktestCore = api;
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // prices: [[tsMs, price], ...] from CoinGecko market_chart. Keep last point per UTC day.
  function resampleDaily(prices) {
    const byDay = new Map();
    for (const [ts, price] of prices || []) {
      if (!Number.isFinite(ts) || !Number.isFinite(price) || price <= 0) continue;
      const day = Math.floor(ts / 86400000);
      byDay.set(day, { ts: day * 86400000, price });
    }
    return [...byDay.values()].sort((a, b) => a.ts - b.ts);
  }

  function sma(values, period) {
    const out = new Array(values.length).fill(null);
    if (!period || period < 1) return out;
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= period) sum -= values[i - period];
      if (i >= period - 1) out[i] = sum / period;
    }
    return out;
  }

  const costRate = (feeBps, slippageBps) => ((feeBps || 0) + (slippageBps || 0)) / 10000;

  function buyAndHold(series, capital, feeBps, slippageBps) {
    if (!series.length) return { equity: [], trades: [] };
    const c = costRate(feeBps, slippageBps);
    const units = (capital * (1 - c)) / series[0].price;
    return {
      equity: series.map((p) => ({ ts: p.ts, value: units * p.price })),
      trades: [{ ts: series[0].ts, side: "buy", price: series[0].price, amountUsd: capital }],
    };
  }

  // Equal buys every `everyDays` days, first buy on day 0. Uninvested cash stays in equity.
  function dca(series, capital, everyDays, feeBps, slippageBps) {
    if (!series.length) return { equity: [], trades: [] };
    const c = costRate(feeBps, slippageBps);
    const buyIdx = [];
    for (let i = 0; i < series.length; i += Math.max(1, everyDays || 7)) buyIdx.push(i);
    const perBuy = capital / buyIdx.length;
    let cash = capital, units = 0;
    const trades = [], equity = [];
    const buySet = new Set(buyIdx);
    series.forEach((p, i) => {
      if (buySet.has(i)) {
        cash -= perBuy;
        units += (perBuy * (1 - c)) / p.price;
        trades.push({ ts: p.ts, side: "buy", price: p.price, amountUsd: perBuy });
      }
      equity.push({ ts: p.ts, value: cash + units * p.price });
    });
    return { equity, trades };
  }

  // Long/flat MA crossover on daily closes. Signal at close i, filled at same close
  // (documented simplification), fee+slippage charged on every switch.
  function maCrossover(series, capital, fast, slow, feeBps, slippageBps) {
    if (!series.length || fast >= slow) return { equity: [], trades: [], error: "fast MA must be shorter than slow MA" };
    const prices = series.map((p) => p.price);
    const f = sma(prices, fast), s = sma(prices, slow);
    const c = costRate(feeBps, slippageBps);
    let cash = capital, units = 0, entry = null;
    const trades = [], equity = [];
    series.forEach((p, i) => {
      if (f[i] !== null && s[i] !== null && i > 0 && f[i - 1] !== null && s[i - 1] !== null) {
        const crossUp = f[i - 1] <= s[i - 1] && f[i] > s[i];
        const crossDown = f[i - 1] >= s[i - 1] && f[i] < s[i];
        if (crossUp && units === 0) {
          units = (cash * (1 - c)) / p.price;
          entry = { ts: p.ts, price: p.price, cashIn: cash };
          cash = 0;
          trades.push({ ts: p.ts, side: "buy", price: p.price, amountUsd: entry.cashIn });
        } else if (crossDown && units > 0) {
          cash = units * p.price * (1 - c);
          trades.push({ ts: p.ts, side: "sell", price: p.price, amountUsd: cash, pnlPct: (cash / entry.cashIn - 1) * 100 });
          units = 0; entry = null;
        }
      }
      equity.push({ ts: p.ts, value: cash + units * p.price });
    });
    return { equity, trades, openPosition: units > 0 };
  }

  function maxDrawdown(equity) {
    let peak = -Infinity, worst = 0;
    for (const e of equity) {
      peak = Math.max(peak, e.value);
      if (peak > 0) worst = Math.min(worst, e.value / peak - 1);
    }
    return worst * 100; // negative percent
  }

  function metrics(equity, capital, trades) {
    if (!equity.length || !capital) return null;
    const final = equity[equity.length - 1].value;
    const days = Math.max(1, (equity[equity.length - 1].ts - equity[0].ts) / 86400000);
    const rets = [];
    for (let i = 1; i < equity.length; i++) {
      if (equity[i - 1].value > 0) rets.push(equity[i].value / equity[i - 1].value - 1);
    }
    const mean = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
    const sd = rets.length > 1 ? Math.sqrt(rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1)) : 0;
    const closed = (trades || []).filter((t) => t.side === "sell" && Number.isFinite(t.pnlPct));
    return {
      final,
      returnPct: (final / capital - 1) * 100,
      annualizedPct: days >= 30 ? (Math.pow(final / capital, 365 / days) - 1) * 100 : null,
      maxDrawdownPct: maxDrawdown(equity),
      volatilityPct: sd * Math.sqrt(365) * 100,
      sharpe: sd > 0 ? (mean / sd) * Math.sqrt(365) : null,
      tradeCount: (trades || []).length,
      closedTrades: closed.length,
      winRatePct: closed.length ? (closed.filter((t) => t.pnlPct > 0).length / closed.length) * 100 : null,
      days,
    };
  }

  const fmtUsd = (v) => v == null || !Number.isFinite(v) ? "unavailable"
    : "$" + v.toLocaleString("en-US", { maximumFractionDigits: v >= 100 ? 0 : 2 });
  const fmtPct = (v) => v == null || !Number.isFinite(v) ? "unavailable"
    : (v >= 0 ? "+" : "") + v.toFixed(2) + "%";

  return { resampleDaily, sma, buyAndHold, dca, maCrossover, maxDrawdown, metrics, fmtUsd, fmtPct };
});
