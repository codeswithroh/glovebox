import { connect } from "./connect.ts";
import { load } from "./state.ts";
const { t3n } = await connect();
const c = t3n as any;
const old = load().orgDid;
console.log("orgs before:", (await c.myOrgs()).map((d: any) => d.value));
await c.deleteOrganisation(old);
console.log("deleted test org", old);
console.log("orgs after:", (await c.myOrgs()).map((d: any) => d.value));
