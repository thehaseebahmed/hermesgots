//! The Mac app's own gots CLI (ADR 0345): the app makes this Mac a host without a terminal.
//!
//! It keeps a pinned Node (`node.rs`) and a copy of the CLI the bundle carries (`copy.rs`) in the
//! app's data folder, runs that CLI's own commands for everything a host does (`gots link`,
//! `gots service install`, `gots project add`), and offers Tailscale Serve for the address a phone
//! reaches (`tailscale.rs`). Linking the bots is the page's: the address and key this answers go
//! through the same link flow a QR code does, which joins the device's sync group or starts one.
//!
//! The CLI's home stays `~/.gots`, so a CLI installed in a terminal earlier keeps its keys, profiles
//! and projects, and its service is pointed at the app's copy.

mod copy;
mod migration;
mod node;
mod run;
mod shell_path;
mod shim;
mod tailscale;

use std::fs;
use std::path::{Path, PathBuf};
use std::thread;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

pub use node::{NODE_VERSION, NodePin, node_pin};
pub use migration::{MigrationState, MigrationStatus, MigrationStep};
pub use run::{Fetch, Output, Run, SystemFetch, SystemRun};
pub use tailscale::PortState;

/// The CLI's loopback address (`gots serve`'s default port).
pub const LOCAL_URL: &str = "http://127.0.0.1:8765";
/// The Tailscale app's own command-line program, for a Mac without `tailscale` on its `PATH`.
pub const TAILSCALE_APP: &str = "/Applications/Tailscale.app/Contents/MacOS/Tailscale";

/// What the app keeps about the host it made: whether it did, and the address it linked.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub url: String,
    pub tailscale: bool,
    /// The `gots` shim this host put on PATH, so a launch can point it at a new Node.
    #[serde(default)]
    pub shim: Option<String>,
}

/// Tailscale on this Mac, while it is connected.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TailscaleState {
    /// The address the CLI would be linked at: `https://<name>:8443`.
    pub address: String,
    pub port: PortState,
}

/// What the page draws: whether this Mac is a host, and what it would need to become one.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub set_up: bool,
    /// The address the app linked, once it has.
    pub url: Option<String>,
    /// Whether the CLI answers on its loopback port.
    pub running: bool,
    /// The build the app's copy runs, or the bundle carries before setup: `v0.1.0 · abc1234`.
    pub version: Option<String>,
    /// Whether Claude Code is on the user's `PATH`, which the CLI needs to have a bot at all.
    pub claude: bool,
    pub tailscale: Option<TailscaleState>,
    /// A migration of a manually installed CLI, while it runs, awaits its link or waits to retry.
    pub migration: Option<MigrationState>,
}

/// What the page links: the address and the default profile's key.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Linked {
    pub url: String,
    pub key: String,
}

/// The steps a setup reports as it reaches them, for the page's progress line.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Step {
    Node,
    Cli,
    Tailscale,
    Link,
    Service,
}

/// A service action the page asks for.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Start,
    Stop,
    Restart,
}

impl Action {
    pub fn parse(word: &str) -> Option<Self> {
        match word {
            "start" => Some(Self::Start),
            "stop" => Some(Self::Stop),
            "restart" => Some(Self::Restart),
            _ => None,
        }
    }
}

pub struct LocalHost {
    /// The app's data folder (`~/Library/Application Support/dev.hermesgots`).
    pub data_dir: PathBuf,
    /// The CLI the bundle carries (`Contents/Resources/cli`).
    pub bundled_cli: PathBuf,
    pub home: PathBuf,
    /// The user's login shell, asked for its `PATH`.
    pub shell: PathBuf,
    pub tar: PathBuf,
    pub pin: NodePin,
    /// Where to look for Tailscale's program when `tailscale` isn't on the `PATH`.
    pub tailscale_app: PathBuf,
    pub run: Box<dyn Run>,
    pub fetch: Box<dyn Fetch>,
    /// How long a setup waits for the service to answer once it is installed.
    pub health_wait: Duration,
}

impl LocalHost {
    fn saved_file(&self) -> PathBuf {
        self.data_dir.join("local-host.json")
    }

    pub fn saved(&self) -> Option<Saved> {
        serde_json::from_slice(&fs::read(self.saved_file()).ok()?).ok()
    }

    fn save(&self, saved: &Saved) -> Result<(), String> {
        fs::create_dir_all(&self.data_dir).map_err(|error| error.to_string())?;
        let text = serde_json::to_vec(saved).map_err(|error| error.to_string())?;
        fs::write(self.saved_file(), text).map_err(|error| error.to_string())
    }

    fn journal(&self) -> Option<migration::Journal> {
        migration::read(&self.data_dir)
    }

    fn save_journal(&self, journal: &migration::Journal) -> Result<(), String> {
        migration::write(&self.data_dir, journal)
    }

    fn node_root(&self) -> PathBuf {
        self.data_dir.join("node")
    }

    fn cli_dir(&self) -> PathBuf {
        self.data_dir.join("cli").join("current")
    }

    fn node_bin(&self) -> PathBuf {
        node::node_bin(&self.node_root(), &self.pin)
    }

    /// The user's `PATH` with the app's Node in front.
    fn env_path(&self) -> String {
        let node_dir = self.node_bin().parent().map(Path::to_path_buf);
        shell_path::login_path(&*self.run, &self.shell, &self.home, node_dir.as_deref())
    }

    /// The user's login-shell `PATH` without the app's Node: where the `gots` shim belongs.
    fn user_path(&self) -> String {
        shell_path::login_path(&*self.run, &self.shell, &self.home, None)
    }

    fn tailscale_bin(&self, path: &str) -> Option<PathBuf> {
        shell_path::find(path, "tailscale").or_else(|| {
            let app = &self.tailscale_app;
            app.is_file().then(|| app.clone())
        })
    }

    fn tailscale(&self, path: &str) -> Option<(PathBuf, TailscaleState)> {
        let bin = self.tailscale_bin(path)?;
        let status = self
            .run
            .run(&bin, &["status", "--json"], &[], Duration::from_secs(10))
            .ok()?;
        let name = tailscale::dns_name(&status.stdout)?;
        let serve = self
            .run
            .run(
                &bin,
                &["serve", "status", "--json"],
                &[],
                Duration::from_secs(10),
            )
            .ok()?;
        let port = if serve.status == 0 {
            tailscale::port_state(&serve.stdout)
        } else {
            PortState::Other
        };
        Some((
            bin,
            TailscaleState {
                address: tailscale::address(&name),
                port,
            },
        ))
    }

    fn running(&self) -> bool {
        self.fetch.answers(&format!("{LOCAL_URL}/health"))
    }

    /// Runs one of the app's CLI's commands, answering its own words when it refuses.
    fn gots(&self, path: &str, args: &[&str], timeout: Duration) -> Result<Output, String> {
        let entry = self.cli_dir().join("dist").join("main.js");
        let entry_arg = entry.to_string_lossy().into_owned();
        let mut all = vec![entry_arg.as_str()];
        all.extend_from_slice(args);
        let out = self
            .run
            .run(&self.node_bin(), &all, &[("PATH", path)], timeout)?;
        if out.status != 0 {
            return Err(said(&out));
        }
        Ok(out)
    }

    pub fn state(&self) -> State {
        let path = self.env_path();
        let saved = self.saved();
        let version = if saved.is_some() {
            copy::version(&self.cli_dir())
        } else {
            None
        }
        .or_else(|| copy::version(&self.bundled_cli));
        State {
            set_up: saved.is_some(),
            url: saved.map(|saved| saved.url),
            running: self.running(),
            version,
            claude: shell_path::find(&path, "claude").is_some(),
            tailscale: self.tailscale(&path).map(|(_, state)| state),
            migration: self
                .journal()
                .filter(|journal| journal.status != MigrationStatus::Done)
                .map(|journal| journal.state()),
        }
    }

    /// Makes this Mac a host: its Node, its copy of the CLI, Serve when asked for, the CLI's own
    /// link, and its background service. Answers what the page links with.
    pub fn setup(&self, use_tailscale: bool, step: &dyn Fn(Step)) -> Result<Linked, String> {
        let path = self.env_path();
        if shell_path::find(&path, "claude").is_none() {
            return Err(
                "Claude Code isn’t installed on this Mac. Install it, run `claude` once to sign in, then try again."
                    .into(),
            );
        }
        step(Step::Node);
        node::ensure(
            &self.node_root(),
            &self.pin,
            &*self.fetch,
            &*self.run,
            &self.tar,
        )?;
        step(Step::Cli);
        copy::ensure(&self.bundled_cli, &self.cli_dir())?;
        let url = if use_tailscale {
            step(Step::Tailscale);
            self.serve(&path)?
        } else {
            LOCAL_URL.to_string()
        };
        step(Step::Link);
        let out = self.gots(
            &path,
            &["link", "--url", &url, "--yes", "--json"],
            Duration::from_secs(60),
        )?;
        let linked = parse_link(&out.stdout)?;
        step(Step::Service);
        self.gots(&path, &["service", "install"], Duration::from_secs(60))?;
        self.wait_until_running()?;
        let (shim, _) = self.write_shim(&self.user_path(), None)?;
        node::prune(&self.node_root(), &self.pin);
        self.save(&Saved {
            url: linked.url.clone(),
            tailscale: use_tailscale,
            shim: Some(shim.to_string_lossy().into_owned()),
        })?;
        Ok(linked)
    }

    /// Migrates a manually installed CLI to the app's copy: its Node, its copy of the CLI, its
    /// link and service, the old npm package uninstalled and a `gots` shim put on `PATH`. Every
    /// step is recorded in `migration.json`; a retry or a launch resumes after the last done one.
    pub fn migrate(&self, step: &dyn Fn(MigrationStep)) -> Result<Linked, String> {
        let path = self.env_path();
        let mut journal = match self.journal() {
            Some(existing) if existing.status != MigrationStatus::Done => existing,
            _ => migration::Journal::fresh(),
        };
        if journal.status == MigrationStatus::AwaitingLink
            && let Some(linked) = journal.linked.clone()
        {
            return Ok(linked);
        }
        if journal.shim.is_none() {
            let target = shim::choose(&self.user_path(), &self.home, None);
            journal.shim = Some(target.to_string_lossy().into_owned());
        }
        journal.status = MigrationStatus::Running;
        journal.error = None;
        self.save_journal(&journal)?;
        let mut linked = journal.linked.clone();
        for step_kind in MigrationStep::ALL {
            if journal.marks(step_kind) {
                continue;
            }
            journal.status = MigrationStatus::Running;
            journal.step = Some(step_kind);
            journal.error = None;
            self.save_journal(&journal)?;
            step(step_kind);
            match self.migration_step(&path, step_kind, &mut linked, &journal) {
                Ok(()) => {
                    journal.mark(step_kind);
                    journal.linked = linked.clone();
                    journal.step = None;
                    self.save_journal(&journal)?;
                }
                Err(error) => {
                    journal.status = MigrationStatus::Failed;
                    journal.step = Some(step_kind);
                    journal.error = Some(error.clone());
                    let _ = self.save_journal(&journal);
                    return Err(error);
                }
            }
        }
        let linked = linked.ok_or("The gots CLI migrated but linked nothing.")?;
        journal.status = MigrationStatus::AwaitingLink;
        journal.step = None;
        journal.error = None;
        journal.linked = Some(linked.clone());
        self.save_journal(&journal)?;
        node::prune(&self.node_root(), &self.pin);
        Ok(linked)
    }

    fn migration_step(
        &self,
        path: &str,
        step: MigrationStep,
        linked: &mut Option<Linked>,
        journal: &migration::Journal,
    ) -> Result<(), String> {
        match step {
            MigrationStep::Node => {
                node::ensure(
                    &self.node_root(),
                    &self.pin,
                    &*self.fetch,
                    &*self.run,
                    &self.tar,
                )?;
            }
            MigrationStep::Cli => {
                copy::ensure(&self.bundled_cli, &self.cli_dir())?;
            }
            MigrationStep::Link => {
                let url = self.migration_url(path);
                let out = self.gots(
                    path,
                    &["link", "--url", &url, "--yes", "--json"],
                    Duration::from_secs(60),
                )?;
                *linked = Some(parse_link(&out.stdout)?);
            }
            MigrationStep::Service => {
                self.gots(path, &["service", "install"], Duration::from_secs(60))?;
                self.wait_until_running()?;
            }
            MigrationStep::Uninstall => self.uninstall_external(path)?,
            MigrationStep::Path => {
                let recorded = journal.shim.as_deref().map(PathBuf::from);
                self.write_shim(path, recorded.as_deref())?;
            }
        }
        Ok(())
    }

    /// The address a migration links at: Tailscale's when it already serves the CLI there, else
    /// loopback, so a migration never changes what Tailscale serves.
    fn migration_url(&self, path: &str) -> String {
        match self.tailscale(path) {
            Some((_, state)) if state.port == PortState::Ours => state.address,
            _ => LOCAL_URL.to_string(),
        }
    }

    /// Removes the old npm package when `gots` came from one; a checkout or npx copy stays.
    fn uninstall_external(&self, path: &str) -> Result<(), String> {
        let Some(gots) = shell_path::find(path, "gots") else {
            return Ok(());
        };
        if !shim::is_npm_package(&gots) {
            return Ok(());
        }
        let npm = shell_path::find(path, "npm").ok_or(
            "npm isn’t on your PATH, so the old gots CLI couldn’t be removed. Fix npm, then try again.",
        )?;
        let out = self.run.run(
            &npm,
            &["uninstall", "-g", "@hermesgots/cli"],
            &[("PATH", path)],
            Duration::from_secs(120),
        )?;
        if out.status != 0 {
            return Err(format!(
                "The old gots CLI couldn’t be removed: {}",
                said(&out)
            ));
        }
        Ok(())
    }

    fn write_shim(&self, path: &str, recorded: Option<&Path>) -> Result<(PathBuf, bool), String> {
        let target = shim::choose(path, &self.home, recorded);
        let entry = self.cli_dir().join("dist").join("main.js");
        let changed = shim::write(&self.node_bin(), &entry, &target)?;
        Ok((target, changed))
    }

    /// The page finished linking the migration's address and key: this Mac is now a host.
    pub fn migration_done(&self) -> Result<(), String> {
        let mut journal = self
            .journal()
            .ok_or("There is no migration to finish.")?;
        if journal.status != MigrationStatus::AwaitingLink {
            return Err("The migration hasn’t finished yet.".into());
        }
        let linked = journal
            .linked
            .clone()
            .ok_or("The migration has no address to link.")?;
        self.save(&Saved {
            url: linked.url.clone(),
            tailscale: linked.url.starts_with("https://"),
            shim: journal.shim.clone(),
        })?;
        journal.status = MigrationStatus::Done;
        journal.step = None;
        journal.error = None;
        journal.linked = None;
        self.save_journal(&journal)
    }

    /// Has Serve carry the CLI on its spare port, unless it already does. Never replaces what
    /// something else serves there.
    fn serve(&self, path: &str) -> Result<String, String> {
        let Some((bin, state)) = self.tailscale(path) else {
            return Err("Tailscale isn’t connected on this Mac.".into());
        };
        match state.port {
            PortState::Ours => {}
            PortState::Other => {
                return Err(format!(
                    "Tailscale already serves something else on port {}. Free it, or set up this Mac for itself only.",
                    tailscale::SERVE_PORT
                ));
            }
            PortState::Free => {
                let https = format!("--https={}", tailscale::SERVE_PORT);
                let out = self.run.run(
                    &bin,
                    &["serve", "--bg", &https, tailscale::TARGET],
                    &[],
                    Duration::from_secs(60),
                )?;
                if out.status != 0 {
                    return Err(format!("Tailscale Serve refused: {}", said(&out)));
                }
            }
        }
        Ok(state.address)
    }

    fn wait_until_running(&self) -> Result<(), String> {
        let started = Instant::now();
        loop {
            if self.running() {
                return Ok(());
            }
            if started.elapsed() >= self.health_wait {
                return Err("The gots CLI was installed but didn’t start. `gots logs` in a terminal may say why.".into());
            }
            thread::sleep(Duration::from_millis(250));
        }
    }

    /// Starts, stops or restarts the background service.
    pub fn service(&self, action: Action) -> Result<(), String> {
        let path = self.env_path();
        let timeout = Duration::from_secs(60);
        match action {
            Action::Start => self.gots(&path, &["service", "start"], timeout).map(|_| ()),
            Action::Stop => self.gots(&path, &["service", "stop"], timeout).map(|_| ()),
            // Installing again reloads and restarts it (`cli/src/service/manager.ts`).
            Action::Restart => self
                .gots(&path, &["service", "install"], timeout)
                .map(|_| ()),
        }
    }

    /// Lets the bots reach a folder, as `gots project add` does. Answers the CLI's own line.
    pub fn add_project(&self, folder: &Path) -> Result<String, String> {
        let path = self.env_path();
        let folder = folder.to_string_lossy().into_owned();
        let out = self.gots(&path, &["project", "add", &folder], Duration::from_secs(60))?;
        Ok(out
            .stdout
            .lines()
            .next()
            .unwrap_or_default()
            .trim()
            .to_string())
    }

    /// At launch: a Mac set up as a host gets the CLI and Node this build carries, and its service
    /// restarted onto them. Answers whether anything changed.
    pub fn refresh(&self) -> Result<bool, String> {
        let resumed = match self.journal() {
            Some(journal) if journal.status == MigrationStatus::Running => {
                self.migrate(&|_| {})?;
                true
            }
            _ => false,
        };
        if self.saved().is_none() {
            return Ok(resumed);
        }
        let node_was = self.node_bin().is_file();
        node::ensure(
            &self.node_root(),
            &self.pin,
            &*self.fetch,
            &*self.run,
            &self.tar,
        )?;
        let copied = copy::ensure(&self.bundled_cli, &self.cli_dir())?;
        let saved = self.saved();
        let shim_changed = match saved.as_ref().and_then(|saved| saved.shim.as_deref()) {
            Some(target) => {
                self.write_shim(&self.user_path(), Some(Path::new(target)))?.1
            }
            None => false,
        };
        if !copied && node_was && !shim_changed {
            return Ok(resumed);
        }
        let path = self.env_path();
        self.gots(&path, &["service", "install"], Duration::from_secs(60))?;
        node::prune(&self.node_root(), &self.pin);
        Ok(true)
    }
}

/// The address and key `gots link --json` printed.
fn parse_link(stdout: &str) -> Result<Linked, String> {
    stdout
        .lines()
        .rev()
        .find_map(|line| serde_json::from_str::<Linked>(line.trim()).ok())
        .filter(|linked| !linked.url.is_empty() && !linked.key.is_empty())
        .ok_or_else(|| "The gots CLI linked but printed no address and key.".into())
}

/// A program's own first words on why it refused.
fn said(out: &Output) -> String {
    out.stderr
        .lines()
        .chain(out.stdout.lines())
        .map(|line| line.trim().trim_start_matches("Error: "))
        .find(|line| !line.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("It stopped with code {}.", out.status))
}

#[cfg(test)]
mod tests;