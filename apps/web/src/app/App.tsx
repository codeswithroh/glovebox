import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { explain, type Client, type KeyView, type Vault, type VaultConfig } from "@glovebox/core";
import { contractWasm, openSession, signInWithEmail, signOut, vaultFor } from "./t3.ts";
import { Icon, shortDid, toRow, useToast, type Row } from "./ui.tsx";
import { Overview, KeysPage, AgentsPage, ActivityPage, ConnectPage } from "./pages.tsx";
import { demoVault } from "./demo.ts";

const DEMO = new URLSearchParams(location.search).has("demo");

/* ---------- vault data context ---------- */
interface Data {
  vault: Vault;
  keys: KeyView[] | null;
  cfg: VaultConfig | null;
  balance: number | null;
  rows: Row[] | null;
  nextSeq: number | null;
  refresh: (what?: Array<"keys" | "cfg" | "balance" | "activity">) => Promise<void>;
  loadOlder: () => Promise<void>;
  go: (p: Page) => void;
}
const DataCtx = createContext<Data | null>(null);
export const useData = () => useContext(DataCtx)!;

export type Page = "overview" | "keys" | "agents" | "activity" | "connect";
const PAGES: Array<{ id: Page; label: string; icon: Parameters<typeof Icon>[0]["name"] }> = [
  { id: "overview", label: "Overview", icon: "grid" },
  { id: "keys", label: "Keys", icon: "key" },
  { id: "agents", label: "Agents", icon: "bot" },
  { id: "activity", label: "Activity", icon: "pulse" },
  { id: "connect", label: "Connect", icon: "plug" },
];

type Phase =
  | { k: "boot"; msg: string }
  | { k: "signin"; client: Client }
  | { k: "setup"; vault: Vault; balance: number }
  | { k: "ready"; vault: Vault }
  | { k: "error"; msg: string };

export function App() {
  const [phase, setPhase] = useState<Phase>(() => (DEMO ? { k: "ready", vault: demoVault() } : { k: "boot", msg: "Verifying the T3N enclave" }));

  const afterSignIn = useCallback(async (client: Client, did: string) => {
    setPhase({ k: "boot", msg: "Opening your vault" });
    const vault = vaultFor(client, did);
    const [needs, balance] = await Promise.all([vault.needsSetup(), vault.balance().catch(() => 0)]);
    setPhase(needs ? { k: "setup", vault, balance } : { k: "ready", vault });
  }, []);

  const boot = useCallback(async () => {
    setPhase({ k: "boot", msg: "Verifying the T3N enclave" });
    try {
      const { client, did } = await openSession();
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

  if (phase.k === "boot") return <Gate><div className="empty"><span className="spinner" /><b>{phase.msg}</b><span>Checking Intel TDX attestation, then opening an encrypted session.</span></div></Gate>;
  if (phase.k === "error") return <Gate><div className="callout err">{phase.msg}</div><button className="btn btn-primary" onClick={boot}>Try again</button></Gate>;
  if (phase.k === "signin") return <SignIn client={phase.client} onDone={afterSignIn} onRestart={boot} />;
  if (phase.k === "setup") return <Setup vault={phase.vault} balance={phase.balance} onDone={() => setPhase({ k: "ready", vault: phase.vault })} />;
  return <Shell vault={phase.vault} />;
}

function Gate({ children }: { children: React.ReactNode }) {
  return (
    <div className="gate">
      <div className="gate-card">
        <a className="logo" href="/"><LogoMark />Glovebox</a>
        {children}
      </div>
    </div>
  );
}
export function LogoMark() {
  return (
    <span className="logo-mark" aria-hidden="true">
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><rect x="1.5" y="3.5" width="13" height="10" rx="2" stroke="#fff" strokeWidth="1.6" /><path d="M5 3.5V2.8A1.3 1.3 0 0 1 6.3 1.5h3.4A1.3 1.3 0 0 1 11 2.8v.7" stroke="#fff" strokeWidth="1.6" /><circle cx="8" cy="8.2" r="1.3" fill="#5eead4" /><path d="M8 9.4v1.6" stroke="#5eead4" strokeWidth="1.4" strokeLinecap="round" /></svg>
    </span>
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

  return (
    <Gate>
      <div style={{ display: "grid", gap: 8 }}>
        <h1>Sign in to your vault</h1>
        <p>Use the email you claimed your T3N developer credits with. Your vault and its credits belong to that account.</p>
      </div>
      {err && <div className="callout err">{err}</div>}
      {stage === "email" || stage === "sending" ? (
        <form onSubmit={start} style={{ display: "grid", gap: 12 }}>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@company.com" />
          </div>
          <button className="btn btn-primary" disabled={stage === "sending"}>{stage === "sending" ? <><span className="spinner" />Sending code</> : "Email me a code"}</button>
        </form>
      ) : (
        <form onSubmit={submitCode} style={{ display: "grid", gap: 12 }}>
          <div className="field">
            <label htmlFor="code">Code sent to {email}</label>
            <input id="code" className="input mono" inputMode="numeric" autoComplete="one-time-code" required autoFocus value={code} onChange={(e) => setCode(e.target.value)} placeholder="123456" />
          </div>
          <button className="btn btn-primary" disabled={stage === "verifying"}>{stage === "verifying" ? <><span className="spinner" />Verifying</> : "Verify and open vault"}</button>
          <button type="button" className="btn btn-ghost" onClick={onRestart}>Use a different email</button>
        </form>
      )}
      <p className="small">No T3N account yet? <a href="https://www.terminal3.io/claim-page" target="_blank" rel="noreferrer">Claim 20,000 free test credits</a>, then sign in here with the same email.</p>
      <a className="btn btn-ghost" href="/app?demo">Look around a demo vault first</a>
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
  return (
    <Gate>
      <div style={{ display: "grid", gap: 8 }}>
        <h1>Create your vault</h1>
        <p>Glovebox registers its contract under your own T3N account, so the storage that holds your keys is yours. Nobody else can read it, including us.</p>
      </div>
      <div className="steps-v">
        {SETUP_STEPS.map((s, i) => {
          // onStep fires as each step starts: the latest message is the current step.
          const cur = Math.max(0, done.length - 1);
          const isDone = i < cur;
          const isNow = running && i === cur;
          return <div key={s} className={`step-v ${isDone ? "done" : isNow ? "now" : ""}`}><span className="dotx">{isDone ? "✓" : isNow ? <span className="spinner" style={{ width: 12, height: 12 }} /> : i + 1}</span>{s}</div>;
        })}
      </div>
      <div className={`callout ${tooLow ? "warn" : ""}`}>
        {tooLow
          ? <span>You have {Math.floor(balance).toLocaleString()} credits. T3N holds 10,000 in reserve for each session call, so setup needs a bit more. <a href="https://t.me/terminal3developer" target="_blank" rel="noreferrer">Ask for test credits</a>.</span>
          : <span>Balance {Math.floor(balance).toLocaleString()} credits. Setup costs about 2,500, once.</span>}
      </div>
      <label className="optin">
        <input type="checkbox" checked={share} onChange={(e) => setShare(e.target.checked)} disabled={running} />
        <span>List my vault on the <a href="/stats" target="_blank" rel="noreferrer">public stats page</a>: my DID, agent DIDs and call counts. Never key names, hosts or values. You can turn this off later.</span>
      </label>
      {err && <div className="callout err">{err}</div>}
      <button className="btn btn-accent" onClick={run} disabled={running}>{running ? <><span className="spinner" />Setting up</> : "Create my vault"}</button>
      <p className="small">Signed in as <span className="mono">{shortDid(vault.did)}</span></p>
    </Gate>
  );
}

/* ---------- dashboard shell ---------- */
function Shell({ vault }: { vault: Vault }) {
  const toast = useToast();
  const [page, setPage] = useState<Page>(() => { const h = location.hash.slice(1) as Page; return PAGES.some((p) => p.id === h) ? h : "overview"; });
  const [keys, setKeys] = useState<KeyView[] | null>(null);
  const [cfg, setCfg] = useState<VaultConfig | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [nextSeq, setNextSeq] = useState<number | null>(null);

  useEffect(() => {
    const onHash = () => {
      const h = location.hash.slice(1) as Page;
      if (PAGES.some((p) => p.id === h)) setPage(h);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const go = useCallback((p: Page) => { setPage(p); history.replaceState(null, "", `#${p}`); window.scrollTo(0, 0); }, []);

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
    if (!cfg?.share_stats || keys === null) return;
    const k = `gb_report_${vault.did}`;
    if (Date.now() - Number(localStorage.getItem(k) ?? 0) < 36e5) return;
    localStorage.setItem(k, String(Date.now()));
    void vault.report("web", { keys: keys.length, url: `${location.origin}/api/report` }).catch(() => localStorage.removeItem(k));
  }, [cfg?.share_stats, keys, vault]);

  const data = useMemo<Data>(() => ({ vault, keys, cfg, balance, rows, nextSeq, refresh, loadOlder, go }), [vault, keys, cfg, balance, rows, nextSeq, refresh, loadOlder, go]);
  const counts: Partial<Record<Page, number>> = { keys: keys?.length ?? 0, agents: cfg?.agents.filter((a) => !a.revoked_ms).length ?? 0 };
  const title = PAGES.find((p) => p.id === page)!.label;
  const leave = async () => {
    if (DEMO) return void (location.href = "/app");
    await signOut();
    location.reload();
  };

  return (
    <DataCtx.Provider value={data}>
      <div className="shell">
        <aside className="side">
          <a className="logo" href="/"><LogoMark />Glovebox</a>
          <nav aria-label="Dashboard">
            {PAGES.map((p) => (
              <button key={p.id} className={`nav-item ${page === p.id ? "active" : ""}`} onClick={() => go(p.id)} aria-current={page === p.id ? "page" : undefined}>
                <Icon name={p.icon} />{p.label}{counts[p.id] ? <span className="count">{counts[p.id]}</span> : null}
              </button>
            ))}
          </nav>
          <div className="side-foot">
            <div className="side-card"><b>Testnet</b>Calls cost T3N test credits: ~150 sent, ~80 refused.</div>
            <button className="nav-item" onClick={leave}><Icon name="out" />{DEMO ? "Leave demo" : "Sign out"}</button>
          </div>
        </aside>
        <div className="main">
          <header className="top">
            <h1>{title}</h1>
            <div className="top-right">
              <span className="net">T3N testnet</span>
              <button className="did-chip" title={`${vault.did} (click to copy)`} onClick={() => { void navigator.clipboard.writeText(vault.did); toast("DID copied"); }}>
                <span className="dot" /><span className="full">did:t3n:</span>{shortDid(vault.did)}
              </button>
              <button className="btn btn-ghost btn-sm only-mobile" onClick={leave} aria-label={DEMO ? "Leave demo" : "Sign out"}><Icon name="out" size={16} /></button>
            </div>
          </header>
          {DEMO && (
            <div className="demo-bar" role="status">
              <span><b>Demo vault.</b> Sample keys, agents and 14 days of calls. Nothing here reaches T3N.</span>
              <a className="btn btn-accent btn-sm" href="/app">Sign in to use your own</a>
            </div>
          )}
          <main className="content">
            {page === "overview" && <Overview />}
            {page === "keys" && <KeysPage />}
            {page === "agents" && <AgentsPage />}
            {page === "activity" && <ActivityPage />}
            {page === "connect" && <ConnectPage />}
          </main>
        </div>
      </div>
    </DataCtx.Provider>
  );
}
