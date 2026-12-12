import { TenantClient } from "@terminal3/t3n-sdk";
import { connect } from "./connect.ts";
const { t3n, did, baseUrl } = await connect();
const tenant = new TenantClient({ t3n, baseUrl, tenantDid: did } as any);
const hex = did.slice(8);
const r = await tenant.maps.update("keys", { adminReadable: false });
console.log("update:", JSON.stringify(r).slice(0, 300));
try { const v = await tenant.maps.entryGet("keys", `${hex}:httpbin`); console.log("after lock entryGet:", v === null ? "null" : `STILL READABLE (${v.length})`); }
catch (e: any) { console.log("after lock entryGet refused:", e.reason ?? "", String(e.message).slice(0, 200)); }
try { await tenant.maps.update("keys", { adminReadable: true }); console.log("owner CAN flip it back on"); } catch (e: any) { console.log("flip back refused:", e.reason ?? "", String(e.message).slice(0, 160)); }
try { await tenant.maps.update("keys", { adminReadable: false }); } catch {}
