'use strict';
// Подписка Happ (xray JSON, массив конфигов) -> конфиг sing-box 1.12 для tproxy на OpenWrt.
// Берёт VLESS (Reality или TLS; tcp/raw, ws, grpc), до PER_REMARK серверов на пункт (обход — до 30).
// Группы: auto (все), whitelist (обход белых списков: «глушилок», «ОБХОД», «БС»), regular (остальные), select (ручной выбор).
import { readfile, access } from 'fs';

const TEST_URL = 'https://www.gstatic.com/generate_204';
const PER_REMARK = 3;
const G_WL = 'whitelist', G_EX = 'regular';
const TPROXY_PORT = 7895;
const MIXED_PORT = 7896;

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

let seen = {}, tags = {}, outs = [], wl = [], ex = [];

function is_wl_name(name) {
	return index(name, 'глушилок') >= 0 || index(name, 'ОБХОД') >= 0 || index(name, '( БС )') >= 0;
}

// xray streamSettings -> sing-box tls + transport; null, если транспорт не поддерживается
function stream(ss) {
	let net = ss.network ?? 'tcp';
	let res = { tls: null, transport: null };

	if (ss.security == 'reality') {
		let r = ss.realitySettings;
		if (!r?.publicKey)
			return null;
		res.tls = {
			enabled: true,
			server_name: r.serverName,
			utls: { enabled: true, fingerprint: r.fingerprint || 'chrome' },
			reality: { enabled: true, public_key: r.publicKey, short_id: r.shortId ?? '' }
		};
	}
	else if (ss.security == 'tls') {
		let t = ss.tlsSettings ?? {};
		res.tls = {
			enabled: true,
			server_name: t.serverName,
			utls: { enabled: true, fingerprint: t.fingerprint || 'chrome' }
		};
		if (length(t.alpn))
			res.tls.alpn = t.alpn;
		if (t.allowInsecure)
			res.tls.insecure = true;
	}
	else if (ss.security && ss.security != 'none')
		return null;

	if (net == 'ws') {
		let w = ss.wsSettings ?? {};
		let path = w.path ?? '/';
		let tr = { type: 'ws', path: path };
		let m = match(path, /^(.*)\?ed=([0-9]+)$/);
		if (m) {
			tr.path = m[1];
			tr.max_early_data = +m[2];
			tr.early_data_header_name = 'Sec-WebSocket-Protocol';
		}
		let host = w.host ?? w.headers?.Host;
		if (host)
			tr.headers = { Host: host };
		res.transport = tr;
	}
	else if (net == 'grpc') {
		res.transport = { type: 'grpc', service_name: ss.grpcSettings?.serviceName ?? '' };
	}
	else if (net != 'tcp' && net != 'raw')
		return null;

	if (res.tls)
		for (let m in (ss.finalmask?.tcp ?? []))
			if (m.type == 'fragment')
				res.tls.fragment = true;

	return res;
}

for (let sub in sources)
for (let c in sub.data) {
	let name = (sub.pfx ? sub.pfx + ' ' : '') + trim(replace(c.remarks ?? 'server', /[\t ]+/g, ' '));
	let is_wl = is_wl_name(name);
	let limit = is_wl ? 30 : PER_REMARK;
	let n = 0;

	for (let o in (c.outbounds ?? [])) {
		if (o.protocol != 'vless')
			continue;

		let v = o.settings?.vnext?.[0];
		let u = v?.users?.[0];
		if (!v || !u || !v.address || v.address == '0.0.0.0' || !v.port)
			continue;

		let st = stream(o.streamSettings ?? {});
		if (!st)
			continue;

		let key = sprintf('%s|%s|%s|%J|%J', v.address, v.port, u.id, st.tls, st.transport);
		if (seen[key])
			continue;
		if (n >= limit)
			break;
		n++;

		let tag = sprintf('%s #%d', name, n);
		while (tags[tag])
			tag += '+';
		seen[key] = tags[tag] = true;

		let ob = {
			type: 'vless',
			tag: tag,
			server: v.address,
			server_port: +v.port,
			uuid: u.id,
			packet_encoding: 'xudp'
		};
		if (u.flow)
			ob.flow = u.flow;
		if (st.tls)
			ob.tls = st.tls;
		if (st.transport)
			ob.transport = st.transport;

		push(outs, ob);
		push(is_wl ? wl : ex, tag);
	}
}

let all = [ ...wl, ...ex ];
if (length(all) < 1) {
	warn('rf5g: no usable servers in subscription\n');
	exit(1);
}

function urltest(tag, list) {
	return {
		type: 'urltest', tag: tag, outbounds: list,
		url: TEST_URL, interval: '1m', tolerance: 150, idle_timeout: '30m'
	};
}

let groups = [ urltest('auto', all) ];
let choices = [ 'auto' ];
if (length(wl)) { push(groups, urltest(G_WL, wl)); push(choices, G_WL); }
if (length(ex)) { push(groups, urltest(G_EX, ex)); push(choices, G_EX); }
push(choices, 'direct');

let cfg = {
	log: { level: 'warn', timestamp: false },
	dns: {
		// системный резолвер (dnsmasq -> DNS канала): Яндекс DNS при белых списках закрыт
		servers: [ { type: 'local', tag: 'sys' } ]
	},
	inbounds: [
		{ type: 'tproxy', tag: 'tproxy-in', listen: '::', listen_port: TPROXY_PORT },
		{ type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: MIXED_PORT }
	],
	outbounds: [
		{ type: 'selector', tag: 'select', outbounds: choices, default: 'auto' },
		...groups,
		...outs,
		{ type: 'direct', tag: 'direct' }
	],
	route: {
		rules: [
			{ action: 'sniff' },
			{ ip_is_private: true, outbound: 'direct' }
		],
		final: 'select',
		auto_detect_interface: true,
		default_domain_resolver: 'sys'
	},
	experimental: {
		// панель: ssclash (/opt/clash/ui), иначе своя — zashboard, который ставит install.sh
		clash_api: { external_controller: '0.0.0.0:9090',
			external_ui: access('/opt/clash/ui/index.html') ? '/opt/clash/ui' : '/usr/share/rf5g/ui' },
		cache_file: { enabled: true, path: '/tmp/rf5g/cache.db' }
	}
};

printf('%.J\n', cfg);
warn(sprintf('rf5g: %d servers (whitelist %d, regular %d)\n', length(all), length(wl), length(ex)));
