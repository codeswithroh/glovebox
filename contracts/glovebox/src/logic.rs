//! Pure rules for Glovebox: validation, policy checks, request building and
//! redaction. No host calls, so `cargo test` runs all of it natively.
//!
//! The invariant every function here protects: the sealed value goes to the
//! host it was sealed for, in the header or query parameter the owner chose,
//! and nowhere else. It is never returned, logged, labelled or echoed back.

use alloc::format;
use alloc::string::{String, ToString};
use alloc::vec;
use alloc::vec::Vec;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const MAX_VALUE_BYTES: usize = 8 * 1024;
pub const MAX_BODY_IN_BYTES: usize = 512 * 1024;
pub const MAX_BODY_OUT_BYTES: usize = 256 * 1024;
pub const MAX_PATH_BYTES: usize = 2048;
pub const MAX_HEADERS: usize = 24;
pub const DEFAULT_DAILY_LIMIT: u32 = 500;
pub const MAX_DAILY_LIMIT: u32 = 100_000;
pub const ALL_METHODS: [&str; 5] = ["GET", "POST", "PUT", "PATCH", "DELETE"];
pub const SEALED_MARK: &str = "[sealed by glovebox]";

#[derive(Debug, PartialEq, Eq)]
pub enum Error {
    BadInput(String),
    DelegatedCallerNotAllowed,
    NoCallingUser,
    NoSuchKey,
    ValueRequired,
}

impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        // Stable codes the node lifts into `reason: "contract:<code>"`.
        match self {
            Error::BadInput(m) => write!(f, "T3N_ERROR[bad_input]: {m}"),
            Error::DelegatedCallerNotAllowed => {
                write!(f, "T3N_ERROR[owner_only]: only the key's owner can do this; an agent cannot")
            }
            Error::NoCallingUser => write!(f, "T3N_ERROR[no_user]: call through an authenticated T3N session"),
            Error::NoSuchKey => write!(f, "T3N_ERROR[no_such_key]: no sealed key with that name"),
            Error::ValueRequired => write!(f, "T3N_ERROR[value_required]: a new key needs a value"),
        }
    }
}

fn bad(msg: &str) -> Error {
    Error::BadInput(msg.to_string())
}

/// Why a well-formed call was refused by policy. Returned to the caller as
/// `{ ok: false, refused }` and labelled on the activity-log entry, so the
/// owner sees blocked attempts, not only successful ones.
#[derive(Debug, PartialEq, Eq, Clone, Copy)]
pub enum Refusal {
    NoSuchKey,
    MethodNotAllowed,
    PathNotAllowed,
    BadPath,
    BadHeader,
    /// Body is not JSON (the T3N host only sends JSON payloads) or is too large.
    BadBody,
    DailyLimitReached,
    EgressDenied,
}

impl Refusal {
    pub fn code(self) -> &'static str {
        match self {
            Refusal::NoSuchKey => "no_such_key",
            Refusal::MethodNotAllowed => "method_not_allowed",
            Refusal::PathNotAllowed => "path_not_allowed",
            Refusal::BadPath => "bad_path",
            Refusal::BadHeader => "bad_header",
            Refusal::BadBody => "bad_body",
            Refusal::DailyLimitReached => "daily_limit_reached",
            Refusal::EgressDenied => "egress_denied",
        }
    }
}

// ---------------------------------------------------------------- caller rules

pub fn owner_only(calling_user: Option<&[u8]>, delegated: bool) -> Result<String, Error> {
    let user = calling_user.ok_or(Error::NoCallingUser)?;
    if delegated {
        return Err(Error::DelegatedCallerNotAllowed);
    }
    Ok(hex::encode(user))
}

pub fn subject(calling_user: Option<&[u8]>) -> Result<String, Error> {
    calling_user.map(hex::encode).ok_or(Error::NoCallingUser)
}

pub fn record_key(owner_hex: &str, name: &str) -> Vec<u8> {
    format!("{owner_hex}:{name}").into_bytes()
}

/// `[start, end)` covering every record of one owner (`:` is 0x3A, `;` 0x3B).
pub fn owner_range(owner_hex: &str) -> (Vec<u8>, Vec<u8>) {
    (format!("{owner_hex}:").into_bytes(), format!("{owner_hex};").into_bytes())
}

pub fn usage_key(owner_hex: &str, name: &str, day: u64) -> Vec<u8> {
    format!("{owner_hex}:{name}:{day}").into_bytes()
}

pub fn day_index(now_secs: u64) -> u64 {
    now_secs / 86_400
}

// ---------------------------------------------------------------- validation

pub fn validate_name(name: &str) -> Result<(), Error> {
    let ok_len = !name.is_empty() && name.len() <= 40;
    let ok_chars = name.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b'-');
    let ok_start = name.bytes().next().is_some_and(|b| b.is_ascii_lowercase() || b.is_ascii_digit());
    if ok_len && ok_chars && ok_start {
        Ok(())
    } else {
        Err(bad("name: 1-40 chars of a-z, 0-9, _ or -, starting with a letter or digit"))
    }
}

/// A bare public hostname: no scheme, port, path, wildcard, IP literal or
/// single-label name. The node refuses private addresses on its own; this
/// keeps obviously wrong bindings out of the vault in the first place.
pub fn validate_host(host: &str) -> Result<(), Error> {
    let err = || bad("host: a bare public hostname such as api.stripe.com (no https://, port or path)");
    if host.is_empty() || host.len() > 253 || host != host.to_ascii_lowercase() {
        return Err(err());
    }
    let labels: Vec<&str> = host.split('.').collect();
    if labels.len() < 2 {
        return Err(err());
    }
    for l in &labels {
        let valid = !l.is_empty()
            && l.len() <= 63
            && l.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
            && !l.starts_with('-')
            && !l.ends_with('-');
        if !valid {
            return Err(err());
        }
    }
    // Reject IPv4 literals and numeric TLDs.
    if labels.last().is_some_and(|tld| tld.bytes().all(|b| b.is_ascii_digit())) {
        return Err(err());
    }
    if matches!(host, "localhost" | "metadata.google.internal") || host.ends_with(".local") || host.ends_with(".internal") {
        return Err(err());
    }
    Ok(())
}

fn validate_header_name(name: &str) -> bool {
    !name.is_empty()
        && name.len() <= 64
        && name.bytes().all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
}

fn validate_header_value(value: &str) -> bool {
    value.len() <= 4096 && !value.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0) && !value.contains("{{")
}

// ---------------------------------------------------------------- seal

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct SealInput {
    pub name: String,
    pub host: String,
    #[serde(default)]
    pub value: Option<String>,
    /// Header to inject into. Default `authorization`. Ignored when `query_param` is set.
    #[serde(default)]
    pub header: Option<String>,
    /// `bearer` (default), `raw`, `basic` (value is `user:pass` or a key used as the
    /// username), or a template containing `{key}` exactly once.
    #[serde(default)]
    pub format: Option<String>,
    /// Put the key in this query parameter instead of a header.
    #[serde(default)]
    pub query_param: Option<String>,
    #[serde(default)]
    pub methods: Option<Vec<String>>,
    #[serde(default)]
    pub path_prefixes: Option<Vec<String>>,
    #[serde(default)]
    pub daily_limit: Option<u32>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct StoredKey {
    pub name: String,
    pub host: String,
    pub value: String,
    pub header: String,
    pub format: String,
    #[serde(default)]
    pub query_param: Option<String>,
    pub methods: Vec<String>,
    pub path_prefixes: Vec<String>,
    pub daily_limit: u32,
    pub fingerprint: String,
    pub created_secs: u64,
    pub updated_secs: u64,
}

pub fn fingerprint(value: &str) -> String {
    let digest = Sha256::digest(value.as_bytes());
    hex::encode(&digest[..4])
}

fn normalise_format(format: Option<&str>) -> Result<String, Error> {
    let f = format.unwrap_or("bearer").trim();
    match f {
        "bearer" | "raw" | "basic" => Ok(f.to_string()),
        t if t.matches("{key}").count() == 1 && t.len() <= 128 && validate_header_value(&t.replace("{key}", "")) => {
            Ok(t.to_string())
        }
        _ => Err(bad("format: bearer, raw, basic, or a template with {key} exactly once")),
    }
}

fn normalise_methods(methods: Option<Vec<String>>) -> Result<Vec<String>, Error> {
    let list = methods.unwrap_or_else(|| ALL_METHODS.iter().map(|m| m.to_string()).collect());
    if list.is_empty() {
        return Err(bad("methods: at least one of GET, POST, PUT, PATCH, DELETE"));
    }
    let mut out: Vec<String> = Vec::new();
    for m in list {
        let up = m.to_ascii_uppercase();
        if !ALL_METHODS.contains(&up.as_str()) {
            return Err(bad("methods: only GET, POST, PUT, PATCH, DELETE"));
        }
        if !out.contains(&up) {
            out.push(up);
        }
    }
    Ok(out)
}

fn normalise_prefixes(prefixes: Option<Vec<String>>) -> Result<Vec<String>, Error> {
    let list = prefixes.unwrap_or_else(|| vec!["/".to_string()]);
    if list.is_empty() || list.len() > 16 {
        return Err(bad("path_prefixes: 1 to 16 entries, each starting with /"));
    }
    for p in &list {
        if !p.starts_with('/') || p.len() > 256 || path_problem(p).is_some() {
            return Err(bad("path_prefixes: each must start with / and contain no spaces, @, \\ or #"));
        }
    }
    Ok(list)
}

/// Build the stored record for a seal. `existing` lets an owner change policy
/// without handling the value again.
pub fn apply_seal(input: SealInput, existing: Option<StoredKey>, now: u64) -> Result<StoredKey, Error> {
    validate_name(&input.name)?;
    validate_host(&input.host)?;
    let value = match (input.value, &existing) {
        (Some(v), _) => {
            let v = v.trim().to_string();
            if v.len() < 8 || v.len() > MAX_VALUE_BYTES || v.bytes().any(|b| b < 0x20 || b == 0x7f) {
                return Err(bad("value: 8 to 8192 printable characters"));
            }
            v
        }
        (None, Some(e)) if e.host == input.host => e.value.clone(),
        (None, Some(_)) => return Err(bad("value: changing the host needs the value again")),
        (None, None) => return Err(Error::ValueRequired),
    };
    let header = input.header.unwrap_or_else(|| "authorization".to_string()).to_ascii_lowercase();
    if !validate_header_name(&header) || is_hop_header(&header) {
        return Err(bad("header: a plain header name such as authorization or x-api-key"));
    }
    if let Some(q) = &input.query_param {
        if !validate_header_name(q) {
            return Err(bad("query_param: letters, digits, - or _"));
        }
    }
    let daily_limit = input.daily_limit.unwrap_or(DEFAULT_DAILY_LIMIT);
    if daily_limit == 0 || daily_limit > MAX_DAILY_LIMIT {
        return Err(bad("daily_limit: 1 to 100000"));
    }
    Ok(StoredKey {
        name: input.name,
        host: input.host,
        fingerprint: fingerprint(&value),
        value,
        header,
        format: normalise_format(input.format.as_deref())?,
        query_param: input.query_param,
        methods: normalise_methods(input.methods)?,
        path_prefixes: normalise_prefixes(input.path_prefixes)?,
        daily_limit,
        created_secs: existing.as_ref().map_or(now, |e| e.created_secs),
        updated_secs: now,
    })
}

/// What `list` returns per key: everything except the value.
pub fn public_view(k: &StoredKey, calls_today: u32) -> serde_json::Value {
    serde_json::json!({
        "name": k.name,
        "host": k.host,
        "inject": match &k.query_param { Some(q) => format!("query:{q}"), None => format!("header:{}", k.header) },
        "format": k.format,
        "methods": k.methods,
        "path_prefixes": k.path_prefixes,
        "daily_limit": k.daily_limit,
        "calls_today": calls_today,
        "fingerprint": k.fingerprint,
        "created_secs": k.created_secs,
        "updated_secs": k.updated_secs,
    })
}

// ---------------------------------------------------------------- call

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct CallInput {
    pub name: String,
    #[serde(default = "default_method")]
    pub method: String,
    pub path: String,
    #[serde(default)]
    pub headers: Option<serde_json::Map<String, serde_json::Value>>,
    /// A string must be JSON text and is sent as-is; any other JSON value is serialised
    /// (the T3N host adds `content-type: application/json` to any body).
    #[serde(default)]
    pub body: Option<serde_json::Value>,
}

fn default_method() -> String {
    "GET".to_string()
}

#[derive(Debug, PartialEq)]
pub struct Prepared {
    pub method: String,
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub payload: Option<Vec<u8>>,
    /// Every form the secret can take on the wire, for response redaction.
    pub secret_forms: Vec<String>,
}

fn is_hop_header(name: &str) -> bool {
    matches!(
        name,
        "host" | "content-length" | "content-type" | "transfer-encoding" | "connection" | "upgrade" | "te" | "trailer" | "keep-alive"
            | "proxy-authorization" | "proxy-connection" | "x-forwarded-for" | "x-forwarded-host" | "forwarded"
    )
}

fn path_problem(path: &str) -> Option<Refusal> {
    if !path.starts_with('/') || path.starts_with("//") || path.len() > MAX_PATH_BYTES {
        return Some(Refusal::BadPath);
    }
    if path.bytes().any(|b| b <= 0x20 || b == 0x7f || matches!(b, b'@' | b'\\' | b'#'))
        || path.contains("{{")
        || path.contains("/../")
        || path.ends_with("/..")
        || path.to_ascii_lowercase().contains("%2e%2e")
    {
        return Some(Refusal::BadPath);
    }
    None
}

fn pct_encode(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

fn header_value_for(k: &StoredKey) -> (String, Vec<String>) {
    let b64 = |s: &str| base64::engine::general_purpose::STANDARD.encode(s.as_bytes());
    match k.format.as_str() {
        "bearer" => (format!("Bearer {}", k.value), vec![]),
        "raw" => (k.value.clone(), vec![]),
        "basic" => {
            let creds = if k.value.contains(':') { k.value.clone() } else { format!("{}:", k.value) };
            let enc = b64(&creds);
            (format!("Basic {enc}"), vec![enc])
        }
        template => (template.replace("{key}", &k.value), vec![]),
    }
}

/// Check one call against the key's policy and build the outbound request.
pub fn prepare_call(k: &StoredKey, c: &CallInput, calls_today: u32) -> Result<Prepared, Refusal> {
    let method = c.method.to_ascii_uppercase();
    if !ALL_METHODS.contains(&method.as_str()) || !k.methods.contains(&method) {
        return Err(Refusal::MethodNotAllowed);
    }
    if let Some(r) = path_problem(&c.path) {
        return Err(r);
    }
    let path_only = c.path.split('?').next().unwrap_or("");
    if !k.path_prefixes.iter().any(|p| path_only.starts_with(p.as_str())) {
        return Err(Refusal::PathNotAllowed);
    }
    if calls_today >= k.daily_limit {
        return Err(Refusal::DailyLimitReached);
    }

    let mut headers: Vec<(String, String)> = Vec::new();
    if let Some(hs) = &c.headers {
        if hs.len() > MAX_HEADERS {
            return Err(Refusal::BadHeader);
        }
        for (name, v) in hs {
            let lname = name.to_ascii_lowercase();
            let value = v.as_str().ok_or(Refusal::BadHeader)?;
            let reserved = is_hop_header(&lname) || lname == "authorization" || lname == k.header;
            if !validate_header_name(&lname) || !validate_header_value(value) || reserved {
                return Err(Refusal::BadHeader);
            }
            // A caller-supplied header must not carry the secret's own bytes.
            if value.contains(&k.value) {
                return Err(Refusal::BadHeader);
            }
            headers.push((lname, value.to_string()));
        }
    }

    let payload = match &c.body {
        None | Some(serde_json::Value::Null) => None,
        // A string must already be JSON text: the host parses every payload as JSON.
        Some(serde_json::Value::String(s)) => {
            serde_json::from_str::<serde_json::Value>(s).map_err(|_| Refusal::BadBody)?;
            Some(s.clone().into_bytes())
        }
        // The T3N host sets `content-type: application/json` on any request
        // with a payload, so adding it here would send it twice.
        Some(v) => Some(serde_json::to_vec(v).map_err(|_| Refusal::BadBody)?),
    };
    if payload.as_ref().is_some_and(|p| p.len() > MAX_BODY_IN_BYTES) {
        return Err(Refusal::BadBody);
    }

    let mut url = format!("https://{}{}", k.host, c.path);
    let mut secret_forms = vec![k.value.clone(), pct_encode(&k.value)];
    match &k.query_param {
        Some(q) => {
            let sep = if c.path.contains('?') { '&' } else { '?' };
            url.push(sep);
            url.push_str(&format!("{}={}", pct_encode(q), pct_encode(&k.value)));
        }
        None => {
            let (value, extra) = header_value_for(k);
            secret_forms.extend(extra);
            secret_forms.push(value.clone());
            headers.push((k.header.clone(), value));
        }
    }
    secret_forms.retain(|s| s.len() >= 4);
    secret_forms.sort_by_key(|s| core::cmp::Reverse(s.len()));
    secret_forms.dedup();
    Ok(Prepared { method, url, headers, payload, secret_forms })
}

/// Cut the upstream body to the output cap and scrub every wire form of the
/// secret from it, in case the upstream echoes the request back.
pub fn redact_body(raw: &[u8], secret_forms: &[String]) -> (String, bool, bool) {
    let mut text = String::from_utf8_lossy(raw).into_owned();
    let mut redacted = false;
    for form in secret_forms {
        if text.contains(form.as_str()) {
            text = text.replace(form.as_str(), SEALED_MARK);
            redacted = true;
        }
    }
    let mut truncated = false;
    if text.len() > MAX_BODY_OUT_BYTES {
        let mut cut = MAX_BODY_OUT_BYTES;
        while !text.is_char_boundary(cut) {
            cut -= 1;
        }
        text.truncate(cut);
        truncated = true;
    }
    (text, redacted, truncated)
}

/// Upstream transport errors can quote the request. Never pass one through
/// without scrubbing it the same way as a body.
pub fn scrub_error(msg: &str, secret_forms: &[String]) -> String {
    redact_body(msg.as_bytes(), secret_forms).0
}

pub fn is_egress_denial(msg: &str) -> bool {
    let m = msg.to_ascii_lowercase();
    m.contains("egress") || m.contains("not authorized") || m.contains("not authorised")
}

/// Activity-log labels: names and hosts only, each under the node's 128-byte cap.
pub fn label(v: &str) -> String {
    let mut s: String = v.chars().filter(|c| !c.is_control()).collect();
    if s.len() > 120 {
        let mut cut = 120;
        while !s.is_char_boundary(cut) {
            cut -= 1;
        }
        s.truncate(cut);
    }
    s
}
