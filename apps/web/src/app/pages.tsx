import { useMemo, useState } from "react";
import { CREDITS_PER_CALL, explain, REFUSAL_TEXT, type AgentRecord, type CallResult, type KeyView, type Refusal } from "@glovebox/core";
import { useData } from "./App.tsx";
import { Bars, CopyButton, Donut, Drawer, Icon, Modal, ResultChip, Usage, agentState, ago, colorFor, fmt, shortDid, useToast, type Row } from "./ui.tsx";
import { NewAgentModal, SealDrawer } from "./forms.tsx";

const DAY = 86400_000;

function useAgentName() {
  const { cfg, vault } = useData();
  return (did: string) => (did === vault.did ? "You" : cfg?.agents.find((a) => a.did === did)?.name ?? shortDid(did));
}

/* ======================= Overview ======================= */
export function Overview() {
  const { keys, cfg, balance, rows, go, refresh } = useData();
  const [seal, setSeal] = useState(false);
  const [newAgent, setNewAgent] = useState(false);
  const name = useAgentName();

  const calls = useMemo(() => (rows ?? []).filter((r) => r.op === "call" || r.result === "denied"), [rows]);
  const since = Date.now() - 14 * DAY;
  const recent = calls.filter((r) => r.at >= since);
  const sent = recent.filter((r) => r.result === "sent").length;
  const refused = recent.filter((r) => r.result === "refused").length;
  const denied = recent.filter((r) => r.result === "denied" || r.result === "error").length;

  const days = useMemo(() => {
    const out: Array<{ label: string; sent: number; refused: number }> = [];
    const start = new Date(); start.setHours(0, 0, 0, 0);
    for (let i = 13; i >= 0; i--) {
      const d0 = start.getTime() - i * DAY;
      const inDay = calls.filter((r) => r.at >= d0 && r.at < d0 + DAY);
      out.push({ label: new Date(d0).toLocaleDateString("en", { day: "numeric", month: "short" }).replace(" ", " "), sent: inDay.filter((r) => r.result === "sent").length, refused: inDay.filter((r) => r.result !== "sent").length });
    }
    return out;
  }, [calls]);

  const reasons = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of recent) if (r.result === "refused") m.set(r.reason ?? "refused", (m.get(r.reason ?? "refused") ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
  }, [recent]);

  const liveAgents = cfg?.agents.filter((a) => !a.revoked_ms) ?? [];
  const hosts = new Set(keys?.map((k) => k.host) ?? []);

  return (
    <>
      <div className="grid grid-4">
        <div className="card stat bold teal">
          <span className="label"><span className="icon"><Icon name="coin" size={16} /></span>Credits</span>
          <span className="value">{balance === null ? "…" : fmt(balance)}</span>
          <span className="foot">{balance === null ? "" : `≈ ${fmt(balance / CREDITS_PER_CALL)} calls at ~${CREDITS_PER_CALL} each`}</span>
        </div>
        <div className="card stat bold ink">
          <span className="label"><span className="icon"><Icon name="key" size={16} /></span>Keys sealed</span>
          <span className="value">{keys === null ? "…" : keys.length}</span>
          <span className="foot">{keys === null ? "" : `${hosts.size} host${hosts.size === 1 ? "" : "s"} · ${liveAgents.length} agent${liveAgents.length === 1 ? "" : "s"} with access`}</span>
        </div>
        <div className="card stat">
          <span className="label"><span className="icon"><Icon name="pulse" size={16} /></span>Calls sent · 14d</span>
          <span className="value">{rows === null ? "…" : sent}</span>
          <span className="foot">{rows === null ? "" : `${recent.length} attempts in total`}</span>
        </div>
        <div className="card stat bold amber">
          <span className="label"><span className="icon"><Icon name="shield" size={16} /></span>Blocked · 14d</span>
          <span className="value">{rows === null ? "…" : refused + denied}</span>
          <span className="foot">{rows === null ? "" : recent.length ? `${Math.round(((refused + denied) / recent.length) * 100)}% of attempts` : "nothing blocked yet"}</span>
        </div>
      </div>

      <div className="grid grid-main">
        <div className="col">
          <div className="card">
            <div className="card-head">
              <h2>Calls per day</h2>
              <div className="right legend"><span><i style={{ background: "var(--teal)" }} />Sent</span><span><i style={{ background: "var(--amber)" }} />Blocked</span></div>
            </div>
            {rows === null ? <div className="skeleton" style={{ height: 190 }} /> : <Bars days={days} />}
          </div>

          <div className="grid grid-2">
            <div className="card">
              <div className="card-head"><h2>Outcomes</h2><span className="sub">last 14 days</span></div>
              <div className="donut-wrap">
                <Donut parts={[{ value: sent, color: "var(--teal)" }, { value: refused, color: "var(--amber)" }, { value: denied, color: "var(--red)" }]}
                  center={<div><div className="donut-center">{recent.length}</div><div style={{ fontSize: 11, color: "var(--muted)" }}>attempts</div></div>} />
                <div className="reasons">
                  <div><i style={{ background: "var(--teal)" }} /><span>Sent</span><b>{sent}</b></div>
                  <div><i style={{ background: "var(--amber)" }} /><span>Refused by vault</span><b>{refused}</b></div>
                  <div><i style={{ background: "var(--red)" }} /><span>Denied by node</span><b>{denied}</b></div>
                </div>
              </div>
            </div>
            <div className="card">
              <div className="card-head"><h2>Top refusal reasons</h2></div>
              {reasons.length === 0 ? (
                <div className="empty"><Icon name="shield" /><span>No refusals in 14 days.</span></div>
              ) : (
                <div className="reasons">
                  {reasons.map(([r, n]) => (
                    <div key={r} title={REFUSAL_TEXT[r as Refusal] ?? r}><i style={{ background: "var(--amber)" }} /><span className="mono" style={{ fontSize: 12.5 }}>{r}</span><b>{n}</b></div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Sealed keys</h2>
              <div className="right"><button className="btn btn-primary btn-sm" onClick={() => setSeal(true)}><Icon name="plus" size={14} />Seal a key</button></div>
            </div>
            <KeysTable keys={keys} compact onEmpty={() => setSeal(true)} />
          </div>
        </div>

        <div className="col">
          <div className="card">
            <div className="card-head"><h2>Agents</h2><div className="right"><button className="btn btn-ghost btn-sm" onClick={() => setNewAgent(true)}><Icon name="plus" size={14} />New</button></div></div>
            {cfg === null ? <div className="skeleton" style={{ height: 120 }} /> : cfg.agents.length === 0 ? (
              <div className="empty"><b>No agents yet</b><span>Each tool (Claude Code, Cursor, Codex) gets its own identity and credits.</span><button className="btn btn-accent btn-sm" onClick={() => setNewAgent(true)}>Create an agent</button></div>
            ) : (
              <div>
                {cfg.agents.slice().sort((a, b) => Number(!!a.revoked_ms) - Number(!!b.revoked_ms)).slice(0, 5).map((a) => <AgentRow key={a.did} a={a} rows={rows ?? []} />)}
                <button className="btn btn-ghost btn-sm" style={{ width: "100%", marginTop: 8 }} onClick={() => go("agents")}>Manage agents</button>
              </div>
            )}
          </div>
          <div className="card">
            <div className="card-head"><h2>Recent activity</h2><div className="right"><button className="btn btn-ghost btn-sm" onClick={() => refresh(["activity", "balance"])} aria-label="Refresh activity"><Icon name="refresh" size={14} /></button></div></div>
            {rows === null ? <div className="skeleton" style={{ height: 200 }} /> : rows.length === 0 ? (
              <div className="empty"><span>No calls yet. Connect an agent and ask it to use a key.</span><button className="btn btn-ghost btn-sm" onClick={() => go("connect")}>Connect an agent</button></div>
            ) : (
              <div className="feed">
                {rows.slice(0, 7).map((r) => (
                  <div className="feed-row" key={r.seq}>
                    <span className="pip" style={{ background: r.result === "sent" ? "var(--teal)" : r.result === "refused" ? "var(--amber)" : r.result === "ok" ? "var(--slate)" : "var(--red)" }} />
                    <span className="what"><b>{name(r.actor)}</b> {r.op === "call" ? <>{r.method} {r.key} {r.result === "sent" ? `→ ${r.status}` : <span style={{ color: "var(--amber)" }}>{r.reason ?? r.result}</span>}</> : r.op}</span>
                    <span className="when">{ago(r.at)}</span>
                  </div>
                ))}
                <button className="btn btn-ghost btn-sm" style={{ marginTop: 8 }} onClick={() => go("activity")}>Full log</button>
              </div>
            )}
          </div>
        </div>
      </div>
      {seal && <SealDrawer onClose={() => setSeal(false)} />}
      {newAgent && <NewAgentModal onClose={() => setNewAgent(false)} />}
    </>
  );
}

function AgentRow({ a, rows }: { a: AgentRecord; rows: Row[] }) {
  const st = agentState(a);
  const n = rows.filter((r) => r.actor === a.did && r.op === "call").length;
  return (
    <div className="agent-row">
      <span className="avatar" style={{ background: a.revoked_ms ? "var(--slate)" : colorFor(a.name) }}>{a.name.slice(0, 2).toUpperCase()}</span>
      <span className="meta"><b>{a.name}</b><span>{n} call{n === 1 ? "" : "s"} · {a.hosts ? `${a.hosts.length} host${a.hosts.length === 1 ? "" : "s"}` : "all hosts"}</span></span>
      <span className={`chip ${st.tone}`}>{st.label}</span>
    </div>
  );
}

/* ======================= Keys ======================= */
function KeysTable({ keys, compact, onEmpty, onRow }: { keys: KeyView[] | null; compact?: boolean; onEmpty: () => void; onRow?: (k: KeyView) => void }) {
  if (keys === null) return <div className="skeleton" style={{ height: 120 }} />;
  if (keys.length === 0) {
    return (
      <div className="empty">
        <Icon name="key" size={22} />
        <b>No keys sealed yet</b>
        <span>Seal one key and bind it to its API host. Agents get its name, never its value.</span>
        <button className="btn btn-accent btn-sm" onClick={onEmpty}>Seal your first key</button>
      </div>
    );
  }
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr><th>Name</th><th>Host</th><th>Methods</th>{!compact && <th>Paths</th>}<th>Today</th>{!compact && <th>Injects as</th>}<th className="hide-mobile">Fingerprint</th></tr></thead>
        <tbody>
          {keys.map((k) => (
            <tr key={k.name} className={onRow ? "click" : ""} onClick={() => onRow?.(k)}>
              <td className="name">{k.name}</td>
              <td className="host">{k.host}</td>
              <td><span className="methods">{k.methods.map((m) => <span className="m" key={m}>{m}</span>)}</span></td>
              {!compact && <td className="host">{k.path_prefixes.join(" ")}</td>}
              <td><Usage used={k.calls_today} limit={k.daily_limit} /></td>
              {!compact && <td className="host">{k.inject.replace("header:", "")} · {k.format}</td>}
              <td className="hash hide-mobile">{k.fingerprint}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function KeysPage() {
  const { keys } = useData();
  const [seal, setSeal] = useState<KeyView | "new" | null>(null);
  const [open, setOpen] = useState<KeyView | null>(null);
  return (
    <>
      <div className="card">
        <div className="card-head">
          <h2>Sealed keys</h2><span className="sub">Values stay in the enclave. This list comes from the contract and never includes them.</span>
          <div className="right"><button className="btn btn-primary btn-sm" onClick={() => setSeal("new")}><Icon name="plus" size={14} />Seal a key</button></div>
        </div>
        <KeysTable keys={keys} onEmpty={() => setSeal("new")} onRow={setOpen} />
      </div>
      {seal && <SealDrawer existing={seal === "new" ? undefined : seal} onClose={() => setSeal(null)} />}
      {open && <KeyDrawer k={open} onClose={() => setOpen(null)} onEdit={() => { setSeal(open); setOpen(null); }} />}
    </>
  );
}

function KeyDrawer({ k, onClose, onEdit }: { k: KeyView; onClose: () => void; onEdit: () => void }) {
  const { vault, refresh } = useData();
  const toast = useToast();
  const [path, setPath] = useState(k.path_prefixes[0] === "/" ? "/" : k.path_prefixes[0] ?? "/");
  const [busy, setBusy] = useState<"test" | "delete" | null>(null);
  const [result, setResult] = useState<CallResult | null>(null);
  const [confirm, setConfirm] = useState(false);

  const test = async () => {
    setBusy("test"); setResult(null);
    try { setResult(await vault.call({ name: k.name, method: "GET", path })); void refresh(["keys", "activity", "balance"]); }
    catch (e) { toast(explain(e), true); }
    setBusy(null);
  };
  const del = async () => {
    setBusy("delete");
    try { await vault.forget(k.name); toast(`${k.name} deleted from the vault`); await refresh(["keys", "activity", "balance"]); onClose(); }
    catch (e) { toast(explain(e), true); setBusy(null); }
  };
  return (
    <Drawer title={k.name} onClose={onClose} foot={<><button className="btn btn-danger" onClick={() => setConfirm(true)}>Delete</button><button className="btn btn-ghost" onClick={onEdit}>Edit policy or value</button></>}>
      <dl className="kv">
        <dt>Host</dt><dd className="mono">{k.host}</dd>
        <dt>Injected as</dt><dd className="mono">{k.inject} ({k.format})</dd>
        <dt>Methods</dt><dd>{k.methods.join(", ")}</dd>
        <dt>Path prefixes</dt><dd className="mono">{k.path_prefixes.join(" ")}</dd>
        <dt>Today</dt><dd>{k.calls_today} of {k.daily_limit}</dd>
        <dt>Fingerprint</dt><dd className="mono">{k.fingerprint}</dd>
        <dt>Sealed</dt><dd>{new Date(k.created_secs * 1000).toLocaleString()}</dd>
        <dt>Updated</dt><dd>{new Date(k.updated_secs * 1000).toLocaleString()}</dd>
      </dl>
      <div className="field">
        <span className="lbl">Test call as you</span>
        <span className="hint">A GET to https://{k.host}{path}. Costs ~{CREDITS_PER_CALL} credits.</span>
        <div style={{ display: "flex", gap: 8 }}>
          <input className="input mono" value={path} onChange={(e) => setPath(e.target.value)} aria-label="Path" />
          <button className="btn btn-primary" onClick={test} disabled={busy !== null}>{busy === "test" ? <span className="spinner" /> : "Send"}</button>
        </div>
      </div>
      {result && (result.ok ? (
        <div style={{ display: "grid", gap: 8 }}>
          <div style={{ display: "flex", gap: 6 }}><span className={`chip ${result.status < 400 ? "teal" : "amber"}`}>HTTP {result.status}</span>{result.redacted && <span className="chip indigo">key echo redacted</span>}</div>
          <pre className="code" style={{ maxHeight: 280, whiteSpace: "pre-wrap" }}>{result.body.slice(0, 4000)}</pre>
        </div>
      ) : <div className="callout warn"><b className="mono">{result.refused}</b> · {REFUSAL_TEXT[result.refused]}</div>)}
      {confirm && (
        <Modal title={`Delete ${k.name}?`} onClose={() => setConfirm(false)}>
          <p>The sealed value is erased from your vault. Agents lose access to it on their next call. This can't be undone; you'd need to seal the key again.</p>
          <div className="actions" style={{ justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={() => setConfirm(false)}>Cancel</button>
            <button className="btn btn-danger" onClick={del} disabled={busy !== null}>{busy === "delete" ? <span className="spinner" /> : "Delete key"}</button>
          </div>
        </Modal>
      )}
    </Drawer>
  );
}

/* ======================= Agents ======================= */
export function AgentsPage() {
  const { cfg, rows, vault, refresh } = useData();
  const toast = useToast();
  const [create, setCreate] = useState(false);
  const [revoke, setRevoke] = useState<AgentRecord | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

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

  return (
    <>
      <div className="card-head" style={{ margin: 0 }}>
        <span className="sub">One agent per tool. Each has its own T3N identity, credits and grant: <code>call</code> + <code>list</code> on the hosts you pick.</span>
        <div className="right"><button className="btn btn-primary btn-sm" onClick={() => setCreate(true)}><Icon name="plus" size={14} />New agent</button></div>
      </div>
      {cfg === null ? <div className="skeleton" style={{ height: 220 }} /> : cfg.agents.length === 0 ? (
        <div className="card"><div className="empty"><Icon name="bot" size={22} /><b>No agents yet</b><span>Create one for Claude Code, Cursor or Codex. You'll get an agent key to paste into the tool's MCP config.</span><button className="btn btn-accent btn-sm" onClick={() => setCreate(true)}>Create an agent</button></div></div>
      ) : (
        <div className="agent-cards">
          {cfg.agents.map((a) => {
            const st = agentState(a);
            const mine = (rows ?? []).filter((r) => r.actor === a.did && r.op === "call");
            const spent = mine.reduce((s, r) => s + (r.result === "sent" ? 150 : 80), 0);
            const life = a.expires_secs ? Math.min(100, ((Date.now() - a.created_ms) / (a.expires_secs * 1000 - a.created_ms)) * 100) : null;
            return (
              <div className="card agent-card" key={a.did}>
                <div className="top-line">
                  <span className="avatar" style={{ background: a.revoked_ms ? "var(--slate)" : colorFor(a.name) }}>{a.name.slice(0, 2).toUpperCase()}</span>
                  <div style={{ minWidth: 0 }}><b>{a.name}</b><div className="hash">{shortDid(a.did)}</div></div>
                  <span className={`chip ${st.tone}`} style={{ marginLeft: "auto" }}>{st.label}</span>
                </div>
                <dl className="kv">
                  <dt>Calls (loaded log)</dt><dd>{mine.length} · {mine.filter((r) => r.result !== "sent").length} blocked</dd>
                  <dt>Credits given</dt><dd>{a.funded ? fmt(a.funded) : "—"}</dd>
                  <dt>Est. used</dt><dd>~{fmt(spent)}</dd>
                  <dt>Hosts</dt><dd className="mono">{a.hosts ? a.hosts.join(", ") || "none" : "all in vault"}</dd>
                  <dt>Created</dt><dd>{new Date(a.created_ms).toLocaleDateString()}</dd>
                </dl>
                {life !== null && !a.revoked_ms && (
                  <div className="expiry">
                    <div className={`bar ${life > 85 ? "warn" : ""}`}><i style={{ width: `${life}%` }} /></div>
                    <span>Grant ends {new Date(a.expires_secs! * 1000).toLocaleDateString()}</span>
                  </div>
                )}
                {!a.revoked_ms && (
                  <div className="actions">
                    <button className="btn btn-ghost btn-sm" onClick={() => topUp(a)} disabled={busy === a.did}>+1,000 credits</button>
                    <button className="btn btn-danger btn-sm" onClick={() => setRevoke(a)} disabled={busy === a.did}>Revoke</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {create && <NewAgentModal onClose={() => setCreate(false)} />}
      {revoke && (
        <Modal title={`Revoke ${revoke.name}?`} onClose={() => setRevoke(null)}>
          <p>This removes every grant {revoke.name} holds on your vault. Its agent key stops working on the next call. Your sealed keys are untouched, so nothing needs rotating.</p>
          <div className="actions" style={{ justifyContent: "flex-end" }}>
            <button className="btn btn-ghost" onClick={() => setRevoke(null)}>Cancel</button>
            <button className="btn btn-danger" onClick={() => doRevoke(revoke)} disabled={busy !== null}>{busy ? <span className="spinner" /> : "Revoke now"}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

/* ======================= Activity ======================= */
type Filter = "all" | "sent" | "blocked" | "agents" | "you";
export function ActivityPage() {
  const { rows, nextSeq, loadOlder, refresh } = useData();
  const name = useAgentName();
  const [f, setF] = useState<Filter>("all");
  const [loading, setLoading] = useState(false);
  const list = (rows ?? []).filter((r) =>
    f === "all" ? true : f === "sent" ? r.result === "sent" : f === "blocked" ? ["refused", "denied", "error"].includes(r.result) : f === "agents" ? r.byAgent : !r.byAgent);
  return (
    <div className="card">
      <div className="card-head">
        <div className="filters" role="tablist">
          {(["all", "sent", "blocked", "agents", "you"] as Filter[]).map((x) => (
            <button key={x} role="tab" aria-selected={f === x} className={`filter ${f === x ? "on" : ""}`} onClick={() => setF(x)}>{x[0]!.toUpperCase() + x.slice(1)}</button>
          ))}
        </div>
        <div className="right"><button className="btn btn-ghost btn-sm" onClick={() => refresh(["activity"])}><Icon name="refresh" size={14} />Refresh</button></div>
      </div>
      {rows === null ? <div className="skeleton" style={{ height: 300 }} /> : list.length === 0 ? (
        <div className="empty"><b>Nothing here yet</b><span>Calls from your agents and from you appear here, refusals included.</span></div>
      ) : (
        <div className="tbl-wrap">
          <table className="tbl">
            <thead><tr><th>When</th><th>Who</th><th>Action</th><th>Key → host</th><th>Result</th><th className="hide-mobile">Entry hash</th></tr></thead>
            <tbody>
              {list.map((r) => (
                <tr key={r.seq}>
                  <td title={new Date(r.at).toLocaleString()}>{ago(r.at)}</td>
                  <td><span className={`chip plain ${r.byAgent ? "indigo" : ""}`}>{name(r.actor)}</span></td>
                  <td className="mono" style={{ fontSize: 12.5 }}>{r.op === "call" ? r.method ?? "call" : r.op}</td>
                  <td className="host">{r.key ? `${r.key} → ${r.host || "?"}` : "—"}</td>
                  <td><ResultChip r={r} /></td>
                  <td className="hash hide-mobile" title={r.hash}>{r.hash.slice(0, 12)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {nextSeq && (
        <div style={{ display: "flex", justifyContent: "center", marginTop: 28 }}>
          <button className="btn btn-ghost btn-sm" disabled={loading} onClick={async () => { setLoading(true); await loadOlder(); setLoading(false); }}>{loading ? <span className="spinner" /> : "Load older"}</button>
        </div>
      )}
    </div>
  );
}

/* ======================= Connect ======================= */
export function ConnectPage() {
  const { vault, cfg } = useData();
  const [create, setCreate] = useState(false);
  const live = cfg?.agents.filter((a) => agentState(a).tone !== "red") ?? [];
  return (
    <div className="grid grid-2" style={{ alignItems: "start" }}>
      <div className="card" style={{ display: "grid", gap: 16 }}>
        <div className="card-head" style={{ margin: 0 }}><h2>From this dashboard</h2></div>
        <ol style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 10, color: "var(--ink-2)" }}>
          <li>Seal at least one key on the Keys page.</li>
          <li>Create an agent for your tool. You'll see its agent key once, with the config to paste.</li>
          <li>Restart the tool and ask it to call the API with that key's name.</li>
        </ol>
        <button className="btn btn-accent" onClick={() => setCreate(true)}><Icon name="plus" size={14} />Create an agent</button>
        {live.length > 0 && <div className="callout ok">{live.length} active agent{live.length === 1 ? "" : "s"}: {live.map((a) => a.name).join(", ")}</div>}
      </div>
      <div className="card" style={{ display: "grid", gap: 14 }}>
        <div className="card-head" style={{ margin: 0 }}><h2>From your terminal</h2></div>
        <p style={{ color: "var(--ink-2)", fontSize: 14 }}>Same vault, set up with your T3N developer key. The CLI stores the agent key in <code>~/.glovebox/agent.json</code> (mode 600).</p>
        <pre className="code">{`export T3N_API_KEY="…"   # terminal3.io/claim-page
npx glovebox-mcp setup
npx glovebox-mcp add openai --preset openai
claude mcp add glovebox -- npx -y glovebox-mcp`}</pre>
        <div className="actions"><CopyButton text={`npx glovebox-mcp setup`} label="Copy setup" /><CopyButton text={vault.did} label="Copy your DID" /></div>
        <p className="small" style={{ fontSize: 12.5, color: "var(--muted)" }}>The terminal path signs in with your developer key. If that key's account differs from the email you used here, you'll see two separate vaults.</p>
      </div>
      <StatsCard />
      {create && <NewAgentModal onClose={() => setCreate(false)} />}
    </div>
  );
}

function StatsCard() {
  const { vault, cfg, keys, refresh } = useData();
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
    } catch (e) {
      toast(explain(e), true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="card" style={{ display: "grid", gap: 12 }}>
      <div className="card-head" style={{ margin: 0 }}><h2>Public stats</h2><span className={`chip ${on ? "teal" : ""}`}>{on ? "sharing" : "off"}</span></div>
      <p style={{ color: "var(--ink-2)", fontSize: 14, margin: 0 }}>Your DID, agent DIDs and call counts on <a href="/stats" target="_blank" rel="noreferrer">/stats</a>. Never key names, hosts or values.</p>
      <div className="actions"><button className="btn btn-ghost" onClick={flip} disabled={busy || !cfg}>{busy ? <span className="spinner" /> : null}{on ? "Stop sharing" : "Share my counts"}</button></div>
    </div>
  );
}
