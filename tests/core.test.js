const assert = require("assert");
const C = require("../core.js");
let n = 0; const ok = (name, fn) => { fn(); n++; console.log("ok -", name); };
const day = 86400000;
const series = (prices) => prices.map((price, i) => ({ ts: i * day, price }));

ok("resampleDaily keeps last point per day, drops bad rows", () => {
  const out = C.resampleDaily([[0, 10], [3600000, 11], [day, 12], [day + 1, -5], [2 * day, NaN]]);
  assert.deepStrictEqual(out.map((p) => p.price), [11, 12]);
});
ok("sma warmup nulls then averages", () => {
  assert.deepStrictEqual(C.sma([1, 2, 3, 4], 2), [null, 1.5, 2.5, 3.5]);
});
ok("buyAndHold with zero costs tracks price", () => {
  const r = C.buyAndHold(series([100, 150]), 1000, 0, 0);
  assert.strictEqual(r.equity[1].value, 1500);
});
ok("buyAndHold fee+slippage reduce units", () => {
  const r = C.buyAndHold(series([100, 100]), 1000, 50, 50); // 1% total
  assert.ok(Math.abs(r.equity[1].value - 990) < 1e-9);
});
ok("dca spreads buys and keeps uninvested cash in equity", () => {
  const r = C.dca(series([100, 100, 100, 100]), 400, 2, 0, 0);
  assert.strictEqual(r.trades.length, 2);
  assert.strictEqual(r.equity[0].value, 400); // 200 cash + 2 units*100
  assert.strictEqual(r.equity[3].value, 400);
});
ok("dca beats lump sum in a falling market (sanity)", () => {
  const s = series([100, 80, 60, 40]);
  const d = C.dca(s, 400, 1, 0, 0), b = C.buyAndHold(s, 400, 0, 0);
  assert.ok(d.equity[3].value > b.equity[3].value);
});
ok("maCrossover rejects fast>=slow", () => {
  assert.ok(C.maCrossover(series([1, 2, 3]), 100, 5, 5, 0, 0).error);
});
ok("maCrossover buys uptrend, sells downturn, win rate counted", () => {
  const prices = [10,10,10,10,10,12,14,16,18,20,18,15,12,10,10,10];
  const r = C.maCrossover(series(prices), 1000, 2, 4, 0, 0);
  assert.ok(r.trades.some((t) => t.side === "buy"));
  const m = C.metrics(r.equity, 1000, r.trades);
  assert.ok(m.closedTrades >= 1 && m.winRatePct !== null);
});
ok("maxDrawdown measures peak-to-trough", () => {
  const eq = [100, 120, 60, 90].map((value, i) => ({ ts: i * day, value }));
  assert.strictEqual(C.maxDrawdown(eq), -50);
});
ok("metrics: return, null annualized under 30d, null win rate without sells", () => {
  const eq = series([100, 110]).map((p) => ({ ts: p.ts, value: p.price * 10 }));
  const m = C.metrics(eq, 1000, [{ side: "buy" }]);
  assert.ok(Math.abs(m.returnPct - 10) < 1e-9);
  assert.strictEqual(m.annualizedPct, null);
  assert.strictEqual(m.winRatePct, null);
});
ok("metrics null-safe on empty", () => assert.strictEqual(C.metrics([], 1000, []), null));
ok("formatters label missing data unavailable", () => {
  assert.strictEqual(C.fmtUsd(null), "unavailable");
  assert.strictEqual(C.fmtPct(undefined), "unavailable");
  assert.strictEqual(C.fmtPct(1.234), "+1.23%");
});
console.log(n + " tests passed");
