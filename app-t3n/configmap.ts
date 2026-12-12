import { TenantClient } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
import { load } from "./state.ts";
const s = load();
const { t3n, did, baseUrl } = await connect();
const tenant = new TenantClient({ t3n, baseUrl, tenantDid: did } as any);
const acl = { writers: { only: [s.contractId] }, readers: { only: [s.contractId] } };
try { await tenant.maps.create({ tail: "config", visibility: "private", ...acl }); } catch (e) { await tenant.maps.update("config", acl); }
await tenant.maps.entrySet("config", "contract_id", String(s.contractId));
await tenant.maps.entrySet("config", "version", s.contractVersion);
console.log("config map ready; contract_id read back:", await tenant.maps.entryGet("config", "contract_id"));
