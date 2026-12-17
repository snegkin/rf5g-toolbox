#!/bin/sh
# Замер модема и серверов обхода на роутере: сигнал, прямой доступ, туннель, скорость через каждый
# рабочий сервер обхода по отдельности (честное сравнение модемов на одном месте).
#   tools/bench.sh root@192.168.1.216 [серверы через запятую (часть адреса) | all — по умолчанию все]
#   all — скорость каждого сервера, ответившего на generate_204 (по одному разу).
# Поднимает временный sing-box с socks-портом на каждый сервер группы whitelist; служба rf5g не трогается.
# --signal-setup НЕ вызывать: вешает DW5821e (docs/findings.md).
set -e
[ -n "$1" ] || { echo "usage: $0 root@router [server1,server2]" >&2; exit 1; }
SPEED="${2:-all}"
ssh -o LogLevel=ERROR "$1" SPEED="$SPEED" sh -s <<'EOS'
M=$(mmcli -L | grep -o "Modem/[0-9]*" | cut -d/ -f2)
echo "== модем"
mmcli -m $M | grep -E "model|firmware revision|access tech|signal quality" | sed 's/^ *|* *//'
mmcli -m $M --signal-get | grep -E "^ *(LTE|5G)|rssi|rsrp|rsrq|snr" | grep -v threshold
echo "== напрямую ya.ru"
for i in 1 2 3 4 5; do curl -s -m10 -o /dev/null -w "%{time_total}s " --interface wwan0 https://ya.ru; done; echo

ucode -l fs -e '
let c = json(fs.readfile("/etc/rf5g/config.json"));
let wl = filter(c.outbounds, o => o.tag == "whitelist")[0].outbounds;
let obs = filter(c.outbounds, o => o.type == "vless" && index(wl, o.tag) >= 0);
let ins = [], rules = [];
for (let i, o in obs) {
	push(ins, { type: "socks", tag: "i" + i, listen: "127.0.0.1", listen_port: 16000 + i });
	push(rules, { inbound: [ "i" + i ], outbound: o.tag });
}
fs.writefile("/tmp/bench.json", sprintf("%J", { log: { level: "error" }, dns: c.dns, inbounds: ins,
	outbounds: [ ...obs, { type: "direct", tag: "direct" } ],
	route: { rules: rules, final: "direct", default_domain_resolver: "sys" } }));
fs.writefile("/tmp/bench.list", join("\n", map(obs, (o, i) => sprintf("%d|%s|%s|%s", 16000 + i,
	o.transport?.type ?? (o.tls?.reality ? "reality" : "tcp"), o.server, o.tag))) + "\n");
'
rm -f /tmp/bench.ok
sing-box run -c /tmp/bench.json >/dev/null 2>&1 & P=$!
sleep 2

echo "== серверы обхода (generate_204)"
while IFS="|" read -r port tr srv tag; do
	r=$(curl -s -m8 -o /dev/null -w "%{http_code} %{time_total}" -x socks5h://127.0.0.1:$port https://www.gstatic.com/generate_204)
	case "$r" in 204*) echo "$port|$tag" >> /tmp/bench.ok;; esac
	echo "$r | $tr | $srv | $tag"
done < /tmp/bench.list | sort -r | awk '/^204/{print; ok++} END{print "работают: " ok+0 " из " NR}'

if [ "$SPEED" = all ]; then
	echo "== скорость каждого работающего (5 МБ, до 30 с)"
	while IFS="|" read -r port tag; do
		curl -s -m30 -o /dev/null -w "%{speed_download}" -x socks5h://127.0.0.1:$port \
			"https://speed.cloudflare.com/__down?bytes=5000000" | awk -v t="$tag" '{printf "%6.2f Мбит/с | %s\n", $1*8/1000000, t}'
	done < /tmp/bench.ok | sort -rn
	SPEED=""
fi
[ -n "$SPEED" ] && echo "== скорость (5 МБ, по 2 раза)"
for s in $(echo "$SPEED" | tr , ' '); do
	port=$(grep "|$s|" /tmp/bench.list | head -1 | cut -d"|" -f1)
	[ -n "$port" ] || { echo "$s: нет в списке"; continue; }
	echo -n "$s:"
	for i in 1 2; do
		curl -s -m40 -o /dev/null -w " %{speed_download}" -x socks5h://127.0.0.1:$port \
			"https://speed.cloudflare.com/__down?bytes=5000000" | awk '{printf " %.1f Мбит/с", $1*8/1000000}'
	done
	echo
done
kill $P; rm -f /tmp/bench.json /tmp/bench.list /tmp/bench.ok
EOS
