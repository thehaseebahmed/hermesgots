//! The Node the app's gots CLI runs on: one pinned release, downloaded from nodejs.org the first time
//! this Mac is used as a host and checked against the hash written here before anything of it runs.
//! A Mac's own Node, if it has one, is never used: a later `brew upgrade` or `nvm use` would change
//! what the background service runs under it.

use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::time::Duration;

use sha2::{Digest, Sha256};

use crate::run::{Fetch, Run};

/// The pinned release, from nodejs.org's `SHASUMS256.txt` for it. Move both hashes with the version,
/// and keep it inside the CLI's `engines` (`cli/package.json`).
pub const NODE_VERSION: &str = "v22.24.0";
const ARM64_SHA256: &str = "f9ae3f7a1f6b2824904a30a5c9bb0b9cd9ef0d8fbc1f1c9545adaa5bc8f071b8";
const X64_SHA256: &str = "69056ebc84cffca68420333923a49f5add99040b42d3245d72d55f21b0f09322";
/// Both archives are about 26 MB; anything far larger is not the file the hash names.
const MAX_BYTES: u64 = 64 * 1024 * 1024;

/// One Node archive: where it comes from, what it must hash to, and the folder it unpacks to.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct NodePin {
    pub url: String,
    pub sha256: String,
    /// The archive's top folder, `node-v22.24.0-darwin-arm64`.
    pub folder: String,
}

/// The pinned archive for this Mac's processor, or none where the app has no Node to offer.
pub fn node_pin(arch: &str) -> Option<NodePin> {
    let (platform, sha) = match arch {
        "aarch64" => ("darwin-arm64", ARM64_SHA256),
        "x86_64" => ("darwin-x64", X64_SHA256),
        _ => return None,
    };
    let folder = format!("node-{NODE_VERSION}-{platform}");
    Some(NodePin {
        url: format!("https://nodejs.org/dist/{NODE_VERSION}/{folder}.tar.xz"),
        sha256: sha.into(),
        folder,
    })
}

/// The `node` a pin unpacks to under `root`.
pub fn node_bin(root: &Path, pin: &NodePin) -> PathBuf {
    root.join(&pin.folder).join("bin").join("node")
}

/// Puts the pinned Node under `root` unless it is there, and answers its `node`. A download that
/// doesn't match the hash is deleted and nothing of it is unpacked.
pub fn ensure(
    root: &Path,
    pin: &NodePin,
    fetch: &dyn Fetch,
    run: &dyn Run,
    tar: &Path,
) -> Result<PathBuf, String> {
    let bin = node_bin(root, pin);
    if bin.is_file() {
        return Ok(bin);
    }
    fs::create_dir_all(root).map_err(|error| error.to_string())?;
    let archive = root.join(format!(".{}.tar.xz", pin.folder));
    let staging = root.join(format!(".{}.unpacking", pin.folder));
    let _ = fs::remove_file(&archive);
    let _ = fs::remove_dir_all(&staging);
    let result = (|| {
        fetch.download(&pin.url, &archive, MAX_BYTES)?;
        let got = sha256(&archive)?;
        if got != pin.sha256 {
            return Err("The Node download didn’t match its checksum, so it wasn’t used.".into());
        }
        fs::create_dir_all(&staging).map_err(|error| error.to_string())?;
        let archive_arg = archive.to_string_lossy().into_owned();
        let staging_arg = staging.to_string_lossy().into_owned();
        let out = run.run(
            tar,
            &["-xJf", &archive_arg, "-C", &staging_arg],
            &[],
            Duration::from_secs(120),
        )?;
        if out.status != 0 {
            return Err(format!("Couldn’t unpack Node: {}", out.stderr.trim()));
        }
        let unpacked = staging.join(&pin.folder);
        if !node_bin(&staging, pin).is_file() {
            return Err("The Node download held no node program.".into());
        }
        let target = root.join(&pin.folder);
        let _ = fs::remove_dir_all(&target);
        fs::rename(&unpacked, &target).map_err(|error| error.to_string())?;
        Ok(bin.clone())
    })();
    let _ = fs::remove_file(&archive);
    let _ = fs::remove_dir_all(&staging);
    result
}

/// Removes every Node under `root` but the pinned one, once nothing runs on an older one.
pub fn prune(root: &Path, pin: &NodePin) {
    let Ok(entries) = fs::read_dir(root) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        if name.starts_with("node-") && name != pin.folder {
            let _ = fs::remove_dir_all(entry.path());
        }
    }
}

fn sha256(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|error| error.to_string())?;
    let mut hasher = Sha256::new();
    let mut chunk = vec![0u8; 1 << 20];
    loop {
        let read = file.read(&mut chunk).map_err(|error| error.to_string())?;
        if read == 0 {
            break;
        }
        hasher.update(&chunk[..read]);
    }
    Ok(hasher
        .finalize()
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect())
}

#[cfg(test)]
pub(crate) fn sha256_of(path: &Path) -> String {
    sha256(path).unwrap()
}
