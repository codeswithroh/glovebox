import type { AgentRecord, KeyView, Refusal } from "@glovebox/core";

/**
 * A preview of the contract's own checks (contracts/glovebox/src/logic.rs, prepare_call),
 * run in the browser so the Playground can explain a verdict without spending credits.
 * The enclave makes the real decision; the one check it can't mirror is "header
 * contains the key's value", because the browser never has the value.
 */
export interface Attempt {
  key: KeyView;
  agent: AgentRecord | null; // null = you, the owner
  method: string;
  path: string;
  headers: Array<[string, string]>;
  body: string;
}
export interface Check { id: string; label: string; ok: boolean; refusal?: Refusal | "egress_denied"; detail: string }

const HOP = new Set(["host", "content-length", "content-type", "transfer-encoding", "connection", "upgrade", "te", "trailer", "keep-alive", "proxy-authorization", "proxy-connection", "x-forwarded-for", "x-forwarded-host", "forwarded"]);

export function pathProblem(path: string): string | null {
  if (!path.startsWith("/")) return "must start with /";
  if (path.startsWith("//")) return "starts with // (a different host)";
  if (path.length > 2048) return "longer than 2,048 bytes";
  if ([...path].some((c) => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f)) return "contains spaces or control characters";
  if (/[@\\#]/.test(path)) return "contains @, \\ or #";
  if (path.includes("{{")) return "contains {{";
  if (path.includes("/../") || path.endsWith("/..")) return "walks up with ..";
  if (path.toLowerCase().includes("%2e%2e")) return "encodes .. as %2e%2e";
  return null;
}

export function preview(a: Attempt): Check[] {
  const k = a.key;
  const method = a.method.toUpperCase();
  const out: Check[] = [];
  const add = (c: Check) => { out.push(c); return c.ok; };

  if (a.agent) {
    const hosts = a.agent.hosts;
    const ok = !a.agent.revoked_ms && (hosts === null || hosts.includes(k.host));
    if (!add({ id: "grant", label: "Agent grant", ok, ...(ok ? {} : { refusal: "egress_denied" as const }), detail: a.agent.revoked_ms ? `${a.agent.name} is revoked; the node returns 403` : ok ? `${a.agent.name} may reach ${k.host}` : `${a.agent.name} has no grant for ${k.host}` })) return out;
  }
  if (!add({ id: "method", label: "Method", ok: k.methods.includes(method), ...(k.methods.includes(method) ? {} : { refusal: "method_not_allowed" as const }), detail: k.methods.includes(method) ? `${method} is allowed` : `${method} isn't in ${k.methods.join(", ")}` })) return out;
  const pp = pathProblem(a.path);
  if (!add({ id: "shape", label: "Path shape", ok: !pp, ...(pp ? { refusal: "bad_path" as const } : {}), detail: pp ? `Path ${pp}` : "Stays on the key's host" })) return out;
  const pathOnly = a.path.split("?")[0] ?? "";
  const inPrefix = k.path_prefixes.some((p) => pathOnly.startsWith(p));
  if (!add({ id: "prefix", label: "Path prefix", ok: inPrefix, ...(inPrefix ? {} : { refusal: "path_not_allowed" as const }), detail: inPrefix ? `Under ${k.path_prefixes.join(" ")}` : `Outside ${k.path_prefixes.join(" ")}` })) return out;
  const underCap = k.calls_today < k.daily_limit;
  if (!add({ id: "cap", label: "Daily limit", ok: underCap, ...(underCap ? {} : { refusal: "daily_limit_reached" as const }), detail: `${k.calls_today} of ${k.daily_limit} used today` })) return out;
  const injectHeader = k.inject.startsWith("header:") ? k.inject.slice(7) : "";
  let hErr = "";
  if (a.headers.length > 24) hErr = "more than 24 headers";
  for (const [n, v] of a.headers) {
    const ln = n.toLowerCase();
    if (!/^[a-z0-9_-]{1,64}$/.test(ln)) { hErr = `"${n}" isn't a valid header name`; break; }
    if (HOP.has(ln) || ln === "authorization" || ln === injectHeader) { hErr = `"${ln}" is reserved`; break; }
    if (v.includes("{{")) { hErr = `"${ln}" tries to template the key in`; break; }
    if (/[\r\n\0]/.test(v) || v.length > 4096) { hErr = `"${ln}" has a bad value`; break; }
  }
  if (!add({ id: "headers", label: "Headers", ok: !hErr, ...(hErr ? { refusal: "bad_header" as const } : {}), detail: hErr || (a.headers.length ? `${a.headers.length} header${a.headers.length === 1 ? "" : "s"} pass` : "None added") })) return out;
  let bErr = "";
  if (a.body.trim()) { try { JSON.parse(a.body); } catch { bErr = "Body isn't valid JSON"; } if (a.body.length > 512 * 1024) bErr = "Body is over 512 KB"; }
  add({ id: "body", label: "Body", ok: !bErr, ...(bErr ? { refusal: "bad_body" as const } : {}), detail: bErr || (a.body.trim() ? "Valid JSON" : "No body") });
  return out;
}
