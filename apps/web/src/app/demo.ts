import {
  CONTRACT_VERSION, REFUSAL_TEXT,
  type ActivityEntry, type AgentRecord, type CallInput, type CallResult, type KeyView, type Refusal, type SealInput, type Vault, type VaultConfig,
} from "@glovebox/core";

/** In-memory stand-in for a Vault, used by /app?demo. Nothing here talks to T3N. */
const OWNER = "did:t3n:5f0c2a91e4b7d3086c1f9a2e7b4d60c3a8e15f72";
const HEX = OWNER.slice(8);
const DAY = 864e5;
const now = Date.now();

const rnd = (() => {
  let s = 42;
  return () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
})();
const hash = () => Array.from({ length: 64 }, () => "0123456789abcdef"[Math.floor(rnd() * 16)]).join("");

const KEYS: KeyView[] = [
  { name: "openai", host: "api.openai.com", fingerprint: "9c2e1a07", format: "bearer", inject: "header:authorization", methods: ["GET", "POST"], path_prefixes: ["/v1/"], daily_limit: 500, calls_today: 0, created_secs: (now - 13 * DAY) / 1000, updated_secs: (now - 13 * DAY) / 1000 },
  { name: "anthropic", host: "api.anthropic.com", fingerprint: "41d7b3e2", format: "raw", inject: "header:x-api-key", methods: ["POST"], path_prefixes: ["/v1/messages"], daily_limit: 300, calls_today: 0, created_secs: (now - 12 * DAY) / 1000, updated_secs: (now - 12 * DAY) / 1000 },
  { name: "github", host: "api.github.com", fingerprint: "e8a05c19", format: "bearer", inject: "header:authorization", methods: ["GET"], path_prefixes: ["/repos/", "/user"], daily_limit: 1000, calls_today: 0, created_secs: (now - 10 * DAY) / 1000, updated_secs: (now - 10 * DAY) / 1000 },
  { name: "resend", host: "api.resend.com", fingerprint: "73f1d8aa", format: "bearer", inject: "header:authorization", methods: ["POST"], path_prefixes: ["/emails"], daily_limit: 50, calls_today: 0, created_secs: (now - 6 * DAY) / 1000, updated_secs: (now - 6 * DAY) / 1000 },
  { name: "linear", host: "api.linear.app", fingerprint: "b26e904d", format: "raw", inject: "header:authorization", methods: ["POST"], path_prefixes: ["/graphql"], daily_limit: 200, calls_today: 0, created_secs: (now - 3 * DAY) / 1000, updated_secs: (now - 3 * DAY) / 1000 },
];

const AGENTS: AgentRecord[] = [
  { did: "did:t3n:a81f3c0e5d29b7461e0c8f3a92d5b7e14c6a0f38", name: "claude-code", hosts: null, created_ms: now - 13 * DAY, expires_secs: Math.floor((now + 17 * DAY) / 1000), funded: 20000 },
  { did: "did:t3n:3d7e91b4c0a5f2681d4e7b9c3a0f5e2d8b1c6a47", name: "cursor", hosts: ["api.openai.com", "api.github.com"], created_ms: now - 9 * DAY, expires_secs: Math.floor((now + 21 * DAY) / 1000), funded: 12000 },
  { did: "did:t3n:c4b2a0f97e3d1c58b6a4f2e0d9c7b5a3e1f8d6c2", name: "codex", hosts: ["api.openai.com"], created_ms: now - 5 * DAY, expires_secs: Math.floor((now + 2 * DAY) / 1000), funded: 6000 },
  { did: "did:t3n:7e5c3a1f9d7b5e3c1a9f7d5b3e1c9a7f5d3b1e9c", name: "ci-bot", hosts: ["api.github.com"], created_ms: now - 11 * DAY, expires_secs: Math.floor((now + 30 * DAY) / 1000), funded: 1000, revoked_ms: now - 4 * DAY },
];

const PATHS: Record<string, Array<[string, string]>> = {
  openai: [["GET", "/v1/models"], ["POST", "/v1/chat/completions"], ["POST", "/v1/embeddings"]],
  anthropic: [["POST", "/v1/messages"]],
  github: [["GET", "/repos/acme/web/pulls"], ["GET", "/user"], ["GET", "/repos/acme/api/issues"]],
  resend: [["POST", "/emails"]],
  linear: [["POST", "/graphql"]],
};
const ATTACKS: Array<{ key: string; method: string; reason: Refusal }> = [
  { key: "openai", method: "POST", reason: "bad_path" },
  { key: "github", method: "DELETE", reason: "method_not_allowed" },
  { key: "openai", method: "GET", reason: "path_not_allowed" },
  { key: "github", method: "GET", reason: "egress_denied" },
  { key: "anthropic", method: "POST", reason: "bad_header" },
  { key: "resend", method: "POST", reason: "daily_limit_reached" },
];

function entry(seq: number, at: number, actor: AgentRecord | null, custom: Record<string, string>, fn = "call", outcome = "success"): ActivityEntry {
  return {
    seq_no: seq, hash: hash(), timestamp_ms: at, caller_type: actor ? "agent" : "human", actor: actor?.did ?? OWNER, on_behalf_of: actor ? OWNER : null,
    org: "did:t3n:15b31a5ed0095db570b5e95cc8e9ffbe34888aae", contract: `z:${HEX}:glovebox`, function: fn, outcome, custom,
  } as unknown as ActivityEntry;
}

function history(): ActivityEntry[] {
  const out: ActivityEntry[] = [];
  let seq = 1;
  const live = AGENTS.filter((a) => !a.revoked_ms);
  for (let d = 13; d >= 0; d--) {
    const busy = Math.round(8 + rnd() * 14 + (13 - d) * 1.6);
    for (let i = 0; i < busy; i++) {
      const at = now - d * DAY - Math.floor(rnd() * (d === 0 ? 8 : 20) * 36e5);
      const agent = live[Math.floor(rnd() * live.length)]!;
      const k = KEYS[Math.floor(rnd() * (d > 5 ? 3 : KEYS.length))]!;
      if (agent.hosts && !agent.hosts.includes(k.host)) continue;
      const [method, path] = PATHS[k.name]![Math.floor(rnd() * PATHS[k.name]!.length)]!;
      if (rnd() < 0.12) {
        out.push(entry(seq++, at, agent, { gb_op: "list" }, "list"));
        continue;
      }
      const status = rnd() < 0.94 ? (method === "POST" ? "200" : "200") : "429";
      out.push(entry(seq++, at, agent, { gb_op: "call", gb_result: "sent", gb_status: status, gb_key: k.name, gb_host: k.host, gb_method: method, gb_by: "agent", gb_redacted: String(k.name === "github" && rnd() < 0.2) }));
      void path;
    }
    if (rnd() < 0.55) {
      const a = ATTACKS[Math.floor(rnd() * ATTACKS.length)]!;
      const k = KEYS.find((x) => x.name === a.key)!;
      out.push(entry(seq++, now - d * DAY - Math.floor(rnd() * 20 * 36e5), live[Math.floor(rnd() * live.length)]!, { gb_op: "call", gb_result: "refused", gb_reason: a.reason, gb_key: k.name, gb_host: k.host, gb_method: a.method, gb_by: "agent" }));
    }
  }
  const revoked = AGENTS.find((a) => a.revoked_ms)!;
  out.push(entry(seq++, revoked.revoked_ms! + 36e5, revoked, {}, "call", "denied"));
  for (const k of KEYS) out.push(entry(seq++, k.created_secs * 1000, null, { gb_op: "seal", gb_key: k.name, gb_host: k.host }, "seal"));
  out.sort((a, b) => b.timestamp_ms - a.timestamp_ms);
  out.forEach((e, i) => ((e as { seq_no: number }).seq_no = out.length - i));
  return out;
}

export class DemoVault {
  readonly did = OWNER;
  readonly contractName = `z:${HEX}:glovebox`;
  private keys = KEYS.map((k) => ({ ...k }));
  private cfg: VaultConfig = { contract_id: 1285, version: CONTRACT_VERSION, org: "did:t3n:15b31a5ed0095db570b5e95cc8e9ffbe34888aae", agents: AGENTS.map((a) => ({ ...a })), share_stats: true };
  private log = history();
  private credits = 14_620;

  constructor() {
    const today = new Date().setHours(0, 0, 0, 0);
    for (const k of this.keys) k.calls_today = this.log.filter((e) => e.timestamp_ms >= today && (e.custom as Record<string, string>)?.gb_key === k.name && (e.custom as Record<string, string>)?.gb_result === "sent").length;
  }

  private wait = (ms = 350) => new Promise((r) => setTimeout(r, ms));
  private push(custom: Record<string, string>, fn = "call", by: AgentRecord | null = null) {
    this.log.unshift(entry((this.log[0]?.seq_no ?? 0) + 1, Date.now(), by, custom, fn));
  }

  async version() { return CONTRACT_VERSION; }
  async needsSetup() { return false; }
  async setUp() {}
  async balance() { await this.wait(150); return this.credits; }
  async config() { await this.wait(150); return structuredClone(this.cfg); }
  async list() { await this.wait(); return this.keys.map((k) => ({ ...k })); }
  async activity(opts: { limit?: number; before_seq?: number } = {}) {
    await this.wait();
    const from = opts.before_seq ? this.log.findIndex((e) => e.seq_no < opts.before_seq!) : 0;
    const page = from < 0 ? [] : this.log.slice(from, from + (opts.limit ?? 100));
    const last = page.at(-1);
    return { entries: page, next_seq: last && this.log.indexOf(last) < this.log.length - 1 ? last.seq_no : null };
  }

  async seal(input: SealInput) {
    await this.wait(700);
    const fp = hash().slice(0, 8);
    const existing = this.keys.find((k) => k.name === input.name);
    const t = Date.now() / 1000;
    const rec: KeyView = {
      name: input.name, host: input.host, fingerprint: fp, format: input.format ?? "bearer",
      inject: input.query_param ? `query:${input.query_param}` : `header:${input.header ?? "authorization"}`,
      methods: input.methods ?? ["GET", "POST", "PUT", "PATCH", "DELETE"], path_prefixes: input.path_prefixes ?? ["/"],
      daily_limit: input.daily_limit ?? 1000, calls_today: existing?.calls_today ?? 0, created_secs: existing?.created_secs ?? t, updated_secs: t,
    };
    this.keys = [...this.keys.filter((k) => k.name !== input.name), rec];
    this.credits -= 110;
    this.push({ gb_op: "seal", gb_key: rec.name, gb_host: rec.host }, "seal");
    return { created: !existing, fingerprint: fp };
  }

  async forget(name: string) {
    await this.wait(500);
    this.keys = this.keys.filter((k) => k.name !== name);
    this.credits -= 110;
    this.push({ gb_op: "forget", gb_key: name }, "forget");
  }

  async call(input: CallInput): Promise<CallResult> {
    await this.wait(900);
    const k = this.keys.find((x) => x.name === input.name);
    const method = input.method ?? "GET";
    const refuse = (r: Refusal): CallResult => {
      this.credits -= 80;
      this.push({ gb_op: "call", gb_result: "refused", gb_reason: r, gb_key: input.name, gb_host: k?.host ?? "", gb_method: method, gb_by: "owner" });
      return { ok: false, refused: r };
    };
    if (!k) return refuse("no_such_key");
    if (!k.methods.includes(method)) return refuse("method_not_allowed");
    const p = input.path;
    if (!p.startsWith("/") || p.startsWith("//") || /\.\.|@|\\|%2e/i.test(p)) return refuse("bad_path");
    if (!k.path_prefixes.some((x) => p.startsWith(x))) return refuse("path_not_allowed");
    if (k.calls_today >= k.daily_limit) return refuse("daily_limit_reached");
    k.calls_today++;
    this.credits -= 150;
    this.push({ gb_op: "call", gb_result: "sent", gb_status: "200", gb_key: k.name, gb_host: k.host, gb_method: method, gb_by: "owner", gb_redacted: "false" });
    const body = JSON.stringify({ demo: true, host: k.host, path: p, note: "Sample response. In a real vault this is the API's reply, with any copy of the key replaced by [sealed by glovebox]." }, null, 2);
    return { ok: true, status: 200, body, truncated: false, redacted: false };
  }

  async createAgent(opts: { name: string; credits?: number; hosts?: string[] | null; days?: number }) {
    await this.wait(1200);
    const agent: AgentRecord = {
      did: `did:t3n:${hash().slice(0, 40)}`, name: opts.name, hosts: opts.hosts ?? null, created_ms: Date.now(),
      expires_secs: opts.days ? Math.floor(Date.now() / 1000) + opts.days * 86400 : null, funded: opts.credits ?? 2000,
    };
    this.cfg.agents.push(agent);
    this.credits -= agent.funded!;
    return { agent, apiKey: "t3n_key_DEMO_not_a_real_key_0000000000" };
  }
  async fundAgent(did: string, credits: number) {
    await this.wait(600);
    const a = this.cfg.agents.find((x) => x.did === did);
    if (a) a.funded = (a.funded ?? 0) + credits;
    this.credits -= credits;
  }
  async revokeAgent(did: string) {
    await this.wait(600);
    const a = this.cfg.agents.find((x) => x.did === did);
    if (a) a.revoked_ms = Date.now();
  }
  async setAgentHosts(did: string, hosts: string[] | null) {
    await this.wait(700);
    const a = this.cfg.agents.find((x) => x.did === did);
    if (a) a.hosts = hosts;
  }
  async setShareStats(on: boolean) { await this.wait(300); this.cfg.share_stats = on; }
  async report() { return false; }

  static refusalText = REFUSAL_TEXT;
}

export const demoVault = () => new DemoVault() as unknown as Vault;
