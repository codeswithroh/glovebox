import { connect } from "./connect.ts";
const { t3n } = await connect();
const p = await (t3n as any).getActivityLog({ limit: 200 });
console.log("rows", p.entries.length, "next", p.next_seq);
const g = p.entries.filter((e: any) => /call|list|seal/.test(e.function));
console.log("glovebox-like rows:", g.length, g.slice(0, 3).map((e: any) => JSON.stringify({ c: e.contract, f: e.function, t: e.caller_type, org: e.org })).join("\n"));
console.log("oldest row:", JSON.stringify(p.entries.at(-1)?.function), new Date(p.entries.at(-1)?.timestamp_ms).toISOString());
