import "../styles/base.css";
import "../landing/landing.css";
import "./stats.css";

interface UserRow { did: string; agents: string[]; keys: number; sent: number; refused: number; credits_est: number; first_seen_ms: number; last_activity_ms: number | null; client: string }
interface Stats { vaults: number; agents: number; dids: number; active_7d: number; keys: number; sent: number; refused: number; denied: number; list: number; credits_est: number; users: UserRow[]; generated_ms: number }

const $ = (id: string) => document.getElementById(id)!;
const fmt = (n: number) => n.toLocaleString("en-US");
const short = (d: string) => `${d.slice(0, 14)}…${d.slice(-4)}`;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const ago = (ms: number | null) => {
  if (!ms) return "—";
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 60) return `${Math.max(m, 1)}m ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return `${Math.round(m / 1440)}d ago`;
};

function cards(s: Stats) {
  const items: Array<[string, string, string, string]> = [
    ["Vaults", fmt(s.vaults), `${fmt(s.active_7d)} active in 7 days`, "bold-teal"],
    ["T3N DIDs", fmt(s.dids), `${fmt(s.vaults)} ${s.vaults === 1 ? "owner" : "owners"} + ${fmt(s.agents)} ${s.agents === 1 ? "agent" : "agents"}`, "bold-ink"],
    ["Calls sent", fmt(s.sent), `${fmt(s.keys)} keys sealed`, ""],
    ["Calls blocked", fmt(s.refused + s.denied), "refused in the enclave or by the node", "bold-amber"],
    ["Credits used", `~${fmt(s.credits_est)}`, "estimated from measured costs", ""],
  ];
  $("stats").innerHTML = items
    .map(([l, v, c, tone]) => `<div class="stat ${tone}"><span class="stat-label">${l}</span><span class="stat-value">${v}</span><span class="stat-cap">${c}</span></div>`)
    .join("");
}

function growth(s: Stats) {
  const pts = s.users.map((u) => u.first_seen_ms).sort((a, b) => a - b);
  if (pts.length === 0) return void ($("growth").innerHTML = `<p class="empty">No vaults yet.</p>`);
  const W = 560, H = 180, P = 28;
  const t0 = Math.min(pts[0]!, Date.now() - 864e5), t1 = Date.now();
  const x = (t: number) => P + ((t - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (n: number) => H - P - (n / pts.length) * (H - 2 * P);
  let d = `M${x(t0)},${y(0)}`;
  pts.forEach((t, i) => (d += ` L${x(t)},${y(i)} L${x(t)},${y(i + 1)}`));
  d += ` L${x(t1)},${y(pts.length)}`;
  const area = `${d} L${x(t1)},${y(0)} Z`;
  $("growth-cap").textContent = `since ${new Date(t0).toLocaleDateString("en-US", { month: "short", day: "numeric" })}`;
  $("growth").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${pts.length} vaults over time">
    <line x1="${P}" x2="${W - P}" y1="${y(0)}" y2="${y(0)}" class="axis"/>
    <path d="${area}" class="area"/><path d="${d}" class="line"/>
    <text x="${W - P}" y="${y(pts.length) - 8}" text-anchor="end" class="lbl">${pts.length}</text></svg>`;
}

function outcomes(s: Stats) {
  const parts = [
    { label: "Sent", v: s.sent, c: "var(--teal)" },
    { label: "Refused / denied", v: s.refused + s.denied, c: "var(--amber)" },
    { label: "Lists", v: s.list, c: "var(--indigo)" },
  ];
  const total = parts.reduce((a, p) => a + p.v, 0);
  if (!total) return void ($("outcomes").innerHTML = `<p class="empty">No calls yet.</p>`);
  const r = 58, C = 2 * Math.PI * r;
  let off = 0;
  const arcs = parts
    .filter((p) => p.v > 0)
    .map((p) => {
      const len = (p.v / total) * C;
      const a = `<circle r="${r}" cx="75" cy="75" fill="none" stroke="${p.c}" stroke-width="18" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-off}" transform="rotate(-90 75 75)"/>`;
      off += len;
      return a;
    })
    .join("");
  $("outcomes").innerHTML = `<div class="donut-row"><svg viewBox="0 0 150 150" width="150" height="150" role="img" aria-label="call outcomes">${arcs}
    <text x="75" y="72" text-anchor="middle" class="big">${fmt(total)}</text><text x="75" y="92" text-anchor="middle" class="lbl">calls</text></svg>
    <ul class="legend">${parts.map((p) => `<li><i style="background:${p.c}"></i>${p.label}<b>${fmt(p.v)}</b></li>`).join("")}</ul></div>`;
}

function table(s: Stats) {
  if (s.users.length === 0) {
    $("users").innerHTML = `<tbody><tr><td class="empty">No vault has turned on sharing yet. <a href="/app">Create yours</a>.</td></tr></tbody>`;
    return;
  }
  const max = Math.max(...s.users.map((u) => u.credits_est), 1);
  $("users").innerHTML = `<thead><tr><th>Owner DID</th><th>Agents</th><th>Keys</th><th>Sent</th><th>Blocked</th><th>Credits (est.)</th><th>Last call</th></tr></thead><tbody>${s.users
    .map(
      (u) => `<tr><td><code title="${esc(u.did)}">${esc(short(u.did))}</code></td><td>${u.agents.length}</td><td>${u.keys}</td><td>${fmt(u.sent)}</td>
      <td>${u.refused ? `<span class="chip amber">${fmt(u.refused)}</span>` : "0"}</td>
      <td><div class="bar"><span style="width:${(u.credits_est / max) * 100}%"></span></div>${fmt(u.credits_est)}</td><td>${ago(u.last_activity_ms)}</td></tr>`,
    )
    .join("")}</tbody>`;
}

async function load() {
  try {
    const r = await fetch("/api/stats");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const s = (await r.json()) as Stats;
    cards(s);
    growth(s);
    outcomes(s);
    table(s);
    $("updated").textContent = `updated ${new Date(s.generated_ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
  } catch (e) {
    $("updated").textContent = "offline";
    $("stats").innerHTML = `<div class="stat error"><span class="stat-label">Couldn't load stats</span><span class="stat-cap">${esc(String((e as Error).message))}. <a href="/stats">Retry</a></span></div>`;
  }
}

$("stats").innerHTML = Array.from({ length: 5 }, () => `<div class="stat skeleton"></div>`).join("");
void load();
