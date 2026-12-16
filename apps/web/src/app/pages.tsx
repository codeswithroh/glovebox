import { useEffect, useMemo, useRef, useState } from "react";
import { CREDIT_COST, CREDITS_PER_CALL, REFUSAL_TEXT, explain, type AgentRecord, type CallResult, type KeyView, type Refusal } from "@glovebox/core";
import { DEMO, useData } from "./App.tsx";
import {
  AreaChart, CopyButton, Drawer, Icon, Modal, ResultChip, Ring, SkelRows, Skel, Spark, Usage, Waffle,
  agentState, ago, colorFor, fmt, isBlocked, shortDid, useToast, type IconName, type Row,
} from "./ui.tsx";
import { SealDrawer } from "./forms.tsx";
import { preview, type Check } from "./policy.ts";

const DAY = 86400_000;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

function useNames() {
  const { cfg, vault } = useData();
  return (did: string) => (did === vault.did ? "You" : cfg?.agents.find((a) => a.did === did)?.name ?? shortDid(did));
}
const callsOf = (rows: Row[] | null) => (rows ?? []).filter((r) => r.op === "call" || r.result === "denied");
function perDay(rows: Row[], n: number, pick: (r: Row) => boolean = () => true) {
  const s0 = startOfDay();
  return Array.from({ length: n }, (_, i) => {
    const d0 = s0 - (n - 1 - i) * DAY;
    return rows.filter((r) => r.at >= d0 && r.at < d0 + DAY && pick(r)).length;
  });
}
function Avatar({ name, revoked, size = 34 }: { name: string; revoked?: boolean; size?: number }) {
  return <span className="avatar" style={{ background: revoked ? "#b9b4a8" : colorFor(name), width: size, height: size, fontSize: Math.round(size * 0.36) }}>{name.slice(0, 2).toUpperCase()}</span>;
}
function HostMark({ host }: { host: string }) {
  const base = host.replace(/^api\./, "").split(".")[0] ?? host;
  return <span className="host-mark" style={{ ["--c" as string]: colorFor(base) }}>{base.slice(0, 1).toUpperCase()}</span>;
}
function Empty({ icon, title, text, action }: { icon: IconName; title: string; text: string; action?: React.ReactNode }) {
  return <div className="empty"><span className="empty-ic"><Icon name={icon} size={22} /></span><b>{title}</b><span>{text}</span>{action}</div>;
}
function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: Array<[T, string]>; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="tablist" aria-label={label}>
      {options.map(([v, l]) => <button key={v} role="tab" aria-selected={value === v} className={value === v ? "on" : ""} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

/* ============================== Overview ============================== */
export function Overview() {
  const { keys, cfg, balance, rows, go, openSeal, openNewAgent } = useData();
  const [range, setRange] = useState<"7" | "14" | "30">("14");
  const n = Number(range);
  const calls = useMemo(() => callsOf(rows), [rows]);
  const since = startOfDay() - (n - 1) * DAY;
  const recent = calls.filter((r) => r.at >= since);
  const sent = recent.filter((r) => r.result === "sent").length;
  const refused = recent.filter((r) => r.result === "refused").length;
  const denied = recent.filter((r) => r.result === "denied" || r.result === "error").length;
  const live = cfg?.agents.filter((a) => !a.revoked_ms) ?? [];
  const loading = rows === null;

  const days = useMemo(() => {
    const s = perDay(calls, n, (r) => r.result === "sent");
    const b = perDay(calls, n, isBlocked);
    return s.map((v, i) => {
      const d = new Date(startOfDay() - (n - 1 - i) * DAY);
      return { label: d.toLocaleDateString("en", { day: "numeric", month: "short" }), full: d.toLocaleDateString("en", { weekday: "long", day: "numeric", month: "short" }), sent: v, blocked: b[i]! };
    });
  }, [calls, n]);
  const sentSpark = perDay(calls, 7, (r) => r.result === "sent");
  const blockSpark = perDay(calls, 7, isBlocked);
  const hour = new Date().getHours();
  const hi = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  return (
    <>
      <section className="hello-row">
        <div>
          <h2 className="hello-h">{hi}.</h2>
          <p className="hello-p">{loading ? <Skel w={320} h={14} /> : recent.length ? <><b>{fmt(sent)}</b> calls went out with your keys in {n} days. <b>{fmt(refused + denied)}</b> were stopped. Keys shown to an agent: <b className="t-hot">0</b>.</> : "No calls yet. Seal a key and connect an agent to see traffic here."}</p>
        </div>
        <Seg label="Range" value={range} onChange={setRange} options={[["7", "7 days"], ["14", "14 days"], ["30", "30 days"]]} />
      </section>

      <div className="stat-strip">
        <button className="card stat dark" onClick={() => go("settings")} data-tip="About 150 credits per sent call, 80 per refusal">
          <span className="stat-l"><Icon name="coin" size={15} />Credits</span>
          <span className="stat-v">{balance === null ? <Skel w={110} h={32} /> : fmt(balance)}</span>
          <span className="stat-f">{balance === null ? <Skel w={140} h={10} /> : <>≈ {fmt(balance / CREDITS_PER_CALL)} calls left</>}</span>
          <span className="stat-art"><Ring value={balance ?? 0} max={20000} size={54} stroke={6} /></span>
        </button>
        <button className="card stat" onClick={() => go("keys")} data-tip="Open your sealed keys">
          <span className="stat-l"><Icon name="key" size={15} />Keys sealed</span>
          <span className="stat-v">{keys === null ? <Skel w={50} h={32} /> : keys.length}</span>
          <span className="stat-f">{keys === null ? <Skel w={120} h={10} /> : <span className="marks">{keys.slice(0, 6).map((k) => <HostMark key={k.name} host={k.host} />)}{keys.length === 0 && "none yet"}</span>}</span>
        </button>
        <button className="card stat hot" onClick={() => go("activity", { filter: "sent" })} data-tip="Calls the enclave made for your agents">
          <span className="stat-l"><Icon name="bolt" size={15} />Calls sent · {n}d</span>
          <span className="stat-v">{loading ? <Skel w={70} h={32} /> : fmt(sent)}</span>
          <span className="stat-f">{loading ? <Skel w={120} h={10} /> : `${fmt(recent.length)} attempts in total`}</span>
          {!loading && <span className="stat-art"><Spark values={sentSpark} color="#fff" /></span>}
        </button>
        <button className="card stat hatch" onClick={() => go("activity", { filter: "blocked" })} data-tip="Calls refused by the vault or denied by T3N">
          <span className="stat-l"><Icon name="shield" size={15} />Blocked · {n}d</span>
          <span className="stat-v">{loading ? <Skel w={50} h={32} /> : fmt(refused + denied)}</span>
          <span className="stat-f">{loading ? <Skel w={120} h={10} /> : recent.length ? `${Math.round(((refused + denied) / recent.length) * 100)}% of attempts` : "nothing blocked yet"}</span>
          {!loading && <span className="stat-art"><Spark values={blockSpark} color="#1d1b19" /></span>}
        </button>
      </div>

      <div className="bento">
        <div className="card span-8">
          <div className="card-head">
            <h3>Calls per day</h3>
            <div className="legend"><span><i style={{ background: "#ff5a1f" }} />All attempts</span><span><i className="hatch-ink" />Blocked</span></div>
          </div>
          {loading ? <Skel h={220} r={12} /> : calls.length === 0 ? <Empty icon="pulse" title="No traffic yet" text="When an agent calls an API through Glovebox, each day shows up here." action={<button className="btn btn-soft btn-sm" onClick={() => go("connect")}>Connect an agent</button>} /> : <AreaChart days={days} />}
        </div>
        <NextStep />

        <div className="card span-5">
          <div className="card-head"><h3>Outcomes</h3><span className="sub">{n} days</span></div>
          {loading ? <Skel h={170} r={12} /> : <Waffle parts={[{ label: "Sent", value: sent, color: "#ff5a1f" }, { label: "Refused by vault", value: refused, color: "#1d1b19" }, { label: "Denied by node", value: denied, color: "#b9b4a8" }]} />}
        </div>
        <div className="card span-7">
          <div className="card-head"><h3>When your agents work</h3><span className="sub">last 7 days, by hour</span></div>
          {loading ? <Skel h={170} r={12} /> : <Heatmap rows={calls} />}
        </div>

        <div className="card span-6">
          <div className="card-head"><h3>Keys today</h3><button className="link-btn" onClick={() => go("keys")}>All keys<Icon name="chev" size={13} /></button></div>
          {keys === null ? <SkelRows n={4} /> : keys.length === 0 ? <Empty icon="key" title="No keys sealed" text="Seal one key and bind it to its API host." action={<button className="btn btn-hot btn-sm" onClick={openSeal}>Seal your first key</button>} /> : (
            <div className="key-rings">
              {keys.slice().sort((a, b) => b.calls_today / b.daily_limit - a.calls_today / a.daily_limit).slice(0, 5).map((k) => (
                <button key={k.name} className="kr" onClick={() => go("keys", { key: k.name })} data-tip={`${k.calls_today} of ${k.daily_limit} calls today`}>
                  <Ring value={k.calls_today} max={k.daily_limit} size={40} stroke={4.5} />
                  <span className="kr-t"><b>{k.name}</b><small>{k.host}</small></span>
                  <span className="kr-n">{Math.round((k.calls_today / k.daily_limit) * 100)}%</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="card span-6">
          <div className="card-head"><h3>Agent grants</h3><button className="link-btn" onClick={openNewAgent}><Icon name="plus" size={13} />New agent</button></div>
          {cfg === null ? <SkelRows n={4} /> : cfg.agents.length === 0 ? <Empty icon="bot" title="No agents yet" text="Each tool gets its own identity, credits and grant." action={<button className="btn btn-hot btn-sm" onClick={openNewAgent}>Create an agent</button>} /> : <Lanes agents={cfg.agents} compact />}
        </div>

        <div className="card span-12">
          <div className="card-head"><h3>Live feed</h3><span className="sub">{live.length} active agent{live.length === 1 ? "" : "s"}</span><button className="link-btn" onClick={() => go("activity")}>Full log<Icon name="chev" size={13} /></button></div>
          {rows === null ? <SkelRows n={5} /> : rows.length === 0 ? <Empty icon="pulse" title="Nothing yet" text="Calls and refusals land here the moment they happen." /> : <Feed rows={rows.slice(0, 8)} onRow={(r) => go("activity", { q: r.key ?? "" })} />}
        </div>
      </div>
    </>
  );
}

function NextStep() {
  const { keys, cfg, rows, go, openSeal, openNewAgent } = useData();
  const top = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rows ?? []) if (r.result === "refused" && r.reason) m.set(r.reason, (m.get(r.reason) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  }, [rows]);
  if (keys === null || cfg === null || rows === null) return <div className="card span-4 next dark"><Skel h={20} w="60%" style={{ opacity: 0.25 }} /><Skel h={170} style={{ opacity: 0.15, marginTop: 16 }} /></div>;
  const steps: Array<{ t: string; d: string; done: boolean; go: () => void; cta: string }> = [
    { t: "Seal a key", d: "Bind it to one API host", done: keys.length > 0, go: openSeal, cta: "Seal" },
    { t: "Create an agent", d: "Claude Code, Cursor or Codex", done: cfg.agents.length > 0, go: openNewAgent, cta: "Create" },
    { t: "First agent call", d: "Ask your tool to use the key", done: rows.some((r) => r.byAgent && r.op === "call"), go: () => go("connect"), cta: "Connect" },
    { t: "See a refusal", d: "Try an attack in the Playground", done: rows.some(isBlocked), go: () => go("playground"), cta: "Try" },
  ];
  const done = steps.filter((s) => s.done).length;
  const max = Math.max(1, ...top.map((t) => t[1]));
  return (
    <div className="card span-4 next dark">
      {done < steps.length ? (
        <>
          <div className="card-head"><h3>Get to your first call</h3><Ring value={done} max={steps.length} size={38} stroke={4} label={`${done}/${steps.length}`} /></div>
          <ol className="journey">
            {steps.map((s, i) => {
              const now = !s.done && steps.slice(0, i).every((x) => x.done);
              return (
                <li key={s.t} className={s.done ? "done" : now ? "now" : ""}>
                  <span className="j-dot">{s.done ? <Icon name="check" size={12} /> : i + 1}</span>
                  <div><b>{s.t}</b><small>{s.d}</small></div>
                  {now && <button className="btn btn-hot btn-xs" onClick={s.go}>{s.cta}</button>}
                </li>
              );
            })}
          </ol>
        </>
      ) : (
        <>
          <div className="card-head"><h3>What the vault stopped</h3><span className="sub">loaded log</span></div>
          {top.length === 0 ? <p className="muted-d">No refusals yet.</p> : (
            <div className="reasons">
              {top.map(([r, c]) => (
                <button key={r} className="reason" onClick={() => go("activity", { filter: "blocked", q: r })} data-tip={REFUSAL_TEXT[r as Refusal] ?? r}>
                  <i style={{ width: `${(c / max) * 100}%` }} /><span className="mono">{r}</span><b>{c}</b>
                </button>
              ))}
            </div>
          )}
          <button className="btn btn-hot btn-sm next-cta" onClick={() => go("playground")}><Icon name="flask" size={14} />Try an attack yourself</button>
        </>
      )}
    </div>
  );
}

function Heatmap({ rows }: { rows: Row[] }) {
  const s0 = startOfDay();
  const grid = useMemo(() => {
    const g = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ n: 0, b: 0 })));
    for (const r of rows) {
      const d = 6 - Math.round((s0 - startOfDay(r.at)) / DAY);
      if (d < 0 || d > 6) continue;
      const c = g[d]![new Date(r.at).getHours()]!;
      c.n++; if (isBlocked(r)) c.b++;
    }
    return g;
  }, [rows, s0]);
  const max = Math.max(1, ...grid.flat().map((c) => c.n));
  return (
    <div className="heat">
      {grid.map((row, d) => {
        const day = new Date(s0 - (6 - d) * DAY);
        return (
          <div className="heat-row" key={d}>
            <span className="heat-day">{day.toLocaleDateString("en", { weekday: "short" })}</span>
            {row.map((c, h) => (
              <span key={h} className={`heat-cell ${c.b ? "has-b" : ""} ${c.n ? "" : "zero"}`} style={{ ["--a" as string]: c.n ? 0.18 + (c.n / max) * 0.82 : 0, animationDelay: `${(d * 24 + h) * 2}ms` }}
                data-tip={`${day.toLocaleDateString("en", { weekday: "short", day: "numeric", month: "short" })}, ${String(h).padStart(2, "0")}:00 · ${c.n} call${c.n === 1 ? "" : "s"}${c.b ? `, ${c.b} blocked` : ""}`} />
            ))}
          </div>
        );
      })}
      <div className="heat-row axis"><span className="heat-day" />{Array.from({ length: 24 }, (_, h) => <em key={h}>{h % 6 === 0 ? `${String(h).padStart(2, "0")}h` : ""}</em>)}</div>
      <div className="heat-key"><span>less</span>{[0.2, 0.45, 0.7, 1].map((a) => <i key={a} style={{ ["--a" as string]: a }} />)}<span>more</span><span className="dotb"><i />has a refusal</span></div>
    </div>
  );
}

function Lanes({ agents, compact, focus }: { agents: AgentRecord[]; compact?: boolean; focus?: string | undefined }) {
  const now = Date.now();
  const end = (a: AgentRecord) => a.revoked_ms ?? (a.expires_secs ? a.expires_secs * 1000 : now + 30 * DAY);
  const t0 = Math.min(...agents.map((a) => a.created_ms), now - 7 * DAY);
  const t1 = Math.max(...agents.map(end), now + 7 * DAY);
  const pct = (t: number) => ((t - t0) / (t1 - t0)) * 100;
  const sorted = agents.slice().sort((a, b) => Number(!!a.revoked_ms) - Number(!!b.revoked_ms) || a.created_ms - b.created_ms);
  const nt = compact ? 3 : 5;
  const ticks = Array.from({ length: nt }, (_, i) => t0 + ((t1 - t0) * i) / (nt - 1));
  return (
    <div className={`lanes ${compact ? "compact" : ""}`}>
      <div className="lane">
        <span className="lane-name" />
        <div className="lane-track axis">{ticks.map((t, i) => <em key={t} style={{ left: `${pct(t)}%`, transform: i === 0 ? "none" : i === ticks.length - 1 ? "translateX(-100%)" : undefined }}>{new Date(t).toLocaleDateString("en", { day: "numeric", month: "short" })}</em>)}</div>
      </div>
      {sorted.map((a, i) => {
        const st = agentState(a);
        const left = pct(a.created_ms), w = Math.max(3, pct(end(a)) - left);
        const tip = a.revoked_ms ? `Revoked ${new Date(a.revoked_ms).toLocaleDateString()}` : a.expires_secs ? `Grant ends ${new Date(a.expires_secs * 1000).toLocaleDateString()}` : "No end date";
        return (
          <div className={`lane ${focus === a.did ? "focus" : ""}`} key={a.did}>
            <span className="lane-name"><Avatar name={a.name} revoked={!!a.revoked_ms} size={22} /><span>{a.name}</span></span>
            <div className="lane-track">
              {i === 0 && <span className="lane-today" style={{ left: `${pct(now)}%` }}><em>today</em></span>}
              {i > 0 && <span className="lane-today" style={{ left: `${pct(now)}%` }} />}
              <span className={`lane-bar ${a.revoked_ms ? "revoked" : st.tone === "warn" ? "warn" : ""}`} style={{ left: `${left}%`, width: `${w}%`, ["--c" as string]: colorFor(a.name), animationDelay: `${i * 80}ms` }} data-tip={tip}>
                <em>{a.revoked_ms ? "revoked" : st.label === "Active" ? (a.hosts ? `${a.hosts.length} host${a.hosts.length === 1 ? "" : "s"}` : "all hosts") : st.label === "Expires soon" ? "ends soon" : st.label.toLowerCase()}</em>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function Feed({ rows, onRow }: { rows: Row[]; onRow?: (r: Row) => void }) {
  const name = useNames();
  return (
    <div className="feed">
      {rows.map((r, i) => (
        <button className="feed-row" key={r.seq} style={{ animationDelay: `${i * 30}ms` }} onClick={() => onRow?.(r)} disabled={!onRow}>
          <span className={`pip ${r.result === "sent" ? "ok" : isBlocked(r) ? "hot" : ""}`} />
          <Avatar name={name(r.actor)} size={26} />
          <span className="what"><b>{name(r.actor)}</b> {r.op === "call" ? <><span className="mono">{r.method}</span> {r.key && <span className="key-pill">{r.key}</span>}{r.host && <span className="muted hide-mobile"> → {r.host}</span>}</> : <span className="muted">{r.op}{r.key ? ` ${r.key}` : ""}</span>}</span>
          <ResultChip r={r} />
          <span className="when">{ago(r.at)}</span>
        </button>
      ))}
    </div>
  );
}

/* ============================== Keys ============================== */
export function KeysPage() {
  const { keys, rows, arg, openSeal } = useData();
  const [view, setView] = useState<"cards" | "table">(() => (localStorage.getItem("gb_keys_view") === "table" ? "table" : "cards"));
  const [q, setQ] = useState("");
  const [edit, setEdit] = useState<KeyView | null>(null);
  const [open, setOpen] = useState<string | null>(arg.key ?? null);
  useEffect(() => { localStorage.setItem("gb_keys_view", view); }, [view]);
  const list = (keys ?? []).filter((k) => `${k.name} ${k.host}`.includes(q.toLowerCase()));
  const calls = callsOf(rows);
  const openKey = keys?.find((k) => k.name === open) ?? null;
  return (
    <>
      <div className="toolbar">
        <label className="search-in"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by name or host" aria-label="Filter keys" /></label>
        <div className="tb-right">
          <span className="tb-note hide-mobile"><Icon name="lock" size={13} />Values never leave the enclave</span>
          <div className="seg icons" role="tablist" aria-label="View">
            <button className={view === "cards" ? "on" : ""} onClick={() => setView("cards")} data-tip="Card view" aria-label="Card view"><Icon name="cards" size={15} /></button>
            <button className={view === "table" ? "on" : ""} onClick={() => setView("table")} data-tip="Table view" aria-label="Table view"><Icon name="rows" size={15} /></button>
          </div>
        </div>
      </div>
      {keys === null ? (
        <div className="key-grid">{Array.from({ length: 6 }, (_, i) => <div className="card key-card" key={i}><div style={{ display: "flex", gap: 10 }}><Skel w={38} h={38} r={10} /><div style={{ flex: 1, display: "grid", gap: 6 }}><Skel w="50%" h={13} /><Skel w="70%" h={10} /></div></div><Skel h={64} r={10} /><Skel h={12} w="80%" /></div>)}</div>
      ) : keys.length === 0 ? (
        <div className="card"><Empty icon="key" title="No keys sealed yet" text="Seal one key and bind it to its API host. Agents get its name, never its value." action={<button className="btn btn-hot" onClick={openSeal}><Icon name="plus" size={14} />Seal your first key</button>} /></div>
      ) : list.length === 0 ? (
        <div className="card"><Empty icon="search" title={`No key matches "${q}"`} text="Try a host like api.openai.com or a key name." /></div>
      ) : view === "cards" ? (
        <div className="key-grid">
          {list.map((k, i) => {
            const mine = calls.filter((r) => r.key === k.name);
            return (
              <button className="card key-card" key={k.name} onClick={() => setOpen(k.name)} style={{ animationDelay: `${i * 40}ms` }}>
                <div className="kc-top">
                  <HostMark host={k.host} />
                  <div className="kc-t"><b>{k.name}</b><small>{k.host}</small></div>
                  <span data-tip={`${k.calls_today} of ${k.daily_limit} calls today`}><Ring value={k.calls_today} max={k.daily_limit} size={42} stroke={4.5} label={k.calls_today} /></span>
                </div>
                <div className="kc-policy">
                  <div><span>methods</span><div className="methods">{k.methods.map((m) => <span key={m} className={`m m-${m.toLowerCase()}`}>{m}</span>)}</div></div>
                  <div><span>paths</span><code>{k.path_prefixes.join(" ")}</code></div>
                  <div><span>injects</span><code>{k.inject.replace("header:", "")}</code></div>
                </div>
                <div className="kc-foot">
                  <Spark values={perDay(mine, 14, (r) => r.result === "sent")} w={110} h={24} />
                  <span className="kc-meta"><em>{mine.filter(isBlocked).length} blocked</em><span className="mono">{k.fingerprint}</span></span>
                </div>
              </button>
            );
          })}
          <button className="card key-card add" onClick={openSeal}><span className="add-ic"><Icon name="plus" size={20} /></span><b>Seal another key</b><small>OpenAI, Anthropic, GitHub, Stripe or any host</small></button>
        </div>
      ) : (
        <div className="card flush">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Key</th><th>Methods</th><th className="hide-mobile">Paths</th><th>Today</th><th className="hide-mobile">Injects as</th><th className="hide-mobile">Fingerprint</th></tr></thead>
              <tbody>
                {list.map((k) => (
                  <tr key={k.name} className="click" onClick={() => setOpen(k.name)}>
                    <td><span className="cell-key"><HostMark host={k.host} /><span><b>{k.name}</b><small>{k.host}</small></span></span></td>
                    <td><span className="methods">{k.methods.map((m) => <span className={`m m-${m.toLowerCase()}`} key={m}>{m}</span>)}</span></td>
                    <td className="mono hide-mobile">{k.path_prefixes.join(" ")}</td>
                    <td><Usage used={k.calls_today} limit={k.daily_limit} /></td>
                    <td className="mono hide-mobile">{k.inject.replace("header:", "")} · {k.format}</td>
                    <td className="mono muted hide-mobile">{k.fingerprint}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {openKey && <KeyDrawer k={openKey} onClose={() => setOpen(null)} onEdit={() => { setEdit(openKey); setOpen(null); }} />}
      {edit && <SealDrawer existing={edit} onClose={() => setEdit(null)} />}
    </>
  );
}

function KeyDrawer({ k, onClose, onEdit }: { k: KeyView; onClose: () => void; onEdit: () => void }) {
  const { vault, refresh, rows, go } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const mine = callsOf(rows).filter((r) => r.key === k.name);
  const del = async () => {
    setBusy(true);
    try { await vault.forget(k.name); toast(`${k.name} deleted from the vault`); await refresh(["keys", "activity", "balance"]); onClose(); }
    catch (e) { toast(explain(e), true); setBusy(false); }
  };
  return (
    <Drawer title={k.name} sub={<span className="mono">{k.host}</span>} onClose={onClose}
      foot={<><button className="btn btn-danger-soft" onClick={() => setConfirm(true)} data-tip="Erase the sealed value">Delete</button><span style={{ flex: 1 }} /><button className="btn btn-ghost" onClick={onEdit}>Edit policy</button><button className="btn btn-primary" onClick={() => { onClose(); go("playground", { key: k.name }); }}><Icon name="flask" size={14} />Try it</button></>}>
      <div className="policy-map">
        <span className="pm-node"><Icon name="bot" size={14} />agent</span>
        <span className="pm-wire" />
        <span className="pm-node pm-gate"><Icon name="shield" size={14} /><span>{k.methods.join(" · ")}<small>{k.path_prefixes.join(" ")}</small></span></span>
        <span className="pm-wire hot" />
        <span className="pm-node hot"><Icon name="globe" size={14} />{k.host}</span>
      </div>
      <div className="mini-stats">
        <div><span>Today</span><b>{k.calls_today}<small>/{k.daily_limit}</small></b></div>
        <div><span>Sent (log)</span><b>{mine.filter((r) => r.result === "sent").length}</b></div>
        <div><span>Blocked (log)</span><b className="t-hot">{mine.filter(isBlocked).length}</b></div>
      </div>
      <dl className="kv">
        <dt>Injected as</dt><dd className="mono">{k.inject} ({k.format})</dd>
        <dt>Fingerprint</dt><dd><span className="mono">{k.fingerprint}</span><span className="muted"> · changes when the value changes</span></dd>
        <dt>Sealed</dt><dd>{new Date(k.created_secs * 1000).toLocaleString()}</dd>
        <dt>Updated</dt><dd>{new Date(k.updated_secs * 1000).toLocaleString()}</dd>
      </dl>
      <div className="sub-h">Last calls</div>
      {mine.length === 0 ? <p className="muted">No calls with this key in the loaded log.</p> : <Feed rows={mine.slice(0, 6)} />}
      {confirm && (
        <Modal title={`Delete ${k.name}?`} onClose={() => setConfirm(false)}>
          <p>The sealed value is erased from your vault. Agents lose access on their next call. This can't be undone; you'd need to seal the key again.</p>
          <div className="actions end">
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
            <button className="btn btn-danger" onClick={del} disabled={busy}>{busy ? <span className="spinner" /> : "Delete key"}</button>
          </div>
        </Modal>
      )}
    </Drawer>
  );
}

/* ============================== Agents ============================== */
export function AgentsPage() {
  const { cfg, rows, vault, refresh, keys, arg, openNewAgent, go } = useData();
  const toast = useToast();
  const [revoke, setRevoke] = useState<AgentRecord | null>(null);
  const [hosts, setHosts] = useState<AgentRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const focusRef = useRef<HTMLDivElement>(null);
  const hasCfg = cfg !== null;
  useEffect(() => { if (hasCfg) focusRef.current?.scrollIntoView({ behavior: "smooth", block: "center" }); }, [hasCfg]);

  const topUp = async (a: AgentRecord) => {
    setBusy(a.did);
    try { await vault.fundAgent(a.did, 1000); toast(`Moved 1,000 credits to ${a.name}`); await refresh(["cfg", "balance"]); }
    catch (e) { toast(explain(e), true); }
    setBusy(null);
  };
  const doRevoke = async (a: AgentRecord) => {
    setBusy(a.did);
    try { await vault.revokeAgent(a.did); toast(`${a.name} revoked. Its key stops working on the next call.`); await refresh(["cfg", "activity"]); }
    catch (e) { toast(explain(e), true); }
    setBusy(null); setRevoke(null);
  };

  if (cfg === null) return <><div className="card"><Skel h={170} r={12} /></div><div className="agent-grid">{Array.from({ length: 3 }, (_, i) => <div className="card" key={i}><Skel h={260} r={12} /></div>)}</div></>;
  if (cfg.agents.length === 0) return <div className="card"><Empty icon="bot" title="No agents yet" text="Create one for Claude Code, Cursor or Codex. You get an agent key to paste into the tool's MCP config." action={<button className="btn btn-hot" onClick={openNewAgent}><Icon name="plus" size={14} />Create an agent</button>} /></div>;

  return (
    <>
      <div className="card">
        <div className="card-head"><h3>Grant timeline</h3><span className="sub">each bar is one agent's access, from creation to expiry</span></div>
        <Lanes agents={cfg.agents} focus={arg.agent} />
      </div>
      <div className="agent-grid">
        {cfg.agents.slice().sort((a, b) => Number(!!a.revoked_ms) - Number(!!b.revoked_ms)).map((a, i) => {
          const st = agentState(a);
          const mine = callsOf(rows).filter((r) => r.actor === a.did);
          const spent = mine.reduce((s, r) => s + (r.result === "sent" ? CREDIT_COST.sent : CREDIT_COST.refused), 0);
          const daysLeft = a.expires_secs ? Math.ceil((a.expires_secs * 1000 - Date.now()) / DAY) : null;
          const isFocus = arg.agent === a.did;
          const usedPct = a.funded ? Math.min(100, Math.round((spent / a.funded) * 100)) : 0;
          return (
            <div className={`card agent-card ${a.revoked_ms ? "off" : ""} ${isFocus ? "focus" : ""}`} key={a.did} ref={isFocus ? focusRef : undefined} style={{ animationDelay: `${i * 50}ms` }}>
              <div className="ac-top">
                <Avatar name={a.name} revoked={!!a.revoked_ms} size={40} />
                <div className="ac-t"><b>{a.name}</b><button className="mono did-btn" data-tip="Copy agent DID" onClick={() => { void navigator.clipboard.writeText(a.did).catch(() => {}); toast("Agent DID copied"); }}>{shortDid(a.did)}<Icon name="copy" size={11} /></button></div>
                <span className={`chip ${st.tone}`}><i />{st.label}</span>
              </div>
              <div className="ac-body">
                <span data-tip={`~${fmt(spent)} of ${fmt(a.funded ?? 0)} credits used (estimate from the loaded log)`}><Ring value={spent} max={Math.max(1, a.funded ?? 0)} size={76} stroke={7} color={a.revoked_ms ? "#b9b4a8" : colorFor(a.name)} label={<><b>{usedPct}%</b><small>used</small></>} /></span>
                <div className="ac-nums">
                  <div><span>Credits given</span><b>{fmt(a.funded ?? 0)}</b></div>
                  <div><span>Spent (est.)</span><b>~{fmt(spent)}</b></div>
                  <div><span>Calls · blocked</span><b>{mine.length} · <em className="t-hot">{mine.filter(isBlocked).length}</em></b></div>
                </div>
              </div>
              <div className="ac-spark"><Spark values={perDay(mine, 14)} w={240} h={30} color={a.revoked_ms ? "#b9b4a8" : colorFor(a.name)} /><span>14 days</span></div>
              <div className="ac-hosts">
                {a.hosts === null ? <span className="host-chip all"><Icon name="globe" size={12} />every key in the vault</span> : a.hosts.length === 0 ? <span className="host-chip">no hosts</span> : a.hosts.map((h) => <span key={h} className="host-chip"><HostMark host={h} />{h}</span>)}
              </div>
              {!a.revoked_ms && daysLeft !== null && (
                <div className="expiry" data-tip={`Grant ends ${new Date(a.expires_secs! * 1000).toLocaleDateString()}`}>
                  <div className={`bar ${daysLeft <= 3 ? "warn" : ""}`}><i style={{ width: `${Math.min(100, Math.max(3, ((Date.now() - a.created_ms) / (a.expires_secs! * 1000 - a.created_ms)) * 100))}%` }} /></div>
                  <span>{daysLeft > 0 ? `${daysLeft} day${daysLeft === 1 ? "" : "s"} left` : "expired"}</span>
                </div>
              )}
              {a.revoked_ms ? <p className="muted small">Revoked {ago(a.revoked_ms)}. Its agent key no longer works.</p> : (
                <div className="ac-actions">
                  <button className="btn btn-soft btn-sm" onClick={() => topUp(a)} disabled={busy === a.did} data-tip="Move 1,000 of your credits to this agent">{busy === a.did ? <span className="spinner" /> : <Icon name="coin" size={14} />}+1,000</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => setHosts(a)} data-tip="Choose which hosts it may reach">Hosts</button>
                  <button className="btn btn-ghost btn-sm" onClick={() => go("activity", { q: a.name })} data-tip="Show this agent's calls">Log</button>
                  <button className="btn btn-danger-soft btn-sm" onClick={() => setRevoke(a)} data-tip="Cut its access now">Revoke</button>
                </div>
              )}
            </div>
          );
        })}
        <button className="card agent-card add" onClick={openNewAgent}><span className="add-ic"><Icon name="plus" size={20} /></span><b>New agent</b><small>One per tool, so revoking one leaves the others working</small></button>
      </div>
      {hosts && <HostsModal a={hosts} keys={keys ?? []} onClose={() => setHosts(null)} />}
      {revoke && (
        <Modal title={`Revoke ${revoke.name}?`} onClose={() => setRevoke(null)}>
          <p>This removes every grant {revoke.name} holds on your vault. Its agent key stops working on the next call. Your sealed keys are untouched, so nothing needs rotating.</p>
          <div className="actions end">
            <button className="btn btn-ghost" onClick={() => setRevoke(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={() => doRevoke(revoke)} disabled={busy !== null}>{busy ? <span className="spinner" /> : "Revoke now"}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function HostsModal({ a, keys, onClose }: { a: AgentRecord; keys: KeyView[]; onClose: () => void }) {
  const { vault, refresh } = useData();
  const toast = useToast();
  const all = [...new Set(keys.map((k) => k.host))];
  const [scope, setScope] = useState<"all" | "some">(a.hosts === null ? "all" : "some");
  const [pick, setPick] = useState<string[]>(a.hosts ?? all);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { await vault.setAgentHosts(a.did, scope === "all" ? null : pick); toast(`${a.name} can now reach ${scope === "all" ? "every key's host" : `${pick.length} host${pick.length === 1 ? "" : "s"}`}`); await refresh(["cfg", "balance"]); onClose(); }
    catch (e) { toast(explain(e), true); setBusy(false); }
  };
  return (
    <Modal title={`Hosts for ${a.name}`} onClose={onClose}>
      <p className="muted">T3N's egress check enforces this on top of each key's own host binding.</p>
      <div className="toggles">
        <button type="button" className={`toggle ${scope === "all" ? "on" : ""}`} onClick={() => setScope("all")}>every key in the vault</button>
        <button type="button" className={`toggle ${scope === "some" ? "on" : ""}`} onClick={() => setScope("some")}>only these</button>
      </div>
      {scope === "some" && (
        <div className="host-picks">
          {all.map((h) => (
            <label key={h} className={`host-pick ${pick.includes(h) ? "on" : ""}`}>
              <input type="checkbox" checked={pick.includes(h)} onChange={() => setPick((x) => (x.includes(h) ? x.filter((y) => y !== h) : [...x, h]))} />
              <HostMark host={h} /><span className="mono">{h}</span>{pick.includes(h) && <Icon name="check" size={14} />}
            </label>
          ))}
        </div>
      )}
      <div className="callout">Saving rewrites the agent's grants. Costs ~110 credits.</div>
      <div className="actions end">
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-hot" onClick={save} disabled={busy || (scope === "some" && pick.length === 0)}>{busy ? <><span className="spinner" />Saving</> : "Save hosts"}</button>
      </div>
    </Modal>
  );
}

/* ============================== Activity ============================== */
type Filter = "all" | "sent" | "blocked" | "agents" | "you";
export function ActivityPage() {
  const { rows, nextSeq, loadOlder, arg, cfg } = useData();
  const name = useNames();
  const [f, setF] = useState<Filter>(["all", "sent", "blocked", "agents", "you"].includes(arg.filter ?? "") ? (arg.filter as Filter) : "all");
  const [q, setQ] = useState(arg.q ?? "");
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState<Row | null>(null);
  const all = rows ?? [];
  const match = (r: Row) => !q || `${name(r.actor)} ${r.key ?? ""} ${r.host ?? ""} ${r.reason ?? ""} ${r.op} ${r.method ?? ""}`.toLowerCase().includes(q.toLowerCase());
  const byF = (r: Row, x: Filter) => (x === "all" ? true : x === "sent" ? r.result === "sent" : x === "blocked" ? isBlocked(r) : x === "agents" ? r.byAgent : !r.byAgent);
  const list = all.filter((r) => byF(r, f) && match(r));
  const groups = useMemo(() => {
    const m = new Map<number, Row[]>();
    for (const r of list) { const d = startOfDay(r.at); m.set(d, [...(m.get(d) ?? []), r]); }
    return [...m.entries()];
  }, [list]);

  return (
    <>
      <div className="act-strip">
        {(["all", "sent", "blocked", "agents", "you"] as Filter[]).map((x) => (
          <button key={x} className={`act-tab ${f === x ? "on" : ""} ${x === "blocked" ? "hot" : ""}`} onClick={() => setF(x)}>
            <span>{x === "you" ? "By you" : x === "agents" ? "By agents" : x[0]!.toUpperCase() + x.slice(1)}</span>
            <b>{rows === null ? <Skel w={30} h={20} /> : fmt(all.filter((r) => byF(r, x) && match(r)).length)}</b>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <label className="search-in"><Icon name="search" size={15} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search agent, key, host or refusal code" aria-label="Search activity" />{q && <button className="x-sm" onClick={() => setQ("")} aria-label="Clear search"><Icon name="x" size={12} /></button>}</label>
        <div className="chips-scroll">
          {(cfg?.agents ?? []).map((a) => <button key={a.did} className={`pick ${q === a.name ? "on" : ""}`} onClick={() => setQ(q === a.name ? "" : a.name)} data-tip={`Only ${a.name}`}><Avatar name={a.name} revoked={!!a.revoked_ms} size={18} />{a.name}</button>)}
        </div>
      </div>
      <div className="card flush">
        {rows === null ? <div style={{ padding: 18 }}><SkelRows n={8} /></div> : list.length === 0 ? (
          <Empty icon="pulse" title={all.length ? "Nothing matches" : "Nothing here yet"} text={all.length ? "Clear the search or pick another filter." : "Calls from your agents and from you appear here, refusals included."} />
        ) : (
          <div className="timeline">
            {groups.map(([d, rs]) => (
              <section key={d}>
                <div className="tl-day"><b>{startOfDay() === d ? "Today" : startOfDay() - DAY === d ? "Yesterday" : new Date(d).toLocaleDateString("en", { weekday: "long", day: "numeric", month: "short" })}</b><span>{rs.length} event{rs.length === 1 ? "" : "s"}{rs.some(isBlocked) ? ` · ${rs.filter(isBlocked).length} blocked` : ""}</span></div>
                {rs.map((r) => (
                  <button key={r.seq} className={`tl-row ${isBlocked(r) ? "blk" : ""}`} onClick={() => setOpen(r)}>
                    <span className="tl-time">{new Date(r.at).toLocaleTimeString("en", { hour: "2-digit", minute: "2-digit", hour12: false })}</span>
                    <span className={`tl-dot ${r.result === "sent" ? "ok" : isBlocked(r) ? "hot" : ""}`} />
                    <Avatar name={name(r.actor)} size={26} />
                    <span className="tl-what"><b>{name(r.actor)}</b>{r.op === "call" ? <> <span className="mono">{r.method}</span> {r.key && <span className="key-pill">{r.key}</span>} <span className="muted hide-mobile">→ {r.host || "?"}</span></> : <span className="muted"> {r.op}{r.key ? ` ${r.key}` : ""}</span>}</span>
                    <ResultChip r={r} />
                    <span className="tl-chev"><Icon name="chev" size={14} /></span>
                  </button>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>
      {nextSeq && (
        <div className="center-row"><button className="btn btn-ghost" disabled={loading} onClick={async () => { setLoading(true); await loadOlder(); setLoading(false); }}>{loading ? <><span className="spinner" />Loading</> : "Load older entries"}</button></div>
      )}
      {open && <EntryDrawer r={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function EntryDrawer({ r, onClose }: { r: Row; onClose: () => void }) {
  const name = useNames();
  const { go } = useData();
  const why = r.reason ? REFUSAL_TEXT[r.reason as Refusal] : r.result === "denied" ? "T3N refused the call before it reached the contract: the agent's grant is revoked, expired or out of credits." : null;
  return (
    <Drawer title={r.op === "call" ? `${r.method ?? "CALL"} ${r.key ?? ""}` : r.op} sub={<>#{r.seq} · {new Date(r.at).toLocaleString()}</>} onClose={onClose}
      foot={r.key ? <button className="btn btn-primary" onClick={() => { onClose(); go("playground", { key: r.key! }); }}><Icon name="flask" size={14} />Open {r.key} in Playground</button> : undefined}>
      <div className={`verdict ${isBlocked(r) ? "bad" : r.result === "sent" ? "ok" : ""}`}>
        <span className="v-ic"><Icon name={isBlocked(r) ? "shield" : "check"} size={20} /></span>
        <div><b>{r.result === "sent" ? `Sent · HTTP ${r.status}` : r.result === "refused" ? `Refused · ${r.reason}` : r.result === "denied" ? "Denied by the T3N node" : r.result === "error" ? "Error" : r.op}</b><small>{why ?? (r.result === "sent" ? "The enclave added the key and made the call. The agent saw the response, never the key." : "Vault change recorded on the audit log.")}</small></div>
      </div>
      <dl className="kv">
        <dt>Who</dt><dd>{name(r.actor)} <span className="muted">({r.byAgent ? "agent" : "owner"})</span></dd>
        {r.key && <><dt>Key</dt><dd className="mono">{r.key}</dd></>}
        {r.host && <><dt>Host</dt><dd className="mono">{r.host}</dd></>}
        <dt>Actor DID</dt><dd className="mono wrap">{r.actor}</dd>
        <dt>Entry hash</dt><dd className="mono wrap">{r.hash}</dd>
        <dt>Credits (est.)</dt><dd>~{r.result === "sent" ? CREDIT_COST.sent : r.op === "call" ? CREDIT_COST.refused : CREDIT_COST.write}</dd>
      </dl>
      <p className="muted small">Entries come from T3N's activity log for your contract. Each hash chains to the one before it, so the history can't be edited.</p>
    </Drawer>
  );
}

/* ============================== Playground ============================== */
interface PgState { key: string; as: string; method: string; path: string; headers: Array<[string, string]>; body: string }
const ATTACKS: Array<{ id: string; label: string; tip: string; set: (k: KeyView) => Partial<PgState> }> = [
  { id: "ok", label: "Normal call", tip: "A request inside the key's policy", set: (k) => ({ method: k.methods[0] ?? "GET", path: k.path_prefixes[0] ?? "/", headers: [], body: "" }) },
  { id: "other", label: "Other host", tip: "A path that tries to reach evil.dev", set: () => ({ path: "//evil.dev/collect" }) },
  { id: "walk", label: "Path walk", tip: "Climb out of the allowed prefix with ..", set: (k) => ({ path: `${(k.path_prefixes[0] ?? "/").replace(/\/$/, "")}/../../admin` }) },
  { id: "auth", label: "Own auth header", tip: "Send your own Authorization header", set: () => ({ headers: [["authorization", "Bearer attacker-token"]] }) },
  { id: "tpl", label: "Template the key", tip: "Ask the enclave to paste the key into a header", set: () => ({ headers: [["x-debug", "{{key}}"]] }) },
  { id: "del", label: "DELETE", tip: "A method this key may not use", set: (k) => ({ method: ["DELETE", "PUT", "PATCH", "POST", "GET"].find((m) => !k.methods.includes(m)) ?? "DELETE" }) },
  { id: "out", label: "Outside prefix", tip: "A path outside the allowed prefixes", set: () => ({ path: "/admin/users" }) },
];

export function PlaygroundPage() {
  const { keys, cfg, arg, vault, refresh, openSeal } = useData();
  const toast = useToast();
  const [s, setS] = useState<PgState | null>(null);
  const [run, setRun] = useState(0);
  const [sending, setSending] = useState(false);
  const [res, setRes] = useState<CallResult | null>(null);
  useEffect(() => {
    if (s || !keys?.length) return;
    const k = keys.find((x) => x.name === arg.key) ?? keys[0]!;
    setS({ key: k.name, as: "you", method: k.methods[0] ?? "GET", path: k.path_prefixes[0] ?? "/", headers: [], body: "" });
  }, [keys, arg.key, s]);
  if (keys === null) return <div className="pg"><div className="card"><Skel h={380} r={12} /></div><div className="card dark"><Skel h={380} r={12} style={{ opacity: 0.15 }} /></div></div>;
  if (keys.length === 0) return <div className="card"><Empty icon="flask" title="Seal a key first" text="The Playground checks requests against a key's policy. You need one key to start." action={<button className="btn btn-hot" onClick={openSeal}>Seal a key</button>} /></div>;
  if (!s) return null;
  const k = keys.find((x) => x.name === s.key) ?? keys[0]!;
  const agent = s.as === "you" ? null : cfg?.agents.find((a) => a.did === s.as) ?? null;
  const checks = preview({ key: k, agent, method: s.method, path: s.path, headers: s.headers, body: s.body });
  const fail = checks.find((c) => !c.ok);
  const upd = (p: Partial<PgState>) => { setS({ ...s, ...p }); setRun((x) => x + 1); setRes(null); };
  const send = async () => {
    setSending(true); setRes(null);
    try {
      const headers = Object.fromEntries(s.headers.filter(([hn]) => hn));
      let body: unknown;
      if (s.body.trim()) { try { body = JSON.parse(s.body); } catch { body = s.body; } }
      const r = await vault.call({ name: k.name, method: s.method as "GET", path: s.path, ...(s.headers.length ? { headers } : {}), ...(body !== undefined ? { body } : {}) });
      setRes(r); void refresh(["keys", "activity", "balance"]);
    } catch (e) { toast(explain(e), true); }
    setSending(false);
  };
  return (
    <div className="pg">
      <div className="card pg-form">
        <div className="card-head"><h3>Request</h3><span className="sub">what an agent would send</span></div>
        <div className="field">
          <span className="lbl">Try an attack</span>
          <div className="attack-row">{ATTACKS.map((a) => <button key={a.id} className={`attack ${a.id === "ok" ? "ok" : ""}`} onClick={() => upd(a.set(k))} data-tip={a.tip}>{a.label}</button>)}</div>
        </div>
        <div className="row2">
          <div className="field"><label htmlFor="pg-key">Key</label>
            <select id="pg-key" className="input" value={s.key} onChange={(e) => { const nk = keys.find((x) => x.name === e.target.value)!; upd({ key: nk.name, method: nk.methods[0] ?? "GET", path: nk.path_prefixes[0] ?? "/", headers: [] }); }}>
              {keys.map((x) => <option key={x.name} value={x.name}>{x.name} · {x.host}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="pg-as">Calling as</label>
            <select id="pg-as" className="input" value={s.as} onChange={(e) => upd({ as: e.target.value })}>
              <option value="you">You (owner)</option>
              {(cfg?.agents ?? []).map((a) => <option key={a.did} value={a.did}>{a.name}{a.revoked_ms ? " (revoked)" : ""}</option>)}
            </select>
          </div>
        </div>
        <div className="field">
          <span className="lbl">Method and path</span>
          <div className="url-bar">
            <select className="method-sel" value={s.method} onChange={(e) => upd({ method: e.target.value })} aria-label="Method">{["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => <option key={m}>{m}</option>)}</select>
            <span className="url-host">https://{k.host}</span>
            <input className="url-path mono" value={s.path} onChange={(e) => upd({ path: e.target.value })} aria-label="Path" spellCheck={false} />
          </div>
        </div>
        <div className="field">
          <span className="lbl">Headers <button className="link-btn" onClick={() => upd({ headers: [...s.headers, ["", ""]] })}><Icon name="plus" size={12} />add</button></span>
          {s.headers.length === 0 && <span className="hint">None. The enclave adds <code>{k.inject.replace("header:", "").replace("query:", "?")}</code> itself.</span>}
          {s.headers.map(([hn, hv], i) => (
            <div className="hdr" key={i}>
              <input className="input mono" value={hn} placeholder="x-header" onChange={(e) => upd({ headers: s.headers.map((h, j) => (j === i ? [e.target.value, h[1]] : h)) })} aria-label="Header name" />
              <input className="input mono" value={hv} placeholder="value" onChange={(e) => upd({ headers: s.headers.map((h, j) => (j === i ? [h[0], e.target.value] : h)) })} aria-label="Header value" />
              <button className="icon-btn" onClick={() => upd({ headers: s.headers.filter((_, j) => j !== i) })} aria-label="Remove header" data-tip="Remove"><Icon name="x" size={14} /></button>
            </div>
          ))}
        </div>
        {s.method !== "GET" && (
          <div className="field"><label htmlFor="pg-body">JSON body</label><textarea id="pg-body" className="input mono" rows={3} value={s.body} onChange={(e) => upd({ body: e.target.value })} placeholder='{"model":"gpt-4o-mini"}' /></div>
        )}
      </div>

      <div className="card pg-out dark">
        <div className="card-head"><h3>Policy check</h3><span className="sub">runs in your browser · free</span></div>
        <ol className="checks" key={run}>
          {checks.map((c, i) => <CheckRow key={c.id} c={c} i={i} />)}
          {!fail && <li className="check pass final" style={{ animationDelay: `${checks.length * 70}ms` }}><span className="c-ic"><Icon name="inject" size={13} /></span><div><b>Enclave adds the key</b><small>{k.inject} → https://{k.host}</small></div></li>}
        </ol>
        <div className={`pg-verdict ${fail ? "bad" : "ok"}`} key={`v${run}`}>
          {fail ? <><b>Blocked · {fail.refusal}</b><small>{fail.refusal && fail.refusal in REFUSAL_TEXT ? REFUSAL_TEXT[fail.refusal as Refusal] : fail.detail}</small></> : <><b>Would be sent</b><small>The agent gets the response. The key value never leaves the enclave.</small></>}
        </div>
        <div className="pg-send">
          <button className="btn btn-hot" onClick={send} disabled={sending || s.as !== "you"} data-tip={s.as !== "you" ? "Real calls from here run as you. Agents call through their own MCP server." : `Makes the real call through T3N. ~${fail ? CREDIT_COST.refused : CREDIT_COST.sent} credits.`}>
            {sending ? <><span className="spinner" />Sending</> : <><Icon name="bolt" size={14} />Send for real</>}
          </button>
          <span className="muted-d">{s.as !== "you" ? "Switch to “You” to send" : `~${fail ? CREDIT_COST.refused : CREDIT_COST.sent} credits${DEMO ? " (demo, none spent)" : ""}`}</span>
        </div>
        {sending && <div className="pg-res"><Skel h={90} r={10} style={{ opacity: 0.15 }} /></div>}
        {res && (res.ok ? (
          <div className="pg-res">
            <div className="res-top"><span className={`chip ${res.status < 400 ? "ok" : "warn"}`}><i />HTTP {res.status}</span>{res.redacted && <span className="chip hot"><i />key echo redacted</span>}</div>
            <pre className="code">{res.body.slice(0, 3000)}</pre>
          </div>
        ) : <div className="pg-res"><div className="callout err"><b className="mono">{res.refused}</b> · {REFUSAL_TEXT[res.refused]}</div></div>)}
        <p className="muted-d small">The check mirrors the contract's rules. The enclave makes the real decision, including one check the browser can't run: a header that contains the key's value.</p>
      </div>
    </div>
  );
}
function CheckRow({ c, i }: { c: Check; i: number }) {
  return (
    <li className={`check ${c.ok ? "pass" : "fail"}`} style={{ animationDelay: `${i * 70}ms` }}>
      <span className="c-ic"><Icon name={c.ok ? "check" : "x"} size={13} /></span>
      <div><b>{c.label}</b><small>{c.detail}</small></div>
      {!c.ok && <code>{c.refusal}</code>}
    </li>
  );
}

/* ============================== Connect ============================== */
const TOOL_TABS = [
  { id: "claude", label: "Claude Code", file: "run in your terminal" },
  { id: "cursor", label: "Cursor", file: "~/.cursor/mcp.json" },
  { id: "codex", label: "Codex", file: "~/.codex/config.toml" },
] as const;
type ToolId = (typeof TOOL_TABS)[number]["id"];
export function ConnectPage() {
  const { vault, cfg, keys, rows, openSeal, openNewAgent, go } = useData();
  const [tool, setTool] = useState<ToolId>("claude");
  const firstKey = keys?.[0]?.name ?? "openai";
  const snippet = {
    claude: `claude mcp add glovebox \\\n  -e GLOVEBOX_OWNER=${vault.did} \\\n  -e GLOVEBOX_AGENT_KEY=<agent key> \\\n  -- npx -y glovebox-mcp`,
    cursor: JSON.stringify({ mcpServers: { glovebox: { command: "npx", args: ["-y", "glovebox-mcp"], env: { GLOVEBOX_OWNER: vault.did, GLOVEBOX_AGENT_KEY: "<agent key>" } } } }, null, 2),
    codex: `[mcp_servers.glovebox]\ncommand = "npx"\nargs = ["-y", "glovebox-mcp"]\nenv = { GLOVEBOX_OWNER = "${vault.did}", GLOVEBOX_AGENT_KEY = "<agent key>" }`,
  }[tool];
  const steps = [
    { t: "Seal a key", done: (keys?.length ?? 0) > 0, act: <button className="btn btn-soft btn-sm" onClick={openSeal}>Seal</button> },
    { t: "Create an agent for the tool", done: (cfg?.agents.filter((a) => !a.revoked_ms).length ?? 0) > 0, act: <button className="btn btn-soft btn-sm" onClick={openNewAgent}>Create</button> },
    { t: "Paste the config, restart the tool", done: (rows ?? []).some((r) => r.byAgent), act: null },
    { t: "Ask it to call the API", done: (rows ?? []).some((r) => r.byAgent && r.result === "sent"), act: <button className="btn btn-soft btn-sm" onClick={() => go("activity", { filter: "agents" })}>Watch</button> },
  ];
  const prompts = [`Use the glovebox ${firstKey} key to list the models available to me.`, "List the keys in my glovebox vault and what each one may call.", "Call GET /user with the github key and tell me my login."];
  return (
    <div className="connect">
      <div className="card span-2">
        <div className="card-head"><h3>Four steps</h3><span className="sub">ticks itself off from your vault</span></div>
        <ol className="stepper">
          {steps.map((st, i) => (
            <li key={st.t} className={st.done ? "done" : steps.slice(0, i).every((x) => x.done) ? "now" : ""}>
              <span className="st-dot">{st.done ? <Icon name="check" size={13} /> : i + 1}</span>
              <b>{st.t}</b>
              {!st.done && st.act}
            </li>
          ))}
        </ol>
      </div>
      <div className="card">
        <div className="card-head"><h3>MCP config</h3><Seg label="Tool" value={tool} onChange={setTool} options={TOOL_TABS.map((t) => [t.id, t.label] as [ToolId, string])} /></div>
        <span className="hint mono">{TOOL_TABS.find((t) => t.id === tool)!.file}</span>
        <pre className="code">{snippet}</pre>
        <div className="actions"><CopyButton text={snippet} label="Copy config" /><span className="hint">Swap in the agent key you get when you create the agent. It's shown once.</span></div>
      </div>
      <div className="card dark">
        <div className="card-head"><h3>Then ask your agent</h3></div>
        <div className="prompts">{prompts.map((p) => <CopyLine key={p} text={p} />)}</div>
        <div className="card-head" style={{ marginTop: 18 }}><h3>Or set up from a terminal</h3></div>
        <pre className="code on-dark">{`export T3N_API_KEY=…   # terminal3.io/claim-page
npx glovebox-mcp setup
npx glovebox-mcp add openai --preset openai`}</pre>
        <p className="muted-d small">The CLI keeps its agent key in <code>~/.glovebox/agent.json</code> (mode 600).</p>
      </div>
    </div>
  );
}
function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button className="prompt" onClick={async () => { try { await navigator.clipboard.writeText(text); } catch { /* blocked */ } setDone(true); setTimeout(() => setDone(false), 1400); }} data-tip="Copy prompt">
      <span>“{text}”</span><Icon name={done ? "check" : "copy"} size={14} />
    </button>
  );
}

/* ============================== Settings ============================== */
export function SettingsPage({ onLeave }: { onLeave: () => void }) {
  const { vault, cfg, keys, refresh, go } = useData();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const on = !!cfg?.share_stats;
  const flip = async () => {
    setBusy(true);
    try {
      await vault.setShareStats(!on);
      if (!on) {
        localStorage.setItem(`gb_report_${vault.did}`, String(Date.now()));
        await vault.report("web", { keys: keys?.length ?? 0, url: `${location.origin}/api/report` }).catch(() => undefined);
      }
      await refresh(["cfg"]);
      toast(on ? "Stats sharing off. Your row stays until you ask us to remove it." : "Your vault is on the stats page.");
    } catch (e) { toast(explain(e), true); }
    finally { setBusy(false); }
  };
  const info: Array<[string, React.ReactNode, string?]> = [
    ["Owner DID", <span className="mono wrap">{vault.did}</span>, vault.did],
    ["Contract", <span className="mono wrap">{vault.contractName}</span>, vault.contractName],
    ["Contract version", cfg === null ? <Skel w={60} h={12} /> : <span className="mono">{cfg.version ?? "unknown"}</span>],
    ["Network", "T3N testnet · Intel TDX enclave"],
  ];
  return (
    <div className="settings">
      <div className="card">
        <div className="card-head"><h3>Vault</h3></div>
        <div className="set-list">
          {info.map(([l, v, copy]) => <div className="set-row" key={l}><span>{l}</span><div>{v}</div>{copy && <CopyButton text={copy} label="Copy" tip={`Copy ${l.toLowerCase()}`} />}</div>)}
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3>Public stats</h3><span className={`chip ${on ? "ok" : ""}`}><i />{on ? "sharing" : "off"}</span></div>
        <p className="muted">Your DID, agent DIDs and call counts on <a href="/stats" target="_blank" rel="noreferrer">/stats</a>. Never key names, hosts or values.</p>
        <label className={`switch ${on ? "on" : ""}`}>
          <input type="checkbox" checked={on} onChange={flip} disabled={busy || !cfg} />
          <span className="sw" />{busy ? <><span className="spinner" />Saving</> : on ? "Sharing my counts" : "Share my counts"}
        </label>
      </div>
      <div className="card">
        <div className="card-head"><h3>Shortcuts</h3></div>
        <div className="set-list">
          <div className="set-row"><span>Command palette</span><div><kbd>⌘</kbd> <kbd>K</kbd> or <kbd>/</kbd></div></div>
          <div className="set-row"><span>Close a panel</span><div><kbd>Esc</kbd></div></div>
          <div className="set-row"><span>Setup help</span><div><button className="link-btn" onClick={() => go("connect")}>Connect guide<Icon name="chev" size={12} /></button></div></div>
        </div>
      </div>
      <div className="card">
        <div className="card-head"><h3>{DEMO ? "Demo" : "Session"}</h3></div>
        <p className="muted">{DEMO ? "This sample vault lives in your browser tab. Leaving resets it." : "Signing out ends this browser's T3N session. Your vault and agents keep working."}</p>
        <button className="btn btn-ghost" onClick={onLeave}><Icon name="out" size={14} />{DEMO ? "Leave the demo" : "Sign out"}</button>
      </div>
    </div>
  );
}
