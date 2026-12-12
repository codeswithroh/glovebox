import { list, put } from "@vercel/blob";

export const NODE = "https://cn-api.sg.testnet.t3n.terminal3.io";
export const DID_RE = /^did:t3n:[0-9a-f]{40}$/;

/** What we keep per vault. Counts only: no key names, hosts or values ever reach this server. */
export interface UserRecord {
  did: string;
  agents: string[];
  keys: number;
  sent: number;
  refused: number;
  denied: number;
  list: number;
  write: number;
  credits_est: number;
  client: "web" | "cli";
  version: string;
  first_seen_ms: number;
  last_report_ms: number;
  last_activity_ms: number | null;
}

const path = (did: string) => `users/${did.slice(8)}.json`;

export async function readAll(): Promise<UserRecord[]> {
  const out: UserRecord[] = [];
  let cursor: string | undefined;
  do {
    const page = await list({ prefix: "users/", limit: 1000, ...(cursor ? { cursor } : {}) });
    const recs = await Promise.all(page.blobs.map((b) => fetch(b.url, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)));
    for (const r of recs) if (r && DID_RE.test(r.did)) out.push(r as UserRecord);
    cursor = page.hasMore ? page.cursor : undefined;
  } while (cursor);
  return out;
}

export async function readOne(did: string): Promise<UserRecord | null> {
  const page = await list({ prefix: path(did), limit: 1 });
  const b = page.blobs[0];
  if (!b) return null;
  const r = await fetch(b.url, { cache: "no-store" }).catch(() => null);
  return r?.ok ? ((await r.json()) as UserRecord) : null;
}

export async function writeOne(rec: UserRecord): Promise<void> {
  await put(path(rec.did), JSON.stringify(rec), {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json",
    cacheControlMaxAge: 60,
  });
}

/** Public, free lookup: does this DID have the Glovebox contract registered? */
export async function hasVault(did: string): Promise<string | null> {
  const r = await fetch(`${NODE}/api/contracts/current?name=${encodeURIComponent(`z:${did.slice(8)}:glovebox`)}`);
  if (!r.ok) return null;
  const j = (await r.json()) as { current_version?: string };
  return j.current_version ?? null;
}

export const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", ...extra } });
