#!/bin/sh
# Последний релиз zashboard (github.com/Zephyruso/zashboard, панель clash API sing-box) — локально, для
# роутера без своей панели (нет ssclash с /opt/clash/ui) и без доступа к GitHub (белые списки):
# private/pkg/zashboard/<версия>/ui/ (распакованный dist-no-fonts.zip, ~3 МБ, шрифты системные).
# Старые версии удаляются. sha256 архива сверяется с digest из GitHub API.
#   tools/fetch-zashboard.sh   — скачать, если новой версии ещё нет; печатает каталог версии
# Нет сети — печатает последнюю уже скачанную версию (код 0), если она есть.
set -e
cd "$(dirname "$0")/.."
REPO=Zephyruso/zashboard
ASSET=dist-no-fonts.zip
BASE=private/pkg/zashboard
mkdir -p "$BASE"

last_local() { ls -d "$BASE"/v* 2>/dev/null | sort -V | tail -1; }

J=$(curl -sf -m 30 "https://api.github.com/repos/$REPO/releases/latest") || {
	L=$(last_local); [ -n "$L" ] || { echo "zashboard: GitHub недоступен, локальной копии нет" >&2; exit 1; }
	echo "zashboard: GitHub недоступен, беру локальную $L" >&2; echo "$L"; exit 0; }

set -- $(printf '%s' "$J" | python3 -I -c '
import json, sys
d = json.load(sys.stdin)
a = [a for a in d["assets"] if a["name"] == sys.argv[1]]
print(d["tag_name"], a[0]["browser_download_url"] if a else "-", (a[0].get("digest") or "-") if a else "-")' "$ASSET")
TAG=$1; URL=$2; DIG=${3#sha256:}
case "$TAG" in v[0-9]*) ;; *) echo "zashboard: странная версия «$TAG»" >&2; exit 1 ;; esac
[ "$URL" != - ] || { echo "zashboard: в релизе $TAG нет $ASSET" >&2; exit 1; }
D="$BASE/$TAG"

if [ ! -f "$D/.ok" ]; then
	T="$BASE/.tmp-$TAG"; rm -rf "$T"; mkdir -p "$T"
	curl -sfL -m 120 -o "$T/$ASSET" "$URL" || { echo "zashboard: не скачался $ASSET" >&2; exit 1; }
	if [ "$DIG" != - ]; then
		[ "$(sha256sum "$T/$ASSET" | cut -d' ' -f1)" = "$DIG" ] || { echo "zashboard: sha256 не сходится с GitHub" >&2; exit 1; }
	else
		echo "zashboard: GitHub не дал sha256 — проверка только целостности архива" >&2
	fi
	python3 -I -c '
import sys, zipfile, os
z = zipfile.ZipFile(sys.argv[1]); z.testzip()
for n in z.namelist():
    p = os.path.normpath(n)
    if p.startswith("..") or os.path.isabs(p): sys.exit("zashboard: странный путь в архиве: " + n)
z.extractall(sys.argv[2])' "$T/$ASSET" "$T/x"
	# в архиве каталог dist/ — он и есть панель
	S=$(dirname "$(find "$T/x" -name index.html | head -1)")
	[ -f "$S/index.html" ] || { echo "zashboard: в архиве нет index.html" >&2; exit 1; }
	mv "$S" "$T/ui"; rm -rf "$T/x" "$T/$ASSET"
	echo "$TAG" > "$T/ui/VERSION"
	touch "$T/.ok"
	rm -rf "$D"; mv "$T" "$D"
	echo "zashboard: скачан $TAG" >&2
fi
for o in "$BASE"/v* "$BASE"/.tmp-*; do
	[ -e "$o" ] && [ "$o" != "$D" ] && rm -rf "$o"
done
echo "$D"
