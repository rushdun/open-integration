#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Drive Assets - Copyright (C) 2026 Abdul, Hashim. See LICENSE.
#
# One command for the whole FBX to glTF pipeline (Linux and macOS):
#
#   tools/fbx-to-glb/convert.sh <id> <file.fbx|.glb|.gltf|.obj> [options]
#
# Runs the preparation step, then optimize.mjs, then check.mjs. glTF, GLB and
# OBJ input is prepared by prep-gltf.mjs (Node, no Blender needed); FBX input,
# --pose or --blender use blender_import.py in headless Blender.
# Preparation options: --scale, --forward, --wheel, --no-join, --pose (Blender
# only), --no-root-transform (Node only), --fit, --length, --height, --paint.
# Optimiser options: --out, --budgets, --textures, --no-webp, --no-textures, --draco,
# --name, --blueprint, --source, --kind, --license and its details, --vehicle.
# --deny goes to both. --keep-raw <file>
# keeps the intermediate glb. Set BLENDER to the Blender executable, or
# BLENDER_PYTHON to a Python with the bpy module.
# On Windows use: node tools/fbx-to-glb/convert.mjs <id> <file> [options]

set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
usage="usage: tools/fbx-to-glb/convert.sh <id> <file.fbx|.glb|.gltf|.obj> [options]"
deny='badge|logo|emblem|decal|brand|plate'
out='vehicles/models'
keep_raw=''
force_blender=''
pose=''
node_only=''
pos=()
bl=()
opt=()

while [ $# -gt 0 ]; do
  case "$1" in
    --scale|--forward|--wheel|--pose|--fit|--length|--height|--paint) [ $# -ge 2 ] || { echo "convert: $1 needs a value" >&2; exit 1; }; [ "$1" != --pose ] || pose=1; bl+=("$1" "$2"); shift 2 ;;
    --blender) force_blender=1; shift ;;
    --no-join) bl+=("$1"); shift ;;
    --no-root-transform) node_only="$1"; bl+=("$1"); shift ;;
    --out) [ $# -ge 2 ] || { echo "convert: $1 needs a value" >&2; exit 1; }; out="$2"; opt+=("$1" "$2"); shift 2 ;;
    --kind|--budgets|--textures|--lod-step|--name|--blueprint|--source|--license|--license-url|--license-note|--author|--source-page|--attribution|--checked|--vehicle) [ $# -ge 2 ] || { echo "convert: $1 needs a value" >&2; exit 1; }; opt+=("$1" "$2"); shift 2 ;;
    --no-webp|--no-textures|--chain|--draco) opt+=("$1"); shift ;;
    --deny) [ $# -ge 2 ] || { echo "convert: $1 needs a value" >&2; exit 1; }; deny="$2"; shift 2 ;;
    --keep-raw) [ $# -ge 2 ] || { echo "convert: $1 needs a value" >&2; exit 1; }; keep_raw="$2"; shift 2 ;;
    -h|--help) echo "$usage"; exit 0 ;;
    --*) echo "convert: unknown option $1" >&2; exit 1 ;;
    *) pos+=("$1"); shift ;;
  esac
done

[ ${#pos[@]} -eq 2 ] || { echo "$usage" >&2; exit 1; }
id="${pos[0]}"
fbx="${pos[1]}"
[[ "$id" =~ ^[a-z0-9][a-z0-9-]{0,63}$ ]] || { echo "convert: model id \"$id\" must be lower case letters, digits and dashes" >&2; exit 1; }
[ -f "$fbx" ] || { echo "convert: $fbx not found" >&2; exit 1; }
command -v node >/dev/null 2>&1 || { echo "convert: Node.js 20 or newer is needed (https://nodejs.org)" >&2; exit 1; }

no_blender() {
  cat >&2 <<'EOF'
convert: Blender was not found.
Install Blender (tested with 5.0) from https://www.blender.org/download/ and either put it on PATH
or set BLENDER to the executable, for example:
  BLENDER=/Applications/Blender.app/Contents/MacOS/Blender tools/fbx-to-glb/convert.sh <id> <file.fbx>
A Python with the bpy module also works: set BLENDER_PYTHON to that python.
EOF
  exit 1
}

step=blender
case "$fbx" in
  *.gltf|*.GLTF|*.glb|*.GLB|*.obj|*.OBJ) [ -n "$pose" ] || [ -n "$force_blender" ] || step=node ;;
esac
if [ "$step" = blender ] && [ -n "$node_only" ]; then
  echo "convert: $node_only is an option of the Node preparation step, for glTF and GLB input without --pose or --blender" >&2; exit 1
fi

blender=''
python=''
if [ "$step" = node ]; then
  :
elif [ -n "${BLENDER_PYTHON:-}" ]; then
  [ -x "$BLENDER_PYTHON" ] || no_blender
  python="$BLENDER_PYTHON"
elif [ -n "${BLENDER:-}" ]; then
  [ -x "$BLENDER" ] || no_blender
  blender="$BLENDER"
else
  for c in "$(command -v blender 2>/dev/null || true)" \
    /Applications/Blender.app/Contents/MacOS/Blender \
    "$HOME/Applications/Blender.app/Contents/MacOS/Blender" \
    /usr/bin/blender /usr/local/bin/blender /snap/bin/blender /opt/blender/blender; do
    if [ -n "$c" ] && [ -x "$c" ]; then blender="$c"; break; fi
  done
  [ -n "$blender" ] || no_blender
fi

if [ ! -d "$here/node_modules/@gltf-transform/core" ]; then
  echo "[convert] installing the optimiser packages (once)"
  npm ci --no-audit --no-fund --prefix "$here"
fi

work="$(mktemp -d "${TMPDIR:-/tmp}/model-pipeline-XXXXXX")"
trap 'rm -rf "$work"' EXIT
raw="$work/$id.raw.glb"
fbx_abs="$(cd "$(dirname "$fbx")" && pwd)/$(basename "$fbx")"
tail=(-- "$fbx_abs" "$raw" --deny "$deny" --report "$work/report.json" ${bl[@]+"${bl[@]}"})

if [ "$step" = node ]; then
  node "$here/prep-gltf.mjs" "$fbx_abs" "$raw" --deny "$deny" --report "$work/report.json" ${bl[@]+"${bl[@]}"}
elif [ -n "$python" ]; then
  "$python" "$here/blender_import.py" "${tail[@]}"
else
  "$blender" -b --factory-startup -noaudio --python-exit-code 1 -P "$here/blender_import.py" "${tail[@]}"
fi
[ -f "$raw" ] || { echo "convert: the preparation step wrote no glb" >&2; exit 1; }
[ -z "$keep_raw" ] || cp "$raw" "$keep_raw"

node "$here/optimize.mjs" "$id" "$raw" --deny "$deny" ${opt[@]+"${opt[@]}"}
node "$here/check.mjs" "$out/$id" --deny "$deny"
