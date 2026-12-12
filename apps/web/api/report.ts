import { DID_RE, hasVault, json, readOne, writeOne, type UserRecord } from "./_store.js";

const count = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) < 1e8 ? (v as number) : 0);

/** Opt-in usage report from the dashboard or CLI. The DID must own a registered Glovebox contract. */
export async function POST(req: Request): Promise<Response> {
  const text = await req.text();
  if (text.length > 8_000) return json({ error: "too_large" }, 413);
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(text);
  } catch {
    return json({ error: "bad_json" }, 400);
  }
  const did = String(b.did ?? "");
  if (!DID_RE.test(did)) return json({ error: "bad_did" }, 400);
  const version = await hasVault(did);
  if (!version) return json({ error: "no_vault" }, 404);

  const agents = Array.isArray(b.agents) ? [...new Set(b.agents.filter((a): a is string => typeof a === "string" && DID_RE.test(a)))].slice(0, 100) : [];
  const prev = await readOne(did);
  const now = Date.now();
  const rec: UserRecord = {
    did,
    agents,
    keys: count(b.keys),
    sent: count(b.sent),
    refused: count(b.refused),
    denied: count(b.denied),
    list: count(b.list),
    write: count(b.write),
    credits_est: count(b.credits_est),
    client: b.client === "cli" ? "cli" : "web",
    version,
    first_seen_ms: prev?.first_seen_ms ?? now,
    last_report_ms: now,
    last_activity_ms: typeof b.last_ms === "number" ? b.last_ms : (prev?.last_activity_ms ?? null),
  };
  await writeOne(rec);
  return json({ ok: true });
}
