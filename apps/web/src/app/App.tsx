import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CREDIT_COST, explain, type Client, type KeyView, type Vault, type VaultConfig } from "@glovebox/core";
import { contractWasm, openSession, signInWithEmail, signOut, vaultFor } from "./t3.ts";
import { Icon, PixelLock, ago, fmt, isBlocked, shortDid, toRow, useEsc, usePop, useToast, type IconName, type Row } from "./ui.tsx";
import { Overview, KeysPage, AgentsPage, ActivityPage, ConnectPage, PlaygroundPage, SettingsPage } from "./pages.tsx";
import { NewAgentModal, SealDrawer } from "./forms.tsx";
import { demoVault } from "./demo.ts";

export const DEMO = new URLSearchParams(location.search).has("demo");

/* ---------- vault data context ---------- */
export type Page = "overview" | "keys" | "agents" | "activity" | "playground" | "connect" | "settings";
export interface NavArg { filter?: string; key?: string; agent?: string; q?: string }
interface Data {
  vault: Vault;
  keys: KeyView[] | null;
  cfg: VaultConfig | null;
  balance: number | null;
  rows: Row[] | null;
  nextSeq: number | null;
  arg: NavArg;
  refresh: (what?: Array<"keys" | "cfg" | "balance" | "activity">) => Promise<void>;
  loadOlder: () => Promise<void>;
  go: (p: Page, arg?: NavArg) => void;
  openSeal: () => void;
  openNewAgent: () => void;
}
const DataCtx = createContext<Data | null>(null);
export const useData = () => useContext(DataCtx)!;

export const PAGES: Array<{ id: Page; label: string; icon: IconName; group: "vault" | "setup"; hint: string }> = [
  { id: "overview", label: "Overview", icon: "grid", group: "vault", hint: "Credits, traffic and what got blocked" },
  { id: "keys", label: "Keys", icon: "key", group: "vault", hint: "Sealed keys and their policies" },
  { id: "agents", label: "Agents", icon: "bot", group: "vault", hint: "One identity per coding tool" },
  { id: "activity", label: "Activity", icon: "pulse", group: "vault", hint: "Every call and refusal" },
  { id: "playground", label: "Playground", icon: "flask", group: "vault", hint: "Check a request against a key's policy" },
  { id: "connect", label: "Connect", icon: "plug", group: "setup", hint: "Add Glovebox to Claude Code, Cursor or Codex" },
  { id: "settings", label: "Settings", icon: "cog", group: "setup", hint: "Vault details and stats sharing" },
];

type Phase =
  | { k: "boot"; step: number }
  | { k: "signin"; client: Client }
  | { k: "setup"; vault: Vault; balance: number }
  | { k: "ready"; vault: Vault }
  | { k: "error"; msg: string };

export function App() {
  const [phase, setPhase] = useState<Phase>(() => (DEMO ? { k: "ready", vault: demoVault() } : { k: "boot", step: 0 }));

  const afterSignIn = useCallback(async (client: Client, did: string) => {
    setPhase({ k: "boot", step: 2 });
    const vault = vaultFor(client, did);
    const [needs, balance] = await Promise.all([vault.needsSetup(), vault.balance().catch(() => 0)]);
    setPhase(needs ? { k: "setup", vault, balance } : { k: "ready", vault });
  }, []);

  const boot = useCallback(async () => {
    setPhase({ k: "boot", step: 0 });
    try {
      const t = setTimeout(() => setPhase((p) => (p.k === "boot" && p.step === 0 ? { k: "boot", step: 1 } : p)), 900);
      const { client, did } = await openSession();
      clearTimeout(t);
      if (did) await afterSignIn(client, did);
      else setPhase({ k: "signin", client });
    } catch (err) {
      setPhase({ k: "error", msg: explain(err) });
    }
  }, [afterSignIn]);

  // One handshake at a time: the SDK's WASM session is shared (StrictMode runs effects twice).
  const started = useRef(false);
  useEffect(() => {
    if (started.current || DEMO) return;
    started.current = true;
    void boot();
  }, [boot]);

  if (phase.k === "boot") return <BootScreen step={phase.step} />;
  if (phase.k === "error") return <Gate aside={<GateArt />}><div className="gate-head"><span className="mono-label err">CONNECTION FAILED</span><h1>Couldn't reach the enclave</h1><p>{phase.msg}</p></div><button className="btn btn-primary btn-lg" onClick={boot}><Icon name="refresh" size={16} />Try again</button><a className="btn btn-soft btn-lg" href="/app?demo"><Icon name="eye" size={16} />Open the demo vault instead</a></Gate>;
  if (phase.k === "signin") return <SignIn client={phase.client} onDone={afterSignIn} onRestart={boot} />;
  if (phase.k === "setup") return <Setup vault={phase.vault} balance={phase.balance} onDone={() => setPhase({ k: "ready", vault: phase.vault })} />;
  return <Shell vault={phase.vault} />;
}

/* ---------- boot: a skeleton of the dashboard with the handshake steps on top ---------- */
const BOOT_STEPS = ["Checking the enclave's Intel TDX attestation", "Opening an encrypted session", "Loading your vault"];
function BootScreen({ step }: { step: number }) {
  return (
    <div className="app-bg">
      <div className="app" aria-busy="true">
        <aside className="side"><div className="side-logo"><span className="mark"><PixelLock size={16} color="#fff" /></span>Glovebox</div>{Array.from({ length: 7 }, (_, i) => <span key={i} className="skel" style={{ height: 34, borderRadius: 12, opacity: 1 - i * 0.1 }} />)}</aside>
        <div className="main"><div className="content">
          <div className="stat-strip">{Array.from({ length: 4 }, (_, i) => <div key={i} className="card"><span className="skel" style={{ height: 12, width: "50%" }} /><span className="skel" style={{ height: 30, width: "60%", marginTop: 14 }} /></div>)}</div>
          <div className="bento"><div className="card span-8"><span className="skel" style={{ height: 230 }} /></div><div className="card span-4"><span className="skel" style={{ height: 230 }} /></div></div>
        </div></div>
      </div>
      <div className="boot-card" role="status" aria-live="polite">
        <div className="boot-mark"><PixelLock size={22} color="#fff" /></div>
        <ol>{BOOT_STEPS.map((s, i) => <li key={s} className={i < step ? "done" : i === step ? "now" : ""}><span>{i < step ? <Icon name="check" size={13} /> : i === step ? <span className="spinner" /> : i + 1}</span>{s}</li>)}</ol>
      </div>
    </div>
  );
}

function Gate({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <a className="side-logo" href="/"><span className="mark"><PixelLock size={16} color="#fff" /></span>Glovebox</a>
        {children}
      </div>
      {aside && <div className="gate-aside">{aside}</div>}
    </div>
  );
}
function GateArt() {
  return (
    <div className="gate-art">
      <span className="mono-label">HOW A CALL MOVES</span>
      {([["bot", "Your agent", "asks for a key by name"], ["shield", "Policy", "host · path · method · headers"], ["inject", "Enclave", "adds the key, makes the call"], ["globe", "One host", "the only place the key goes"]] as Array<[IconName, string, string]>).map(([ic, t, d], i) => (
        <div className="gate-step" key={t} style={{ animationDelay: `${i * 120}ms` }}><span><Icon name={ic} size={16} /></span><div><b>{t}</b><small>{d}</small></div></div>
      ))}
    </div>
  );
}

/* ---------- sign in (email code) ---------- */
function SignIn({ client, onDone, onRestart }: { client: Client; onDone: (c: Client, did: string) => Promise<void>; onRestart: () => void }) {
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [stage, setStage] = useState<"email" | "sending" | "code" | "verifying">("email");
  const [err, setErr] = useState<string | null>(null);
  const resolver = useRef<((c: string) => void) | null>(null);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    setStage("sending");
    try {
      const did = await signInWithEmail(client, email.trim(), () => {
        setStage("code");
        return new Promise<string>((res) => (resolver.current = res));
      });
      await onDone(client, did);
    } catch (e2) {
      setErr(explain(e2));
      setStage("email");
      setCode("");
    }
  };
  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    setStage("verifying");
    resolver.current?.(code.trim());
  };
  const first = stage === "email" || stage === "sending";

  return (
    <Gate aside={<GateArt />}>
      <div className="gate-head">
        <span className="mono-label">STEP {first ? 1 : 2} OF 2</span>
        <h1>{first ? "Sign in to your vault" : "Check your inbox"}</h1>
        <p>{first ? "Use the email you claimed your T3N developer credits with. Your vault and its credits belong to that account." : `We sent a code to ${email}.`}</p>
      </div>
      {err && <div className="callout err">{err}</div>}
      {first ? (
        <form onSubmit={start} className="gate-form">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input input-lg" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </div>
          <button className="btn btn-primary btn-lg" disabled={stage === "sending"}>{stage === "sending" ? <><span className="spinner" />Sending code</> : <>Email me a code<Icon name="chev" size={16} /></>}</button>
        </form>
      ) : (
        <form onSubmit={submitCode} className="gate-form">
          <div className="field">
            <label htmlFor="code">6-digit code</label>
            <input id="code" className="input input-lg mono otp" inputMode="numeric" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
          </div>
          <button className="btn btn-primary btn-lg" disabled={stage === "verifying"}>{stage === "verifying" ? <><span className="spinner" />Verifying</> : "Verify and open vault"}</button>
          <button type="button" className="btn btn-ghost" onClick={onRestart}>Use a different email</button>
        </form>
      )}
      <div className="gate-or"><span>or</span></div>
      <a className="btn btn-soft btn-lg" href="/app?demo"><Icon name="eye" size={16} />Look around a demo vault</a>
      <p className="small">No T3N account yet? <a href="https://www.terminal3.io/claim-page" target="_blank" rel="noreferrer">Claim 20,000 free test credits</a>, then sign in here with the same email.</p>
    </Gate>
  );
}

/* ---------- first-run setup ---------- */
const SETUP_STEPS = ["Registering your vault contract", "Linking private storage: keys", "Linking private storage: usage", "Linking private storage: config"];
function Setup({ vault, balance, onDone }: { vault: Vault; balance: number; onDone: () => void }) {
  const [done, setDone] = useState<string[]>([]);
  const [running, setRunning] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [share, setShare] = useState(true);
  const tooLow = balance < 12_000;

  const run = async () => {
    setRunning(true);
    setErr(null);
    try {
      await vault.setUp(await contractWasm(), (s) => setDone((d) => [...d, s]));
      await vault.setShareStats(share).catch(() => undefined);
      onDone();
    } catch (e) {
      setErr(explain(e));
      setRunning(false);
    }
  };
  const cur = Math.max(0, done.length - 1);
  return (
    <Gate aside={<GateArt />}>
      <div className="gate-head">
        <span className="mono-label">ONE-TIME SETUP · ~2,500 CREDITS</span>
        <h1>Create your vault</h1>
        <p>Glovebox registers its contract under your own T3N account, so the storage that holds your keys is yours. Nobody else can read it, including us.</p>
      </div>
      <div className="steps-v">
        {SETUP_STEPS.map((s, i) => {
          const isDone = running && i < cur;
          const isNow = running && i === cur;
          return <div key={s} className={`step-v ${isDone ? "done" : isNow ? "now" : ""}`}><span className="dotx">{isDone ? <Icon name="check" size={12} /> : isNow ? <span className="spinner" /> : i + 1}</span>{s}</div>;
        })}
      </div>
      <div className="balance-line">
        <div className="bl-top"><span>Your balance</span><b>{fmt(balance)}</b></div>
        <div className="bar"><i style={{ width: `${Math.min(100, (balance / 20000) * 100)}%` }} /><em style={{ left: "60%" }} data-tip="Setup needs about 12,000: 2,500 to spend plus T3N's 10,000 session reserve" /></div>
      </div>
      {tooLow && <div className="callout warn">You have {fmt(balance)} credits. T3N holds 10,000 in reserve for each session call, so setup needs a bit more. <a href="https://www.terminal3.io/claim-page" target="_blank" rel="noreferrer">Claim test credits</a>.</div>}
      <label className="optin">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} disabled={running} />
        <span>List my vault on the <a href="/stats" target="_blank" rel="noreferrer">public stats page</a>: my DID, agent DIDs and call counts. Never key names, hosts or values. You can turn this off later.</span>
      </label>
      {err && <div className="callout err">{err}</div>}
      <button className="btn btn-hot btn-lg" onClick={run} disabled={running}>{running ? <><span className="spinner" />Setting up</> : "Create my vault"}</button>
      <p className="small">Signed in as <span className="mono">{shortDid(vault.did)}</span></p>
    </Gate>
  );
}

/* ---------- dashboard shell ---------- */
function readHash(): { page: Page; arg: NavArg } {
  const [p, q] = location.hash.slice(1).split("?");
  const page = (PAGES.some((x) => x.id === p) ? p : "overview") as Page;
  const arg: NavArg = {};
  new URLSearchParams(q ?? "").forEach((v, k) => { (arg as Record<string, string>)[k] = v; });
  return { page, arg };
}

function Shell({ vault }: { vault: Vault }) {
  const toast = useToast();
  const [nav, setNav] = useState(readHash);
  const [keys, setKeys] = useState<KeyView[] | null>(null);
  const [cfg, setCfg] = useState<VaultConfig | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [nextSeq, setNextSeq] = useState<number | null>(null);
  const [seal, setSeal] = useState(false);
  const [newAgent, setNewAgent] = useState(false);
  const [palette, setPalette] = useState(false);
  const [menu, setMenu] = useState(false);

  useEffect(() => {
    const onHash = () => setNav(readHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((page: Page, arg: NavArg = {}) => {
    const q = new URLSearchParams(arg as Record<string, string>).toString();
    const apply = () => {
      setNav({ page, arg });
      history.replaceState(null, "", `${location.search}#${page}${q ? `?${q}` : ""}`);
      window.scrollTo({ top: 0 });
      setMenu(false);
    };
    const d = document as Document & { startViewTransition?: (cb: () => void) => unknown };
    if (d.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) d.startViewTransition(apply);
    else apply();
  }, []);

  const refresh = useCallback(async (what: Array<"keys" | "cfg" | "balance" | "activity"> = ["keys", "cfg", "balance", "activity"]) => {
    const jobs: Array<Promise<unknown>> = [];
    if (what.includes("keys")) jobs.push(vault.list().then(setKeys));
    if (what.includes("cfg")) jobs.push(vault.config().then(setCfg));
    if (what.includes("balance")) jobs.push(vault.balance().then(setBalance));
    if (what.includes("activity")) jobs.push(vault.activity({ limit: 500 }).then((r) => { setRows(r.entries.map(toRow)); setNextSeq(r.next_seq); }));
    const results = await Promise.allSettled(jobs);
    const failed = results.find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    if (failed) toast(explain(failed.reason), true);
  }, [vault, toast]);

  const loadOlder = useCallback(async () => {
    if (!nextSeq) return;
    const r = await vault.activity({ limit: 500, before_seq: nextSeq });
    setRows((x) => [...(x ?? []), ...r.entries.map(toRow)]);
    setNextSeq(r.next_seq);
  }, [vault, nextSeq]);

  useEffect(() => { void refresh(); }, [refresh]);

  // Opt-in stats: at most once an hour per vault, after keys and config have loaded.
  useEffect(() => {
    if (DEMO || !cfg?.share_stats || keys === null) return;
    const k = `gb_report_${vault.did}`;
    if (Date.now() - Number(localStorage.getItem(k) ?? 0) < 36e5) return;
    localStorage.setItem(k, String(Date.now()));
    void vault.report("web", { keys: keys.length, url: `${location.origin}/api/report` }).catch(() => localStorage.removeItem(k));
  }, [cfg?.share_stats, keys, vault]);

  // ⌘K / Ctrl+K / "/" opens the command palette
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const typing = /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName);
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); setPalette(true); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  const openSeal = useCallback(() => setSeal(true), []);
  const openNewAgent = useCallback(() => setNewAgent(true), []);
  const data = useMemo<Data>(() => ({ vault, keys, cfg, balance, rows, nextSeq, arg: nav.arg, refresh, loadOlder, go, openSeal, openNewAgent }), [vault, keys, cfg, balance, rows, nextSeq, nav.arg, refresh, loadOlder, go, openSeal, openNewAgent]);

  const live = cfg?.agents.filter((a) => !a.revoked_ms) ?? [];
  const blocked24 = (rows ?? []).filter((r) => isBlocked(r) && r.at > Date.now() - 86400_000).length;
  const counts: Partial<Record<Page, { n: number; hot?: boolean }>> = {};
  if (keys) counts.keys = { n: keys.length };
  if (cfg) counts.agents = { n: live.length };
  if (blocked24) counts.activity = { n: blocked24, hot: true };
  const meta = PAGES.find((p) => p.id === nav.page)!;
  const leave = useCallback(async () => {
    if (DEMO) return void (location.href = "/app");
    await signOut();
    location.reload();
  }, []);

  const funded = live.reduce((s, a) => s + (a.funded ?? 0), 0);
  const used = (rows ?? []).filter((r) => r.op === "call").reduce((s, r) => s + (r.result === "sent" ? CREDIT_COST.sent : CREDIT_COST.refused), 0);

  const action: { label: string; icon: IconName; run: () => void; tip: string } | null =
    nav.page === "agents" || nav.page === "connect" ? { label: "New agent", icon: "plus", run: openNewAgent, tip: "Give a coding tool its own identity and credits" }
    : nav.page === "activity" ? { label: "Refresh", icon: "refresh", run: () => void refresh(["activity", "balance"]).then(() => toast("Activity refreshed")), tip: "Reload the activity log from T3N" }
    : nav.page === "playground" || nav.page === "settings" ? null
    : { label: "Seal a key", icon: "plus", run: openSeal, tip: "Store an API key in your enclave vault" };

  return (
    <DataCtx.Provider value={data}>
      <div className="app-bg">
        <div className={`app ${menu ? "menu-open" : ""}`}>
          <div className="side-scrim" onClick={() => setMenu(false)} />
          <aside className="side">
            <a className="side-logo" href="/" data-tip="Back to the landing page" data-tip-side="right"><span className="mark"><PixelLock size={16} color="#fff" /></span>Glovebox{DEMO && <span className="pill">demo</span>}</a>
            <button className="search" onClick={() => setPalette(true)} data-tip="Jump to a page, key or action" data-tip-side="right"><Icon name="search" size={16} />Search<kbd>⌘K</kbd></button>
            {(["vault", "setup"] as const).map((g) => (
              <nav key={g} aria-label={g === "vault" ? "Vault" : "Setup"}>
                <span className="nav-label">{g === "vault" ? "VAULT" : "SETUP"}</span>
                {PAGES.filter((p) => p.group === g).map((p) => {
                  const c = counts[p.id];
                  return (
                    <button key={p.id} className={`nav-item ${nav.page === p.id ? "active" : ""}`} onClick={() => go(p.id)} aria-current={nav.page === p.id ? "page" : undefined} data-tip={p.hint} data-tip-side="right">
                      <span className="ni"><Icon name={p.icon} size={18} /></span>{p.label}
                      {p.id === "playground" && <span className="new">free</span>}
                      {c ? <span className={`count ${c.hot ? "hot" : ""}`}>{c.n}</span> : null}
                    </button>
                  );
                })}
              </nav>
            ))}
            <div className="side-foot">
              <div className="credit-card" data-tip="Your own credits pay for your test calls and changes. Agents spend the credits you moved to them." data-tip-side="right">
                <div className="cc-top"><span>Credits</span><em>T3N testnet</em></div>
                <b>{balance === null ? <span className="skel" style={{ width: 96, height: 26, display: "block" }} /> : fmt(balance)}</b>
                <div className="stack" aria-hidden="true">
                  {balance !== null && cfg && (() => { const tot = Math.max(1, balance + funded); return <><i style={{ width: `${(balance / tot) * 100}%` }} className="ink" /><i style={{ width: `${(funded / tot) * 100}%` }} className="hatch-hot" /></>; })()}
                </div>
                <div className="cc-rows">
                  <span><i className="ink" />Yours<b>{balance === null ? "…" : fmt(balance)}</b></span>
                  <span><i className="hatch-hot" />Moved to agents<b>{cfg ? fmt(funded) : "…"}</b></span>
                  <span><i className="line" />Spent on calls (est.)<b>{rows ? `~${fmt(used)}` : "…"}</b></span>
                </div>
              </div>
              <div className="me">
                <span className="me-av">{vault.did.slice(8, 10).toUpperCase()}</span>
                <button className="me-meta" onClick={() => { void navigator.clipboard.writeText(vault.did).catch(() => {}); toast("DID copied"); }} data-tip="Copy your DID"><b>{DEMO ? "Demo owner" : "Vault owner"}</b><small>{shortDid(vault.did)}</small></button>
                <button className="icon-btn" onClick={leave} data-tip={DEMO ? "Leave the demo" : "Sign out"} aria-label={DEMO ? "Leave demo" : "Sign out"}><Icon name="out" size={16} /></button>
              </div>
            </div>
          </aside>

          <div className="main">
            <header className="top">
              <button className="icon-btn only-mobile" onClick={() => setMenu((m) => !m)} aria-label="Open menu"><Icon name="rows" size={18} /></button>
              <div className="top-title">
                <div className="crumbs">{meta.group === "vault" ? "Vault" : "Setup"}<Icon name="chev" size={11} />{meta.label}</div>
                <h1>{meta.label}<PageBadge page={nav.page} /></h1>
              </div>
              <div className="top-right">
                <span className="net hide-mobile" data-tip="Connected to the T3N testnet enclave"><span className="live-dot" />testnet</span>
                <Bell rows={rows} go={go} names={(d) => cfg?.agents.find((a) => a.did === d)?.name ?? (d === vault.did ? "You" : shortDid(d))} />
                {action && <button className="btn btn-primary" onClick={action.run} data-tip={action.tip}><Icon name={action.icon} size={15} /><span className="hide-mobile">{action.label}</span></button>}
              </div>
            </header>
            {DEMO && (
              <div className="demo-bar" role="status">
                <span className="demo-dot" />
                <span><b>Demo vault.</b> Sample keys, agents and 14 days of calls. Everything works; nothing reaches T3N.</span>
                <a className="btn btn-hot btn-sm" href="/app">Use your own vault</a>
              </div>
            )}
            <main className="content" key={nav.page}>
              {nav.page === "overview" && <Overview />}
              {nav.page === "keys" && <KeysPage />}
              {nav.page === "agents" && <AgentsPage />}
              {nav.page === "activity" && <ActivityPage />}
              {nav.page === "playground" && <PlaygroundPage />}
              {nav.page === "connect" && <ConnectPage />}
              {nav.page === "settings" && <SettingsPage onLeave={leave} />}
            </main>
          </div>

          <nav className="tabbar" aria-label="Dashboard">
            {PAGES.filter((p) => p.id !== "connect" && p.id !== "settings").map((p) => (
              <button key={p.id} className={nav.page === p.id ? "on" : ""} onClick={() => go(p.id)}><Icon name={p.icon} size={19} /><span>{p.label}</span></button>
            ))}
          </nav>
        </div>
      </div>
      {seal && <SealDrawer onClose={() => setSeal(false)} />}
      {newAgent && <NewAgentModal onClose={() => setNewAgent(false)} />}
      {palette && <Palette onClose={() => setPalette(false)} />}
      <Tooltips />
    </DataCtx.Provider>
  );
}

function PageBadge({ page }: { page: Page }) {
  const { keys, cfg, rows } = useData();
  if (page === "keys") return keys ? <span className="h-badge">{keys.length} sealed</span> : <span className="skel" style={{ width: 70, height: 22, borderRadius: 99 }} />;
  if (page === "agents") return cfg ? <span className="h-badge">{cfg.agents.filter((a) => !a.revoked_ms).length} active</span> : <span className="skel" style={{ width: 70, height: 22, borderRadius: 99 }} />;
  if (page === "activity" && rows) { const b = rows.filter(isBlocked).length; return b ? <span className="h-badge hot">{b} blocked</span> : null; }
  if (page === "playground") return <span className="h-badge">no credits spent</span>;
  return null;
}

function Bell({ rows, go, names }: { rows: Row[] | null; go: (p: Page, a?: NavArg) => void; names: (d: string) => string }) {
  const { open, setOpen, ref } = usePop();
  const items = (rows ?? []).filter(isBlocked).slice(0, 6);
  const fresh = (rows ?? []).filter((r) => isBlocked(r) && r.at > Date.now() - 86400_000).length;
  return (
    <div className="pop-wrap" ref={ref}>
      <button className="icon-btn bell" onClick={() => setOpen(!open)} aria-label="Blocked calls" data-tip={fresh ? `${fresh} blocked in 24h` : "Recent blocked calls"}>
        <Icon name="bell" size={17} />{fresh > 0 && <span className="bell-dot">{fresh}</span>}
      </button>
      {open && (
        <div className="pop">
          <div className="pop-head"><b>Blocked calls</b><span>{items.length ? "latest first" : ""}</span></div>
          {rows === null ? <div style={{ padding: 12 }}><span className="skel" style={{ height: 40, display: "block" }} /></div> : items.length === 0 ? <div className="pop-empty"><Icon name="shield" size={18} />Nothing blocked yet.</div> :
            items.map((r) => (
              <button key={r.seq} className="pop-row" onClick={() => { setOpen(false); go("activity", { filter: "blocked" }); }}>
                <span className="pip hot" /><div><b>{names(r.actor)}</b> <span className="mono">{r.reason ?? r.result}</span><small>{r.key ? `${r.key} → ${r.host}` : r.op} · {ago(r.at)}</small></div>
              </button>
            ))}
          <button className="pop-foot" onClick={() => { setOpen(false); go("activity", { filter: "blocked" }); }}>Open the full log<Icon name="chev" size={14} /></button>
        </div>
      )}
    </div>
  );
}

/* ---------- command palette ---------- */
function Palette({ onClose }: { onClose: () => void }) {
  const { go, openSeal, openNewAgent, vault, keys, cfg, refresh } = useData();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [i, setI] = useState(0);
  useEsc(onClose);
  const items = useMemo(() => {
    const all: Array<{ label: string; hint: string; icon: IconName; run: () => void }> = [
      ...PAGES.map((p) => ({ label: `Go to ${p.label}`, hint: p.hint, icon: p.icon, run: () => go(p.id) })),
      { label: "Seal a key", hint: "Store an API key in the enclave", icon: "plus", run: openSeal },
      { label: "New agent", hint: "Claude Code, Cursor, Codex, Windsurf", icon: "bot", run: openNewAgent },
      { label: "Show blocked calls", hint: "Activity filtered to refusals", icon: "shield", run: () => go("activity", { filter: "blocked" }) },
      { label: "Copy my DID", hint: shortDid(vault.did), icon: "copy", run: () => { void navigator.clipboard.writeText(vault.did).catch(() => {}); toast("DID copied"); } },
      { label: "Refresh everything", hint: "Keys, agents, credits, activity", icon: "refresh", run: () => void refresh().then(() => toast("Refreshed")) },
      ...(keys ?? []).map((k) => ({ label: `Try ${k.name} in the Playground`, hint: k.host, icon: "flask" as IconName, run: () => go("playground", { key: k.name }) })),
      ...(cfg?.agents ?? []).map((a) => ({ label: `Agent ${a.name}`, hint: a.revoked_ms ? "revoked" : shortDid(a.did), icon: "bot" as IconName, run: () => go("agents", { agent: a.did }) })),
    ];
    const s = q.trim().toLowerCase();
    return s ? all.filter((x) => `${x.label} ${x.hint}`.toLowerCase().includes(s)) : all;
  }, [q, go, openSeal, openNewAgent, vault, keys, cfg, refresh, toast]);
  const run = (n: number) => { const it = items[n]; if (!it) return; onClose(); it.run(); };
  return (
    <div className="scrim center top" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette" role="dialog" aria-label="Command palette">
        <div className="pal-in"><Icon name="search" size={17} /><input autoFocus value={q} placeholder="Jump to a page, key, agent or action" aria-label="Search"
          onChange={(e) => { setQ(e.target.value); setI(0); }}
          onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(items.length - 1, x + 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(0, x - 1)); } if (e.key === "Enter") run(i); }} /><kbd>esc</kbd></div>
        <div className="pal-list">
          {items.length === 0 && <div className="pop-empty">No match for "{q}"</div>}
          {items.map((it, n) => (
            <button key={it.label} className={`pal-row ${n === i ? "on" : ""}`} onMouseEnter={() => setI(n)} onClick={() => run(n)}>
              <span className="pal-ic"><Icon name={it.icon} size={16} /></span><b>{it.label}</b><small>{it.hint}</small>{n === i && <kbd>↵</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------- one floating tooltip for every [data-tip] ---------- */
function Tooltips() {
  const [t, setT] = useState<{ text: string; x: number; y: number; side: "top" | "right" | "bottom" } | null>(null);
  useEffect(() => {
    if (matchMedia("(hover: none)").matches) return;
    let timer = 0;
    const show = (e: Event) => {
      const el = (e.target as HTMLElement).closest?.("[data-tip]") as HTMLElement | null;
      clearTimeout(timer);
      if (!el) return setT(null);
      timer = window.setTimeout(() => {
        const r = el.getBoundingClientRect();
        const side = (el.dataset.tipSide as "right" | "bottom") ?? (r.top < 60 ? "bottom" : "top");
        if (document.querySelector(".app.menu-open") && side === "right") return;
        setT({ text: el.dataset.tip!, side, x: side === "right" ? r.right + 10 : r.left + r.width / 2, y: side === "right" ? r.top + r.height / 2 : side === "bottom" ? r.bottom + 8 : r.top - 8 });
      }, 280);
    };
    const hide = () => { clearTimeout(timer); setT(null); };
    document.addEventListener("pointerover", show);
    document.addEventListener("focusin", show);
    document.addEventListener("pointerdown", hide);
    window.addEventListener("scroll", hide, true);
    return () => { document.removeEventListener("pointerover", show); document.removeEventListener("focusin", show); document.removeEventListener("pointerdown", hide); window.removeEventListener("scroll", hide, true); };
  }, []);
  if (!t) return null;
  return <div className={`tooltip ${t.side}`} style={{ left: t.x, top: t.y }} role="tooltip">{t.text}</div>;
}
