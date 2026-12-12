// Glovebox core: one user's vault, running under that user's own T3N tenant.
// Used by the CLI/MCP server (Node) and the dashboard (browser).
//
// Why per-user: a tenant owner can read their own private maps through the
// control plane, so a shared deployment would let the operator read every
// sealed key. Here the only person who could ever read a key is its owner.
import type * as T3 from "@terminal3/t3n-sdk";

export type Sdk = typeof T3;
export type Client = T3.T3nClient;

export const CONTRACT_TAIL = "glovebox";
export const CONTRACT_VERSION = "0.1.2";
export const MAP_TAILS = ["keys", "usage", "config"] as const;
/** What an agent may run. `seal` and `forget` stay owner-only (the contract refuses them too). */
export const AGENT_FUNCTIONS = ["call", "list"] as const;
export const DEFAULT_AGENT_CREDITS = 2000;
/** One outbound call measured at ~150 credits on testnet; a refused one ~80. */
export const CREDITS_PER_CALL = 150;

export interface KeyView {
  name: string;
  host: string;
  fingerprint: string;
  /** "bearer" | "raw" | "basic" | a template such as "Token {key}". */
  format: string;
  inject: string;
  methods: string[];
  path_prefixes: string[];
  daily_limit: number;
  calls_today: number;
  created_secs: number;
  updated_secs: number;
}

export interface SealInput {
  name: string;
  host: string;
  value?: string;
  header?: string;
  /** "bearer" (default) | "raw" | "basic" (value is user:pass) | a template with {key} once, e.g. "Token {key}". */
  format?: string;
  query_param?: string;
  methods?: string[];
  path_prefixes?: string[];
  daily_limit?: number;
}

export interface CallInput {
  name: string;
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  headers?: Record<string, string>;
  body?: unknown;
}

export type CallResult =
  | { ok: true; status: number; body: string; truncated: boolean; redacted: boolean }
  | { ok: false; refused: Refusal };

export type Refusal =
  | "no_such_key" | "method_not_allowed" | "path_not_allowed" | "bad_path"
  | "bad_header" | "bad_body" | "daily_limit_reached" | "egress_denied";

export const REFUSAL_TEXT: Record<Refusal, string> = {
  no_such_key: "No key with that name in the vault.",
  method_not_allowed: "This key is not allowed to use that HTTP method.",
  path_not_allowed: "That path is outside the key's allowed path prefixes.",
  bad_path: "The path looks like an attempt to leave the key's host.",
  bad_header: "A header was refused (reserved, malformed, or it contained the key).",
  bad_body: "The body must be JSON (T3N sends JSON payloads only) and under 512 KB.",
  daily_limit_reached: "This key hit its daily call limit.",
  egress_denied: "The agent's grant does not include this key's host.",
};

export interface AgentRecord {
  did: string;
  name: string;
  /** Hosts this agent may reach. `null` = every host in the vault. */
  hosts: string[] | null;
  created_ms: number;
  /** Grant end, Unix seconds. */
  expires_secs: number | null;
  /** Credits moved to this agent so far. */
  funded?: number;
  revoked_ms?: number;
}

export interface VaultConfig {
  contract_id?: number;
  version?: string;
  org?: string;
  agents: AgentRecord[];
}

export type ActivityEntry = T3.ActivityEntry;

export class GloveboxError extends Error {
  constructor(message: string, readonly reason?: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "GloveboxError";
  }
}

/** Turn SDK errors into one plain sentence a user can act on. */
export function explain(err: unknown): string {
  const e = err as { reason?: string; status?: number; message?: string };
  const msg = String(e?.message ?? err);
  const reason = e?.reason ?? "";
  if (/insufficient.?credit/i.test(reason + msg)) {
    return "Not enough T3N credits. Top up the agent from the dashboard, or ask for test credits in t.me/terminal3developer.";
  }
  if (reason === "function_not_delegated" || e?.status === 403) {
    return "The node refused the call: this agent has no grant for it (revoked or expired), or it is out of credits.";
  }
  if (reason === "contract_not_registered") return "This account has no Glovebox vault yet. Run setup first.";
  if (reason === "map_access_denied") return "The vault's storage is not linked to the current contract. Run setup again to re-link it.";
  if (reason === "rate_limited") return "T3N is rate-limiting this account. Wait a few seconds and retry.";
  if (reason === "internal_fault") return "The T3N node had an internal fault. Retry once; if it repeats, it is a platform issue.";
  if (reason.startsWith("contract:")) return `The vault refused: ${msg.replace(/^.*T3N_ERROR\[[^\]]+\]:?\s*/, "")}`;
  return msg;
}

const tidOf = (did: string) => did.replace(/^did:t3n:/, "").toLowerCase();
export const contractNameFor = (ownerDid: string) => `z:${tidOf(ownerDid)}:${CONTRACT_TAIL}`;

/** A signed-in owner's vault. Every call here is billed to the owner's DID. */
export class Vault {
  readonly contractName: string;
  private readonly tenant: T3.TenantClient;
  private cachedVersion: string | null = null;

  constructor(
    private readonly sdk: Sdk,
    readonly client: Client,
    readonly did: string,
    readonly baseUrl: string,
  ) {
    this.contractName = contractNameFor(did);
    this.tenant = new sdk.TenantClient({ t3n: client, baseUrl, tenantDid: did } as T3.TenantClientConfig);
  }

  /** Registered version of this owner's vault contract, or null when there is none. */
  async version(): Promise<string | null> {
    try {
      this.cachedVersion = await this.sdk.getContractVersion(this.baseUrl, this.contractName);
    } catch {
      this.cachedVersion = null;
    }
    return this.cachedVersion;
  }

  async needsSetup(): Promise<boolean> {
    const v = await this.version();
    return v === null || cmpSemver(v, CONTRACT_VERSION) < 0;
  }

  /** Register (or upgrade) the contract and link its private maps. Safe to re-run. */
  async setUp(wasm: Uint8Array, onStep: (s: string) => void = () => {}): Promise<void> {
    const current = await this.version();
    if (current !== null && cmpSemver(current, CONTRACT_VERSION) >= 0) {
      onStep("Vault contract already up to date");
      return;
    }
    onStep(current ? `Upgrading vault ${current} → ${CONTRACT_VERSION}` : "Registering your vault contract");
    const reg = await this.tenant.contracts.register({ tail: CONTRACT_TAIL, version: CONTRACT_VERSION, wasm });
    const acl = { writers: { only: [reg.contract_id] }, readers: { only: [reg.contract_id] } };
    for (const tail of MAP_TAILS) {
      onStep(`Linking private storage: ${tail}`);
      try {
        await this.tenant.maps.create({ tail, visibility: "private", ...acl });
      } catch (err) {
        if (!/already.?exists/i.test(String((err as Error).message))) throw err;
        await this.tenant.maps.update(tail, acl);
      }
    }
    await this.saveConfig({ ...(await this.config()), contract_id: reg.contract_id, version: CONTRACT_VERSION });
    this.cachedVersion = CONTRACT_VERSION;
  }

  private async exec<T>(fn: string, input: unknown): Promise<T> {
    const version = this.cachedVersion ?? (await this.version());
    if (!version) throw new GloveboxError("This account has no Glovebox vault yet. Run setup first.", "contract_not_registered");
    return this.client.executeAndDecode<T>({
      contract_id: this.contractName,
      contract_version: version,
      function_name: fn,
      input,
    });
  }

  async list(): Promise<KeyView[]> {
    return (await this.exec<{ keys: KeyView[] }>("list", {})).keys;
  }

  /** Seal or update a key, then refresh agent grants so they cover its host. */
  async seal(input: SealInput): Promise<{ created: boolean; fingerprint: string }> {
    const out = await this.exec<{ created: boolean; fingerprint: string }>("seal", input);
    await this.syncGrants();
    return out;
  }

  async forget(name: string): Promise<void> {
    await this.exec("forget", { name });
    await this.syncGrants();
  }

  /** Owner test call (needs the self-grant `syncGrants` writes). */
  async call(input: CallInput): Promise<CallResult> {
    return this.exec<CallResult>("call", input);
  }

  // ---- config (owner-only control-plane entries in the private `config` map)

  async config(): Promise<VaultConfig> {
    const read = async (k: string) => this.tenant.maps.entryGet("config", k).catch(() => null);
    const [cid, ver, org, agents] = await Promise.all([read("contract_id"), read("version"), read("org"), read("agents")]);
    return {
      ...(cid ? { contract_id: Number(cid) } : {}),
      ...(ver ? { version: ver } : {}),
      ...(org ? { org } : {}),
      agents: agents ? (JSON.parse(agents) as AgentRecord[]) : [],
    };
  }

  private async saveConfig(c: VaultConfig): Promise<void> {
    const writes: Array<[string, string]> = [["agents", JSON.stringify(c.agents)]];
    if (c.contract_id !== undefined) writes.push(["contract_id", String(c.contract_id)]);
    if (c.version) writes.push(["version", c.version]);
    if (c.org) writes.push(["org", c.org]);
    for (const [k, v] of writes) await this.tenant.maps.entrySet("config", k, v);
  }

  // ---- agents

  private async ensureOrg(c: VaultConfig): Promise<string> {
    if (c.org) return c.org;
    // Reuse an org the user already has: the activity log only works for a
    // DID that belongs to exactly one organisation.
    const mine = await this.client.myOrgs().catch(() => []);
    if (mine.length > 0) {
      c.org = mine[0]!.value;
      await this.saveConfig(c);
      return c.org;
    }
    const org = await this.client.createOrganisation("Glovebox");
    c.org = org.value;
    await this.saveConfig(c); // createOrganisation is not idempotent: record it at once
    return c.org;
  }

  /**
   * Create an org-owned agent for one tool (Claude Code, Cursor, …), fund it and
   * grant it `call` + `list`. The returned apiKey is shown once: hand it to the
   * user and never store it here.
   */
  async createAgent(opts: {
    name: string;
    credits?: number;
    hosts?: string[] | null;
    days?: number;
  }): Promise<{ agent: AgentRecord; apiKey: string }> {
    const c = await this.config();
    const org = await this.ensureOrg(c);
    const created = await this.client.createAgent(org, opts.name.slice(0, 64));
    const agent: AgentRecord = {
      did: created.agentDid.value,
      name: opts.name,
      hosts: opts.hosts ?? null,
      created_ms: Date.now(),
      expires_secs: opts.days ? Math.floor(Date.now() / 1000) + opts.days * 86400 : null,
    };
    c.agents.push(agent);
    await this.saveConfig(c);
    const credits = opts.credits ?? DEFAULT_AGENT_CREDITS;
    if (credits > 0) {
      await this.client.fundAgent(agent.did, this.sdk.toBaseUnits(credits), { note: "glovebox agent" });
      agent.funded = credits;
      await this.saveConfig(c);
    }
    await this.syncGrants(c);
    return { agent, apiKey: created.apiKey };
  }

  async fundAgent(agentDid: string, credits: number): Promise<void> {
    await this.client.fundAgent(agentDid, this.sdk.toBaseUnits(credits), { note: "glovebox top-up" });
    const c = await this.config();
    const a = c.agents.find((x) => x.did === agentDid);
    if (a) {
      a.funded = (a.funded ?? 0) + credits;
      await this.saveConfig(c);
    }
  }

  /** Remove every grant the agent holds on this vault. Its key stops working at once. */
  async revokeAgent(agentDid: string): Promise<void> {
    await this.client.removeMemberDelegationGrants([{ grantee: agentDid, contract_id: this.contractName }]);
    const c = await this.config();
    for (const a of c.agents) if (a.did === agentDid && !a.revoked_ms) a.revoked_ms = Date.now();
    await this.saveConfig(c);
  }

  async setAgentHosts(agentDid: string, hosts: string[] | null): Promise<void> {
    const c = await this.config();
    const a = c.agents.find((x) => x.did === agentDid);
    if (!a) throw new GloveboxError("No such agent in this vault.");
    a.hosts = hosts;
    await this.saveConfig(c);
    await this.syncGrants(c);
  }

  /**
   * Rewrite grants so each live agent may reach exactly its hosts (∩ hosts in
   * the vault), and the owner may make test calls to every vault host.
   */
  async syncGrants(c?: VaultConfig): Promise<void> {
    const cfg = c ?? (await this.config());
    const vaultHosts = [...new Set((await this.list()).map((k) => k.host))].sort();
    const grants: T3.BoundGrant[] = [];
    const build = (grantee: string, hosts: string[], fns: readonly string[], until: number | null) =>
      this.sdk.fanOutGrant<T3.BoundGrant>(
        {
          grantee,
          contract_id: this.contractName,
          scopes: [],
          allowed_hosts: hosts,
          ...(until ? { window: { valid_until_secs: until } } : {}),
        } as Omit<T3.BoundGrant, "function">,
        [...fns],
      );
    grants.push(...build(this.did, vaultHosts, ["call"], null));
    for (const a of cfg.agents) {
      if (a.revoked_ms) continue;
      const hosts = a.hosts ? vaultHosts.filter((h) => a.hosts!.includes(h)) : vaultHosts;
      grants.push(...build(a.did, hosts, AGENT_FUNCTIONS, a.expires_secs));
    }
    await this.client.updateMemberDelegation(grants);
  }

  // ---- reporting

  async balance(): Promise<number> {
    const b = await this.client.getBalance();
    return Number(b.available) / 10 ** this.sdk.TOKEN_DECIMALS;
  }

  /** Newest-first activity on this vault: owner and agent calls, including refusals. */
  async activity(opts: { limit?: number; before_seq?: number; did?: string } = {}): Promise<{ entries: ActivityEntry[]; next_seq: number | null }> {
    return this.client.getActivityLog({ limit: opts.limit ?? 100, contract: this.contractName, ...(opts.before_seq ? { before_seq: opts.before_seq } : {}), ...(opts.did ? { did: opts.did } : {}) } as T3.GetActivityLogOptions);
  }
}

/** Agent side: a stateless call with the agent's API key. Billed to the agent. */
export async function agentInvoke<T>(
  sdk: Pick<Sdk, "invoke" | "getContractVersion">,
  opts: { baseUrl: string; apiKey: string; ownerDid: string; fn: (typeof AGENT_FUNCTIONS)[number]; input: unknown; version?: string },
): Promise<T> {
  const contract = contractNameFor(opts.ownerDid);
  const version = opts.version ?? (await sdk.getContractVersion(opts.baseUrl, contract));
  return (await sdk.invoke({
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    request: { contract_id: contract, contract_version: version, function_name: opts.fn, pii_did: opts.ownerDid, input: opts.input },
  } as T3.InvokeOptions)) as T;
}

export function cmpSemver(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0);
  return 0;
}

const HOST_RE = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;
/** Same rule as the contract: bare public hostname, no IPs, ports or local names. */
export function validHost(h: string): boolean {
  if (!HOST_RE.test(h)) return false;
  if (/^\d+(\.\d+){3}$/.test(h)) return false;
  return !/(^|\.)(localhost|local|internal|lan|home|corp|intranet)$/.test(h);
}
export const validName = (n: string) => /^[a-z0-9_-]{1,40}$/.test(n);

/** Hosts people seal most, with the inject format each API expects. */
export const PRESETS: Array<{ id: string; label: string; host: string; format: SealInput["format"]; header?: string; prefixes?: string[] }> = [
  { id: "openai", label: "OpenAI", host: "api.openai.com", format: "bearer" },
  { id: "anthropic", label: "Anthropic", host: "api.anthropic.com", format: "raw", header: "x-api-key" },
  { id: "github", label: "GitHub", host: "api.github.com", format: "bearer" },
  { id: "resend", label: "Resend", host: "api.resend.com", format: "bearer" },
  { id: "groq", label: "Groq", host: "api.groq.com", format: "bearer" },
  { id: "mistral", label: "Mistral", host: "api.mistral.ai", format: "bearer" },
  { id: "linear", label: "Linear", host: "api.linear.app", format: "raw", header: "authorization" },
  { id: "notion", label: "Notion", host: "api.notion.com", format: "bearer" },
  { id: "custom", label: "Other API", host: "", format: "bearer" },
];
