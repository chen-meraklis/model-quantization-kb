#!/usr/bin/env sh
set -eu

cd "$(dirname "$0")"
PORT="${1:-8123}"
URL="http://127.0.0.1:${PORT}/"

if ! command -v node >/dev/null 2>&1; then
  echo "[ERROR] Node.js not found." >&2
  echo "        runtime.html and 3d/ need a local static server, so file:// cannot open them." >&2
  echo "        Install Node.js from https://nodejs.org/ and run this script again." >&2
  exit 1
fi

probe() {
  node -e "fetch(process.argv[1]).then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))" "$URL" >/dev/null 2>&1
}

open_url() {
  if command -v open >/dev/null 2>&1; then
    open "$1"
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$1" >/dev/null 2>&1
  else
    echo "Open $1 in your browser."
  fi
}

if probe; then
  open_url "$URL"
  exit 0
fi

nohup node serve.mjs "$PORT" >/dev/null 2>&1 &
tries=0
while [ "$tries" -lt 15 ]; do
  if probe; then
    open_url "$URL"
    exit 0
  fi
  tries=$((tries + 1))
  sleep 0.5
done

echo "[ERROR] Local server failed to start (port $PORT may be in use)." >&2
echo "        You can run manually: node serve.mjs $PORT" >&2
exit 1
