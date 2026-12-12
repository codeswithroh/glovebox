//! Glovebox: sealed API keys for AI agents, as a T3N TEE contract.
//!
//! - `seal` / `forget` (owner only): store or delete a key bound to one host.
//! - `call` (owner or a granted agent): one HTTPS request to that host, with
//!   the key injected here inside the enclave. The key is never returned.
//! - `list` (owner or a granted agent): names, hosts and policy, never values.
//!
//! Maps (create before first use, private, readable and writable only by this
//! contract): `keys` and `usage`. Records are keyed by the calling user's DID,
//! never by a DID from the input, so an agent reaches only the user who
//! granted it. Outbound hosts are additionally held by the node to the
//! `allowed_hosts` of that user's grant.
#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

extern crate alloc;

pub const CONTRACT_VERSION: &str = "0.1.2";

pub mod logic;

#[cfg(target_arch = "wasm32")]
mod wasm {
    wit_bindgen::generate!({ world: "glovebox", path: "wit", generate_all });

    use alloc::format;
    use alloc::string::{String, ToString};
    use alloc::vec::Vec;
    use serde_json::json;

    use crate::logic::{self, CallInput, Error, Refusal, SealInput, StoredKey};
    use exports::z::glovebox::contracts::{GenericInput, Guest};
    use host::interfaces::{http, kv_store, logging};
    use host::tenant::tenant_context as ctx;

    fn map(tail: &str) -> String {
        format!("z:{}:{}", hex::encode(ctx::tenant_did()), tail)
    }

    fn input<'a>(req: &'a GenericInput, op: &str) -> Result<&'a [u8], String> {
        req.input.as_deref().ok_or_else(|| format!("T3N_ERROR[bad_input]: {op}: missing input"))
    }

    fn reply(v: serde_json::Value) -> Result<Vec<u8>, String> {
        serde_json::to_vec(&v).map_err(|e| e.to_string())
    }

    fn e(err: Error) -> String {
        err.to_string()
    }

    fn load(owner: &str, name: &str) -> Result<Option<StoredKey>, String> {
        match kv_store::get(&map("keys"), &logic::record_key(owner, name))? {
            None => Ok(None),
            Some(bytes) => serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(|_| "T3N_ERROR[corrupt_record]: stored key could not be read".to_string()),
        }
    }

    fn calls_today(owner: &str, name: &str, day: u64) -> Result<u32, String> {
        Ok(kv_store::get(&map("usage"), &logic::usage_key(owner, name, day))?
            .and_then(|b| core::str::from_utf8(&b).ok().and_then(|s| s.parse().ok()))
            .unwrap_or(0))
    }

    fn actor_kind() -> &'static str {
        if ctx::is_delegated() { "agent" } else { "owner" }
    }

    fn refused(name: &str, host: &str, method: &str, r: Refusal) -> Result<Vec<u8>, String> {
        logging::info(&format!("call refused: {}", r.code()))?;
        reply(json!({
            "ok": false,
            "refused": r.code(),
            "custom": {
                "gb_op": "call", "gb_result": "refused", "gb_reason": r.code(),
                "gb_key": logic::label(name), "gb_host": logic::label(host),
                "gb_method": logic::label(method), "gb_by": actor_kind(),
            },
        }))
    }

    struct Component;

    impl Guest for Component {
        fn seal(req: GenericInput) -> Result<Vec<u8>, String> {
            let owner = logic::owner_only(ctx::calling_user_did().as_deref(), ctx::is_delegated()).map_err(e)?;
            let parsed: SealInput = serde_json::from_slice(input(&req, "seal")?)
                .map_err(|err| format!("T3N_ERROR[bad_input]: seal: {err}"))?;
            logic::validate_name(&parsed.name).map_err(e)?;
            let existing = load(&owner, &parsed.name)?;
            let created = existing.is_none();
            let rec = logic::apply_seal(parsed, existing, ctx::cluster_timestamp_secs()).map_err(e)?;
            let bytes = serde_json::to_vec(&rec).map_err(|err| err.to_string())?;
            kv_store::put(&map("keys"), &logic::record_key(&owner, &rec.name), &bytes)?;
            logging::info("seal: key stored")?; // never log a value
            reply(json!({
                "sealed": true, "created": created, "name": rec.name, "host": rec.host,
                "fingerprint": rec.fingerprint,
                "custom": { "gb_op": "seal", "gb_key": logic::label(&rec.name), "gb_host": logic::label(&rec.host) },
            }))
        }

        fn call(req: GenericInput) -> Result<Vec<u8>, String> {
            let owner = logic::subject(ctx::calling_user_did().as_deref()).map_err(e)?;
            let c: CallInput = serde_json::from_slice(input(&req, "call")?)
                .map_err(|err| format!("T3N_ERROR[bad_input]: call: {err}"))?;
            if logic::validate_name(&c.name).is_err() {
                return refused(&c.name, "", &c.method, Refusal::NoSuchKey);
            }
            let Some(key) = load(&owner, &c.name)? else {
                return refused(&c.name, "", &c.method, Refusal::NoSuchKey);
            };
            let day = logic::day_index(ctx::cluster_timestamp_secs());
            let used = calls_today(&owner, &c.name, day)?;
            let prepared = match logic::prepare_call(&key, &c, used) {
                Ok(p) => p,
                Err(r) => return refused(&key.name, &key.host, &c.method, r),
            };

            // Count the attempt before sending: a call that reaches the network
            // spends quota even if the upstream fails.
            kv_store::put(
                &map("usage"),
                &logic::usage_key(&owner, &key.name, day),
                (used + 1).to_string().as_bytes(),
            )?;

            let verb = match prepared.method.as_str() {
                "GET" => http::Verb::Get,
                "POST" => http::Verb::Post,
                "PUT" => http::Verb::Put,
                "PATCH" => http::Verb::Patch,
                _ => http::Verb::Delete,
            };
            let resp = http::call(&http::Request {
                method: verb,
                url: prepared.url.clone(),
                headers: Some(prepared.headers.clone()),
                payload: prepared.payload.clone(),
            });
            let resp = match resp {
                Ok(r) => r,
                Err(msg) if logic::is_egress_denial(&msg) => {
                    return refused(&key.name, &key.host, &prepared.method, Refusal::EgressDenied)
                }
                Err(msg) => {
                    return Err(format!("T3N_ERROR[upstream]: {}", logic::scrub_error(&msg, &prepared.secret_forms)))
                }
            };
            let (body, redacted, truncated) = logic::redact_body(&resp.payload, &prepared.secret_forms);
            logging::info(&format!("call: {} -> {}", prepared.method, resp.code))?;
            reply(json!({
                "ok": true,
                "status": resp.code,
                "body": body,
                "truncated": truncated,
                "redacted": redacted,
                "custom": {
                    "gb_op": "call", "gb_result": "sent", "gb_status": resp.code.to_string(),
                    "gb_key": logic::label(&key.name), "gb_host": logic::label(&key.host),
                    "gb_method": logic::label(&prepared.method), "gb_by": actor_kind(),
                    "gb_redacted": redacted.to_string(),
                },
            }))
        }

        fn list(_req: GenericInput) -> Result<Vec<u8>, String> {
            let owner = logic::subject(ctx::calling_user_did().as_deref()).map_err(e)?;
            let (start, end) = logic::owner_range(&owner);
            let rows = kv_store::scan(&map("keys"), &start, &end, 200)?;
            let day = logic::day_index(ctx::cluster_timestamp_secs());
            let mut keys = Vec::with_capacity(rows.len());
            for (_, bytes) in rows {
                let Ok(k) = serde_json::from_slice::<StoredKey>(&bytes) else { continue };
                keys.push(logic::public_view(&k, calls_today(&owner, &k.name, day)?));
            }
            let count = keys.len();
            reply(json!({ "keys": keys, "custom": { "gb_op": "list", "gb_count": count.to_string(), "gb_by": actor_kind() } }))
        }

        fn forget(req: GenericInput) -> Result<Vec<u8>, String> {
            let owner = logic::owner_only(ctx::calling_user_did().as_deref(), ctx::is_delegated()).map_err(e)?;
            #[derive(serde::Deserialize)]
            #[serde(deny_unknown_fields)]
            struct ForgetInput {
                name: String,
            }
            let f: ForgetInput = serde_json::from_slice(input(&req, "forget")?)
                .map_err(|err| format!("T3N_ERROR[bad_input]: forget: {err}"))?;
            logic::validate_name(&f.name).map_err(e)?;
            let deleted = kv_store::delete(&map("keys"), &logic::record_key(&owner, &f.name))?;
            logging::info("forget: key deleted")?;
            reply(json!({ "deleted": deleted, "custom": { "gb_op": "forget", "gb_key": logic::label(&f.name) } }))
        }
    }

    export!(Component);
}
