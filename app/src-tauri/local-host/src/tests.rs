//! The host's setup run against stand-ins for the Mac's programs and the network: a login shell that
//! prints a `PATH`, a Node archive made here and checked by its hash, a CLI that answers its link,
//! and Tailscale in each state its port can be in. The archive is unpacked by the real `tar`.

use std::cell::RefCell;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Mutex;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use super::*;

static COUNTER: OnceLock<Mutex<u32>> = OnceLock::new();

fn temp_dir() -> PathBuf {
    let mut n = COUNTER.get_or_init(|| Mutex::new(0)).lock().unwrap();
    *n += 1;
    let dir = std::env::temp_dir().join(format!("gots-local-host-{}-{}", std::process::id(), n));
    let _ = fs::remove_dir_all(&dir);
    fs::create_dir_all(&dir).unwrap();
    dir
}

fn executable(path: &Path) {
    fs::write(path, "#!/bin/sh\n").unwrap();
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(path, fs::Permissions::from_mode(0o755)).unwrap();
    }
}

/// What the stand-in programs answer, and every call they were asked.
struct World {
    login_path: String,
    tailscale_status: String,
    serve_status: String,
    serve_refuses: bool,
    service_refuses: AtomicBool,
    calls: Mutex<Vec<Vec<String>>>,
    up: Arc<AtomicBool>,
}

struct FakeRun(Arc<World>);

impl Run for FakeRun {
    fn run(
        &self,
        program: &Path,
        args: &[&str],
        env: &[(&str, &str)],
        timeout: Duration,
    ) -> Result<Output, String> {
        let name = program.file_name().unwrap().to_string_lossy().into_owned();
        let mut call = vec![name.clone()];
        call.extend(args.iter().map(|arg| arg.to_string()));
        if let Some((_, path)) = env.iter().find(|(key, _)| *key == "PATH") {
            call.push(format!("PATH={path}"));
        }
        self.0.calls.lock().unwrap().push(call);
        let ok = |stdout: &str| {
            Ok(Output {
                status: 0,
                stdout: stdout.into(),
                stderr: String::new(),
            })
        };
        match name.as_str() {
            "sh" => ok(&format!(
                "motd\n__GOTS_PATH__{}__GOTS_PATH__",
                self.0.login_path
            )),
            "tar" => SystemRun.run(program, args, env, timeout),
            "tailscale" | "Tailscale" => match args {
                ["status", ..] => ok(&self.0.tailscale_status),
                ["serve", "status", ..] => ok(&self.0.serve_status),
                ["serve", "--bg", ..] if self.0.serve_refuses => Ok(Output {
                    status: 1,
                    stdout: String::new(),
                    stderr: "serve: HTTPS isn't enabled for this tailnet\n".into(),
                }),
                _ => ok(""),
            },
            "node" => match args.get(1).copied() {
                Some("link") => ok(&format!(
                    "{{\"url\":\"{}\",\"key\":\"k123\",\"deepLink\":\"gots://link\",\"profiles\":[]}}\n",
                    args[3]
                )),
                Some("service") if args.get(2).copied() == Some("install") => {
                    if self.0.service_refuses.load(Ordering::SeqCst) {
                        Ok(Output {
                            status: 1,
                            stdout: String::new(),
                            stderr: "launchctl bootstrap failed\n".into(),
                        })
                    } else {
                        self.0.up.store(true, Ordering::SeqCst);
                        ok("Installed and started dev.hermesgots.cli\n")
                    }
                }
                Some("service") => {
                    self.0.up.store(true, Ordering::SeqCst);
                    ok("Installed and started dev.hermesgots.cli\n")
                }
                Some("project") => ok("Added project app (p_1)\n  /code/app\n"),
                _ => ok(""),
            },
            "npm" => ok("removed 1 package\n"),
            other => Err(format!("unexpected program {other}")),
        }
    }
}

struct FakeFetch {
    archive: PathBuf,
    up: Arc<AtomicBool>,
    downloads: Arc<Mutex<u32>>,
}

impl Fetch for FakeFetch {
    fn download(&self, _url: &str, to: &Path, _max: u64) -> Result<(), String> {
        *self.downloads.lock().unwrap() += 1;
        fs::copy(&self.archive, to)
            .map(|_| ())
            .map_err(|error| error.to_string())
    }
    fn answers(&self, url: &str) -> bool {
        assert_eq!(url, "http://127.0.0.1:8765/health");
        self.up.load(Ordering::SeqCst)
    }
}

struct Rig {
    dir: PathBuf,
    world: Arc<World>,
    downloads: Arc<Mutex<u32>>,
    host: LocalHost,
}

impl Rig {
    fn calls(&self) -> Vec<Vec<String>> {
        self.world.calls.lock().unwrap().clone()
    }
    fn called(&self, program: &str, first: &str) -> Vec<Vec<String>> {
        self.calls()
            .into_iter()
            .filter(|call| call[0] == program && call.get(1).map(String::as_str) == Some(first))
            .collect()
    }
    fn downloads(&self) -> u32 {
        *self.downloads.lock().unwrap()
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum External {
    None,
    Npm,
    Npx,
    Checkout,
}

struct Options {
    claude: bool,
    tailscale: bool,
    serve_status: &'static str,
    serve_refuses: bool,
    service_refuses: bool,
    bad_hash: bool,
    external: External,
}

impl Default for Options {
    fn default() -> Self {
        Options {
            claude: true,
            tailscale: true,
            serve_status: "{}",
            serve_refuses: false,
            service_refuses: false,
            bad_hash: false,
            external: External::None,
        }
    }
}

fn rig(options: Options) -> Rig {
    let dir = temp_dir();
    // A Node archive as nodejs.org lays one out.
    let pack = dir.join("pack");
    fs::create_dir_all(pack.join("node-vtest-darwin-arm64/bin")).unwrap();
    executable(&pack.join("node-vtest-darwin-arm64/bin/node"));
    let archive = dir.join("node.tar.xz");
    let made = Command::new("tar")
        .args(["-cJf"])
        .arg(&archive)
        .arg("-C")
        .arg(&pack)
        .arg("node-vtest-darwin-arm64")
        .status()
        .unwrap();
    assert!(made.success());
    let sha = node::sha256_of(&archive);
    // The CLI the bundle carries.
    let bundled = dir.join("bundle/cli");
    fs::create_dir_all(bundled.join("dist")).unwrap();
    fs::create_dir_all(bundled.join("node_modules/.bin")).unwrap();
    fs::write(bundled.join("dist/main.js"), "// gots\n").unwrap();
    fs::write(
        bundled.join("dist/build-info.json"),
        r#"{"version":"0.1.0","commit":"abc1234","builtAt":"2026-12-26T00:00:00.000Z"}"#,
    )
    .unwrap();
    #[cfg(unix)]
    std::os::unix::fs::symlink(
        "../qrcode/bin/qrcode",
        bundled.join("node_modules/.bin/qrcode"),
    )
    .unwrap();
    // The user's own programs.
    let bin = dir.join("bin");
    fs::create_dir_all(&bin).unwrap();
    if options.claude {
        executable(&bin.join("claude"));
    }
    if options.tailscale {
        executable(&bin.join("tailscale"));
    }
    match options.external {
        External::None => {}
        External::Npm => {
            let entry = dir.join("lib/node_modules/@hermesgots/cli/cli/dist/main.js");
            fs::create_dir_all(entry.parent().unwrap()).unwrap();
            executable(&entry);
            #[cfg(unix)]
            std::os::unix::fs::symlink(&entry, bin.join("gots")).unwrap();
        }
        External::Npx => {
            let entry = dir.join("_npx/abc/node_modules/@hermesgots/cli/cli/dist/main.js");
            fs::create_dir_all(entry.parent().unwrap()).unwrap();
            executable(&entry);
            #[cfg(unix)]
            std::os::unix::fs::symlink(&entry, bin.join("gots")).unwrap();
        }
        External::Checkout => {
            let entry = dir.join("checkout/cli/dist/main.js");
            fs::create_dir_all(entry.parent().unwrap()).unwrap();
            executable(&entry);
            #[cfg(unix)]
            std::os::unix::fs::symlink(&entry, bin.join("gots")).unwrap();
        }
    }
    let up = Arc::new(AtomicBool::new(false));
    let downloads = Arc::new(Mutex::new(0));
    let world = Arc::new(World {
        login_path: format!("{}:/usr/bin", bin.display()),
        tailscale_status: r#"{"BackendState":"Running","Self":{"DNSName":"mac.tail1234.ts.net."}}"#
            .into(),
        serve_status: options.serve_status.into(),
        serve_refuses: options.serve_refuses,
        service_refuses: AtomicBool::new(options.service_refuses),
        calls: Mutex::new(Vec::new()),
        up: up.clone(),
    });
    let host = LocalHost {
        data_dir: dir.join("support"),
        bundled_cli: bundled,
        home: dir.join("home"),
        shell: PathBuf::from("/bin/sh"),
        tar: PathBuf::from("tar"),
        pin: NodePin {
            url: "https://nodejs.org/dist/vtest/node-vtest-darwin-arm64.tar.xz".into(),
            sha256: if options.bad_hash {
                "0".repeat(64)
            } else {
                sha
            },
            folder: "node-vtest-darwin-arm64".into(),
        },
        tailscale_app: dir.join("no-such-app"),
        run: Box::new(FakeRun(world.clone())),
        fetch: Box::new(FakeFetch {
            archive,
            up,
            downloads: downloads.clone(),
        }),
        health_wait: Duration::from_secs(2),
    };
    Rig {
        dir,
        world,
        downloads,
        host,
    }
}

#[test]
fn sets_up_this_mac_on_its_tailscale_address() {
    let rig = rig(Options::default());
    let steps = RefCell::new(Vec::new());
    let linked = rig
        .host
        .setup(true, &|step| steps.borrow_mut().push(step))
        .unwrap();
    assert_eq!(
        linked,
        Linked {
            url: "https://mac.tail1234.ts.net:8443".into(),
            key: "k123".into()
        }
    );
    assert_eq!(
        steps.into_inner(),
        vec![
            Step::Node,
            Step::Cli,
            Step::Tailscale,
            Step::Link,
            Step::Service
        ]
    );
    // Node unpacked from the checked archive, the CLI copied with its links kept.
    let support = rig.dir.join("support");
    assert!(
        support
            .join("node/node-vtest-darwin-arm64/bin/node")
            .is_file()
    );
    assert!(support.join("cli/current/dist/main.js").is_file());
    #[cfg(unix)]
    assert!(
        fs::symlink_metadata(support.join("cli/current/node_modules/.bin/qrcode"))
            .unwrap()
            .file_type()
            .is_symlink()
    );
    // Serve on the spare port, then the CLI's own link and service, on the app's Node with the
    // user's PATH behind it.
    let serve = rig.called("tailscale", "serve");
    assert!(
        serve
            .iter()
            .any(|call| call[1..] == ["serve", "--bg", "--https=8443", "http://127.0.0.1:8765"])
    );
    let calls = rig.calls();
    let link = calls
        .iter()
        .find(|call| call[0] == "node" && call.get(2).map(String::as_str) == Some("link"))
        .unwrap();
    assert!(link[1].ends_with("cli/current/dist/main.js"));
    assert_eq!(
        link[2..7],
        [
            "link",
            "--url",
            "https://mac.tail1234.ts.net:8443",
            "--yes",
            "--json"
        ]
    );
    let path = link.last().unwrap();
    assert!(path.starts_with(&format!(
        "PATH={}",
        support.join("node/node-vtest-darwin-arm64/bin").display()
    )));
    assert!(path.contains(&rig.dir.join("bin").display().to_string()));
    assert!(
        path.contains("/opt/homebrew/bin"),
        "the usual folders come after"
    );
    assert!(
        calls
            .iter()
            .any(|call| call[0] == "node" && call[2..4] == ["service", "install"])
    );
    assert_eq!(
        rig.host.saved(),
        Some(Saved {
            url: "https://mac.tail1234.ts.net:8443".into(),
            tailscale: true,
            shim: Some(rig.dir.join("bin/gots").to_string_lossy().into_owned()),
        })
    );
    let state = rig.host.state();
    assert!(state.set_up && state.running && state.claude);
    assert_eq!(state.version.as_deref(), Some("v0.1.0 · abc1234"));
}

#[test]
fn a_launch_restores_the_gots_shim() {
    let rig = rig(Options::default());
    rig.host.setup(false, &|_| {}).unwrap();
    let shim = rig.dir.join("bin/gots");
    assert!(shim.is_file());
    fs::remove_file(&shim).unwrap();
    assert!(rig.host.refresh().unwrap(), "the launch reports the shim work");
    assert!(
        fs::read_to_string(&shim)
            .unwrap()
            .contains("support/node/node-vtest-darwin-arm64/bin/node"),
        "the shim points at the app's Node again"
    );
}

#[test]
fn keeps_serve_that_already_carries_the_cli() {
    let rig = rig(Options {
        serve_status: r#"{"TCP":{"8443":{"HTTPS":true}},"Web":{"mac.tail1234.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8765"}}}}}"#,
        ..Options::default()
    });
    rig.host.setup(true, &|_| {}).unwrap();
    assert!(
        rig.called("tailscale", "serve")
            .iter()
            .all(|call| call[2] == "status"),
        "nothing new is served"
    );
}

#[test]
fn never_replaces_what_else_is_served_on_the_port() {
    let rig = rig(Options {
        serve_status: r#"{"Web":{"mac.tail1234.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}}}"#,
        ..Options::default()
    });
    let error = rig.host.setup(true, &|_| {}).unwrap_err();
    assert!(error.contains("port 8443"), "{error}");
    assert!(rig.calls().iter().all(|call| call[0] != "node"));
    assert!(rig.host.saved().is_none());
}

#[test]
fn says_what_serve_said_when_it_refuses() {
    let rig = rig(Options {
        serve_refuses: true,
        ..Options::default()
    });
    let error = rig.host.setup(true, &|_| {}).unwrap_err();
    assert!(error.contains("HTTPS isn't enabled"), "{error}");
    assert!(rig.host.saved().is_none());
}

#[test]
fn links_on_loopback_without_tailscale() {
    let rig = rig(Options {
        tailscale: false,
        ..Options::default()
    });
    assert_eq!(rig.host.state().tailscale, None);
    let linked = rig.host.setup(false, &|_| {}).unwrap();
    assert_eq!(linked.url, "http://127.0.0.1:8765");
    assert!(rig.called("tailscale", "serve").is_empty());
}

#[test]
fn asks_for_claude_code_before_anything_is_downloaded() {
    let rig = rig(Options {
        claude: false,
        ..Options::default()
    });
    let error = rig.host.setup(false, &|_| {}).unwrap_err();
    assert!(error.contains("Claude Code"), "{error}");
    assert_eq!(rig.downloads(), 0);
    assert!(!rig.host.state().claude);
}

#[test]
fn refuses_a_node_download_that_misses_its_hash() {
    let rig = rig(Options {
        bad_hash: true,
        ..Options::default()
    });
    let error = rig.host.setup(false, &|_| {}).unwrap_err();
    assert!(error.contains("checksum"), "{error}");
    let node = rig.dir.join("support/node");
    let left: Vec<_> = fs::read_dir(&node).unwrap().flatten().collect();
    assert!(left.is_empty(), "nothing of it is kept: {left:?}");
}

#[test]
fn a_launch_moves_the_service_onto_a_new_build_only() {
    let rig = rig(Options::default());
    assert!(
        !rig.host.refresh().unwrap(),
        "a Mac never set up is left alone"
    );
    rig.host.setup(false, &|_| {}).unwrap();
    let installs = || {
        rig.calls()
            .iter()
            .filter(|call| call[0] == "node" && call[2..4] == ["service", "install"])
            .count()
    };
    assert_eq!(installs(), 1);
    assert!(
        !rig.host.refresh().unwrap(),
        "the same build changes nothing"
    );
    assert_eq!(installs(), 1);
    fs::write(
        rig.host.bundled_cli.join("dist/build-info.json"),
        r#"{"version":"0.1.1","commit":"def5678","builtAt":"2026-12-27T00:00:00.000Z"}"#,
    )
    .unwrap();
    assert!(rig.host.refresh().unwrap());
    assert_eq!(
        installs(),
        2,
        "the service is reinstalled onto the new copy"
    );
    assert_eq!(
        rig.host.state().version.as_deref(),
        Some("v0.1.1 · def5678")
    );
    assert_eq!(rig.downloads(), 1, "Node is downloaded once");
}

#[test]
fn service_actions_and_projects_run_the_clis_own_commands() {
    let rig = rig(Options::default());
    rig.host.setup(false, &|_| {}).unwrap();
    rig.host.service(Action::Stop).unwrap();
    rig.host.service(Action::Start).unwrap();
    rig.host.service(Action::Restart).unwrap();
    let said = rig.host.add_project(Path::new("/code/app")).unwrap();
    assert_eq!(said, "Added project app (p_1)");
    let commands: Vec<Vec<String>> = rig
        .calls()
        .into_iter()
        .filter(|call| call[0] == "node")
        .map(|call| call[2..call.len() - 1].to_vec())
        .collect();
    assert_eq!(
        commands[2..],
        [
            vec!["service".to_string(), "stop".into()],
            vec!["service".into(), "start".into()],
            vec!["service".into(), "install".into()],
            vec!["project".into(), "add".into(), "/code/app".into()],
        ]
    );
}

#[test]
fn reads_the_link_line_and_the_clis_own_refusal() {
    assert_eq!(
        parse_link("Note: something\n{\"url\":\"http://127.0.0.1:8765\",\"key\":\"abc\"}\n")
            .unwrap(),
        Linked {
            url: "http://127.0.0.1:8765".into(),
            key: "abc".into()
        }
    );
    assert!(parse_link("Host URL: x\n").is_err());
    let refused = Output {
        status: 2,
        stdout: String::new(),
        stderr: "\nError: No supported agent found on PATH.\n".into(),
    };
    assert_eq!(said(&refused), "No supported agent found on PATH.");
    assert_eq!(
        said(&Output {
            status: 3,
            ..Output::default()
        }),
        "It stopped with code 3."
    );
}

#[test]
fn pins_a_node_for_both_macs_and_none_elsewhere() {
    let arm = node_pin("aarch64").unwrap();
    assert_eq!(
        arm.url,
        format!("https://nodejs.org/dist/{NODE_VERSION}/node-{NODE_VERSION}-darwin-arm64.tar.xz")
    );
    assert_eq!(arm.sha256.len(), 64);
    let intel = node_pin("x86_64").unwrap();
    assert!(intel.folder.ends_with("darwin-x64"));
    assert_ne!(arm.sha256, intel.sha256);
    assert_eq!(node_pin("riscv64"), None);
}

fn journal(rig: &Rig) -> serde_json::Value {
    serde_json::from_slice(&fs::read(rig.dir.join("support/migration.json")).unwrap()).unwrap()
}

#[test]
fn a_fresh_setup_writes_a_gots_shim_on_path() {
    let rig = rig(Options::default());
    rig.host.setup(false, &|_| {}).unwrap();
    let shim = rig.dir.join("bin/gots");
    assert!(shim.is_file(), "the shim lands in the first writable PATH folder");
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_ne!(fs::metadata(&shim).unwrap().permissions().mode() & 0o111, 0);
    }
    let text = fs::read_to_string(&shim).unwrap();
    assert!(text.starts_with("#!/bin/sh\n"));
    assert!(text.contains("support/node/node-vtest-darwin-arm64/bin/node"));
    assert!(text.contains("support/cli/current/dist/main.js"));
    assert!(text.contains("\"$@\""));
}

#[test]
fn a_manually_installed_cli_migrates_to_the_apps_copy() {
    let rig = rig(Options {
        external: External::Npm,
        ..Options::default()
    });
    let steps = RefCell::new(Vec::new());
    let linked = rig
        .host
        .migrate(&|step| steps.borrow_mut().push(step))
        .unwrap();
    assert_eq!(linked.url, LOCAL_URL);
    assert_eq!(
        steps.into_inner(),
        vec![
            MigrationStep::Node,
            MigrationStep::Cli,
            MigrationStep::Link,
            MigrationStep::Service,
            MigrationStep::Uninstall,
            MigrationStep::Path
        ]
    );
    let npm = rig.called("npm", "uninstall");
    assert_eq!(npm.len(), 1);
    assert_eq!(npm[0][..4], ["npm", "uninstall", "-g", "@hermesgots/cli"]);
    let shim = rig.dir.join("bin/gots");
    assert!(
        !fs::symlink_metadata(&shim).unwrap().file_type().is_symlink(),
        "the old entry is replaced in place"
    );
    let text = fs::read_to_string(&shim).unwrap();
    assert!(text.contains("support/node/node-vtest-darwin-arm64/bin/node"));
    assert!(text.contains("support/cli/current/dist/main.js"));
    assert_eq!(journal(&rig)["status"], "awaiting_link");
    let state = rig.host.state();
    assert!(!state.set_up);
    let migration = state.migration.expect("the page sees the pending link");
    assert_eq!(migration.status, MigrationStatus::AwaitingLink);
    assert_eq!(migration.linked, Some(linked));
    rig.host.migration_done().unwrap();
    assert_eq!(journal(&rig)["status"], "done");
    let state = rig.host.state();
    assert!(state.set_up, "done makes this Mac a host");
    assert!(state.migration.is_none());
    assert_eq!(state.url.as_deref(), Some(LOCAL_URL));
}

#[test]
fn a_checkout_or_npx_cli_stays_in_place_and_its_gots_entry_is_replaced() {
    for external in [External::Checkout, External::Npx] {
        let rig = rig(Options {
            external,
            ..Options::default()
        });
        rig.host.migrate(&|_| {}).unwrap();
        assert!(
            rig.calls().iter().all(|call| call[0] != "npm"),
            "only an npm package is uninstalled"
        );
        let kept = if external == External::Checkout {
            rig.dir.join("checkout/cli/dist/main.js")
        } else {
            rig.dir
                .join("_npx/abc/node_modules/@hermesgots/cli/cli/dist/main.js")
        };
        assert!(kept.is_file(), "the checkout or npx copy stays");
        let shim = rig.dir.join("bin/gots");
        assert!(!fs::symlink_metadata(&shim).unwrap().file_type().is_symlink());
        assert!(fs::read_to_string(&shim)
            .unwrap()
            .contains("support/cli/current/dist/main.js"));
    }
}

#[test]
fn a_failed_step_keeps_its_error_and_retry_resumes_from_it() {
    let rig = rig(Options {
        external: External::Npm,
        service_refuses: true,
        ..Options::default()
    });
    let error = rig.host.migrate(&|_| {}).unwrap_err();
    assert!(error.contains("launchctl bootstrap failed"), "{error}");
    let failed = journal(&rig);
    assert_eq!(failed["status"], "failed");
    assert_eq!(failed["step"], "service");
    assert!(failed["error"]
        .as_str()
        .unwrap()
        .contains("launchctl bootstrap failed"));
    assert_eq!(
        failed["done"],
        serde_json::json!(["node", "cli", "link"])
    );
    rig.world.service_refuses.store(false, Ordering::SeqCst);
    rig.host.migrate(&|_| {}).unwrap();
    let node_step = |name: &str| {
        rig.calls()
            .into_iter()
            .filter(|call| call[0] == "node" && call.get(2).map(String::as_str) == Some(name))
            .count()
    };
    assert_eq!(node_step("link"), 1, "the link step is not repeated");
    assert_eq!(node_step("service"), 2, "the failed step is retried");
    assert_eq!(rig.downloads(), 1, "Node is downloaded once");
    assert_eq!(journal(&rig)["status"], "awaiting_link");
}

#[test]
fn a_launch_resumes_an_interrupted_migration_from_its_last_done_step() {
    let rig = rig(Options {
        external: External::Npm,
        ..Options::default()
    });
    rig.host.migrate(&|_| {}).unwrap();
    let mut done = journal(&rig);
    done["status"] = "running".into();
    done["linked"] = serde_json::Value::Null;
    done["done"] = serde_json::json!(["node", "cli"]);
    fs::write(
        rig.dir.join("support/migration.json"),
        serde_json::to_vec(&done).unwrap(),
    )
    .unwrap();
    // An interrupt before Uninstall left the old entry in place.
    let old = rig.dir.join("lib/node_modules/@hermesgots/cli/cli/dist/main.js");
    let _ = fs::remove_file(rig.dir.join("bin/gots"));
    #[cfg(unix)]
    std::os::unix::fs::symlink(&old, rig.dir.join("bin/gots")).unwrap();
    rig.world.calls.lock().unwrap().clear();
    assert!(rig.host.refresh().unwrap(), "the launch reports work done");
    let calls = rig.calls();
    let node_calls: Vec<_> = calls.iter().filter(|call| call[0] == "node").collect();
    assert!(
        node_calls[0][2..4] == ["link", "--url"],
        "resume starts at Link: {:?}",
        node_calls[0]
    );
    assert_eq!(
        calls
            .iter()
            .filter(|call| call[0] == "npm" && call.get(1).map(String::as_str) == Some("uninstall"))
            .count(),
        1,
        "steps already done are not repeated"
    );
    assert_eq!(journal(&rig)["status"], "awaiting_link");
    let state = rig.host.state();
    assert_eq!(
        state.migration.as_ref().map(|m| m.status),
        Some(MigrationStatus::AwaitingLink)
    );
    assert!(state.migration.unwrap().linked.is_some());
}