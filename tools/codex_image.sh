#!/bin/zsh
# Generate ONE image headless through the Codex CLI's image tool (same flow as the Zip sheets).
# usage: codex_image.sh <prompt.txt> <out.png> [reference.png ...]
set -u
CX=/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex
PROMPT_FILE="$1"; OUT="$2"; shift 2
TMP=$(mktemp -d -t codex_image)
MARK="$TMP/.mark"; touch "$MARK"
ARGS=()
REFS=""
for r in "$@"; do ARGS+=(-i "$r"); REFS="$REFS\n- $r"; done
{
  echo "Use the imagegen skill to generate exactly ONE image with the built-in image generation tool."
  echo "Do not write code, do not create or edit any files, do not ask questions."
  if [ -n "$REFS" ]; then echo "Pass these reference images to the tool (referenced_image_paths):$REFS"; fi
  echo "When it is done, reply with ONLY the absolute path of the generated PNG."
  echo
  echo "IMAGE PROMPT:"
  cat "$PROMPT_FILE"
} > "$TMP/prompt.txt"
"$CX" exec --skip-git-repo-check -s read-only -C "$TMP" -o "$TMP/last.txt" "${ARGS[@]}" - < "$TMP/prompt.txt" > "$TMP/log.txt" 2>&1
# Only ever take an image from THIS run's Codex session folder (~/.codex/generated_images/<session id>/).
# Several copies of this script can run at once; looking at "the newest image anywhere" handed one run
# another run's picture (2026-11-21), so there is no global fallback any more.
SESSION=$(grep -m1 -o 'session id: [0-9a-f-]*' "$TMP/log.txt" 2>/dev/null | awk '{print $3}')
SRC=$(grep -o '/[^ ]*generated_images/[^ ]*\.png' "$TMP/last.txt" 2>/dev/null | tail -1)
if [ -n "$SRC" ] && [ -n "$SESSION" ] && [[ "$SRC" != *"/generated_images/$SESSION/"* ]]; then SRC=""; fi
if { [ -z "$SRC" ] || [ ! -f "$SRC" ]; } && [ -n "$SESSION" ] && [ -d "$HOME/.codex/generated_images/$SESSION" ]; then
  SRC=$(find "$HOME/.codex/generated_images/$SESSION" -name '*.png' -newer "$MARK" 2>/dev/null | tail -1)
fi
if [ -n "$SRC" ] && [ -f "$SRC" ]; then cp "$SRC" "$OUT"; echo "OK $OUT"; else
  echo "FAIL $OUT (session: ${SESSION:-unknown}, log: $TMP/log.txt)"
  grep -m1 '^ERROR' "$TMP/log.txt" || tail -5 "$TMP/log.txt"
  exit 1
fi
