#!/bin/sh
# copy the dashboard UI (from ../ui) into the layer's thingperch-ui recipe
set -eu
SRC="${THINGPERCH_UI_SRC:-$(cd "$(dirname "$0")/../../ui" && pwd)}"
DST="$(cd "$(dirname "$0")/.." && pwd)/meta-thingperch/recipes-extended/thingperch-ui/files"
mkdir -p "$DST"   # not in git: the copy below is the only source of this folder
cp "$SRC/dashboard.html" "$DST/dashboard.html"
echo "UI sincronizzata: $(wc -c < "$DST/dashboard.html") byte"
