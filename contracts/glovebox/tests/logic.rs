use glovebox::logic::*;
use serde_json::json;

const SECRET: &str = "sk_test_51HyperSecretValue0001";

fn seal(v: serde_json::Value) -> Result<StoredKey, Error> {
    apply_seal(serde_json::from_value(v).unwrap(), None, 1_000)
}

fn stripe() -> StoredKey {
    seal(json!({ "name": "stripe", "host": "api.stripe.com", "value": SECRET })).unwrap()
}

fn call(v: serde_json::Value) -> CallInput {
    serde_json::from_value(v).unwrap()
}

#[test]
fn seal_defaults_are_bearer_all_methods_root_prefix() {
    let k = stripe();
    assert_eq!(k.header, "authorization");
    assert_eq!(k.format, "bearer");
    assert_eq!(k.methods, ["GET", "POST", "PUT", "PATCH", "DELETE"]);
    assert_eq!(k.path_prefixes, ["/"]);
    assert_eq!(k.daily_limit, DEFAULT_DAILY_LIMIT);
    assert_eq!(k.fingerprint.len(), 8);
    assert!(!k.fingerprint.contains("sk_"));
}

#[test]
fn hosts_must_be_bare_public_names() {
    for bad in ["https://api.stripe.com", "api.stripe.com:443", "api.stripe.com/v1", "localhost", "127.0.0.1",
        "API.STRIPE.COM", "*.stripe.com", "stripe", "evil..com", "-a.com", "x.internal", "printer.local", ""]
    {
        assert!(validate_host(bad).is_err(), "{bad} should be refused");
    }
    for good in ["api.stripe.com", "api.openai.com", "api.github.com", "a-b.example.co.uk"] {
        assert!(validate_host(good).is_ok(), "{good} should be accepted");
    }
}

#[test]
fn names_are_short_slugs() {
    assert!(validate_name("openai").is_ok());
    assert!(validate_name("gh_prod-2").is_ok());
    for bad in ["", "Stripe", "-x", "a b", "a/b", &"x".repeat(41)] {
        assert!(validate_name(bad).is_err(), "{bad}");
    }
}

#[test]
fn new_key_needs_value_and_policy_update_keeps_it() {
    assert_eq!(seal(json!({ "name": "x", "host": "api.x.com" })), Err(Error::ValueRequired));
    let k = stripe();
    let updated = apply_seal(
        serde_json::from_value(json!({ "name": "stripe", "host": "api.stripe.com", "daily_limit": 5 })).unwrap(),
        Some(k.clone()),
        2_000,
    )
    .unwrap();
    assert_eq!(updated.value, SECRET);
    assert_eq!(updated.daily_limit, 5);
    assert_eq!(updated.created_secs, 1_000);
    assert_eq!(updated.updated_secs, 2_000);
    // Moving a key to another host without re-entering it would let an agent's
    // owner session be tricked into re-pointing a key.
    let moved = apply_seal(
        serde_json::from_value(json!({ "name": "stripe", "host": "evil.example.com" })).unwrap(),
        Some(k),
        3_000,
    );
    assert!(moved.is_err());
}

#[test]
fn short_or_control_char_values_are_refused() {
    assert!(seal(json!({ "name": "x", "host": "api.x.com", "value": "short" })).is_err());
    assert!(seal(json!({ "name": "x", "host": "api.x.com", "value": "abc\ndefghijk" })).is_err());
}

#[test]
fn unknown_fields_are_refused() {
    let r: Result<SealInput, _> = serde_json::from_value(json!({ "name": "x", "host": "a.b", "value": "12345678", "url": "x" }));
    assert!(r.is_err());
    let c: Result<CallInput, _> = serde_json::from_value(json!({ "name": "x", "path": "/", "host": "evil.com" }));
    assert!(c.is_err(), "a caller can never choose the host");
}

#[test]
fn bearer_call_goes_only_to_the_sealed_host() {
    let p = prepare_call(&stripe(), &call(json!({ "name": "stripe", "path": "/v1/balance" })), 0).unwrap();
    assert_eq!(p.method, "GET");
    assert_eq!(p.url, "https://api.stripe.com/v1/balance");
    assert!(p.headers.contains(&("authorization".into(), format!("Bearer {SECRET}"))));
    assert!(p.payload.is_none());
}

#[test]
fn path_tricks_cannot_change_the_host() {
    let k = stripe();
    for path in ["//evil.com/x", "/@evil.com", "/x\\@evil.com", "v1/balance", "/a b", "/x#frag", "/{{profile.email}}",
        "/v1/../../x", "/v1/%2e%2e/x", "/x\r\nHost: evil.com"]
    {
        let r = prepare_call(&k, &call(json!({ "name": "stripe", "path": path })), 0);
        assert_eq!(r, Err(Refusal::BadPath), "{path}");
    }
}

#[test]
fn method_and_prefix_policy_is_enforced() {
    let k = seal(json!({ "name": "gh", "host": "api.github.com", "value": "ghp_abcdefghijklmnop",
        "methods": ["get"], "path_prefixes": ["/repos/acme/"] }))
    .unwrap();
    assert_eq!(k.methods, ["GET"]);
    let ok = prepare_call(&k, &call(json!({ "name": "gh", "path": "/repos/acme/web/issues?state=open" })), 0);
    assert!(ok.is_ok());
    assert_eq!(
        prepare_call(&k, &call(json!({ "name": "gh", "method": "DELETE", "path": "/repos/acme/web" })), 0),
        Err(Refusal::MethodNotAllowed)
    );
    assert_eq!(
        prepare_call(&k, &call(json!({ "name": "gh", "path": "/user/repos" })), 0),
        Err(Refusal::PathNotAllowed)
    );
}

#[test]
fn daily_limit_stops_runaway_loops() {
    let k = seal(json!({ "name": "o", "host": "api.openai.com", "value": "sk-proj-0123456789", "daily_limit": 3 })).unwrap();
    let c = call(json!({ "name": "o", "path": "/v1/models" }));
    assert!(prepare_call(&k, &c, 2).is_ok());
    assert_eq!(prepare_call(&k, &c, 3), Err(Refusal::DailyLimitReached));
}

#[test]
fn caller_headers_cannot_override_or_smuggle_the_key() {
    let k = stripe();
    for (h, v) in [("Authorization", "Bearer mine"), ("Host", "evil.com"), ("x-a", "a\r\nb: c"), ("x-a", "{{secret.x}}"),
        ("bad header", "v")]
    {
        let r = prepare_call(&k, &call(json!({ "name": "stripe", "path": "/", "headers": { h: v } })), 0);
        assert_eq!(r, Err(Refusal::BadHeader), "{h}: {v}");
    }
    let ok = prepare_call(&k, &call(json!({ "name": "stripe", "path": "/", "headers": { "Stripe-Version": "2024-06-20" } })), 0)
        .unwrap();
    assert!(ok.headers.contains(&("stripe-version".into(), "2024-06-20".into())));
}

#[test]
fn json_body_serialised_string_body_raw_no_added_content_type() {
    let k = stripe();
    let p = prepare_call(&k, &call(json!({ "name": "stripe", "method": "POST", "path": "/v1/x", "body": { "a": 1 } })), 0).unwrap();
    assert_eq!(p.payload.as_deref(), Some(&b"{\"a\":1}"[..]));
    assert!(!p.headers.iter().any(|(n, _)| n == "content-type")); // host adds it
    let p = prepare_call(&k, &call(json!({ "name": "stripe", "method": "POST", "path": "/v1/x", "body": "{\"amount\":5}" })), 0).unwrap();
    assert_eq!(p.payload.as_deref(), Some(&b"{\"amount\":5}"[..]));
    assert!(!p.headers.iter().any(|(n, _)| n == "content-type"));
}

#[test]
fn basic_and_template_and_query_injection() {
    let b = seal(json!({ "name": "tw", "host": "api.twilio.com", "value": "AC123:authtoken99", "format": "basic" })).unwrap();
    let p = prepare_call(&b, &call(json!({ "name": "tw", "path": "/2010-04-01/Accounts.json" })), 0).unwrap();
    assert!(p.headers.iter().any(|(n, v)| n == "authorization" && v.starts_with("Basic ")));

    let t = seal(json!({ "name": "an", "host": "api.anthropic.com", "value": "sk-ant-0123456789",
        "header": "x-api-key", "format": "{key}" }))
    .unwrap();
    let p = prepare_call(&t, &call(json!({ "name": "an", "method": "POST", "path": "/v1/messages", "body": {} })), 0).unwrap();
    assert!(p.headers.contains(&("x-api-key".into(), "sk-ant-0123456789".into())));

    let q = seal(json!({ "name": "maps", "host": "maps.googleapis.com", "value": "AIzaSy-key+/=123",
        "query_param": "key" }))
    .unwrap();
    let p = prepare_call(&q, &call(json!({ "name": "maps", "path": "/maps/api/geocode/json?address=x" })), 0).unwrap();
    assert_eq!(p.url, "https://maps.googleapis.com/maps/api/geocode/json?address=x&key=AIzaSy-key%2B%2F%3D123");
    assert!(!p.headers.iter().any(|(n, _)| n == "authorization"));
}

#[test]
fn echoed_secrets_are_scrubbed_from_responses() {
    let k = seal(json!({ "name": "tw", "host": "httpbin.org", "value": "AC123:authtoken99", "format": "basic" })).unwrap();
    let p = prepare_call(&k, &call(json!({ "name": "tw", "path": "/anything" })), 0).unwrap();
    let auth = p.headers.iter().find(|(n, _)| n == "authorization").unwrap().1.clone();
    let echoed = format!(r#"{{"headers":{{"Authorization":"{auth}"}},"raw":"AC123:authtoken99","enc":"AC123%3Aauthtoken99"}}"#);
    let (body, redacted, truncated) = redact_body(echoed.as_bytes(), &p.secret_forms);
    assert!(redacted && !truncated);
    assert!(!body.contains("authtoken99"), "{body}");
    assert!(!body.contains(&auth["Basic ".len()..]), "{body}");
    assert!(body.contains(SEALED_MARK));
}

#[test]
fn upstream_errors_are_scrubbed_too() {
    let p = prepare_call(&stripe(), &call(json!({ "name": "stripe", "path": "/" })), 0).unwrap();
    let msg = format!("connect failed for request with Authorization: Bearer {SECRET}");
    assert!(!scrub_error(&msg, &p.secret_forms).contains(SECRET));
}

#[test]
fn big_bodies_are_truncated_on_a_char_boundary() {
    let big = "é".repeat(MAX_BODY_OUT_BYTES);
    let (body, _, truncated) = redact_body(big.as_bytes(), &[]);
    assert!(truncated);
    assert!(body.len() <= MAX_BODY_OUT_BYTES);
}

#[test]
fn list_view_never_contains_the_value() {
    let v = public_view(&stripe(), 7).to_string();
    assert!(!v.contains(SECRET));
    assert!(v.contains("\"calls_today\":7"));
}

#[test]
fn only_the_owner_can_seal_or_forget() {
    let user = [0x11u8; 20];
    assert_eq!(owner_only(Some(&user), true), Err(Error::DelegatedCallerNotAllowed));
    assert_eq!(owner_only(None, false), Err(Error::NoCallingUser));
    assert_eq!(owner_only(Some(&user), false).unwrap(), hex::encode(user));
}

#[test]
fn owner_range_covers_only_that_owner() {
    let (start, end) = owner_range("aa");
    let mine = record_key("aa", "zzzz");
    let other = record_key("ab", "a");
    assert!(mine >= start && mine < end);
    assert!(!(other >= start && other < end));
}

#[test]
fn labels_fit_the_activity_log_limits() {
    assert!(label(&"h".repeat(300)).len() <= 128);
    assert_eq!(label("api.stripe.com"), "api.stripe.com");
}

#[test]
fn non_json_string_body_and_content_type_header_refused() {
    let k = stripe();
    let e = prepare_call(&k, &call(json!({ "name": "stripe", "method": "POST", "path": "/v1/x", "body": "amount=5" })), 0).unwrap_err();
    assert_eq!(e, Refusal::BadBody);
    let e = prepare_call(&k, &call(json!({ "name": "stripe", "method": "POST", "path": "/v1/x", "headers": { "Content-Type": "text/plain" }, "body": { "a": 1 } })), 0).unwrap_err();
    assert_eq!(e, Refusal::BadHeader);
}
