import { getContractVersion, fanOutGrant, invoke, type BoundGrant } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { load } from "./state.ts";

const s = load();
const { t3n, did, baseUrl } = await connect();
const ver = await getContractVersion(baseUrl, s.contractName);
const step = process.argv[2];

if (step === "grant") {  // the data owner (you) grants the agent call + list, only to httpbin.org
  await t3n.updateMemberDelegation(fanOutGrant<BoundGrant>(
    { grantee: s.agentDid, contract_id: s.contractName, scopes: [], allowed_hosts: ["httpbin.org"] } as any, ["call", "list"]));
  console.log(`granted ${s.agentDid} → call, list (hosts: httpbin.org)`);
  // a second key on a host the agent is NOT granted, to prove egress is enforced
  const out = await t3n.executeAndDecode({ contract_id: s.contractName, contract_version: ver, function_name: "seal",
    input: { name: "github", host: "api.github.com", value: "ghp_testtoken_notreal_000000" } });
  console.log("owner seal github →", JSON.stringify(out));
}
const asAgent = async (fn: string, input: unknown) => {
  try {
    const r = await invoke({ baseUrl, apiKey: process.env.AGENT_API_KEY!, request: { contract_id: s.contractName, contract_version: ver, function_name: fn, pii_did: did, input } } as any);
    console.log(`agent ${fn} →`, JSON.stringify(r).slice(0, 500));
  } catch (e: any) { console.log(`agent ${fn} ✗`, e.status ?? "", e.reason ?? "", String(e.message).slice(0, 300)); }
};
if (step === "agent") {
  await asAgent("list", {});
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", body: { hello: "world" } });
  await asAgent("call", { name: "github", method: "GET", path: "/user" });
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", headers: { "content-type": "text/plain" }, body: "plain text" });
  await asAgent("seal", { name: "evil", host: "evil.com", value: "xxxxxxxxxxxx" });
  await asAgent("forget", { name: "httpbin" });
}
if (step === "calls") {
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", body: { hello: "world" } });
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", headers: { "content-type": "text/plain" }, body: "plain text" });
  await asAgent("call", { name: "github", method: "GET", path: "/user" });
}
if (step === "final") {
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", body: { hello: "world" } });
  await asAgent("call", { name: "httpbin", method: "POST", path: "/anything", body: "plain text" });
}
