import { TenantClient } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
const { t3n, did, baseUrl } = await connect();
const tenant = new TenantClient({ t3n, baseUrl, tenantDid: did } as any);
const hex = did.slice(8);
try { const v = await tenant.maps.entryGet("keys", `${hex}:httpbin`); console.log("owner entryGet:", v === null ? "null (absent)" : `READABLE (${v.length} chars, contains secret: ${v.includes("sk_test_glovebox")})`); }
catch (e: any) { console.log("owner entryGet refused:", e.reason ?? "", String(e.message).slice(0, 200)); }
