#!/bin/bash
# Меню установки и обслуживания роутера (whiptail): адрес роутера, выбор и проверка подписок,
# APN модема, Wi-Fi-клиент, состояние и журнал модема. Всё делается теми же скриптами
# (install.sh, wifi-join), меню только собирает параметры.
#   tools/setup.sh
# Последний выбор запоминается в private/setup.last.
set -u
cd "$(dirname "$0")/.."
command -v whiptail >/dev/null || { echo "нужен whiptail (пакет whiptail / newt)" >&2; exit 1; }

T="RF5G Toolbox для OpenWrt"
LAST=private/setup.last
HOST=root@192.168.10.1; SUBS=""; APN=""
[ -f $LAST ] && . ./$LAST
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
SSH=(ssh -o LogLevel=ERROR -o ConnectTimeout=8 -o BatchMode=yes)

save() { printf "HOST='%s'\nSUBS='%s'\nAPN='%s'\n" "$HOST" "$SUBS" "$APN" > $LAST; chmod 600 $LAST; }
# whiptail пишет выбор в stderr
wt() { whiptail --title "$T" "$@" 3>&1 1>&2 2>&3; }
msg() { whiptail --title "$T" --msgbox "$1" ${2:-12} ${3:-70}; }
pause() { echo; read -rp "Enter — вернуться в меню " _; }

# --- роутер -----------------------------------------------------------------------------------

# сведения о роутере: строки ключ=значение в $TMP/info
router_info() {
	"${SSH[@]}" "$HOST" '
		. /etc/openwrt_release
		echo "fw=$DISTRIB_RELEASE"
		echo "model=$(cat /tmp/sysinfo/model 2>/dev/null)"
		[ -d /usr/share/5gmodem ] && echo "g5=1"
		[ -x /etc/init.d/rf5g ] && echo "happ=1"
		echo "subs=$(ls /etc/rf5g/subs.d 2>/dev/null | tr "\n" " ")"
		pidof sing-box >/dev/null && echo "sb=1"
		W=$(ls /sys/class/usbmisc 2>/dev/null | grep cdc-wdm | head -1)
		if [ -n "$W" ]; then
			D=$(dirname "$(readlink -f /sys/class/usbmisc/$W/device)")
			echo "modem=$(cat $D/idVendor):$(cat $D/idProduct) $(cat $D/product 2>/dev/null)"
		fi
		M=$(mmcli -L 2>/dev/null | grep -o "/Modem/[0-9]*" | head -1 | cut -d/ -f3)
		if [ -n "$M" ]; then
			K=$(mmcli -m $M -K 2>/dev/null)
			echo "op=$(echo "$K" | sed -n "s/^modem\.3gpp\.operator-name *: *//p")"
			echo "mccmnc=$(echo "$K" | sed -n "s/^modem\.3gpp\.operator-code *: *//p")"
			echo "mmstate=$(echo "$K" | sed -n "s/^modem\.generic\.state *: *//p")"
			echo "q=$(echo "$K" | sed -n "s/^modem\.generic\.signal-quality\.value *: *//p")"
		fi
		IF=$(uci -q get 5gmodem.@5gmodem[0].network || uci show network | sed -n "s/^network\.\([^.]*\)\.proto=.modemmanager.$/\1/p" | head -1)
		[ -n "$IF" ] && echo "iface=$IF" && echo "apn=$(uci -q get network.$IF.apn)"
	' > "$TMP/info" 2>"$TMP/err"
}

info() { sed -n "s/^$1=//p" "$TMP/info" 2>/dev/null | head -1; }

ask_host() {
	local h
	h=$(wt --inputbox "SSH-адрес роутера (пароль root пустой или ключ):" 9 60 "$HOST") || return 1
	HOST=$h; save
	whiptail --title "$T" --infobox "Подключаюсь к $HOST…" 7 50
	if ! router_info; then
		msg "Не удалось подключиться к $HOST:\n\n$(head -3 "$TMP/err")\n\nПроверьте адрес и что компьютер в LAN роутера." 13
		return 1
	fi
}

router_summary() {
	local s="Роутер: $(info model), OpenWrt $(info fw)\n"
	[ -n "$(info g5)" ] && s+="Модемом управляет luci-app-5gmodem\n"
	if [ -n "$(info modem)" ]; then
		s+="Модем: $(info modem)\n"
		[ -n "$(info op)" ] && s+="Оператор: $(info op) ($(info mccmnc)), $(info mmstate), сигнал $(info q) %\n"
		[ -n "$(info iface)" ] && s+="Интерфейс: $(info iface), APN «$(info apn)»\n"
	else
		s+="Модем не найден\n"
	fi
	if [ -n "$(info happ)" ]; then
		s+="RF5G Toolbox установлен, подписки: $(info subs)"
		[ -n "$(info sb)" ] && s+=", sing-box работает" || s+=", sing-box НЕ запущен"
	else
		s+="RF5G Toolbox не установлен"
	fi
	echo -e "$s"
}

# --- подписки ---------------------------------------------------------------------------------

conf_get() { (. "$1" 2>/dev/null; eval "echo \"\${$2:-}\""); }

conf_ok() {   # пусто — conf в порядке, иначе что не так
	local f=$1 k miss=""
	for k in SUB_URL UA HWID DEV_OS VER_OS MODEL PREFIX; do
		[ -n "$(conf_get "$f" $k)" ] || miss+=" $k"
	done
	[ -z "$miss" ] || echo "нет:$miss"
}

# скачать подписку с компьютера и разобрать: число серверов, заглушка, срок, HWID-лимит
check_sub() {
	local f=$1 out
	out="$TMP/$(basename "$f" .conf).json"
	tools/fetch_sub.sh "$f" "$out" >/dev/null 2>"$TMP/err" || { echo "не скачалась: $(head -1 "$TMP/err")"; return; }
	python3 -I - "$out" <<'EOF'
import json, sys, time, re
p = sys.argv[1]
h = open(p + ".headers", encoding="utf-8", errors="replace").read().lower()
code = re.search(r"^http/\S+ (\d+)", h, re.M)
try:
    data = json.load(open(p))
except Exception:
    print("ответ не JSON, HTTP", code.group(1) if code else "?"); sys.exit()
outs = [o for c in data for o in c.get("outbounds", []) if o.get("protocol") in ("vless", "vmess", "trojan", "shadowsocks")]
addrs = {((o.get("settings", {}).get("vnext") or o.get("settings", {}).get("servers") or [{}])[0]).get("address") for o in outs}
s = f"{len(data)} пунктов, {len(addrs - {None})} адресов серверов"
if addrs <= {"0.0.0.0"}:
    s = "ЗАГЛУШКА 0.0.0.0 — HWID не принят"
m = re.search(r"expire=(\d+)", h)
if m and int(m.group(1)):
    days = (int(m.group(1)) - time.time()) / 86400
    s += f", до {time.strftime('%d.%m.%Y', time.localtime(int(m.group(1))))} ({days:.0f} дн.)"
a, l = re.search(r"x-hwid-active: *(\d+)", h), re.search(r"x-hwid-limit: *(\d+)", h)
if a and l:
    s += f", устройств {a.group(1)}/{l.group(1)}"
print(s)
EOF
}

new_conf() {
	local name url ua hwid os ver model loc pfx f
	name=$(wt --inputbox "Имя подписки (латиницей, станет private/<имя>.conf):" 9 60) || return
	[[ "$name" =~ ^[A-Za-z0-9_-]+$ ]] || { msg "Имя: только латиница, цифры, - и _"; return; }
	f=private/$name.conf
	[ -e "$f" ] && { msg "$f уже есть"; return; }
	msg "Заголовки берутся у устройства, которое уже занимает место в подписке.\nСнять их: python3 -I tools/hdrlog.py 8765 requests.log и добавить в Happ\nhttp://<этот компьютер>:8765/sub (см. docs/findings.md, «HWID»)." 11 76
	url=$(wt --inputbox "Ссылка подписки (SUB_URL):" 9 76) || return
	ua=$(wt --inputbox "User-Agent (UA), напр. Happ/4.13.0/Android/…:" 9 76) || return
	hwid=$(wt --inputbox "X-HWID:" 9 60) || return
	os=$(wt --inputbox "X-Device-OS:" 9 60 Android) || return
	ver=$(wt --inputbox "X-Ver-OS (версия ОС):" 9 60) || return
	model=$(wt --inputbox "X-Device-model:" 9 60) || return
	loc=$(wt --inputbox "X-Device-Locale:" 9 60 ru) || return
	pfx=$(wt --inputbox "Префикс серверов в панели — название подписки (у других: $(for c in private/*.conf; do conf_get "$c" PREFIX; done | tr '\n' ' ')):" 9 76 "${name^}") || return
	umask 077
	cat > "$f" <<EOF
SUB_URL='$url'
UA='$ua'
HWID='$hwid'
DEV_OS='$os'
VER_OS='$ver'
MODEL='$model'
LOCALE='$loc'
PREFIX='$pfx'
EOF
	whiptail --title "$T" --infobox "Проверяю подписку $name…" 7 50
	msg "$f сохранён.\n\nПроверка: $(check_sub "$f")" 11 76
}

# выбор подписок галочками; результат в SUBS (пути через пробел)
choose_subs() {
	local items=() f st n desc host
	while :; do
		items=()
		for f in private/*.conf; do
			[ -e "$f" ] || continue
			host=$(conf_get "$f" SUB_URL | sed -E 's#^[a-z]+://([^/]+).*#\1#')
			desc="$host, префикс $(conf_get "$f" PREFIX)"
			[ -n "$(conf_ok "$f")" ] && desc="НЕИСПРАВЕН: $(conf_ok "$f")"
			st=OFF; [[ " $SUBS " == *" $f "* || -z "$SUBS" ]] && st=ON
			items+=("$f" "$desc" "$st")
		done
		items+=("+" "новая подписка…" OFF)
		n=$(wt --checklist "Подписки для роутера (пробел — отметить):" 18 78 8 "${items[@]}") || return 1
		n=$(echo $n | tr -d '"')
		if [[ " $n " == *" + "* ]]; then new_conf; continue; fi
		[ -n "$n" ] || { msg "Нужна хотя бы одна подписка"; continue; }
		for f in $n; do
			[ -z "$(conf_ok "$f")" ] || { msg "$f: $(conf_ok "$f")"; continue 2; }
		done
		SUBS=$n; save; return 0
	done
}

check_subs_menu() {
	local f r=""
	choose_subs || return
	for f in $SUBS; do
		whiptail --title "$T" --infobox "Скачиваю $f…" 7 50
		r+="$(basename "$f" .conf): $(check_sub "$f")\n\n"
	done
	msg "Проверка подписок (с этого компьютера):\n\n$r" 16 78
}

# --- APN --------------------------------------------------------------------------------------

choose_apn() {   # результат в APN; пусто — авто (только с 5gmodem)
	local op mcc def items=() c
	op=$(info op); mcc=$(info mccmnc)
	case "$mcc:${op^^}" in
		25002:*) def=internet ;;
		25001:*) def=internet.mts.ru ;;
		25099:*) def=internet.beeline.ru ;;
		25020:*ROSTELECOM*|*:*ROSTELECOM*) def=internet.rtk.ru ;;
		25020:*) def=internet.tele2.ru ;;
		25011:*) def=internet.yota ;;
		*) def=${APN:-$(info apn)} ;;
	esac
	[ -n "$(info g5)" ] && items+=("авто" "как подобрал luci-app-5gmodem (сейчас «$(info apn)»)")
	items+=(internet "МегаФон" internet.rtk.ru "Ростелеком (в т. ч. в сети T2)" internet.mts.ru "МТС"
		internet.beeline.ru "Билайн" internet.tele2.ru "T2" internet.yota "Yota" "другой" "ввести вручную…")
	# с 5gmodem по умолчанию «авто»: он сам подставляет APN по SIM, установщик его не переписывает
	local sel=${def:-internet}; [ -n "$(info g5)" ] && sel=авто
	c=$(wt --default-item "$sel" --menu "APN модема. Оператор: ${op:-не определён} ${mcc}\nПо оператору подходит: ${def:-?}" 20 70 9 "${items[@]}") || return 1
	case "$c" in
		авто) APN="" ;;
		другой) APN=$(wt --inputbox "APN:" 9 60 "$def") || return 1 ;;
		*) APN=$c ;;
	esac
	save
}

# --- действия ---------------------------------------------------------------------------------

do_install() {
	local args=() opts lte=0
	ask_host || return
	choose_subs || return
	opts=$(wt --checklist "$(router_summary)\n\nЧто сделать:" 20 78 3 \
		vpn "поставить/обновить RF5G Toolbox (sing-box, подписки, cron)" ON \
		lte "настроить модем: APN, только IPv4, LTE основным каналом" $([ -n "$(info modem)" ] && echo ON || echo OFF)) || return
	[[ "$opts" == *vpn* ]] || { msg "Без установки VPN делать нечего"; return; }
	if [[ "$opts" == *lte* ]]; then
		[ -n "$(info modem)" ] || { msg "Модем не найден на роутере — подключите его и подождите минуту"; return; }
		choose_apn || return
		[ -z "$APN" ] && [ -z "$(info g5)" ] && { msg "Без luci-app-5gmodem APN нужен явно"; return; }
		if [ -n "$APN" ]; then args+=("--lte=$APN"); else args+=(--lte); fi
		lte=1
	fi
	whiptail --title "$T" --yesno "Роутер: $HOST\nПодписки: $SUBS\nМодем: $([ $lte = 1 ] && echo "APN ${APN:-авто}" || echo "не трогать")\n\nЗапустить установку?" 12 70 || return
	clear
	echo "tools/install.sh ${args[*]} $HOST $SUBS"; echo
	# shellcheck disable=SC2086
	if tools/install.sh "${args[@]}" "$HOST" $SUBS; then
		echo; echo "Установка прошла. Туннель поднимается до 1–2 минут (sing-box выбирает сервер)."
	else
		echo; echo "УСТАНОВКА ЗАВЕРШИЛАСЬ С ОШИБКОЙ (см. выше)."
	fi
	pause
}

do_wifi() {
	local items=() ssid key r sig enc
	ask_host || return
	"${SSH[@]}" "$HOST" 'cat > /usr/bin/wifi-join; chmod 755 /usr/bin/wifi-join' < rf5g-toolbox/files/usr/bin/wifi-join
	whiptail --title "$T" --infobox "Сканирую сети вокруг роутера…" 7 50
	"${SSH[@]}" "$HOST" wifi-join -L > "$TMP/scan" 2>/dev/null
	# радио<TAB>сигнал<TAB>шифрование<TAB>SSID, сильные сверху
	while IFS=$'\t' read -r r sig enc ssid; do
		[ -n "$ssid" ] && items+=("$ssid" "$sig dBm, $enc, $r")
	done < "$TMP/scan"
	items+=("—" "отключить клиента Wi-Fi")
	ssid=$(wt --menu "Сеть для выхода в интернет (роутер — клиент Wi-Fi):" 20 78 11 "${items[@]}") || return
	if [ "$ssid" = "—" ]; then "${SSH[@]}" "$HOST" wifi-join -d; pause; return; fi
	key=$(wt --passwordbox "Ключ сети «$ssid» (пусто — открытая):" 9 60) || return
	clear; echo "Подключаю роутер к «$ssid» (если вы на Wi-Fi роутера, связь может прерваться)…"
	if [ -n "$key" ]; then
		printf '%s\n' "$key" | "${SSH[@]}" "$HOST" "wifi-join '${ssid//\'/\'\\\'\'}' -"
	else
		"${SSH[@]}" "$HOST" "wifi-join '${ssid//\'/\'\\\'\'}'"
	fi
	pause
}

do_mode() {
	local c
	ask_host || return
	"${SSH[@]}" "$HOST" 'cat > /usr/bin/modem-mode; chmod 755 /usr/bin/modem-mode' < rf5g-toolbox/files/usr/bin/modem-mode
	whiptail --title "$T" --infobox "Спрашиваю модем…" 7 50
	"${SSH[@]}" "$HOST" modem-mode > "$TMP/mode" 2>&1
	c=$(wt --menu "$(cat "$TMP/mode")\n\nРежим хранится в модеме. После смены модем перезагрузится,\nluci-app-5gmodem пересоздаст интерфейс за 1–2 минуты." 20 90 4 \
		mbim "MBIM — через ModemManager (как сейчас работает)" \
		qmi "QMI — драйвер qmi_wwan, без ModemManager" \
		revert "вернуть режим до последнего переключения" \
		нет "ничего не менять") || return
	[ "$c" = нет ] && return
	clear
	"${SSH[@]}" -t "$HOST" "modem-mode $c"
	pause
}

do_status() {
	ask_host || return
	{
		router_summary; echo
		"${SSH[@]}" "$HOST" '
			printf "Туннель: "; curl -s -m 15 -o /dev/null -w "%{http_code} за %{time_total} с\n" -x socks5h://127.0.0.1:7896 https://www.gstatic.com/generate_204 || echo "не отвечает"
			g() { printf "  %s → %s\n" "$1" "$(curl -s -m5 http://127.0.0.1:9090/proxies/$2 | jsonfilter -e @.now 2>/dev/null)"; }
			g select select; g auto auto; g whitelist whitelist
			printf "Маршрут по умолчанию: "; ip r | sed -n "1s/ proto.*//p"
			echo; [ -x /usr/bin/modem-log ] && { modem-log stats; echo; echo "Последние записи:"; modem-log show 12; }'
	} > "$TMP/status" 2>&1
	whiptail --title "$T — состояние" --scrolltext --textbox "$TMP/status" 30 100
}

while :; do
	c=$(wt --menu "Роутер: $HOST" 17 70 7 \
		1 "Установить / обновить VPN и модем" \
		2 "Подписки: выбрать, добавить, проверить" \
		3 "Подключить роутер к Wi-Fi" \
		4 "Состояние и журнал модема" \
		6 "Режим модема: MBIM / QMI" \
		5 "Сменить адрес роутера" \
		0 "Выход") || break
	case $c in
		1) do_install ;;
		2) check_subs_menu ;;
		3) do_wifi ;;
		4) do_status ;;
		6) do_mode ;;
		5) ask_host && msg "$(router_summary)" 14 78 ;;
		0) break ;;
	esac
done
clear
