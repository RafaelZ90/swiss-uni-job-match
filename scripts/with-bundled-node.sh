#!/usr/bin/env bash
# Prepend project-local Node (see setup-bundled-node.sh) so npm/cli tools ignore system Node 6.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="$ROOT/.tools/node/bin:$PATH"
# Avoid broken/global ~/.npm caches (e.g. root-owned files from old npm).
export npm_config_cache="$ROOT/.npm-cache"
mkdir -p "$npm_config_cache"
exec "$@"
