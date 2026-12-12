import { readFileSync, writeFileSync, existsSync } from "node:fs";
// Non-secret IDs only (DIDs, contract ids). Keys stay in ../.env.
const PATH = new URL("./state.json", import.meta.url);
export type State = Record<string, any>;
export const load = (): State => (existsSync(PATH) ? JSON.parse(readFileSync(PATH, "utf8")) : {});
export const save = (patch: State) => { const s = { ...load(), ...patch }; writeFileSync(PATH, JSON.stringify(s, null, 2) + "\n"); return s; };
