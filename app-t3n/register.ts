import { readFile } from "node:fs/promises";
import { TenantClient } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { save } from "./state.ts";

const VERSION = process.argv[2] ?? "0.1.0";
const WASM = new URL("../contracts/glovebox/target/wasm32-wasip2/release/glovebox.wasm", import.meta.url);
const { t3n, did, baseUrl } = await connect();
const tenant = new TenantClient({ t3n, baseUrl, tenantDid: did } as any);
const tid = did.slice("did:t3n:".length);

const r = await tenant.contracts.register({ tail: "glovebox", version: VERSION, wasm: await readFile(WASM) });
console.log(`registered ${r.name} v${VERSION} as contract_id ${r.contract_id}`);
const acl = { writers: { only: [r.contract_id] }, readers: { only: [r.contract_id] } };
for (const tail of ["keys", "usage"]) {
  try { await tenant.maps.create({ tail, visibility: "private", ...acl }); console.log(`created map z:${tid}:${tail}`); }
  catch (e) {
    if (!/already.?exists/i.test(String((e as Error).message))) throw e;
    await tenant.maps.update(tail, acl); console.log(`map z:${tid}:${tail} re-pointed to ${r.contract_id}`);
  }
}
save({ tenantDid: did, contractName: r.name, contractId: r.contract_id, contractVersion: VERSION, [`contractId_${VERSION}`]: r.contract_id });
