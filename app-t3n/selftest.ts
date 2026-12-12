import { getContractVersion, fanOutGrant, type BoundGrant } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { load } from "./state.ts";

const { t3n, did, baseUrl } = await connect();
const s = load();
const ver = await getContractVersion(baseUrl, s.contractName);
const run = async (fn: string, input: unknown) => {
  try { const out = await t3n.executeAndDecode({ contract_id: s.contractName, contract_version: ver, function_name: fn, input }); console.log(fn, "→", JSON.stringify(out).slice(0, 600)); return out; }
  catch (e: any) { console.log(fn, "✗", e.reason ?? "", String(e.message).slice(0, 400)); }
};
const step = process.argv[2];
if (step === "grant") {
  await t3n.updateMemberDelegation(fanOutGrant<BoundGrant>({ grantee: did, contract_id: s.contractName, scopes: [], allowed_hosts: ["httpbin.org"] } as any, ["call"]));
  console.log("self-grant: call → httpbin.org");
}
if (step === "seal") await run("seal", { name: "httpbin", host: "httpbin.org", value: "sk_test_glovebox_demo_7Hq29xLm", methods: ["GET", "POST"], path_prefixes: ["/anything", "/get", "/headers"], daily_limit: 50 });
if (step === "list") await run("list", {});
if (step === "call") await run("call", { name: "httpbin", method: "GET", path: "/headers" });
if (step === "ct") await run("call", { name: "httpbin", method: "POST", path: "/anything", headers: { "content-type": "text/plain" }, body: "plain text" });
if (step === "block") {
  await run("call", { name: "httpbin", method: "DELETE", path: "/anything" });
  await run("call", { name: "httpbin", method: "GET", path: "/status/200" });
  await run("call", { name: "httpbin", method: "GET", path: "//evil.com/anything" });
  await run("call", { name: "nope", method: "GET", path: "/get" });
}
