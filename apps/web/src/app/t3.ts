// Browser session to T3N. Everything goes through the same-origin `/t3` relay;
// the SDK encrypts each RPC to the attested enclave, so the relay only sees
// ciphertext.
import * as sdk from "@terminal3/t3n-sdk";
import { Vault, type Client } from "@glovebox/core";

export const BASE = `${location.origin}/t3`;

export async function openSession(): Promise<{ client: Client; did: string | null }> {
  sdk.setEnvironment("testnet");
  const trustAnchor = await sdk.fetchTrustedManifest("testnet", { baseUrl: BASE });
  if (sdk.isUnsafeTrustServer(trustAnchor)) throw new Error("Refusing an unverified T3N trust anchor.");
  const client = new sdk.T3nClient({ baseUrl: BASE, trustAnchor, wasmComponent: await sdk.loadWasmComponent() });
  const hs = await client.handshake();
  const did = hs.authenticated ? (hs.did?.value ?? client.getDid()?.value ?? null) : null;
  return { client, did };
}

export async function signInWithEmail(client: Client, email: string, getOtpCode: () => Promise<string>): Promise<string> {
  const did = await client.authenticate(sdk.createEmailOtpAuthInput({ email, getOtpCode }));
  return did.value;
}

export const vaultFor = (client: Client, did: string) => new Vault(sdk, client, did, BASE);

export async function contractWasm(): Promise<Uint8Array> {
  const res = await fetch("/glovebox.wasm", { cache: "no-store" });
  if (!res.ok) throw new Error("Couldn't load the vault contract file.");
  return new Uint8Array(await res.arrayBuffer());
}

export async function signOut(): Promise<void> {
  await fetch(`${BASE}/api/logout`, { method: "POST", credentials: "include" }).catch(() => {});
}
