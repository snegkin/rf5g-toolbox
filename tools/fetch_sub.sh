#!/bin/sh
# Скачать подписку на компьютер с заголовками устройства из conf-файла (как это делает роутер).
#   tools/fetch_sub.sh private/panther.conf out.json
# Ответ и заголовки (x-hwid-*, subscription-userinfo) сохраняются рядом: out.json и out.json.headers.
# Разобрать: python3 tools/inspect_sub.py out.json
set -e
[ -f "$1" ] && [ -n "$2" ] || { echo "usage: $0 <sub.conf> <out.json> [path-suffix, напр. /mihomo]" >&2; exit 1; }
. "$1"
curl -sS -m 30 --compressed \
	-A "$UA" \
	-H "X-Device-Locale: $LOCALE" \
	-H "X-HWID: $HWID" \
	-H "X-Device-OS: $DEV_OS" \
	-H "X-Ver-OS: $VER_OS" \
	-H "X-Device-model: $MODEL" \
	-D "$2.headers" -o "$2" "$SUB_URL$3"
grep -iE '^(HTTP|content-type|x-hwid|subscription-userinfo)' "$2.headers"
wc -c "$2"
