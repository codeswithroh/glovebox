import { connect } from "./connect.ts";
import { load } from "./state.ts";
const s = load();
const { t3n } = await connect();
const c = t3n as any;
for (const [label, o] of [["none", {}], ["contract", { contract: s.contractName }], ["did", { did: s.tenantDid }]] as const) {
  const p = await c.getActivityLog({ limit: 5, ...o });
  console.log(label, "→", p.entries.length, "next", p.next_seq, p.entries.slice(0, 3).map((e: any) => `${e.caller_type}:${e.function}:${e.contract.slice(0, 20)}`).join(" | "));
}
