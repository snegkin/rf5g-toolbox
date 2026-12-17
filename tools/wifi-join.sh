#!/bin/sh
# Подключить роутер клиентом к Wi-Fi одной командой с компьютера.
#   tools/wifi-join.sh root@192.168.10.1 "Имя сети"     — спросит ключ (не попадёт в историю и ps)
#   tools/wifi-join.sh root@192.168.10.1 -l              — сети вокруг роутера
#   tools/wifi-join.sh root@192.168.10.1 -d              — выключить клиента и wwan (настройки остаются), убрать правило доступа
#   tools/wifi-join.sh root@192.168.10.1 -r              — удалить клиента (с ключом сети), wwan и правило доступа
#   tools/wifi-join.sh root@192.168.10.1 -a              — открыть SSH/LuCI/панель из текущей сети Wi-Fi
# Каждый раз кладёт на роутер свежий wifi-join из репозитория.
set -e
[ -n "$1" ] && [ -n "$2" ] || { sed -n '2,8p' "$0" | cut -c3-; exit 1; }
H="$1"; shift
cd "$(dirname "$0")/.."
R="ssh -o LogLevel=ERROR $H"

$R 'cat > /usr/bin/wifi-join; chmod 755 /usr/bin/wifi-join' < rf5g-toolbox/files/usr/bin/wifi-join

case "$1" in
	-*) exec $R wifi-join "$1" ;;
esac

SSID="$1"
printf 'Ключ для «%s» (пусто — открытая сеть): ' "$SSID"
stty -echo 2>/dev/null; read -r KEY; stty echo 2>/dev/null; echo
Q=$(printf '%s' "$SSID" | sed "s/'/'\\\\''/g")
if [ -n "$KEY" ]; then
	printf '%s\n' "$KEY" | $R "wifi-join '$Q' -"
else
	$R "wifi-join '$Q'"
fi
