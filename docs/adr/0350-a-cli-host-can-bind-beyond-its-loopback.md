---
status: accepted
---

# A CLI host can bind beyond its loopback

ADR 0344 pinned `gots serve` to `127.0.0.1` and put an HTTPS proxy in front of it: Tailscale Serve,
Caddy, a tunnel. That covers a machine a browser can reach by a name, and it covers nothing else. A
service inside a container that never answers on the container's own interface has no port to
publish; a VM that is only reached by its own address has no proxy in front of it; a box on a LAN
with nothing installed on it has neither. The bind is the only thing standing between those hosts and
a working app, so it becomes a setting.

## Decision

1. **`GOTS_SERVE_HOST` names the address `gots serve` binds, and `127.0.0.1` is what an absent value
   means.** Every install that does not set it behaves exactly as it did. `0.0.0.0` binds every
   interface, `::` the IPv6 wildcard, and one address binds only that one.
2. **An address literal, never a name.** A hostname can resolve to an address the operator did not
   read, and what this setting is for — a wildcard, a LAN address — is an address. Anything else is
   refused, with one sentence naming what a value may be, by `serve`, `status`, `doctor` and
   `a2a show` alike.
3. **Everything that reads the bind reads this one value.** `status` and `doctor` ask `/health` at
   the address the service binds, mapping a wildcard to loopback since nothing connects to `0.0.0.0`
   portably, so a widened host is not reported as stopped. `a2a show` prints the addresses that bind
   accepts. `serve` prints a warning line when the bind is not loopback, naming what is exposed. And
   `gots service install` writes the value into the systemd unit or launchd plist, the way it already
   writes the installing shell's `PATH`, so an installed service does not fall back to loopback on
   the next boot; a loopback value writes no line, leaving an existing unit unchanged.
4. **The `Host` guard keeps its job and gains one list.** It still admits loopback and the linked
   address, and now also the addresses the bind answers on: every non-internal interface address for
   a wildcard, or the one address named. That list is addresses, never names — a page that rebinds a
   domain at this machine still sends that domain, which is what the guard refuses (the
   DNS-rebinding case it exists for), so a direct LAN or container request answers while a rebound
   name does not. The per-profile bearer key still gates every route but two: `/health` and the A2A
   agent card answer without one, since a peer reads a card before it holds a credential, and on a
   widened bind they answer whoever asks.
5. **An environment variable, not a flag.** `cli/AGENTS.md` refused a `--host` option, and a variable
   is what a shell, a systemd unit and a launchd plist can all carry; a flag would have to be threaded
   into the unit's `ExecStart` and would still leave `service install` the only way to persist it.

## Consequences

- A container, a VM or a LAN box can serve the app directly; every existing install is untouched and
  keeps the tunnel-and-proxy arrangement ADR 0344 describes.
- A widened bind puts the service's key check on the network: whoever can reach the address can
  attempt it, at 256 bits per profile and in constant time, and can read `/health` and any open A2A
  agent card without one. TLS is still the operator's, and the app
  already warns about a plain-http address in its link flow.
- The A2A door is served on the same listener, so it is reachable wherever the bind is; its peer
  token is what guards it, as before.
- A host linked at a loopback address and later widened keeps the link it has: a device reaches it
  through the tunnel, and a direct request answers the Host guard because the bind's own addresses
  are admitted.
