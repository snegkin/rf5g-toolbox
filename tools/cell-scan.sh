#!/bin/bash
# Перебор LTE-сот на роутере с компьютера: выложить cell-scan, запустить перебор, показывать
# ход, в конце забрать результат и собрать отчёт private/cell-scan/<дата>_<оператор>.md (таблица,
# ссылки на базовые станции 4cells.ru). Перебор идёт на роутере в фоне — обрыв SSH ему не мешает,
# повторный запуск с --attach подхватит идущий перебор.
#   tools/cell-scan.sh [-r root@host] [scan [--speed] [N [PCI:EARFCN…]] | scan-freq [--speed] [EARFCN…]]
#   tools/cell-scan.sh [-r root@host] --attach      — дождаться идущего перебора и забрать отчёт
#   tools/cell-scan.sh [-r root@host] --report [PLMN…] — отчёт по прогонам из /root/cell-scan.tsv,
#                                                     без PLMN — по каждому оператору свой файл
# По умолчанию: scan (до 12 соседних сот). Роутер — root@192.168.10.1 (как в setup.sh) или ROUTER из окружения.
set -e
cd "$(dirname "$0")/.."
R=${ROUTER:-root@192.168.10.1}
[ "$1" = -r ] && { R=$2; shift 2; }
SSH="ssh -o ConnectTimeout=8 -o ServerAliveInterval=15 $SSH_OPTS $R"  # SSH_OPTS — например -o HostKeyAlias=…
OUT=private/cell-scan
mkdir -p "$OUT"

opfile() { case $1 in 25001) echo mts ;; 25002) echo megafon ;; 25099) echo beeline ;;
	25020) echo t2-rostelecom ;; 25011) echo yota ;; *) echo "${1:-cells}" ;; esac; }

report() {  # $1 — прогон (время RUN) или пусто — все; $2… — PLMN или пусто — по файлу на каждый
	local tsv run=$1 p
	shift
	tsv=$(mktemp)
	$SSH 'cat /root/cell-scan.tsv' > "$tsv" || { echo "на роутере нет /root/cell-scan.tsv"; return 1; }
	[ $# -gt 0 ] || set -- $(awk -F'\t' -v run="$run" 'NR > 1 && (run == "" || $1 == run) && !s[$5]++ { print $5 }' "$tsv")
	for p; do report_one "$tsv" "$run" "$p"; done
	rm -f "$tsv"
}

report_one() {  # $1 — tsv, $2 — прогон или пусто, $3 — PLMN
	local tsv=$1 md
	md="$OUT/$(date +%F_%H%M)_$(opfile "$3").md"
	awk -F'\t' -v run="$2" -v plmn="$3" '
		function op(p) { return p == "25001" ? "МТС" : p == "25002" ? "МегаФон" : p == "25099" ? "Билайн" : \
			p == "25020" ? "Т2 / Ростелеком" : p == "25000" ? "Ростелеком (25000)" : p == "25011" ? "Yota" : p }
		function verdict(v) { return v == "ОТКРЫТО" ? "**открыто**" : v == "БЕЛЫЙ_СПИСОК" ? "белый список" : \
			v == "НЕТ_ИНТЕРНЕТА" ? "нет интернета" : v }
		function sp(v) { return v == "" || v == "-" ? "—" : v + 0 == 0 ? "✕" : v }
		NR == 1 { next }
		run != "" && $1 != run { next }
		plmn != "" && $5 != plmn { next }
		$1 != cur {
			cur = $1
			speed = $21 == "speed"
			printf "\n## %s — %s, модем %s, %s%s\n\n", $1, op($5), $2, ($20 == "freq" ? "перебор частот" : "перебор сот"), \
				(speed ? ", замер скорости" : "")
			print "| Цель | Удержалась | Сота (PCI / EARFCN / диапазон) | eNB | RSRP | SINR | Режим | Белый список | Вне списка | Туннель | WireGuard |" \
				(speed ? " Напрямую ↓ / ↑, Мбит/с | Туннель ↓ / ↑, Мбит/с |" : "") " Сайты | Вышка |"
			print "|---|---|---|---|---|---|---|---|---|---|---|" (speed ? "---|---|" : "") "---|---|"
		}
		{
			held = $4 == "да" ? "да" : $4 == "нет" ? "нет, ушёл" : $4 == "нет_рег" ? "нет регистрации" : $4 == "отказ" ? "модем отказал" : $4
			v = ($4 == "да") ? verdict($13) : "—"
			link = $18 != "" ? "[4cells](" $18 ")" : ""
			det = ($4 == "да") ? $17 : ""; gsub(/\|/, "/", det)
			spd = !speed ? "" : $4 != "да" ? " | |" : \
				sprintf(" %s%s / %s | %s / %s |", sp($22), ($23 == "ya" ? " (ya)" : ""), sp($24), sp($25), sp($26))
			tun = $16 ($16 == "да" && $27 ~ /^[0-9]+$/ ? " (" $27 " с)" : "")
			printf "| %s | %s | %s / %s / %s | %s | %s | %s | %s | %s | %s | %s | %s |%s %s | %s |\n", \
				$3, held, $7, $8, $9, $10, $11, $12, v, ($4 == "да" ? $14 : ""), ($4 == "да" ? $15 : ""), \
				($4 == "да" ? tun : ""), ($4 == "да" ? ($28 == "" ? "-" : $28) : ""), spd, det, link
		}' "$tsv" > "$md.body"
	{
		echo "# Перебор сот: белые списки и скорость"
		echo
		echo "Проверка напрямую через модем, мимо туннеля. Белый список: ya.ru, gosuslugi.ru, vk.com; вне списка:"
		echo "google.com/generate_204, 1.1.1.1, github.com. «Открыто» — открылось что-то вне списка; «белый список» —"
		echo "только из списка. «Нет, ушёл» — фиксацию модем не удержал (сеть увела на другую соту), строка"
		echo "показывает, куда; сайты там не проверялись. Туннель проверяется, только если маршрут по умолчанию"
		echo "через модем; в скобках — за сколько поднялся (ждём до 90 с; до 21.12.2026 — одна попытка 15 с, «нет» там"
		echo "ненадёжно). WireGuard — отвечает ли сервер в туннеле WireGuard роутера, если он идёт напрямую через модем."
		echo "Ссылки на 4cells.ru — по eNB и TAC обслуживающей соты."
		echo "Скорость (прогоны с --speed): по 15 с на замер; напрямую — cloudflare, закрыт — скачивание с CDN"
		echo "яндекса (ya); через туннель — если он поднялся. ✕ — не получилось, — — не мерили."
		cat "$md.body"
	} > "$md"
	rm -f "$md.body"
	echo "отчёт: $md"
}

case "$1" in
	--report) shift; report "" "$@"; exit ;;
	--attach) attach=1 ;;
	scan-freq) ;;
	scan|'') set -- scan "${@:2}" ;;
	*) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac

if [ -z "$attach" ]; then
	$SSH 'cat > /usr/bin/cell-scan; chmod 755 /usr/bin/cell-scan' < rf5g-toolbox/files/usr/bin/cell-scan
	$SSH '[ -f /tmp/cell-scan.active ] && kill -0 "$(cat /tmp/cell-scan.active)" 2>/dev/null' &&
		{ echo "перебор уже идёт — подключаюсь (--attach)"; } ||
		$SSH "/usr/bin/cell-scan $* > /tmp/cell-scan.out 2>&1 < /dev/null & sleep 2"
fi

# ход перебора: новые строки /tmp/cell-scan.out раз в 20 с; обрыв связи — ждём и пробуем снова
seen=0
while :; do
	if txt=$($SSH 'cat /tmp/cell-scan.out' 2>/dev/null); then
		n=$(printf '%s\n' "$txt" | wc -l)
		[ "$n" -gt "$seen" ] && printf '%s\n' "$txt" | tail -n +$((seen + 1)) && seen=$n
		case "$txt" in *"итог в "*|*прервано*) break ;; esac
	else
		echo "… нет связи с роутером, жду"
	fi
	sleep 20
done
run=$($SSH 'tail -n 1 /root/cell-scan.tsv' | cut -f1)
report "$run"
