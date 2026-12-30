//! What the host does outside itself: programs it runs and addresses it reads. Both are traits, so
//! the tests stand in for the Mac's own programs and the network.

use std::fs;
use std::io::{Read, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

/// What a program answered.
#[derive(Debug, Clone, Default)]
pub struct Output {
    pub status: i32,
    pub stdout: String,
    pub stderr: String,
}

/// Runs a program with these arguments and extra environment, waiting at most `timeout`.
pub trait Run: Send + Sync {
    fn run(
        &self,
        program: &Path,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
    ) -> Result<Output, String>;
}

/// Reads the network: a file to disk, and whether an address answers.
pub trait Fetch: Send + Sync {
    /// Writes the body at `url` into `to`, refusing one longer than `max_bytes`.
    fn download(&self, url: &str, to: &Path, max_bytes: u64) -> Result<(), String>;
    /// Whether `url` answers 2xx within a couple of seconds.
    fn answers(&self, url: &str) -> bool;
}

/// The Mac's own programs.
pub struct SystemRun;

impl Run for SystemRun {
    fn run(
        &self,
        program: &Path,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
    ) -> Result<Output, String> {
        let mut command = Command::new(program);
        command
            .args(args)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        for (name, value) in env {
            command.env(name, value);
        }
        let mut child = command
            .spawn()
            .map_err(|error| format!("Couldn’t run {}: {error}", program.display()))?;
        // Read both pipes on their own threads, so a chatty program never blocks on a full pipe
        // while this waits for it.
        let mut out = child.stdout.take().expect("piped");
        let mut err = child.stderr.take().expect("piped");
        let out_reader = thread::spawn(move || {
            let mut text = String::new();
            let _ = out.read_to_string(&mut text);
            text
        });
        let err_reader = thread::spawn(move || {
            let mut text = String::new();
            let _ = err.read_to_string(&mut text);
            text
        });
        let started = Instant::now();
        let status = loop {
            if let Some(status) = child.try_wait().map_err(|error| error.to_string())? {
                break status;
            }
            if started.elapsed() > timeout {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{} took too long.", program.display()));
            }
            thread::sleep(Duration::from_millis(50));
        };
        Ok(Output {
            status: status.code().unwrap_or(-1),
            stdout: out_reader.join().unwrap_or_default(),
            stderr: err_reader.join().unwrap_or_default(),
        })
    }
}

/// The network, through the system's TLS (Security.framework on a Mac), as the dictation store
/// downloads its models.
pub struct SystemFetch;

impl SystemFetch {
    fn agent(read: Duration) -> Result<ureq::Agent, String> {
        let tls = native_tls::TlsConnector::new().map_err(|error| error.to_string())?;
        Ok(ureq::AgentBuilder::new()
            .tls_connector(Arc::new(tls))
            .timeout_connect(Duration::from_secs(20))
            .timeout_read(read)
            .build())
    }
}

impl Fetch for SystemFetch {
    fn download(&self, url: &str, to: &Path, max_bytes: u64) -> Result<(), String> {
        let response = Self::agent(Duration::from_secs(60))?
            .get(url)
            .call()
            .map_err(|error| match error {
                ureq::Error::Status(code, _) => format!("{url} answered {code}."),
                other => other.to_string(),
            })?;
        let mut out = fs::File::create(to).map_err(|error| error.to_string())?;
        let mut reader = response.into_reader();
        let mut chunk = vec![0u8; 1 << 16];
        let mut written = 0u64;
        loop {
            let read = reader.read(&mut chunk).map_err(|error| error.to_string())?;
            if read == 0 {
                break;
            }
            written += read as u64;
            if written > max_bytes {
                return Err("The download was longer than expected.".into());
            }
            out.write_all(&chunk[..read])
                .map_err(|error| error.to_string())?;
        }
        out.flush().map_err(|error| error.to_string())
    }

    fn answers(&self, url: &str) -> bool {
        Self::agent(Duration::from_secs(2))
            .and_then(|agent| agent.get(url).call().map_err(|error| error.to_string()))
            .is_ok()
    }
}
