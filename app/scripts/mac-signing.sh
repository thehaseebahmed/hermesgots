#!/usr/bin/env bash
# Signs the Mac app with one certificate on every build, so macOS keeps a person's Accessibility and
# Input Monitoring grants across updates. Without it a build is only ad hoc signed, its signature
# changes on each build, and macOS forgets every grant while System Settings still shows it on.
#
# A self-signed certificate is enough for that: macOS ties a grant to the bundle's identifier and the
# certificate it was signed with, not to Apple's chain. It does not stop Gatekeeper asking on first
# open; a Developer ID and notarization do (docs/agents/desktop.md).
#
#   mac-signing.sh make <dir>   Makes the certificate once, on a Mac or Linux, and prints what to
#                               store.
#   mac-signing.sh keychain     In CI: imports MAC_SIGNING_CERTIFICATE (a base64 .p12) with
#                               MAC_SIGNING_CERTIFICATE_PASSWORD into a keychain of its own and writes
#                               APPLE_SIGNING_IDENTITY to $GITHUB_ENV for `tauri build`. With no
#                               certificate set it makes a throwaway one, so the signing path is the
#                               same on every build; `--require` fails instead.
set -euo pipefail

NAME="Gots self-signed"
OPENSSL=openssl
# `security import` reads LibreSSL's PKCS#12 (macOS's own openssl) but not OpenSSL 3's default AES
# one, so on Linux or with Homebrew's OpenSSL the export asks for the older ciphers.
P12_CIPHERS=()
if "$OPENSSL" version | grep -q '^OpenSSL 3'; then
  P12_CIPHERS=(-certpbe PBE-SHA1-3DES -keypbe PBE-SHA1-3DES -macalg sha1)
fi

make_cert() {
  local dir="$1" password="$2"
  mkdir -p "$dir"
  cat >"$dir/cert.conf" <<CONF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $NAME
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
CONF
  "$OPENSSL" req -x509 -newkey rsa:2048 -sha256 -days 7300 -nodes \
    -keyout "$dir/key.pem" -out "$dir/cert.pem" -config "$dir/cert.conf" 2>/dev/null
  "$OPENSSL" pkcs12 -export -inkey "$dir/key.pem" -in "$dir/cert.pem" -name "$NAME" \
    ${P12_CIPHERS[@]+"${P12_CIPHERS[@]}"} -out "$dir/gots-signing.p12" -passout "pass:$password"
  rm -f "$dir/key.pem" "$dir/cert.conf"
}

case "${1:-}" in
  make)
    dir="${2:?a folder to write the certificate into}"
    password="$("$OPENSSL" rand -base64 24)"
    make_cert "$dir" "$password"
    base64 <"$dir/gots-signing.p12" | tr -d '\n' >"$dir/gots-signing.p12.base64"
    printf '%s' "$password" >"$dir/password.txt"
    chmod 600 "$dir"/*
    echo "Made $dir/gots-signing.p12. Store it on the repository, then keep the folder off GitHub:"
    echo "  gh secret set MAC_SIGNING_CERTIFICATE < $dir/gots-signing.p12.base64"
    echo "  gh secret set MAC_SIGNING_CERTIFICATE_PASSWORD < $dir/password.txt"
    echo "A new certificate later makes every Mac allow Gots once more, so keep this one."
    ;;
  keychain)
    : "${RUNNER_TEMP:?run in CI}" "${GITHUB_ENV:?run in CI}"
    p12="$RUNNER_TEMP/gots-signing.p12"
    if [ -n "${MAC_SIGNING_CERTIFICATE:-}" ]; then
      printf '%s' "$MAC_SIGNING_CERTIFICATE" | base64 --decode >"$p12"
      password="${MAC_SIGNING_CERTIFICATE_PASSWORD:-}"
    elif [ "${2:-}" = "--require" ]; then
      echo "::error::A Mac release needs the secret MAC_SIGNING_CERTIFICATE (docs/agents/desktop.md)"
      exit 1
    else
      echo "::warning::No MAC_SIGNING_CERTIFICATE: signing with a throwaway certificate, so a Mac forgets its grants on this build"
      password="throwaway"
      make_cert "$RUNNER_TEMP/throwaway" "$password"
      p12="$RUNNER_TEMP/throwaway/gots-signing.p12"
    fi
    keychain="$RUNNER_TEMP/gots-signing.keychain-db"
    keychain_password="$("$OPENSSL" rand -base64 24)"
    security create-keychain -p "$keychain_password" "$keychain"
    security set-keychain-settings -lut 21600 "$keychain"
    security unlock-keychain -p "$keychain_password" "$keychain"
    security import "$p12" -k "$keychain" -P "$password" -T /usr/bin/codesign
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null
    # codesign looks only in the search list, so the new keychain joins the ones already there.
    security list-keychains -d user -s "$keychain" $(security list-keychains -d user | tr -d '"')
    rm -f "$RUNNER_TEMP/gots-signing.p12"
    # A self-signed certificate isn't trusted, so `find-identity -v` hides it; its hash still signs.
    identity="$(security find-identity -p codesigning "$keychain" | awk '/'"$NAME"'/ { print $2; exit }')"
    [ -n "$identity" ] || { echo "::error::the certificate holds no code-signing identity"; exit 1; }
    echo "APPLE_SIGNING_IDENTITY=$identity" >>"$GITHUB_ENV"
    echo "signing as $identity"
    ;;
  *)
    sed -n '2,17p' "$0" | sed 's/^# \{0,1\}//'
    exit 1
    ;;
esac
