import { randomBytes } from "node:crypto";
import { getContractVersion } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { load } from "./state.ts";
process.env.FRESH_KEY = "0x" + randomBytes(32).toString("hex");
const s = load();
const { t3n, did, baseUrl } = await connect("FRESH_KEY");
console.log("fresh DID:", did);
const c = t3n as any;
try { console.log("balance:", JSON.stringify(await c.getBalance())); } catch (e: any) { console.log("balance ✗", e.reason, String(e.message).slice(0, 150)); }
try { const v = await getContractVersion(baseUrl, s.contractName);
  const out = await c.executeAndDecode({ contract_id: s.contractName, contract_version: v, function_name: "list", input: {} }); console.log("list on other tenant's contract →", JSON.stringify(out)); }
catch (e: any) { console.log("list ✗", e.reason ?? "", String(e.message).slice(0, 250)); }
