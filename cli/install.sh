#!/usr/bin/env bash
# Installs the gots CLI in one line:
#
#   curl -fsSL https://raw.githubusercontent.com/thehaseebahmed/hermesgots/main/cli/install.sh | bash
#
# It checks Node, npm and git, then installs gots globally the way `gots update` does: from npm
# once @hermesgots/cli is published there, until then by packing the repository from GitHub and
# installing that file. GOTS_REF=<branch, tag or commit> installs that ref from GitHub instead.
# Running it again installs over the copy that is there, so it is safe to repeat.
#
# Everything runs inside main(), called on the last line, so a download cut short runs nothing.
# It keeps to bash 3.2, the one macOS ships.

set -euo pipefail

REPO="thehaseebahmed/hermesgots"
PACKAGE="@hermesgots/cli"
MIN_NODE="22.12.0"

say() { printf '%s\n' "$*"; }
fail() {
  printf 'gots install: %s\n' "$*" >&2
  exit 1
}

# True when version $1 is at least version $2 (both x.y.z).
version_at_least() {
  local IFS=.
  local -a have=($1) want=($2)
  local i
  for i in 0 1 2; do
    local h=${have[i]:-0} w=${want[i]:-0}
    h=${h%%[!0-9]*}
    w=${w%%[!0-9]*}
    if ((10#${h:-0} > 10#${w:-0})); then return 0; fi
    if ((10#${h:-0} < 10#${w:-0})); then return 1; fi
  done
  return 0
}

check_prerequisites() {
  case "$(uname -s)" in
    Linux | Darwin) ;;
    *) fail "gots runs on Linux and macOS only." ;;
  esac
  command -v node >/dev/null 2>&1 ||
    fail "Node.js $MIN_NODE or newer is needed: https://nodejs.org/en/download"
  local node_version
  node_version=$(node -p 'process.versions.node')
  version_at_least "$node_version" "$MIN_NODE" ||
    fail "gots needs Node.js $MIN_NODE or newer, and this is $node_version: https://nodejs.org/en/download"
  command -v npm >/dev/null 2>&1 || fail "npm is needed; it comes with Node.js."
  command -v git >/dev/null 2>&1 ||
    fail "git is needed, to install from GitHub and for gots's worktrees."
}

# npm installs global packages under its prefix; without write access there, `npm install -g`
# fails halfway. Say how to fix it rather than reach for sudo.
check_global_prefix() {
  local prefix
  prefix=$(npm prefix -g)
  # npm names a configured prefix before it exists and creates it on the first install, as after
  # `npm config set prefix ~/.npm-global`; make it now so the test below sees the real folder.
  mkdir -p "$prefix" 2>/dev/null || true
  local target="$prefix"
  [ -d "$prefix/lib" ] && target="$prefix/lib"
  if [ ! -w "$target" ]; then
    fail "npm installs global packages under $prefix, which this user can't write to.
Point npm at a folder of your own, then run this again:
  npm config set prefix \"\$HOME/.npm-global\"
  export PATH=\"\$HOME/.npm-global/bin:\$PATH\"   # and add this line to your shell profile
Or use a Node version manager such as nvm or fnm, which installs into your home folder."
  fi
}

# git without inherited GIT_* variables, which could point it at another repository.
git_clean() {
  (
    local name
    for name in $(compgen -e); do
      case "$name" in GIT_*) unset "$name" ;; esac
    done
    git "$@"
  )
}

# The commit a ref names now, so the pack builds exactly it and the install can record it: npm
# fetches a GitHub source as a tarball, so that build has no git to ask.
resolve_ref() {
  local ref="${1:-HEAD}"
  if [[ "$ref" =~ ^[0-9a-fA-F]{40}$ ]]; then
    printf '%s\n' "$ref" | tr 'A-F' 'a-f'
    return
  fi
  local refs
  refs=$(git_clean ls-remote "https://github.com/$REPO.git" "$ref" 2>/dev/null) || return 0
  local name
  for name in HEAD "refs/heads/$ref" "refs/tags/$ref^{}" "refs/tags/$ref"; do
    awk -v want="$name" '$2 == want { print $1; exit }' <<<"$refs" | grep . && return
  done
  return 0
}

install_from_npm() {
  local version="$1"
  say "Installing $PACKAGE@$version from npm…"
  npm install -g "$PACKAGE@$version"
}

install_from_github() {
  local ref="${GOTS_REF:-}"
  local commit
  commit=$(resolve_ref "$ref")
  local source="github:$REPO${ref:+#$ref}"
  [ -n "$commit" ] && source="github:$REPO#$commit"

  local dir
  dir=$(mktemp -d "${TMPDIR:-/tmp}/gots-install.XXXXXX")
  # shellcheck disable=SC2064 # expand now: the folder is known here and the trap runs later.
  trap "rm -rf '$dir'" EXIT

  say "Building gots from GitHub $REPO${ref:+#$ref}…"
  # npm 12 refuses a git source without --allow-git, and only `all` covers a pack target.
  npm pack --allow-git=all "$source" --pack-destination "$dir" >"$dir/pack.log" 2>&1 || {
    tail -n 20 "$dir/pack.log" >&2
    fail "npm couldn't build gots from $source."
  }
  local file
  file=$(find "$dir" -maxdepth 1 -name '*.tgz' | head -n 1)
  [ -n "$file" ] || fail "npm pack made no package file."

  say "Installing it…"
  # The package file carries its build, so its prepare script has nothing to do; npm 12 would
  # otherwise warn that it blocked it.
  npm install -g --ignore-scripts "$file"

  # Record the commit where the build couldn't, for `gots --version`.
  if [ -n "$commit" ]; then
    local info
    info="$(npm root -g)/$PACKAGE/cli/dist/build-info.json"
    if [ -f "$info" ]; then
      node -e '
        const fs = require("node:fs")
        const [file, sha] = process.argv.slice(1)
        const info = JSON.parse(fs.readFileSync(file, "utf8"))
        if (!info.commit) fs.writeFileSync(file, JSON.stringify({ ...info, commit: sha.slice(0, 7) }) + "\n")
      ' "$info" "$commit" || true
    fi
  fi
}

service_installed() {
  [ -f "$HOME/.config/systemd/user/gots.service" ] ||
    [ -f "$HOME/Library/LaunchAgents/dev.hermesgots.cli.plist" ]
}

print_next_steps() {
  local bin
  bin="$(npm prefix -g)/bin"
  if ! command -v gots >/dev/null 2>&1; then
    say ""
    say "gots is installed in $bin, which isn't on your PATH. Add it to your shell profile:"
    say "  export PATH=\"$bin:\$PATH\""
  fi
  say ""
  if "$bin/gots" --version >/dev/null 2>&1; then
    "$bin/gots" --version
  else
    say "gots is installed."
  fi
  if service_installed; then
    say ""
    say "A background service is installed. Run 'gots service install' to restart it on this copy."
  fi
  cat <<'EOF'

Next steps:
  1. Sign in to Claude Code once:     claude
  2. Expose gots over HTTPS, for example with Tailscale on a spare port:
       tailscale serve --bg --https=8443 http://127.0.0.1:8765
  3. Link it, with the address your phone reaches:
       gots link --url https://<machine>.<tailnet>.ts.net:8443
     then scan the QR code in Gots.
  4. Keep it running in the background:  gots service install
  5. Let the app reach a folder:         gots project add /path/to/repo

Later, 'gots update' installs the newest version and 'gots doctor' checks the setup.
EOF
}

main() {
  check_prerequisites
  check_global_prefix
  local published=""
  if [ -z "${GOTS_REF:-}" ]; then
    published=$(npm view "$PACKAGE" version 2>/dev/null || true)
  fi
  if [ -n "$published" ]; then
    install_from_npm "$published"
  else
    install_from_github
  fi
  print_next_steps
}

main "$@"
