import { json, readAll } from "./_store.js";

/** Aggregate numbers for the public stats page. */
export async function GET(): Promise<Response> {
  const users = await readAll();
  const sum = (k: "sent" | "refused" | "denied" | "list" | "write" | "credits_est" | "keys") => users.reduce((a, u) => a + u[k], 0);
  const week = Date.now() - 7 * 864e5;
  return json(
    {
      vaults: users.length,
      agents: users.reduce((a, u) => a + u.agents.length, 0),
      dids: users.length + users.reduce((a, u) => a + u.agents.length, 0),
      active_7d: users.filter((u) => (u.last_activity_ms ?? 0) > week).length,
      keys: sum("keys"),
      sent: sum("sent"),
      refused: sum("refused"),
      denied: sum("denied"),
      list: sum("list"),
      credits_est: sum("credits_est"),
      users: users
        .sort((a, b) => b.credits_est - a.credits_est)
        .map((u) => ({ did: u.did, agents: u.agents, keys: u.keys, sent: u.sent, refused: u.refused + u.denied, credits_est: u.credits_est, first_seen_ms: u.first_seen_ms, last_activity_ms: u.last_activity_ms, client: u.client })),
      generated_ms: Date.now(),
    },
    200,
    { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" },
  );
}
