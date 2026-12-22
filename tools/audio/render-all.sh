#!/bin/sh
# Renders and measures every game sound, one process per sound (see render.mts).
#   sh tools/audio/render-all.sh [outDir]
# The offline audio library occasionally crashes on start-up; each sound gets up to 3 tries.
OUT="${1:-tests/audio-output}"
for name in $(npx tsx tools/audio/render.mts "$OUT" list); do
  ok=""
  for try in 1 2 3; do
    if out=$(npx tsx tools/audio/render.mts "$OUT" "$name" 2>/dev/null); then
      echo "$out"
      ok=1
      break
    fi
  done
  [ -n "$ok" ] || echo "$name: render failed 3 times"
done
