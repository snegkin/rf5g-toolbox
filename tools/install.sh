#!/bin/sh
# Установка RF5G Toolbox на роутер OpenWrt по SSH без сборки пакета (24.10 — opkg, 25.x — apk); пакет — см. README.
#   tools/install.sh [--lte[=APN]] root@192.168.1.216 private/burger.conf private/panther.conf
# --lte[=APN] — ещё и LTE-модем (модем должен быть подключён):
#   прошивка с luci-app-5gmodem — интерфейс модема создаёт он; install.sh выставляет на нём APN (если задан,
#     иначе остаётся автоматический по оператору), allowedauth none, iptype ipv4 и делает его основным
#     каналом (netpri.sh); сторож lte-watchdog не ставится — у 5gmodem своё здоровье связи;
#   в обоих случаях — страж SIM sim-guard (cron): модем застрял на пустой eSIM → вернуть физическую SIM;
#   обычная прошивка — ModemManager, интерфейс lte (APN обязателен), зона wan, Wi-Fi wwan запасным, сторож.
#   APN: МегаФон internet, Ростелеком (сеть T2) internet.rtk.ru, МТС internet.mts.ru,
#        Билайн internet.beeline.ru, T2 internet.tele2.ru, Yota internet.yota.
#   Меню с выбором APN, подписок и Wi-Fi: tools/setup.sh
# --pkg=КАТАЛОГ — поставить собранные пакеты (*.apk или *.ipk из tools/build.sh) вместо копирования файлов.
# luci-app-5gmodem ставится по умолчанию, если его нет (--no-5gmodem — не ставить): последний релиз
#   github.com/fildunsky/luci-app-5gmodem качается здесь в private/pkg/5gmodem/ (старые удаляются) и
#   ставится файлом; .apk проверяется ключом фида из официального установщика. Стоящий не обновляет.
#   Не вышло — предупреждение, дальше без него (своя ветка lte + сторож).
# Аргументы — conf-файлы подписок (формат rf5g-toolbox/files/usr/share/rf5g/sub.conf.example), не голые ссылки.
# Ставит sing-box и зависимости, кладёт скрипты, conf-файлы подписок, cron (подписки, сторож LTE,
# журнал модема modem-log), включает службу.
# SSClash (если стоит) выключает: два прокси на одном br-lan конфликтуют.
set -e
LTE=""; APN=""; G5=1; PKG=
while :; do
	case "$1" in
		--lte) LTE=1; shift ;;
		--lte=*) LTE=1; APN=${1#--lte=}; shift ;;
		--no-5gmodem) G5=; shift ;;
		--pkg=*) PKG=${1#--pkg=}; shift ;;
		*) break ;;
	esac
done
[ -n "$1" ] && [ -n "$2" ] || { echo "usage: $0 [--no-5gmodem] [--lte[=APN]] [--pkg=DIR] root@router sub1.conf [sub2.conf ...]" >&2; exit 1; }
H="$1"; shift
# пути к conf — от текущего каталога (до cd в корень репозитория); проверка формата
n=$#
while [ $n -gt 0 ]; do
	f=$1; shift; n=$((n-1))
	[ -r "$f" ] || { echo "$f: файл не найден" >&2; exit 1; }
	grep -q "^SUB_URL=" "$f" && grep -q "^HWID=" "$f" || {
		echo "$f: не conf подписки (нужны SUB_URL, HWID, UA… — см. rf5g-toolbox/files/usr/share/rf5g/sub.conf.example)" >&2; exit 1; }
	case "$f" in *.conf) ;; *) echo "$f: имя должно оканчиваться на .conf" >&2; exit 1 ;; esac
	case "$f" in /*) ;; *) f="$PWD/$f" ;; esac
	set -- "$@" "$f"
done
if [ -n "$PKG" ]; then
	PKG=$(cd "$PKG" && pwd) && ls "$PKG"/rf5g-toolbox[-_]*.[ai]pk >/dev/null 2>&1 ||
		{ echo "$PKG: нет пакета rf5g-toolbox (*.apk / *.ipk) — собрать: tools/build.sh" >&2; exit 1; }
fi
cd "$(dirname "$0")/.."
R="ssh -o LogLevel=ERROR $H"

# пакеты: curl — скачивание подписки и сторож, kmod-nft-tproxy — перехват трафика LAN
$R 'set -e
	PKGS="sing-box curl ca-bundle kmod-nft-tproxy"
	need=""
	if command -v apk >/dev/null; then
		for p in $PKGS; do apk info -e $p >/dev/null 2>&1 || need="$need $p"; done
		[ -z "$need" ] || { apk update && apk add $need; }
	elif command -v opkg >/dev/null; then
		for p in $PKGS; do opkg list-installed | grep -q "^$p " || need="$need $p"; done
		[ -z "$need" ] || { opkg update && opkg install $need; }
	else
		echo "нет ни apk, ни opkg" >&2; exit 1
	fi
	command -v sing-box >/dev/null || { echo "sing-box не установился" >&2; exit 1; }
	sing-box version | head -1'

# luci-app-5gmodem, если его нет (по умолчанию; --no-5gmodem — не ставить): пакет последней версии
# скачивается здесь (tools/fetch-5gmodem.sh → private/pkg/5gmodem/<версия>/) и ставится на роутер файлом —
# доступ к GitHub роутеру не нужен, зависимости — из репозиториев OpenWrt.
if [ -n "$G5" ]; then
	if $R '[ -d /usr/share/5gmodem ]'; then
		echo "5gmodem: уже стоит, не трогаю (обновление — в LuCI или установщиком из README пакета)"
	elif ! G5D=$(tools/fetch-5gmodem.sh); then
		echo "5gmodem: пакета нет ни в сети, ни локально — продолжаю без него" >&2
	elif $R 'command -v apk >/dev/null'; then
		# ключ фида — из официального установщика; его отпечаток там же (как проверяет сам установщик)
		PEM=$(sed -n "/5gmodem.pem\" <<'PUBLIC_KEY'/,/^PUBLIC_KEY/p" "$G5D/install.sh" | sed '1d;$d')
		SUM=$(grep -o "printf '%s  %s\\\\n' [0-9a-f]\{64\} \"\$work/keys/5gmodem.pem\"" "$G5D/install.sh" | grep -o "[0-9a-f]\{64\}")
		if [ -z "$PEM" ] || [ "$(printf '%s\n' "$PEM" | sha256sum | cut -d' ' -f1)" != "$SUM" ]; then
			echo "5gmodem: ключ фида в установщике не сходится с отпечатком — продолжаю без него" >&2
		else
			A=$(ls "$G5D"/luci-app-5gmodem-*.apk | head -1)
			printf '%s\n' "$PEM" | $R '[ -e /etc/apk/keys/5gmodem.pem ] || cat > /etc/apk/keys/5gmodem.pem'
			$R "cat > /tmp/$(basename "$A")" < "$A"
			echo "5gmodem: ставлю $(basename "$A")"
			$R "apk update >/dev/null; apk add /tmp/$(basename "$A"); r=\$?; rm -f /tmp/$(basename "$A"); exit \$r" ||
				echo "5gmodem: установка не удалась — продолжаю без него" >&2
		fi
	else
		I=$(ls "$G5D"/luci-app-5gmodem_*_all.ipk | head -1)
		$R "cat > /tmp/$(basename "$I")" < "$I"
		echo "5gmodem: ставлю $(basename "$I") (sha256 сверен с ipk-sha256sums)"
		$R "opkg update >/dev/null; opkg install /tmp/$(basename "$I"); r=\$?; rm -f /tmp/$(basename "$I"); exit \$r" ||
			echo "5gmodem: установка не удалась — продолжаю без него" >&2
	fi
fi

# панель sing-box (clash API :9090): есть у ssclash (/opt/clash/ui) — берём её; нет — zashboard последней
# версии, скачанный здесь (tools/fetch-zashboard.sh → private/pkg/zashboard/<версия>/ui), в /usr/share/rf5g/ui
if $R '[ -f /opt/clash/ui/index.html ]'; then
	echo "панель: ssclash (/opt/clash/ui)"
elif ! ZD=$(tools/fetch-zashboard.sh); then
	echo "панель: zashboard нет ни в сети, ни локально — без панели (выбор группы — на странице LuCI)" >&2
elif [ "$($R 'cat /usr/share/rf5g/ui/VERSION 2>/dev/null')" = "$(cat "$ZD/ui/VERSION")" ]; then
	echo "панель: zashboard $(cat "$ZD/ui/VERSION") уже стоит"
else
	echo "панель: ставлю zashboard $(cat "$ZD/ui/VERSION") в /usr/share/rf5g/ui"
	tar -C "$ZD/ui" -czf - . | $R 'rm -rf /usr/share/rf5g/ui.new; mkdir -p /usr/share/rf5g/ui.new &&
		tar -xzf - -C /usr/share/rf5g/ui.new && rm -rf /usr/share/rf5g/ui && mv /usr/share/rf5g/ui.new /usr/share/rf5g/ui'
fi

$R '/etc/init.d/sing-box disable 2>/dev/null; /etc/init.d/sing-box stop 2>/dev/null
	[ -x /etc/init.d/clash ] && { /etc/init.d/clash stop; /etc/init.d/clash disable; } 2>/dev/null
	mkdir -p /usr/share/rf5g /etc/rf5g/subs.d /etc/rf5g/cache
	chmod 700 /etc/rf5g /etc/rf5g/subs.d; true'

if [ -n "$PKG" ]; then
	# собранные пакеты: зависимости — из репозиториев OpenWrt, uci-defaults (перенос с happ-vpn, cron)
	# выполняет сам менеджер пакетов; свои настройки /etc/config/rf5g он не затирает
	$R 'rm -rf /tmp/rf5g-pkg; mkdir -p /tmp/rf5g-pkg'
	for f in "$PKG"/*rf5g-toolbox*.[ai]pk; do $R "cat > /tmp/rf5g-pkg/$(basename "$f")" < "$f"; done
	echo "пакеты: $(cd "$PKG" && ls *rf5g-toolbox*.[ai]pk | tr '\n' ' ')"
	$R 'set -e; cd /tmp/rf5g-pkg
		if command -v apk >/dev/null; then apk add --allow-untrusted ./*.apk; else opkg install ./*.ipk; fi
		rm -rf /tmp/rf5g-pkg /etc/config/rf5g.apk-new /etc/config/rf5g-opkg
		rm -f /tmp/luci-indexcache* /tmp/luci-modulecache/* 2>/dev/null; /etc/init.d/rpcd reload'
else
# файлы пакетов rf5g-toolbox и luci-app-rf5g-toolbox — как их разложил бы .apk; свои настройки
# (/etc/config/rf5g) не затираются; сценарий первой установки (перенос с happ-vpn, cron) — после подписок
tar -C rf5g-toolbox/files --exclude=./etc/config/rf5g -czf - . | $R 'tar -xzf - -C /'
# версия (на странице) — из Makefile, с пометкой, что поставлено файлами
echo "$(sed -n 's/^PKG_VERSION:=//p' rf5g-toolbox/Makefile)+files" | $R 'cat > /usr/share/rf5g/version'
$R '[ -f /etc/config/rf5g ] || [ -f /etc/config/happvpn ] || cat > /etc/config/rf5g' < rf5g-toolbox/files/etc/config/rf5g
tar -C luci-app-rf5g-toolbox/root -czf - . | $R 'tar -xzf - -C /'
tar -C luci-app-rf5g-toolbox/htdocs -czf - . | $R 'tar -xzf - -C /www'
$R 'sh /etc/uci-defaults/90-rf5g && rm -f /etc/uci-defaults/90-rf5g
	rm -f /tmp/luci-indexcache* /tmp/luci-modulecache/* 2>/dev/null; /etc/init.d/rpcd reload'
fi
for f in "$@"; do
	$R "cat > /etc/rf5g/subs.d/$(basename "$f"); chmod 600 /etc/rf5g/subs.d/*.conf" < "$f"
done

# Стартовая копия подписок — скачиваем здесь: у роутера на свежей установке туннеля ещё нет, а сайты
# подписок под белыми списками закрыты (16.12.2026, Ростелеком). Роутер потом обновляет их сам.
SUBTMP=$(mktemp -d); trap 'rm -rf "$SUBTMP"' EXIT
for f in "$@"; do
	n=$(basename "$f" .conf)
	( . "$f"; curl -sf -m 60 -A "$UA" -H "X-Device-Locale: ${LOCALE:-ru}" -H "X-HWID: $HWID" \
		-H "X-Device-OS: $DEV_OS" -H "X-Ver-OS: $VER_OS" -H "X-Device-model: $MODEL" \
		-o "$SUBTMP/$n.json" "$SUB_URL" ) &&
	python3 -I -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d else 1)' "$SUBTMP/$n.json" 2>/dev/null &&
	$R "cat > /etc/rf5g/cache/$n.json" < "$SUBTMP/$n.json" &&
	echo "$n: подписка скачана здесь и передана роутеру ($(wc -c < "$SUBTMP/$n.json") байт)" ||
	echo "$n: здесь подписку скачать не удалось — роутер попробует сам"
done

# LTE-модем (по --lte)
[ -n "$LTE" ] && $R "APN='$APN'"'
	set -e
	D=$(date +%F)
	for c in network firewall; do [ -e /etc/config/$c.bak-lte-$D ] || cp /etc/config/$c /etc/config/$c.bak-lte-$D; done
	setopt() { [ "$(uci -q get network.$IF.$1)" = "$2" ] || { uci set network.$IF.$1="$2"; CH=1; }; }
	CH=0
	if [ -d /usr/share/5gmodem ]; then
		IF=$(uci -q get 5gmodem.@5gmodem[0].network || true)
		[ -n "$IF" ] || IF=$(uci show network | sed -n "s/^network\.\([^.]*\)\.proto=.modemmanager.$/\1/p" | head -1)
		[ -n "$IF" ] || { echo "lte: luci-app-5gmodem ещё не создал интерфейс модема — подключите модем, подождите минуту и повторите" >&2; exit 1; }
		[ -n "$APN" ] && setopt apn "$APN"
		setopt allowedauth none
		setopt iptype ipv4
		uci commit network
		[ $CH = 1 ] && { ifdown $IF; ifup $IF; }
		# приоритет ставится только интерфейсу с адресом — ждём до 90 с
		i=0; while [ $i -lt 90 ] && [ -z "$(ifstatus $IF | jsonfilter -e "@[\"ipv4-address\"][0].address")" ]; do sleep 5; i=$((i+5)); done
		/usr/share/5gmodem/netpri.sh set $IF >/dev/null 2>&1 || echo "lte: основным канал станет, когда $IF получит адрес (LuCI → Модем → приоритет)"
		echo "lte: интерфейс $IF (luci-app-5gmodem), APN $(uci -q get network.$IF.apn || echo авто), основной канал"
		/usr/bin/sim-guard status | sed "s/^/lte: /"; /usr/bin/sim-guard | sed "s/^/lte: /"
		exit 0
	fi
	[ -n "$APN" ] || { echo "lte: укажите APN: --lte=internet (МегаФон), --lte=internet.rtk.ru (Ростелеком)…" >&2; exit 1; }
	if command -v apk >/dev/null; then apk info -e modemmanager >/dev/null 2>&1 || { apk update && apk add modemmanager; }
	else opkg list-installed | grep -q "^modemmanager " || { opkg update && opkg install modemmanager; }; fi
	/etc/init.d/modemmanager enable; /etc/init.d/modemmanager start 2>/dev/null || true
	# путь USB-устройства модема: от узла cdc-wdm (MBIM/QMI) на уровень устройства
	W=$(ls /sys/class/usbmisc 2>/dev/null | grep cdc-wdm | head -1)
	[ -n "$W" ] || { echo "lte: модем не найден (нет cdc-wdm) — подключите и повторите с --lte" >&2; exit 1; }
	DEVP=$(dirname "$(readlink -f /sys/class/usbmisc/$W/device)")
	echo "lte: модем $(cat $DEVP/idVendor):$(cat $DEVP/idProduct) $(cat $DEVP/product 2>/dev/null), $DEVP, APN $APN"
	IF=lte
	uci -q get network.lte >/dev/null || { uci set network.lte=interface; CH=1; }
	setopt proto modemmanager
	setopt device "$DEVP"
	setopt apn "$APN"
	setopt allowedauth none
	setopt iptype ipv4
	setopt metric 10
	setopt loglevel ERR
	uci -q get network.wwan >/dev/null && uci set network.wwan.metric=50
	Z=$(uci show firewall | sed -n "s/^firewall\.\([^.=]*\)\.name=.wan.$/\1/p" | head -1)
	uci -q get firewall.$Z.network | grep -qw lte || uci add_list firewall.$Z.network=lte
	uci commit network; uci commit firewall
	/etc/init.d/network reload; /etc/init.d/firewall reload >/dev/null 2>&1
	[ $CH = 1 ] && { ifdown lte; ifup lte; } || true
	/usr/bin/sim-guard status | sed "s/^/lte: /"; /usr/bin/sim-guard | sed "s/^/lte: /"'

$R 'grep -q rf5g-update /etc/crontabs/root 2>/dev/null || echo "41 */6 * * * /usr/bin/rf5g-update" >> /etc/crontabs/root
	# предпочтительная сота (настройка на странице LuCI; пока не задана — ничего не делает)
	grep -q "cell-scan pref" /etc/crontabs/root || echo "*/2 * * * * /usr/bin/cell-scan pref" >> /etc/crontabs/root
	# сторож модема: только если есть интерфейс lte и модемом не управляет luci-app-5gmodem (у него своё здоровье связи)
	uci -q get network.lte >/dev/null && [ ! -d /usr/share/5gmodem ] && { grep -q lte-watchdog /etc/crontabs/root || echo "*/2 * * * * /usr/bin/lte-watchdog" >> /etc/crontabs/root; }
	# журнал модема (/root/modem.log) раз в 5 мин — если есть интерфейс модема (proto modemmanager)
	uci show network | grep -q "\.proto=.modemmanager.$" && { grep -q modem-log /etc/crontabs/root || echo "*/5 * * * * /usr/bin/modem-log" >> /etc/crontabs/root; }
	# страж SIM: модем застрял на пустой eSIM (случайный клик в LuCI) — вернуть физическую SIM
	uci show network | grep -q "\.proto=.modemmanager.$" && { grep -q sim-guard /etc/crontabs/root || echo "*/2 * * * * /usr/bin/sim-guard" >> /etc/crontabs/root; }
	# кнопка/переключатель на корпусе (не reset) — перезапуск модема со снятием питания USB (sim-guard reset),
	# через «Кнопки» luci-app-5gmodem; уже назначенное пользователем не трогаем
	B=/usr/share/5gmodem/buttons.sh
	if [ -x $B ] && uci show network | grep -q "\.proto=.modemmanager.$"; then
		J=$($B detect 2>/dev/null)
		for i in 0 1 2 3; do
			n=$(echo "$J" | jsonfilter -e "@.buttons[$i].name" 2>/dev/null) || break
			[ -n "$n" ] && [ "$n" != reset ] || continue
			t=$(echo "$J" | jsonfilter -e "@.buttons[$i].type")
			cp=$(echo "$J" | jsonfilter -e "@.buttons[$i].cmd_pressed"); cr=$(echo "$J" | jsonfilter -e "@.buttons[$i].cmd_released")
			if [ -z "$cp$cr" ]; then
				[ "$t" = switch ] && $B set "$n" pressed "/usr/bin/sim-guard reset $n" >/dev/null
				$B set "$n" released "/usr/bin/sim-guard reset $n" >/dev/null
				echo "кнопка $n ($(echo "$J" | jsonfilter -e "@.buttons[$i].label"), $t): перезапуск модема"
			fi
			break
		done
	fi
	# сохранять при обновлении прошивки и в sysupgrade -b
	for p in /etc/rf5g/ /usr/share/rf5g/ /usr/bin/rf5g-update /usr/bin/lte-watchdog /usr/bin/wifi-join /usr/bin/modem-log /usr/bin/sim-guard /usr/bin/cell-scan /usr/bin/modem-mode /etc/modem-mode.conf /etc/hotplug.d/usb/30-modem-config /etc/hotplug.d/usb/90-modem-log /root/modem.log /etc/init.d/rf5g \
		/etc/cell-scan.locked /etc/cell-scan.bands /root/cell-scan.tsv /root/cell-scan.log /usr/share/rpcd/ucode/luci.rf5g \
		/usr/share/rpcd/acl.d/luci-app-rf5g-toolbox.json /usr/share/luci/menu.d/luci-app-rf5g-toolbox.json /www/luci-static/resources/view/rf5g/; do
		grep -qxF "$p" /etc/sysupgrade.conf || echo "$p" >> /etc/sysupgrade.conf
	done
	/etc/init.d/cron enable; /etc/init.d/cron restart
	rf5g-update --no-restart && /etc/init.d/rf5g enable &&
	{ /etc/init.d/rf5g running && /etc/init.d/rf5g restart || /etc/init.d/rf5g start; }'
echo "готово; панель: http://<lan-адрес роутера>:9090/ui"
