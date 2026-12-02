#!/usr/bin/env bash
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "[ERROR] Node.js not found"; exit 1; }
npm install --no-fund --no-audit || exit 1
node android-build/android-build.js "$@"
