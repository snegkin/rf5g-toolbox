'use strict';
// Подписки Happ (xray JSON, массив конфигов) -> конфиг xray для tproxy на OpenWrt.
//   ucode convert.uc [ПРЕФИКС=]файл.json ...   (конфиг — в stdout, итог — строкой «rf5g: …» в stderr)
// Серверы берутся как есть (Happ — тот же xray: Reality, finalmask и прочее работают как в приложении),
// до PER_REMARK на пункт подписки (обход — до 30). Теги: «wl/<имя> #n» — обход белых списков
// («глушилок», «ОБХОД», «БС»), «rg/<имя> #n» — остальные.
// Группы — балансировщики leastPing: auto (все), whitelist (wl/), regular (rg/); задержки меряет
// burstObservatory: при старте все серверы разом, дальше раз в RF5G_PROBE минут (vpn.probe, по умолчанию 15),
// проверки разнесены по интервалу случайно — без всплеска соединений через модем.
// Куда идёт трафик LAN — правило main: группа, direct или один сервер; выбор — RF5G_SELECT
// (из /etc/config/rf5g, vpn.select), на лету его меняет rf5g-select через API xray.
// direct-wl — напрямую, а при белых списках группа whitelist; что сейчас — решает rf5g-direct-check
// (RF5G_ROUTE: direct | whitelist).
import { readfile } from 'fs';

const TEST_URL = 'https://www.gstatic.com/generate_204';
const PER_REMARK = 3, PER_REMARK_WL = 30;
const TPROXY_PORT = 7895, SOCKS_PORT = 7896;
const API = '127.0.0.1:10085', METRICS = '127.0.0.1:11111';
const PROTOCOLS = [ 'vless', 'vmess', 'trojan', 'shadowsocks' ];
// частные и служебные сети — напрямую (их же не заворачивает nft, это — для socks-входа)
const PRIVATE = [ '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12',
	'192.168.0.0/16', '224.0.0.0/4', '240.0.0.0/4', '::1/128', 'fc00::/7', 'fe80::/10' ];

let sources = [];
for (let arg in ARGV) {
	let m = match(arg, /^([^=]*)=(.*)$/);
	let pfx = m ? m[1] : '', file = m ? m[2] : arg;
	let data = json(readfile(file) ?? 'null');
	if (type(data) != 'array') {
		warn(sprintf('rf5g: %s is not a subscription, skipped\n', file));
		continue;
	}
	push(sources, { pfx: pfx, data: data });
}

function is_wl_name(name) {
	return index(name, 'глушилок') >= 0 || index(name, 'ОБХОД') >= 0 || index(name, '( БС )') >= 0;
}

// сервер годится как есть: протокол из PROTOCOLS, есть адрес, нет цепочки через другие outbounds
function usable(o) {
	if (!(o?.protocol in PROTOCOLS))
		return false;
	let s = o.settings ?? {};
	let v = s.vnext?.[0] ?? s.servers?.[0] ?? s;
	let addr = v?.address;
	if (!addr || addr == '0.0.0.0' || !(v.port ?? s.port))
		return false;
	return !o.streamSettings?.sockopt?.dialerProxy && !o.proxySettings;
}

let seen = {}, tags = {}, outs = [], wl = [], rg = [];

for (let sub in sources)
for (let c in sub.data) {
	let name = (sub.pfx ? sub.pfx + ' ' : '') + trim(replace(c.remarks ?? 'server', /[\t ]+/g, ' '));
	let is_wl = is_wl_name(name);
	let limit = is_wl ? PER_REMARK_WL : PER_REMARK;
	let n = 0;

	for (let o in (c.outbounds ?? [])) {
		if (!usable(o))
			continue;
		let key = sprintf('%s|%J|%J', o.protocol, o.settings, o.streamSettings);
		if (seen[key])
			continue;
		if (n >= limit)
			break;
		n++;

		let tag = sprintf('%s/%s #%d', is_wl ? 'wl' : 'rg', name, n);
		while (tags[tag])
			tag += '+';
		seen[key] = tags[tag] = true;

		push(outs, { ...o, tag: tag });
		push(is_wl ? wl : rg, tag);
	}
}

let all = [ ...wl, ...rg ];
if (length(all) < 1) {
	warn('rf5g: no usable servers in subscription\n');
	exit(1);
}

let balancers = [], groups = [];
function balancer(tag, prefix, members) {
	if (!length(members))
		return;
	// никто не ответил на проверку — первый сервер группы, а не direct
	push(balancers, { tag: tag, selector: prefix, strategy: { type: 'leastPing' }, fallbackTag: members[0] });
	push(groups, tag);
}
balancer('auto', [ 'wl/', 'rg/' ], all);
balancer('whitelist', [ 'wl/' ], wl);
balancer('regular', [ 'rg/' ], rg);

// правило main: группа (balancerTag), direct или сервер (outboundTag)
// интервал проверки серверов, мин; частые — по 2 замера за круг, редкие — по одному (иначе круг вдвое длиннее)
let probe = int(getenv('RF5G_PROBE') ?? 15);
if (!(probe in [ 1, 5, 15, 30, 60 ]))
	probe = 15;

let sel = getenv('RF5G_SELECT') ?? 'auto';
if (sel == 'direct-wl')
	sel = getenv('RF5G_ROUTE') == 'whitelist' && ('whitelist' in groups) ? 'whitelist' : 'direct';
if (!(sel in groups) && sel != 'direct' && !tags[sel])
	sel = 'auto';
let main = { ruleTag: 'main', inboundTag: [ 'tproxy-in', 'socks-in' ] };
if (sel in groups)
	main.balancerTag = sel;
else
	main.outboundTag = sel;

let sniff = { enabled: true, destOverride: [ 'http', 'tls', 'quic' ], routeOnly: true };

let cfg = {
	// без журнала соединений (история посещений клиентов LAN) и без строки на каждую неудачную проверку сервера
	log: { loglevel: 'error', access: 'none' },
	api: { tag: 'api', listen: API, services: [ 'RoutingService', 'ObservatoryService' ] },
	metrics: { tag: 'metrics', listen: METRICS },
	burstObservatory: {
		subjectSelector: [ 'wl/', 'rg/' ],
		pingConfig: { destination: TEST_URL, interval: `${probe}m`, sampling: probe < 5 ? 2 : 1, timeout: '5s' }
	},
	inbounds: [
		{ tag: 'tproxy-in', listen: '::', port: TPROXY_PORT, protocol: 'dokodemo-door',
		  settings: { network: 'tcp,udp', followRedirect: true },
		  streamSettings: { sockopt: { tproxy: 'tproxy' } }, sniffing: sniff },
		{ tag: 'socks-in', listen: '127.0.0.1', port: SOCKS_PORT, protocol: 'socks',
		  settings: { udp: true }, sniffing: sniff }
	],
	outbounds: [
		...outs,
		{ tag: 'direct', protocol: 'freedom' },
		{ tag: 'block', protocol: 'blackhole' }
	],
	routing: {
		domainStrategy: 'AsIs',
		balancers: balancers,
		rules: [
			{ ruleTag: 'private', ip: PRIVATE, outboundTag: 'direct' },
			main
		]
	}
};

printf('%.J\n', cfg);
warn(sprintf('rf5g: %d servers (whitelist %d, regular %d)\n', length(all), length(wl), length(rg)));
