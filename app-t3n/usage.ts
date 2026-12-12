import { connect } from "./connect.ts";
const { t3n } = await connect();
const page = await (t3n as any).getUsage({ limit: 12 });
console.log(JSON.stringify(page).slice(0, 2500));
