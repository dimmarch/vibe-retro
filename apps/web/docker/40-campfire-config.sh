#!/bin/sh
# Generates /config.js from env at container start: window.__CAMPFIRE__ = { publicUrl: "$PUBLIC_URL" }.
set -eu

out=/usr/share/nginx/html/config.js
# Escape backslashes and double quotes for a JS string literal.
url=$(printf '%s' "${PUBLIC_URL:-}" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')
printf 'window.__CAMPFIRE__ = { publicUrl: "%s" };\n' "$url" > "$out"
echo "$0: wrote $out (publicUrl=\"$url\")"
