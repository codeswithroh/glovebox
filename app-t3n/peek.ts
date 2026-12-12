import { connect } from "./connect.ts";
const { t3n } = await connect();
console.log("balance:", JSON.stringify(await (t3n as any).getBalance()));
const page = await (t3n as any).getActivityLog({ limit: 8 });
for (const e of page.entries) console.log(e.seq_no, e.caller_type, e.function, e.outcome, JSON.stringify(e.custom ?? {}));
