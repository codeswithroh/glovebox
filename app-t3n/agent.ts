import { appendFileSync, readFileSync } from "node:fs";
import { toBaseUnits } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { load, save } from "./state.ts";

const ENV = new URL("../.env", import.meta.url);
const { t3n } = await connect();
const c = t3n as any;
let s = load();

if (!s.orgDid) {                       // createOrganisation is NOT idempotent: save right away
  const org = await c.createOrganisation("Glovebox");
  s = save({ orgDid: org.value ?? String(org) });
  console.log("org:", s.orgDid);
}
if (!s.agentDid) {
  if (/^AGENT_API_KEY=./m.test(readFileSync(ENV, "utf8"))) throw new Error("AGENT_API_KEY already in .env but no agentDid in state");
  const a = await c.createAgent(s.orgDid, "glovebox-demo");
  appendFileSync(ENV, `AGENT_API_KEY=${a.apiKey}\n`);   // shown once; stored, never printed
  s = save({ agentDid: a.agentDid.value ?? String(a.agentDid), agentKeyId: a.keyId });
  console.log("agent:", s.agentDid, "(key saved to .env)");
}
const tx = await c.fundAgent(s.agentDid, toBaseUnits(Number(process.argv[2] ?? 25)), { note: "glovebox demo agent" });
console.log("funded, ledger seq", tx.seqNo);
