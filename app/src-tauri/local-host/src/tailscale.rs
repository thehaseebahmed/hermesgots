//! Tailscale, where the Mac has it: the address a phone on the same tailnet reaches this Mac at,
//! and Tailscale Serve on one spare port carrying HTTPS to the CLI's loopback port. The CLI never
//! listens beyond 127.0.0.1 (`cli/AGENTS.md`), so this is the one way the Mac's bots reach a phone
//! without the user setting up a tunnel themselves.

use serde::Serialize;
use serde_json::Value;

/// The port Serve listens on: a spare one, so whatever the Mac already serves on 443 is left alone.
pub const SERVE_PORT: u16 = 8443;
/// What Serve hands each request to: the CLI's loopback port.
pub const TARGET: &str = "http://127.0.0.1:8765";

/// Who holds the Serve port.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PortState {
    /// Nothing: the app may serve the CLI there.
    Free,
    /// The CLI already, from an earlier setup or the user's own `tailscale serve`.
    Ours,
    /// Something else, which the app never replaces.
    Other,
}

/// This Mac's MagicDNS name from `tailscale status --json`, while Tailscale is connected.
pub fn dns_name(status_json: &str) -> Option<String> {
    let status: Value = serde_json::from_str(status_json).ok()?;
    if status.get("BackendState")?.as_str()? != "Running" {
        return None;
    }
    let name = status.get("Self")?.get("DNSName")?.as_str()?;
    let name = name.trim_end_matches('.');
    (!name.is_empty()).then(|| name.to_string())
}

/// Who holds `SERVE_PORT`, from `tailscale serve status --json`.
pub fn port_state(serve_json: &str) -> PortState {
    let Ok(config) = serde_json::from_str::<Value>(serve_json) else {
        // An empty answer is what an older Tailscale prints with nothing served.
        return if serve_json.trim().is_empty() {
            PortState::Free
        } else {
            PortState::Other
        };
    };
    let port = SERVE_PORT.to_string();
    let suffix = format!(":{port}");
    let web = config
        .get("Web")
        .and_then(Value::as_object)
        .into_iter()
        .flatten()
        .find(|(host, _)| host.ends_with(&suffix));
    if let Some((_, site)) = web {
        let handlers = site.get("Handlers").and_then(Value::as_object);
        let only_ours = handlers.is_some_and(|handlers| {
            !handlers.is_empty()
                && handlers.iter().all(|(path, handler)| {
                    path == "/"
                        && handler
                            .get("Proxy")
                            .and_then(Value::as_str)
                            .is_some_and(is_target)
                })
        });
        return if only_ours {
            PortState::Ours
        } else {
            PortState::Other
        };
    }
    let tcp_taken = config
        .get("TCP")
        .and_then(Value::as_object)
        .is_some_and(|tcp| tcp.contains_key(&port));
    if tcp_taken {
        PortState::Other
    } else {
        PortState::Free
    }
}

fn is_target(proxy: &str) -> bool {
    let proxy = proxy.trim_end_matches('/');
    [
        TARGET,
        "http://localhost:8765",
        "127.0.0.1:8765",
        "localhost:8765",
        "8765",
    ]
    .contains(&proxy)
}

/// The address the CLI is linked at once Serve carries it.
pub fn address(dns_name: &str) -> String {
    format!("https://{dns_name}:{SERVE_PORT}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_name_only_while_connected() {
        let running = r#"{"BackendState":"Running","Self":{"DNSName":"mac.tail1234.ts.net."}}"#;
        assert_eq!(dns_name(running).as_deref(), Some("mac.tail1234.ts.net"));
        let stopped = r#"{"BackendState":"Stopped","Self":{"DNSName":"mac.tail1234.ts.net."}}"#;
        assert_eq!(dns_name(stopped), None);
        assert_eq!(dns_name("not json"), None);
    }

    #[test]
    fn tells_a_free_port_from_ours_and_someone_elses() {
        assert_eq!(port_state("{}"), PortState::Free);
        assert_eq!(port_state(""), PortState::Free);
        let ours = r#"{"TCP":{"8443":{"HTTPS":true}},"Web":{"mac.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8765"}}}}}"#;
        assert_eq!(port_state(ours), PortState::Ours);
        let other = r#"{"TCP":{"8443":{"HTTPS":true}},"Web":{"mac.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:3000"}}}}}"#;
        assert_eq!(port_state(other), PortState::Other);
        let more = r#"{"Web":{"mac.ts.net:8443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8765"},"/files":{"Path":"/tmp"}}}}}"#;
        assert_eq!(
            port_state(more),
            PortState::Other,
            "a second handler isn't ours to replace"
        );
        let tcp = r#"{"TCP":{"8443":{"TCPForward":"127.0.0.1:22"}}}"#;
        assert_eq!(port_state(tcp), PortState::Other);
        let elsewhere = r#"{"TCP":{"443":{"HTTPS":true}},"Web":{"mac.ts.net:443":{"Handlers":{"/":{"Proxy":"http://127.0.0.1:8642"}}}}}"#;
        assert_eq!(
            port_state(elsewhere),
            PortState::Free,
            "443 is left as it is"
        );
    }
}
