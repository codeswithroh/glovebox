import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
import * as sdk from "@terminal3/t3n-sdk";
import { Vault } from "@glovebox/core";

/** Sign in as the vault owner with the developer key from terminal3.io/claim-page. */
export async function ownerVault(): Promise<Vault> {
  const key = process.env.T3N_API_KEY;
  if (!key) {
    throw new Error(
      "T3N_API_KEY is not set. Claim a free key at https://www.terminal3.io/claim-page, then run:\n  export T3N_API_KEY=\"<your key>\"",
    );
  }
  sdk.setEnvironment("testnet");
  const address = sdk.eth_get_address(key);
  const client = new sdk.T3nClient({
    trustAnchor: await sdk.resolveTrustAnchor("testnet"),
    wasmComponent: await sdk.loadWasmComponent(),
    handlers: { EthSign: sdk.metamask_sign(address, undefined, key) },
  });
  await client.handshake();
  const did = (await client.authenticate(sdk.createEthAuthInput(address))).value;
  return new Vault(sdk, client, did, sdk.getNodeUrl());
}

export function contractWasm(): Uint8Array {
  // dist/cli.js → ../glovebox.wasm ; src/owner.ts (dev) → ../glovebox.wasm
  return readFileSync(fileURLToPath(new URL("../glovebox.wasm", import.meta.url)));
}
