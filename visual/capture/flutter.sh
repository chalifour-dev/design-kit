#!/usr/bin/env bash
# Renders every Flutter visual scenario into <out-dir>/flutter/: one PNG per
# scenario, surface and theme, plus manifest.json with each image's SHA-256
# and the renderer it came from.
#
#   capture/flutter.sh <project> <scenarios test> <out-dir>
#
# `design visual` runs it from the repository root with platforms.flutter's
# `project` and `scenarios` from design.config.json. The scenarios file calls
# runVisualCapture (package design_capture, design-system/visual/flutter).
#
# Run it from a clean checkout of the commit under test. The visual pipeline
# runs it once on the base and once on the candidate, each in its own fresh
# worktree on the same pinned Flutter SDK, and compares the two directories.
# It exits non-zero when any scenario fails to render, renders differently on
# a second run, or fails its accessibility checks: a failed render blocks the
# gate rather than producing a partial set.
set -euo pipefail

usage="usage: capture/flutter.sh <project> <scenarios test> <out-dir>"
project="${1:?$usage}"
scenarios="${2:?$usage}"
out="${3:?$usage}"

mkdir -p "$out"
out="$(cd "$out" && pwd)"
rm -rf "$out/flutter"
cd "$project"

export VISUAL_CAPTURE_DIR="$out"
export VISUAL_SOURCE_SHA="${VISUAL_SOURCE_SHA:-$(git rev-parse HEAD)}"
export FLUTTER_VERSION="$(flutter --version --machine | python3 -c 'import json,sys; print(json.load(sys.stdin)["frameworkVersion"])')"

# The scenarios file is named from the repository root; flutter test wants it
# relative to the project.
flutter test "${scenarios#"$project"/}"

test -s "$out/flutter/manifest.json"
echo "Captured $(find "$out/flutter" -name '*.png' | wc -l | tr -d ' ') scenarios into $out/flutter"
