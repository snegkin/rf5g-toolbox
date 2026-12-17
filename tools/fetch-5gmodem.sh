#!/bin/sh
# Последний релиз luci-app-5gmodem (github.com/fildunsky/luci-app-5gmodem) — локально, для установки на роутер
# без доступа к GitHub (белые списки): private/pkg/5gmodem/<версия>/. Старые версии удаляются.
#   tools/fetch-5gmodem.sh        — скачать, если новой версии ещё нет; печатает каталог версии
# Берёт: luci-app-5gmodem-*.apk (25.12), luci-app-5gmodem_*_all.ipk (24.10), официальный install.sh
# (из него — ключ фида) с .sha256, ipk-sha256sums(.sig). Проверка: sha256 установщика и ipk; подпись
# .apk проверяет сам apk на роутере ключом фида.
# Нет сети — печатает последнюю уже скачанную версию (код 0), если она есть.
set -e
cd "$(dirname "$0")/.."
REPO=fildunsky/luci-app-5gmodem
BASE=private/pkg/5gmodem
mkdir -p "$BASE"

last_local() { ls -d "$BASE"/v* 2>/dev/null | sort -V | tail -1; }

J=$(curl -sf -m 30 "https://api.github.com/repos/$REPO/releases/latest") || {
	L=$(last_local); [ -n "$L" ] || { echo "5gmodem: GitHub недоступен, локальной копии нет" >&2; exit 1; }
	echo "5gmodem: GitHub недоступен, беру локальную $L" >&2; echo "$L"; exit 0; }

LIST=$(printf '%s' "$J" | python3 -I -c '
import json, re, sys
d = json.load(sys.stdin)
print(d["tag_name"])
for a in d["assets"]:
    n = a["name"]
    if re.fullmatch(r"luci-app-5gmodem-\d[\w.-]*\.apk|luci-app-5gmodem_[\w.-]+_all\.ipk|install\.sh(\.sha256)?|ipk-sha256sums(\.sig)?", n):
        print(n, a["browser_download_url"])')
TAG=$(echo "$LIST" | head -1)
case "$TAG" in v[0-9]*) ;; *) echo "5gmodem: странная версия «$TAG»" >&2; exit 1 ;; esac
D="$BASE/$TAG"

if [ ! -f "$D/.ok" ]; then
	T="$BASE/.tmp-$TAG"; rm -rf "$T"; mkdir -p "$T"
	echo "$LIST" | tail -n +2 | while read -r n u; do
		curl -sfL -m 120 -o "$T/$n" "$u" || { echo "5gmodem: не скачался $n" >&2; exit 1; }
	done
	(cd "$T"
		[ "$(cut -d' ' -f1 install.sh.sha256)" = "$(sha256sum install.sh | cut -d' ' -f1)" ] ||
			{ echo "5gmodem: install.sh не сходится с .sha256" >&2; exit 1; }
		for f in *.ipk; do
			grep -q " \*\?$f\$" ipk-sha256sums || { echo "5gmodem: $f нет в ipk-sha256sums" >&2; exit 1; }
			grep " \*\?$f\$" ipk-sha256sums | sha256sum -c --quiet - || { echo "5gmodem: $f не сходится" >&2; exit 1; }
		done
		ls luci-app-5gmodem-*.apk >/dev/null)
	touch "$T/.ok"
	rm -rf "$D"; mv "$T" "$D"
	echo "5gmodem: скачан $TAG" >&2
fi
for o in "$BASE"/v* "$BASE"/.tmp-*; do
	[ -e "$o" ] && [ "$o" != "$D" ] && { rm -rf "$o"; echo "5gmodem: удалена старая $(basename "$o")" >&2; }
done
echo "$D"
