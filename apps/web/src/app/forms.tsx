import { useState } from "react";
import { CREDITS_PER_CALL, PRESETS, explain, validHost, validName, type AgentRecord, type KeyView, type SealInput } from "@glovebox/core";
import { useData } from "./App.tsx";
import { CopyButton, Drawer, Modal, useToast } from "./ui.tsx";

const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/* ======================= Seal a key ======================= */
export function SealDrawer({ existing, onClose }: { existing?: KeyView; onClose: () => void }) {
  const { vault, refresh } = useData();
  const toast = useToast();
  const [preset, setPreset] = useState(existing ? "custom" : "openai");
  const p0 = PRESETS.find((p) => p.id === "openai")!;
  const [name, setName] = useState(existing?.name ?? "openai");
  const [host, setHost] = useState(existing?.host ?? p0.host);
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<"header" | "query">(existing?.inject.startsWith("query:") ? "query" : "header");
  const [header, setHeader] = useState(existing?.inject.startsWith("header:") ? existing.inject.slice(7) : p0.header ?? "authorization");
  const [query, setQuery] = useState(existing?.inject.startsWith("query:") ? existing.inject.slice(6) : "api_key");
  const [format, setFormat] = useState<string>(existing?.format ?? p0.format ?? "bearer");
  const [methods, setMethods] = useState<string[]>(existing?.methods ?? ["GET", "POST"]);
  const [paths, setPaths] = useState((existing?.path_prefixes ?? ["/"]).join(" "));
  const [limit, setLimit] = useState(String(existing?.daily_limit ?? 500));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = (id: string) => {
    const p = PRESETS.find((x) => x.id === id)!;
    setPreset(id);
    if (id !== "custom") {
      setName(p.id);
      setHost(p.host);
      setFormat(p.format ?? "bearer");
      setHeader(p.header ?? "authorization");
      setMode("header");
    } else {
      setName(""); setHost("");
    }
  };

  const hostChanged = existing ? existing.host !== host : true;
  const isTemplate = !["bearer", "raw", "basic"].includes(format);
  const problems = [
    !validName(name) && "Name: 1-40 characters of a-z, 0-9, _ or -.",
    !validHost(host) && "Host: a bare public hostname such as api.openai.com (no https://, path, port or IP).",
    hostChanged && value.length === 0 && "Paste the key value.",
    value.length > 0 && value.length < 8 && "That value is too short to be an API key.",
    isTemplate && (format.split("{key}").length !== 2) && "A template must contain {key} exactly once.",
    methods.length === 0 && "Pick at least one method.",
    !(Number(limit) >= 1 && Number(limit) <= 100000) && "Daily limit: 1 to 100,000.",
    paths.split(/[\s,]+/).filter(Boolean).some((x) => !x.startsWith("/")) && "Each path prefix must start with /.",
  ].filter(Boolean) as string[];

  const submit = async () => {
    setErr(null);
    if (problems.length) return setErr(problems[0]!);
    const input: SealInput = {
      name, host, format,
      methods, path_prefixes: paths.split(/[\s,]+/).filter(Boolean), daily_limit: Number(limit),
      ...(mode === "header" ? { header: header.toLowerCase() } : { query_param: query }),
      ...(value ? { value } : {}),
    };
    setBusy(true);
    try {
      const out = await vault.seal(input);
      setValue("");
      toast(`${name} ${out.created ? "sealed" : "updated"} · fingerprint ${out.fingerprint}`);
      await refresh(["keys", "activity", "balance"]);
      onClose();
    } catch (e) {
      setErr(explain(e));
      setBusy(false);
    }
  };

  return (
    <Drawer title={existing ? `Edit ${existing.name}` : "Seal a key"} onClose={onClose}
      foot={<><button className="btn btn-ghost" onClick={onClose}>Cancel</button><button className="btn btn-accent" onClick={submit} disabled={busy}>{busy ? <><span className="spinner" />Sealing</> : existing ? "Save" : "Seal key"}</button></>}>
      {!existing && (
        <div className="field">
          <span className="lbl">API</span>
          <div className="presets">{PRESETS.map((p) => <button type="button" key={p.id} className={`preset ${preset === p.id ? "on" : ""}`} onClick={() => pick(p.id)}>{p.label}</button>)}</div>
        </div>
      )}
      <div className="row2">
        <div className="field"><label htmlFor="k-name">Name</label><input id="k-name" className="input mono" value={name} disabled={!!existing} onChange={(e) => setName(e.target.value.toLowerCase())} placeholder="openai" /></div>
        <div className="field"><label htmlFor="k-host">Host</label><input id="k-host" className="input mono" value={host} onChange={(e) => setHost(e.target.value.trim().toLowerCase())} placeholder="api.openai.com" /></div>
      </div>
      <div className="field">
        <label htmlFor="k-val">Key value</label>
        <input id="k-val" className="input mono" type="password" autoComplete="off" spellCheck={false} value={value} onChange={(e) => setValue(e.target.value)} placeholder={existing && !hostChanged ? "Leave blank to keep the sealed value" : "sk-…"} />
        <span className="hint">Encrypted in this browser to the attested enclave. It is never shown again, here or to agents.</span>
      </div>
      <div className="field">
        <span className="lbl">How the enclave adds it</span>
        <div className="toggles">
          <button type="button" className={`toggle ${mode === "header" ? "on" : ""}`} onClick={() => setMode("header")}>header</button>
          <button type="button" className={`toggle ${mode === "query" ? "on" : ""}`} onClick={() => setMode("query")}>query param</button>
        </div>
        <div className="row2">
          {mode === "header"
            ? <input className="input mono" aria-label="Header name" value={header} onChange={(e) => setHeader(e.target.value)} />
            : <input className="input mono" aria-label="Query parameter" value={query} onChange={(e) => setQuery(e.target.value)} />}
          <select className="input" aria-label="Format" value={isTemplate ? "template" : format} onChange={(e) => setFormat(e.target.value === "template" ? "Token {key}" : e.target.value)}>
            <option value="bearer">Bearer &lt;key&gt;</option>
            <option value="raw">&lt;key&gt; as is</option>
            <option value="basic">Basic (user:pass)</option>
            <option value="template">Template…</option>
          </select>
        </div>
        {isTemplate && <input className="input mono" aria-label="Template" value={format} onChange={(e) => setFormat(e.target.value)} />}
      </div>
      <div className="field">
        <span className="lbl">Allowed methods</span>
        <div className="toggles">{METHODS.map((m) => <button type="button" key={m} className={`toggle ${methods.includes(m) ? "on" : ""}`} onClick={() => setMethods((x) => (x.includes(m) ? x.filter((y) => y !== m) : [...x, m]))}>{m}</button>)}</div>
      </div>
      <div className="row2">
        <div className="field"><label htmlFor="k-paths">Path prefixes</label><input id="k-paths" className="input mono" value={paths} onChange={(e) => setPaths(e.target.value)} placeholder="/v1/" /><span className="hint">Space-separated. "/" allows all.</span></div>
        <div className="field"><label htmlFor="k-limit">Calls per day</label><input id="k-limit" className="input" type="number" min={1} max={100000} value={limit} onChange={(e) => setLimit(e.target.value)} /></div>
      </div>
      {err && <div className="callout err">{err}</div>}
      <div className="callout">Saving costs ~110 credits, then refreshes every agent grant so it covers this host.</div>
    </Drawer>
  );
}

/* ======================= New agent ======================= */
const TOOLS = ["claude-code", "cursor", "codex", "windsurf"];
export function NewAgentModal({ onClose }: { onClose: () => void }) {
  const { vault, keys, balance, refresh } = useData();
  const toast = useToast();
  const [name, setName] = useState("claude-code");
  const [credits, setCredits] = useState(2000);
  const [scope, setScope] = useState<"all" | "some">("all");
  const [hosts, setHosts] = useState<string[]>([]);
  const [days, setDays] = useState(30);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [made, setMade] = useState<{ agent: AgentRecord; apiKey: string } | null>(null);
  const allHosts = [...new Set((keys ?? []).map((k) => k.host))];

  const submit = async () => {
    setErr(null);
    if (!/^[a-z0-9][a-z0-9_-]{0,39}$/.test(name)) return setErr("Name: lowercase letters, digits, _ or -.");
    if (balance !== null && balance - credits < 10_000) return setErr(`You'd have ${Math.floor(balance - credits).toLocaleString()} credits left; T3N needs 10,000 available for your own calls. Give the agent less.`);
    setBusy(true);
    try {
      const out = await vault.createAgent({ name, credits, hosts: scope === "all" ? null : hosts, days });
      setMade(out);
      await refresh(["cfg", "balance", "activity"]);
    } catch (e) {
      setErr(explain(e));
    }
    setBusy(false);
  };

  if (made) return <AgentKeyModal agent={made.agent} apiKey={made.apiKey} ownerDid={vault.did} onClose={() => { toast(`${made.agent.name} is ready`); onClose(); }} />;

  return (
    <Modal title="New agent" onClose={onClose}>
      <div className="field">
        <span className="lbl">Tool</span>
        <div className="toggles">{TOOLS.map((t) => <button type="button" key={t} className={`toggle ${name === t ? "on" : ""}`} onClick={() => setName(t)}>{t}</button>)}</div>
        <input className="input mono" aria-label="Agent name" value={name} onChange={(e) => setName(e.target.value.toLowerCase())} />
      </div>
      <div className="field">
        <span className="lbl">Credits to give it: {credits.toLocaleString()}</span>
        <input className="range" type="range" min={500} max={5000} step={250} value={credits} onChange={(e) => setCredits(Number(e.target.value))} />
        <span className="hint">≈ {Math.floor(credits / CREDITS_PER_CALL)} calls. Moved from your balance ({balance === null ? "…" : Math.floor(balance).toLocaleString()}). Top up any time.</span>
      </div>
      <div className="field">
        <span className="lbl">Hosts it may reach</span>
        <div className="toggles">
          <button type="button" className={`toggle ${scope === "all" ? "on" : ""}`} onClick={() => setScope("all")}>every key in the vault</button>
          <button type="button" className={`toggle ${scope === "some" ? "on" : ""}`} onClick={() => setScope("some")}>only these</button>
        </div>
        {scope === "some" && (allHosts.length === 0 ? <span className="hint">Seal a key first.</span> : (
          <div className="toggles">{allHosts.map((h) => <button type="button" key={h} className={`toggle ${hosts.includes(h) ? "on" : ""}`} onClick={() => setHosts((x) => (x.includes(h) ? x.filter((y) => y !== h) : [...x, h]))}>{h}</button>)}</div>
        ))}
        <span className="hint">Enforced by T3N's egress check, on top of each key's own host binding.</span>
      </div>
      <div className="field">
        <span className="lbl">Grant expires after</span>
        <div className="toggles">{[7, 30, 90].map((d) => <button type="button" key={d} className={`toggle ${days === d ? "on" : ""}`} onClick={() => setDays(d)}>{d} days</button>)}</div>
      </div>
      {err && <div className="callout err">{err}</div>}
      <div className="actions" style={{ justifyContent: "flex-end" }}>
        <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-accent" onClick={submit} disabled={busy}>{busy ? <><span className="spinner" />Creating</> : "Create agent"}</button>
      </div>
    </Modal>
  );
}

function AgentKeyModal({ agent, apiKey, ownerDid, onClose }: { agent: AgentRecord; apiKey: string; ownerDid: string; onClose: () => void }) {
  const [tab, setTab] = useState<"claude" | "cursor" | "codex" | "env">(agent.name.includes("cursor") ? "cursor" : agent.name.includes("codex") ? "codex" : "claude");
  const [saved, setSaved] = useState(false);
  const env = { GLOVEBOX_OWNER: ownerDid, GLOVEBOX_AGENT_KEY: apiKey };
  const snippets = {
    claude: `claude mcp add glovebox \\\n  -e GLOVEBOX_OWNER=${ownerDid} \\\n  -e GLOVEBOX_AGENT_KEY=${apiKey} \\\n  -- npx -y glovebox-mcp`,
    cursor: JSON.stringify({ mcpServers: { glovebox: { command: "npx", args: ["-y", "glovebox-mcp"], env } } }, null, 2),
    codex: `# ~/.codex/config.toml\n[mcp_servers.glovebox]\ncommand = "npx"\nargs = ["-y", "glovebox-mcp"]\nenv = { GLOVEBOX_OWNER = "${ownerDid}", GLOVEBOX_AGENT_KEY = "${apiKey}" }`,
    env: `GLOVEBOX_OWNER=${ownerDid}\nGLOVEBOX_AGENT_KEY=${apiKey}`,
  };
  return (
    <Modal title={`${agent.name} is ready`}>
      <div className="callout warn">This agent key is shown once. It can only <b>call</b> and <b>list</b> on your vault, and you can revoke it any time. It is not one of your API keys.</div>
      <div className="secret-box"><span style={{ fontSize: 12, color: "#9aa5b8" }}>Agent key</span><code>{apiKey}</code></div>
      <div className="tabs" role="tablist">
        {(["claude", "cursor", "codex", "env"] as const).map((t) => <button key={t} role="tab" aria-selected={tab === t} className={`tab ${tab === t ? "on" : ""}`} onClick={() => setTab(t)}>{t === "claude" ? "Claude Code" : t === "cursor" ? "Cursor" : t === "codex" ? "Codex" : ".env"}</button>)}
      </div>
      <pre className="code">{snippets[tab]}</pre>
      <div className="actions">
        <CopyButton text={snippets[tab]} label="Copy config" />
        <CopyButton text={apiKey} label="Copy key only" />
      </div>
      <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5 }}>
        <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} /> I've added it to my tool
      </label>
      <button className="btn btn-primary" disabled={!saved} onClick={onClose}>Done</button>
    </Modal>
  );
}
