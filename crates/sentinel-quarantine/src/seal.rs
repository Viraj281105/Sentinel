//! A keyed hash over what a restore relies on in a manifest.
//!
//! The access list on a quarantine folder keeps other accounts out; the seal makes an edit
//! to a manifest by anything that does not hold the key show up as a refusal to restore.
//! The key sits in Sentinel's own database, so a program running as the same person that can
//! read that database is not stopped by this: it is a second lock, not the only one.

use sha2::{Digest, Sha256};

use crate::Manifest;

const BLOCK: usize = 64;

/// HMAC-SHA-256 (RFC 2104).
fn hmac(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k = [0u8; BLOCK];
    if key.len() > BLOCK {
        k[..32].copy_from_slice(&Sha256::digest(key));
    } else {
        k[..key.len()].copy_from_slice(key);
    }
    let mut inner = Sha256::new();
    inner.update(k.map(|b| b ^ 0x36));
    inner.update(data);
    let inner = inner.finalize();
    let mut outer = Sha256::new();
    outer.update(k.map(|b| b ^ 0x5c));
    outer.update(inner);
    outer.finalize().into()
}

/// What is covered, in a fixed order, with each part length-prefixed so parts cannot run together.
fn canonical(m: &Manifest) -> Vec<u8> {
    let mut out = Vec::new();
    let mut part = |s: &str| {
        out.extend_from_slice(&(s.len() as u64).to_le_bytes());
        out.extend_from_slice(s.as_bytes());
    };
    part(&m.version.to_string());
    part(&m.operation_id);
    part(&m.volume);
    part(&m.provider);
    part(&m.user);
    part(&m.created_at_ms.to_string());
    part(&m.expires_at_ms.to_string());
    for e in &m.entries {
        part(&e.index.to_string());
        part(&e.original_path);
    }
    out
}

/// The seal for `m` under `key`, as lower-case hex. Any existing seal on `m` is ignored.
pub fn seal(key: &[u8], m: &Manifest) -> String {
    hmac(key, &canonical(m))
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect()
}

/// Whether `m.seal` is the seal of `m` under `key`; compared without stopping at the first difference.
pub fn verify(key: &[u8], m: &Manifest) -> bool {
    let Some(have) = &m.seal else { return false };
    let want = seal(key, m);
    have.len() == want.len()
        && have
            .bytes()
            .zip(want.bytes())
            .fold(0u8, |acc, (a, b)| acc | (a ^ b))
            == 0
}

/// A fresh random key.
pub fn new_key() -> Result<Vec<u8>, String> {
    let mut key = vec![0u8; 32];
    getrandom::fill(&mut key).map_err(|e| e.to_string())?;
    Ok(key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_the_rfc_4231_vector() {
        // RFC 4231 test case 2.
        let out = hmac(b"Jefe", b"what do ya want for nothing?");
        let hex: String = out.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }
}
