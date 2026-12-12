import { connect } from "./connect.ts";
const { did, baseUrl } = await connect();
console.log("Connected as:", did);
console.log("Node:", baseUrl);
