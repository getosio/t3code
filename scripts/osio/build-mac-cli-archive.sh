#!/bin/bash
# OSIO's T3 Code CLI archive for macOS arm64 (t3-<version>-darwin-arm64.tar.gz), in stages, so that no third-party
# code runs where a signing identity or a notary key is usable.
#
#   --stage build      --out <dir>   toolchain, install, web build, SEA, resource monitor, ad hoc archive.
#                                    Runs every dependency's code. Refuses when a signing or Apple variable is set.
#   --stage sign-pack  --in <dir> --out <dir>
#                                    extracts the build's archive, signs its native binaries with
#                                    T3CODE_CLI_MAC_SIGN_IDENTITY (hardened runtime, secure timestamp; entitlements for
#                                    t3 only), packs, verifies every Mach-O file and, with APPLE_API_KEY, APPLE_API_KEY_ID
#                                    and APPLE_API_ISSUER set, submits t3 to Apple's notary as an early check.
#                                    Runs no Node and no repository code: only codesign, tar, ditto, xcrun, shasum.
#                                    Run it from a clean checkout, not the one the build stage wrote into.
#   --stage smoke      --in <dir>    runs the archive's own smoke test (--version, serve) on a packed archive.
#                                    Executes the archive: run it without a signing identity.
#   (no --stage)       --out <dir>   build, then the ad hoc archive as it is: a local build, never a release.
#
# Each packing stage writes PROVENANCE-<version>.json next to its archive with the pin's values (sha256, size,
# executableSha256). This script never creates, unlocks or deletes a keychain and never reads a certificate.
set -euo pipefail

VERSION='0.1.7+osio.3.credits.1'
NODE_VERSION='26.12.1'
NODE_SHA256='1901d539912c02afa10d1cc126943a8855a7eedebe830119463470db5e6c59e8'
PNPM_VERSION='12.14.0'
STEM="t3-$VERSION-darwin-arm64"
ARCHIVE="$STEM.tar.gz"
ENTITLEMENTS_REL='apps/server/resources/cli-entitlements.plist'
SIGNING_VARIABLES=(T3CODE_CLI_MAC_SIGN_IDENTITY CSC_NAME CSC_KEYCHAIN APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER
    APPLE_DEVELOPER_ID_P12 APPLE_DEVELOPER_ID_P12_PASSWORD APPLE_NOTARY_KEY APPLE_NOTARY_KEY_ID APPLE_NOTARY_ISSUER_ID)

STAGE=''
IN=''
OUT=''
while [ $# -gt 0 ]; do
    case "$1" in
        --stage) STAGE="$2"; shift 2 ;;
        --in) IN="$2"; shift 2 ;;
        --out) OUT="$2"; shift 2 ;;
        *) echo "Unknown argument: $1" >&2; exit 2 ;;
    esac
done
[ "$(uname -s)-$(uname -m)" = "Darwin-arm64" ] || { echo "This builds on macOS arm64 only." >&2; exit 1; }
need() { for tool in "$@"; do command -v "$tool" >/dev/null || { echo "Tool missing: $tool" >&2; exit 1; }; done; }

provenance() { # <archive> <dir with the extracted top folder> <signature words>
    local sha size exe
    sha="$(shasum -a 256 "$1" | awk '{ print $1 }')"
    size="$(stat -f %z "$1")"
    exe="$(shasum -a 256 "$2/$STEM/t3" | awk '{ print $1 }')"
    printf '{\n  "version": "%s",\n  "source": "%s",\n  "archive": "%s",\n  "sha256": "%s",\n  "size": %s,\n  "executableSha256": "%s",\n  "signature": "%s"\n}\n' \
        "$VERSION" "$(git rev-parse HEAD 2>/dev/null || echo unknown)" "$ARCHIVE" "$sha" "$size" "$exe" "$3" \
        | tee "$(dirname "$1")/PROVENANCE-$VERSION.json"
}

stage_build() {
    [ -n "$OUT" ] || { echo "--out is required" >&2; exit 2; }
    for name in "${SIGNING_VARIABLES[@]}"; do
        [ -z "${!name:-}" ] || { echo "The build stage runs third-party code: unset $name" >&2; exit 1; }
    done
    [ -d "$HOME/.cargo/bin" ] && PATH="$HOME/.cargo/bin:$PATH"
    need curl shasum tar cargo npx

    local cache node_dir tarball monitor
    cache="${XDG_CACHE_HOME:-$HOME/.cache}/osio/t3-toolchain"
    node_dir="$cache/node-v$NODE_VERSION-darwin-arm64"
    if [ ! -x "$node_dir/bin/node" ]; then
        mkdir -p "$cache"
        tarball="$cache/node-v$NODE_VERSION-darwin-arm64.tar.gz"
        curl -fsSL --retry 3 -o "$tarball.part" "https://nodejs.org/dist/v$NODE_VERSION/node-v$NODE_VERSION-darwin-arm64.tar.gz"
        echo "$NODE_SHA256  $tarball.part" | shasum -a 256 -c - >/dev/null \
            || { rm -f "$tarball.part"; echo "Node archive SHA-256 mismatch" >&2; exit 1; }
        mv "$tarball.part" "$tarball"
        tar -xzf "$tarball" -C "$cache"
    fi
    PATH="$node_dir/bin:$PWD/node_modules/.bin:$PATH"
    [ "$(node --version)" = "v$NODE_VERSION" ] || { echo "Node $NODE_VERSION expected, got $(node --version)" >&2; exit 1; }
    pnpm() { npx --yes "pnpm@$PNPM_VERSION" "$@"; }

    export RAYON_NUM_THREADS="${RAYON_NUM_THREADS:-2}"
    pnpm install --filter @t3tools/scripts... --filter t3... --filter @t3tools/web... --filter . --frozen-lockfile --ignore-scripts
    node scripts/update-release-package-versions.ts "$VERSION"
    vp test run --maxWorkers 2 apps/server/src/usage/cliproxyApi.test.ts apps/server/src/usage/UsageLimitSources.test.ts \
        apps/server/src/provider/claudeResetCredits.test.ts apps/server/src/provider/resetCreditCoordinator.test.ts
    (cd apps/web && vp build)
    node apps/server/scripts/cli.ts build --verbose
    node scripts/apply-web-brand-assets.ts production apps/server/dist/client
    node apps/server/scripts/cli.ts build-exe --verbose

    monitor="$(mktemp -d)/resource-monitor"
    cargo build --locked --release --manifest-path native/resource-monitor/Cargo.toml
    mkdir -p "$monitor/darwin-arm64"
    cp native/resource-monitor/target/release/t3-resource-monitor "$monitor/darwin-arm64/"

    mkdir -p "$OUT"
    node scripts/build-cli-archive.ts --platform mac --arch arm64 --version "$VERSION" --resource-monitor-dir "$monitor" --output-dir "$OUT"
    node scripts/smoke-cli-archive.ts --archive "$OUT/$ARCHIVE" --expect-version "$VERSION"
    rm -rf "$(dirname "$monitor")"

    local check
    check="$(mktemp -d)"
    tar -xzf "$OUT/$ARCHIVE" -C "$check"
    provenance "$OUT/$ARCHIVE" "$check" 'macOS ad hoc'
    rm -rf "$check"
}

stage_sign_pack() {
    [ -n "$IN" ] && [ -n "$OUT" ] || { echo "--in and --out are required" >&2; exit 2; }
    [ -n "${T3CODE_CLI_MAC_SIGN_IDENTITY:-}" ] || { echo "T3CODE_CLI_MAC_SIGN_IDENTITY is required" >&2; exit 1; }
    [ -f "$IN/$ARCHIVE" ] || { echo "Not found: $IN/$ARCHIVE" >&2; exit 1; }
    local entitlements="$PWD/$ENTITLEMENTS_REL"
    [ -f "$entitlements" ] || { echo "Not found: $ENTITLEMENTS_REL (run from a checkout of this commit)" >&2; exit 1; }
    need codesign tar shasum file ditto

    local work top target
    work="$(mktemp -d)"
    tar -xzf "$IN/$ARCHIVE" -C "$work"
    top="$work/$STEM"
    [ -f "$top/t3" ] || { echo "The archive has no $STEM/t3" >&2; exit 1; }

    # The same targets and order as scripts/build-cli-archive.ts signMacArchiveContents: libraries and helpers, then t3.
    while IFS= read -r -d '' target; do
        codesign --force --sign "$T3CODE_CLI_MAC_SIGN_IDENTITY" --options runtime --timestamp "$target"
        echo "Signed: ${target#"$top"/}"
    done < <(find "$top" -type f \( -name '*.node' -o -name '*.dylib' -o -name 'spawn-helper' -o -name 't3-resource-monitor' \) -print0 | sort -z)
    codesign --force --sign "$T3CODE_CLI_MAC_SIGN_IDENTITY" --options runtime --timestamp --entitlements "$entitlements" "$top/t3"
    chmod 755 "$top/t3"
    echo "Signed: t3 (with $ENTITLEMENTS_REL)"

    local bad=0 info
    while IFS= read -r -d '' target; do
        file -b "$target" | grep -q '^Mach-O' || continue
        info="$(codesign -dvv "$target" 2>&1)"
        codesign --verify --strict "$target" 2>/dev/null || { echo "Signature invalid: ${target#"$top"/}" >&2; bad=1; }
        grep -q '^Authority=Developer ID Application: ' <<<"$info" || { echo "Not Developer ID: ${target#"$top"/}" >&2; bad=1; }
        grep -q '^Timestamp=' <<<"$info" || { echo "No secure timestamp: ${target#"$top"/}" >&2; bad=1; }
        grep -q 'flags=.*runtime' <<<"$info" || { echo "No hardened runtime: ${target#"$top"/}" >&2; bad=1; }
    done < <(find "$top" -type f -print0)
    [ "$bad" = 0 ] || exit 1

    if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_KEY_ID:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ]; then
        ditto -c -k --keepParent "$top/t3" "$work/notarize-t3.zip"
        xcrun notarytool submit "$work/notarize-t3.zip" --key "$APPLE_API_KEY" --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" --wait
    fi

    mkdir -p "$OUT"
    rm -f "$OUT/$ARCHIVE"
    COPYFILE_DISABLE=1 tar --no-mac-metadata -czf "$OUT/$ARCHIVE" -C "$work" "$STEM"
    provenance "$OUT/$ARCHIVE" "$work" 'Developer ID, hardened runtime, timestamp'
    rm -rf "$work"
}

stage_smoke() {
    [ -n "$IN" ] || { echo "--in is required" >&2; exit 2; }
    for name in "${SIGNING_VARIABLES[@]}"; do
        [ -z "${!name:-}" ] || { echo "The smoke stage executes the archive: unset $name" >&2; exit 1; }
    done
    local node_dir="${XDG_CACHE_HOME:-$HOME/.cache}/osio/t3-toolchain/node-v$NODE_VERSION-darwin-arm64"
    [ -x "$node_dir/bin/node" ] || { echo "Run the build stage first (it fetches Node $NODE_VERSION)" >&2; exit 1; }
    PATH="$node_dir/bin:$PWD/node_modules/.bin:$PATH"
    node scripts/smoke-cli-archive.ts --archive "$IN/$ARCHIVE" --expect-version "$VERSION"
}

case "$STAGE" in
    build) stage_build ;;
    sign-pack) stage_sign_pack ;;
    smoke) stage_smoke ;;
    '') stage_build ;;
    *) echo "Unknown stage: $STAGE (build, sign-pack, smoke)" >&2; exit 2 ;;
esac
