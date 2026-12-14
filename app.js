"use strict";
const C = window.SolBacktestCore;
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const API = "https://api.coingecko.com/api/v3";
const cache = new Map();

function setStatus(msg, isError) {
  const el = $("status");
  el.textContent = msg;
  el.className = "status" + (isError ? " error" : "");
}

async function getJson(url) {
  if (cache.has(url)) return cache.get(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error("CoinGecko HTTP " + res.status + (res.status === 429 ? " (rate limited — wait a minute and retry)" : ""));
  const data = await res.json();
  cache.set(url, data);
  return data;
}

async function loadTokens() {
  try {
    const coins = await getJson(API + "/coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=50&page=1");
    const sel = $("token");
    sel.innerHTML = coins.map((c) =>
      `<option value="${esc(c.id)}">${esc((c.symbol || "").toUpperCase())} — ${esc(c.name)}</option>`).join("");
    if (![...sel.options].some((o) => o.value === "solana")) sel.insertAdjacentHTML("afterbegin", '<option value="solana">SOL — Solana</option>');
    sel.value = "solana";
    setStatus("Token list loaded from CoinGecko (" + coins.length + " Solana-ecosystem tokens). Pick settings and run.");
  } catch (e) {
    setStatus("Could not load token list: " + e.message + ". SOL is still available; running may also fail until the API recovers.", true);
  }
}

function drawChart(curves) {
  const cv = $("chart"), ctx = cv.getContext("2d");
  const W = cv.width, H = cv.height, padL = 78, padR = 16, padT = 18, padB = 34;
  ctx.clearRect(0, 0, W, H);
  const all = curves.flatMap((c) => c.equity.map((e) => e.value));
  if (!all.length) return;
  let min = Math.min(...all), max = Math.max(...all);
  if (min === max) { min *= 0.99; max *= 1.01; }
  const t0 = curves[0].equity[0].ts, t1 = curves[0].equity[curves[0].equity.length - 1].ts;
  const x = (ts) => padL + (W - padL - padR) * ((ts - t0) / Math.max(1, t1 - t0));
  const y = (v) => padT + (H - padT - padB) * (1 - (v - min) / (max - min));
  ctx.strokeStyle = "#26305a"; ctx.fillStyle = "#9aa6c7"; ctx.font = "13px system-ui"; ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = min + (max - min) * i / 4, yy = y(v);
    ctx.beginPath(); ctx.moveTo(padL, yy); ctx.lineTo(W - padR, yy); ctx.stroke();
    ctx.fillText(C.fmtUsd(v), 6, yy + 4);
  }
  const dFmt = (ts) => new Date(ts).toISOString().slice(0, 10);
  ctx.fillText(dFmt(t0), padL, H - 10);
  const end = dFmt(t1); ctx.fillText(end, W - padR - ctx.measureText(end).width, H - 10);
  for (const curve of curves) {
    ctx.strokeStyle = curve.color; ctx.lineWidth = 2.4; ctx.beginPath();
    curve.equity.forEach((e, i) => i ? ctx.lineTo(x(e.ts), y(e.value)) : ctx.moveTo(x(e.ts), y(e.value)));
    ctx.stroke();
  }
}

const cls = (v) => v == null ? "" : v >= 0 ? "pos" : "neg";

async function run() {
  const btn = $("run");
  btn.disabled = true;
  try {
    const id = $("token").value, days = +$("days").value;
    const capital = Math.max(10, +$("capital").value || 1000);
    const fee = Math.min(500, Math.max(0, +$("fee").value || 0));
    const slip = Math.min(500, Math.max(0, +$("slippage").value || 0));
    const fast = +$("fast").value, slow = +$("slow").value, dcaEvery = +$("dcaEvery").value;
    if (fast >= slow) throw new Error("Fast MA must be shorter than slow MA.");
    setStatus("Fetching " + days + " days of CoinGecko history for " + id + "…");
    const data = await getJson(`${API}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${days}`);
    const series = C.resampleDaily(data.prices || []);
    if (series.length < slow + 2) throw new Error("Only " + series.length + " daily closes returned — too few for a " + slow + "-day slow MA. Shorten the MA or lengthen the period.");
    const results = [
      { name: "Buy & hold", color: "#7aa2ff", ...C.buyAndHold(series, capital, fee, slip) },
      { name: "DCA every " + dcaEvery + "d", color: "#ffb454", ...C.dca(series, capital, dcaEvery, fee, slip) },
      { name: `MA crossover ${fast}/${slow}`, color: "#14f195", ...C.maCrossover(series, capital, fast, slow, fee, slip) },
    ];
    drawChart(results);
    $("chartMeta").textContent = `— ${series.length} daily closes, ${new Date(series[0].ts).toISOString().slice(0, 10)} to ${new Date(series[series.length - 1].ts).toISOString().slice(0, 10)} (UTC), fetched ${new Date().toLocaleString()}`;
    $("metrics").querySelector("tbody").innerHTML = results.map((r) => {
      const m = C.metrics(r.equity, capital, r.trades);
      return `<tr><td>${esc(r.name)}${r.openPosition ? " (position still open)" : ""}</td>
        <td>${C.fmtUsd(m.final)}</td><td class="${cls(m.returnPct)}">${C.fmtPct(m.returnPct)}</td>
        <td class="${cls(m.annualizedPct)}">${C.fmtPct(m.annualizedPct)}</td>
        <td class="neg">${C.fmtPct(m.maxDrawdownPct)}</td><td>${m.volatilityPct.toFixed(1)}%</td>
        <td>${m.sharpe == null ? "unavailable" : m.sharpe.toFixed(2)}</td>
        <td>${m.tradeCount}</td><td>${m.winRatePct == null ? "n/a" : m.winRatePct.toFixed(0) + "% (" + m.closedTrades + " closed)"}</td></tr>`;
    }).join("");
    const maTrades = results[2].trades;
    $("trades").querySelector("tbody").innerHTML = maTrades.length ? maTrades.map((t) =>
      `<tr><td>${new Date(t.ts).toISOString().slice(0, 10)}</td><td>${esc(t.side)}</td>
       <td>${C.fmtUsd(t.price)}</td><td>${C.fmtUsd(t.amountUsd)}</td>
       <td class="${cls(t.pnlPct)}">${t.pnlPct == null ? "—" : C.fmtPct(t.pnlPct)}</td></tr>`).join("")
      : '<tr><td colspan="5">No crossover trades in this window — the strategy stayed in cash. That is a real result, not missing data.</td></tr>';
    setStatus("Done. Remember: this window is history, not a promise. Try other periods/tokens and watch how fragile the ranking is.");
  } catch (e) {
    setStatus("Backtest failed: " + e.message + " No data was invented to fill the gap.", true);
  } finally {
    btn.disabled = false;
  }
}

$("run").addEventListener("click", run);
loadTokens().then(run);
