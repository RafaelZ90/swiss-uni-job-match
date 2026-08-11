#!/usr/bin/env bash
# Downloads official Node.js LTS into .tools/node (no Homebrew; works if /usr/local is not writable).
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_DIR="$ROOT/.tools/node"
VERSION="v20.19.0"

if [[ -x "$NODE_DIR/bin/node" ]]; then
  echo "Bundled Node already installed: $($NODE_DIR/bin/node -v) at $NODE_DIR"
  exit 0
fi

ARCH="$(uname -m)"
case "$ARCH" in
  arm64) SUB=arm64 ;;
  x86_64) SUB=x64 ;;
  *)
    echo "Unsupported architecture: $ARCH (expected arm64 or x86_64)."
    exit 1
    ;;
esac

TAR="node-${VERSION}-darwin-${SUB}.tar.gz"
URL="https://nodejs.org/dist/${VERSION}/${TAR}"
TMP="$ROOT/.tools/node-download.tgz"

echo "Downloading Node ${VERSION} (${SUB})…"
mkdir -p "$ROOT/.tools"
curl -fsSL "$URL" -o "$TMP"
tar -xzf "$TMP" -C "$ROOT/.tools"
rm -f "$TMP"
rm -rf "$NODE_DIR"
mv "$ROOT/.tools/node-${VERSION}-darwin-${SUB}" "$NODE_DIR"

echo "Installed $($NODE_DIR/bin/node -v) → $NODE_DIR"
echo "Next:"
echo "  bash scripts/with-bundled-node.sh npm install"
echo "  npm run dev"
