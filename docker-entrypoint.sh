#!/bin/sh
set -e

DATA_DIR="${DATA_DIR:-/data}"

mkdir -p "$DATA_DIR/runtime-cache" "$DATA_DIR/logos" "$DATA_DIR/team-meta"

# Seed the logos and team metadata shipped in the image without overwriting
# anything already synced into the volume. (|| true: some coreutils versions
# exit non-zero when -n skips a file that already exists.)
if [ -d /app/seed/logos ]; then
  cp -rn /app/seed/logos/. "$DATA_DIR/logos/" || true
fi
if [ -d /app/seed/team-meta ]; then
  cp -rn /app/seed/team-meta/. "$DATA_DIR/team-meta/" || true
fi

exec "$@"
