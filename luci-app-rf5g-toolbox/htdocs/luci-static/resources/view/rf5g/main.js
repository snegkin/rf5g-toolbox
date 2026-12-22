'use strict';
'require view';
'require rpc';
'require ui';
'require poll';

// Страница RF5G Toolbox («Модем» или «Службы»): состояние VPN и модема, действия, перебор сот с результатами.
// Бэкенд — /usr/share/rpcd/ucode/luci.rf5g (luci-app-rf5g-toolbox/root/usr/share/rpcd/ucode/luci.rf5g).
// Строки — английские в _(), перевод — po/<язык>/rf5g-toolbox.po (русский — po/ru). Ход и ошибки бэкенда
// приходят английскими шаблонами с параметрами: tr() переводит шаблон и подставляет параметры.

const callStatus = rpc.declare({ object: 'luci.rf5g', method: 'status' });
const callCell = rpc.declare({ object: 'luci.rf5g', method: 'cell' });
const callSelect = rpc.declare({ object: 'luci.rf5g', method: 'select', params: [ 'group' ] });
const callJobStart = rpc.declare({ object: 'luci.rf5g', method: 'job_start', params: [ 'name' ] });
const callJobStatus = rpc.declare({ object: 'luci.rf5g', method: 'job_status', params: [ 'name' ] });
const callScanStart = rpc.declare({ object: 'luci.rf5g', method: 'scan_start', params: [ 'mode', 'max', 'list', 'test' ] });
const callScanStop = rpc.declare({ object: 'luci.rf5g', method: 'scan_stop' });
const callScanStatus = rpc.declare({ object: 'luci.rf5g', method: 'scan_status' });
const callPrefSet = rpc.declare({ object: 'luci.rf5g', method: 'pref_set', params: [ 'mode', 'pci', 'earfcn', 'fail', 'retry' ] });
const callNetInfo = rpc.declare({ object: 'luci.rf5g', method: 'net_info' });
const callUplinkSet = rpc.declare({ object: 'luci.rf5g', method: 'uplink_set', params: [ 'iface' ] });
const callModemSwitch = rpc.declare({ object: 'luci.rf5g', method: 'modem_switch', params: [ 'path' ] });
const callModemLog = rpc.declare({ object: 'luci.rf5g', method: 'modem_log', params: [ 'lines' ] });
const callLogSet = rpc.declare({ object: 'luci.rf5g', method: 'log_set', params: [ 'storage', 'size', 'keep' ] });
const callGuardSet = rpc.declare({ object: 'luci.rf5g', method: 'guard_set', params: [ 'lte_return' ] });
const callMenuCheck = rpc.declare({ object: 'luci.rf5g', method: 'menu_check' });
const callUpgradeAuto = rpc.declare({ object: 'luci.rf5g', method: 'upgrade_auto', params: [ 'days' ] });
const callSubs = rpc.declare({ object: 'luci.rf5g', method: 'subs_list' });
const callSubGet = rpc.declare({ object: 'luci.rf5g', method: 'sub_get', params: [ 'name' ] });
const callSubSave = rpc.declare({ object: 'luci.rf5g', method: 'sub_save',
	params: [ 'name', 'old', 'SUB_URL', 'UA', 'HWID', 'DEV_OS', 'VER_OS', 'MODEL', 'LOCALE', 'PREFIX', 'ENABLED' ] });
const callSubEnable = rpc.declare({ object: 'luci.rf5g', method: 'sub_enable', params: [ 'name', 'enabled' ] });
const callSubDelete = rpc.declare({ object: 'luci.rf5g', method: 'sub_delete', params: [ 'name' ] });
const callUpdGet = rpc.declare({ object: 'luci.rf5g', method: 'update_get' });
const callProbeSet = rpc.declare({ object: 'luci.rf5g', method: 'probe_set', params: [ 'minutes' ] });
const callUpdSet = rpc.declare({ object: 'luci.rf5g', method: 'update_set', params: [ 'hours', 'timeout_direct', 'timeout_tunnel', 'via_tunnel' ] });
const callJobStartArg = rpc.declare({ object: 'luci.rf5g', method: 'job_start', params: [ 'name', 'arg' ] });
const callResults = rpc.declare({ object: 'luci.rf5g', method: 'results' });

// шаблон с %s → перевод и подстановка; параметр «~текст» тоже переводится
function tr(tpl, args) {
	return _(tpl || '').format(...(args || []).map(a => typeof a == 'string' && a[0] == '~' ? _(a.slice(1)) : a));
}
// ошибка бэкенда { error: шаблон, args }
function errText(r) { return tr(r.error, r.args); }

// вёрстка страницы: сетки вместо таблиц (тема на телефоне раскладывает .table по ячейке в строку),
// список серверов группами, как в Happ
const PAGE_CSS = `
.rf5g-kv { display: grid; grid-template-columns: minmax(9em, 28%) 1fr; gap: .5em 1em; align-items: baseline; }
.rf5g-kv > .k { opacity: .75; }
.rf5g-act { display: grid; grid-template-columns: auto 1fr; gap: .5em 1em; align-items: center; }
.rf5g-act > button { width: 100%; white-space: nowrap; }
.rf5g-act > span { opacity: .8; }
.rf5g-row { display: flex; flex-wrap: wrap; gap: .4em; align-items: center; margin: .4em 0; }
.rf5g-sub { display: flex; flex-wrap: wrap; gap: .4em 1em; align-items: center; padding: .7em 0;
	border-bottom: 1px solid rgba(128,128,128,.25); }
.rf5g-sub .main { flex: 1 1 18em; min-width: 0; }
.rf5g-sub .meta { opacity: .75; font-size: 92%; overflow-wrap: anywhere; }
.rf5g-sub .btns { display: flex; flex-wrap: wrap; gap: .3em; }
.rf5g-grp { border: 1px solid rgba(128,128,128,.3); border-radius: 8px; margin: .5em 0; overflow: hidden; }
.rf5g-grp > .h { display: flex; align-items: center; gap: .6em; padding: .6em .8em; cursor: pointer; user-select: none;
	background: rgba(128,128,128,.08); }
.rf5g-grp > .h .t { flex: 1; min-width: 0; font-weight: bold; }
.rf5g-grp > .h .s { opacity: .75; white-space: nowrap; font-size: 90%; }
.rf5g-grp > .h .a { display: inline-block; transition: transform .15s; }
.rf5g-grp.closed > .h .a { transform: rotate(-90deg); }
.rf5g-grp.closed > .b { display: none; }
.rf5g-srv { display: flex; align-items: center; gap: .7em; padding: .55em .8em; border-top: 1px solid rgba(128,128,128,.15);
	cursor: pointer; }
.rf5g-srv:hover { background: rgba(128,128,128,.1); }
.rf5g-srv .m { flex: none; width: 1.1em; height: 1.1em; border-radius: 50%; border: 2px solid rgba(128,128,128,.6); box-sizing: border-box; }
.rf5g-srv.sel .m { border-color: #2e7d32; background: radial-gradient(#2e7d32 40%, transparent 45%); }
.rf5g-srv.act { background: rgba(46,125,50,.13); }
.rf5g-srv.busy { opacity: .5; pointer-events: none; }
.rf5g-srv .n { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.rf5g-srv .g { display: block; font-size: 80%; opacity: .7; }
.rf5g-srv .g:empty { display: none; }
.rf5g-page h4 { margin-top: 1.2em; }
.rf5g-srv .d { white-space: nowrap; font-variant-numeric: tabular-nums; min-width: 4.5em; text-align: right; }
.rf5g-wide { overflow-x: auto; }
.rf5g-wide table { border-collapse: collapse; width: 100%; display: table !important; }
.rf5g-wide tr { display: table-row !important; }
.rf5g-wide th, .rf5g-wide td { display: table-cell !important; }
.rf5g-wide th, .rf5g-wide td { padding: .45em .6em; text-align: left; vertical-align: top; border-bottom: 1px solid rgba(128,128,128,.2); }
.rf5g-wide th { white-space: nowrap; font-weight: bold; }
/* кнопки — высотой с поля ввода: тема делает их ниже на десктопе (13px, отступ 6px) и выше на телефоне (отступ 12px),
   у полей отступ 10px; шрифт — как у полей (14px на десктопе, 16px на телефоне) */
.rf5g-page .cbi-button { padding: 10px 14px !important; line-height: normal !important; }
@media (min-width: 701px) {
	.rf5g-page .cbi-button { font-size: 14px !important; }
}
@media (max-width: 700px) {
	.rf5g-kv { grid-template-columns: 1fr; gap: 0; }
	.rf5g-kv > .k { font-size: 85%; margin-top: .7em; }
	.rf5g-act { grid-template-columns: 1fr; gap: .2em; }
	.rf5g-act > span { white-space: normal !important; font-size: 88%; margin-bottom: .7em; }
	.rf5g-page select, .rf5g-page input.cbi-input-text { max-width: 100% !important; }
	.rf5g-page select { width: 100% !important; }
}`;

const GROUP_TITLE = {
	auto: _('auto — lowest latency'),
	whitelist: _('whitelist — whitelist bypass servers'),
	regular: _('regular — ordinary servers'),
	'direct-wl': _('direct-wl — without VPN while the direct path works, under whitelists — bypass servers'),
	direct: _('direct — without VPN')
};
const GROUP_SHORT = { auto: _('Auto'), whitelist: _('Whitelist bypass'), regular: _('Ordinary'),
	'direct-wl': _('Direct, bypass under whitelists'), direct: _('Without VPN') };
// цвет задержки: быстро / терпимо / медленно
function delayColor(x) { return !x.alive ? '#9e9e9e' : x.delay < 300 ? '#2e7d32' : x.delay < 800 ? '#ef6c00' : '#c62828'; }
const JOBS = {
	test: _('Check sites'),
	test_speed: _('Sites and speed'),
	subs_update: _('Update subscriptions'),
	modem_reset: _('Restart modem'),
	unlock: _('Remove cell lock'),
	sub_test: _('Subscription check'),
	upgrade: _('Update RF5G Toolbox')
};
const RELEASES = 'https://github.com/snegkin/rf5g-toolbox/releases';
// кнопки в блоке «Состояние» (sub_test — из таблицы подписок)
const JOB_BUTTONS = [ 'test', 'test_speed', 'subs_update', 'modem_reset' ];   // «Снять фиксацию» — в блоке «Сота»
const JOB_HINT = {
	test: _('Directly through the modem, bypassing the tunnel: the whitelist (ya.ru, gosuslugi.ru, vk.com) and outside it ' +
		'(google.com, 1.1.1.1, github.com), then the tunnel via the bypass server and the router WireGuard, if any. Up to 3 minutes.'),
	test_speed: _('Same as “Check sites” plus a 15 s speed test: download and upload, directly and through the tunnel. Up to 4 minutes.'),
	subs_update: _('Download all enabled subscriptions and rebuild the xray config; if it changed, restart xray.'),
	modem_reset: _('Cut USB power for 5 s, wait for the modem to power up and register. The connection drops for 1–3 minutes.'),
	unlock: _('Clear the cell lock in the modem, restore all bands, restart the modem and wait for registration.')
};
const SUB_FIELDS = [
	[ 'SUB_URL', _('Subscription link'), 'https://…' ],
	[ 'PREFIX', _('Server prefix'), _('how the subscription appears in the server list: Burger, Panther…') ],
	[ 'UA', 'User-Agent', _('Happ/4.x/Android/… — as on the device that holds a slot in the subscription') ],
	[ 'HWID', 'X-HWID', _('device identifier; without it the panel returns a stub') ],
	[ 'DEV_OS', 'X-Device-OS', 'Android' ],
	[ 'VER_OS', 'X-Ver-OS', '13' ],
	[ 'MODEL', 'X-Device-model', _('phone model') ],
	[ 'LOCALE', 'X-Device-Locale', 'ru' ]
];
const SUB_STATUS = { ok: _('downloaded'), fail: _('not downloaded'), empty: _('stub'), off: _('disabled') };
// пояснение к статусу подписки (rf5g-update): как скачалась или что осталось; прежние русские — как есть
const SUB_NOTE = { direct: _('directly'), via_tunnel: _('via the own tunnel'), kept: _('the previous copy is kept') };
const OPS = { '25001': _('MTS'), '25002': _('MegaFon'), '25099': _('Beeline'), '25020': _('T2'), '25011': _('Yota'), '25000': _('Rostelecom') };

function fmtTime(t) {
	if (!t) return '—';
	const d = new Date(t * 1000);
	return d.toLocaleString(undefined, { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

// диапазон LTE по EARFCN (как band_of в cell-scan)
function bandOf(e) {
	e = +e;
	const r = [ [1,0,599], [2,600,1199], [3,1200,1949], [4,1950,2399], [5,2400,2649], [7,2750,3449], [8,3450,3799],
		[20,6150,6449], [28,9210,9659], [38,37750,38249], [40,38650,39649], [41,39650,41589] ].find(([ , lo, hi ]) => e >= lo && e <= hi);
	return r ? `B${r[0]}` : '';
}
const SPEED_T = 15;   // секунд на замер, как SPEED_T в cell-scan
// значения из /root/cell-scan.tsv (ключи данных cell-scan, не перевод)
const VERDICT_SHORT = { 'ОТКРЫТО': _('no restrictions'), 'БЕЛЫЙ_СПИСОК': _('whitelist'), 'НЕТ_ИНТЕРНЕТА': _('no internet') };

// плашка: текст, цвет, подсказка
function chip(text, color, title) {
	return E('span', { 'title': title || '', 'style': `display:inline-block;margin:1px 3px 1px 0;padding:1px 7px;border-radius:9px;` +
		`font-size:90%;white-space:nowrap;color:#fff;background:${color}` }, text);
}
const C = { ok: '#2e7d32', warn: '#ef6c00', bad: '#c62828', info: '#1565c0', gray: '#757575' };

// значки в таблице результатов: цвет текста, а не плашки (на тёмной теме — светлее плашечных)
const IC = { ok: '#4caf50', warn: '#ff9800', bad: '#ef5350', gray: '#9e9e9e' };
function icon(ch, color, title) {
	return E('span', { 'title': title || '', 'style': `color:${color};font-weight:bold` }, ch);
}
const NOWRAP = 'white-space:nowrap';
// «ya.ru:302» → «ya.ru ✓»: ответ есть (2xx/3xx) ✓, 4xx/5xx !, нет ответа ✕; код — в подсказке
function siteItem(tok) {
	const i = tok.lastIndexOf(':'), host = tok.slice(0, i), code = tok.slice(i + 1), c = +code;
	const [ ch, col, t ] = code == '000' ? [ '✕', IC.bad, _('no answer (connection reset or timeout)') ]
		: c < 400 ? [ '✓', IC.ok, c >= 300 ? _('HTTP %s (redirect — the site is reachable)').format(code) : `HTTP ${code}` ]
		: [ '!', IC.warn, _('HTTP %s — answered with an error').format(code) ];
	return E('span', { 'title': `${host}: ${t}`, 'style': NOWRAP + ';margin-right:.8em' }, [ host, ' ', icon(ch, col) ]);
}
function siteItems(det) {
	const [ wl, ex ] = (det || '').split('|').map(x => x.trim().split(/\s+/).filter(t => t.includes(':')));
	return [ (wl || []).map(siteItem), (ex || []).map(siteItem) ];
}
// сигнал текстом: RSRP цветом, SINR рядом
function signalText(rsrp, sinr) {
	const v = parseFloat(rsrp);
	if (isNaN(v)) return '';
	return E('span', { 'style': NOWRAP, 'title': _('RSRP: from −90 good, down to −105 fair, below — weak') }, [
		E('span', { 'style': `color:${v >= -90 ? IC.ok : v >= -105 ? IC.warn : IC.bad}` }, `${rsrp} dBm`),
		sinr !== '' && sinr !== undefined ? ` · SINR ${sinr}` : '' ]);
}
// скорость «скачивание / отдача Мбит/с»: «-» — не мерили (—), 0 — не получилось (✕)
function speedVal(v) {
	if (v === undefined || v === '' || v == '-') return icon('—', IC.gray, _('not measured'));
	return parseFloat(v) ? v : icon('✕', IC.bad, _('failed (blocked or no connection)'));
}
function speedText(dn, up, title, mark) {
	const none = v => v === undefined || v === '' || v == '-';
	if (none(dn) && none(up)) return E('span', { 'title': title }, speedVal(dn));
	return E('span', { 'style': NOWRAP, 'title': title }, [ speedVal(dn), mark || '', ' / ', speedVal(up), ' ', _('Mbit/s') ]);
}
// ---- окно хода: строки «@…» из скриптов роутера (формат — в начале cell-scan) ----
IC.info = '#42a5f5';
document.head.appendChild(E('style', {},
	'@keyframes hvspin{to{transform:rotate(360deg)}}.hv-spin{display:inline-block;animation:hvspin 1s linear infinite}'));
const ST = {
	wait: [ '○', IC.gray, _('waiting') ], run: [ '↻', IC.info, _('running') ], ok: [ '✓', IC.ok, _('done') ],
	warn: [ '!', IC.warn, _('with a warning') ], fail: [ '✕', IC.bad, _('failed') ], skip: [ '—', IC.gray, _('skipped') ]
};
function stIcon(state) {
	const [ ch, col, t ] = ST[state] || ST.wait;
	return E('span', { 'class': state == 'run' ? 'hv-spin' : '', 'title': t,
		'style': `color:${col};font-weight:bold;width:1.2em;text-align:center` }, ch);
}
// разбор: разделы → блоки (подразделы) → шаги; шаг с тем же id обновляется; прочие строки — журнал
function parseProgress(out) {
	const secs = [], items = {}, raw = [];
	let sec = null, blk = null, done = null;
	const newSec = t => { sec = secs.find(x => x.title == t); if (!sec) secs.push(sec = { title: t, blocks: [] }); blk = null; };
	for (const l of (out || '').split('\n')) {
		if (l[0] != '@') { if (l.trim() && !/^== /.test(l)) raw.push(l); continue; }
		const f = l.slice(1).split('\t');
		if (f[0] == 'sec') newSec(tr(f[1], f.slice(2)));
		else if (f[0] == 'sub') {
			if (!sec) newSec('');
			const t = tr(f[1], f.slice(2));
			blk = sec.blocks.find(b => b.title == t);
			if (!blk) sec.blocks.push(blk = { title: t, items: [] });
		} else if (f[0] == 'done') done = { state: f[1], text: tr(f[2], f.slice(3)) };
		else if (f.length >= 3) {
			let it = items[f[1]];
			if (!it) {
				if (!sec) newSec('');
				if (!blk) sec.blocks.push(blk = { title: '', items: [] });
				items[f[1]] = it = { id: f[1] };
				blk.items.push(it);
			}
			Object.assign(it, { state: f[0], title: _(f[2]), detail: tr(f[3], f.slice(4)) });
		}
	}
	const all = Object.values(items);
	return { secs, raw, done, current: all.filter(x => x.state == 'run').pop() };
}
function progItems(items) {
	return E('div', { 'style': 'display:grid;grid-template-columns:1.4em max-content 1fr;gap:.15em .6em;align-items:baseline' },
		items.flatMap(it => [ stIcon(it.state),
			E('span', { 'style': `white-space:nowrap;${it.state == 'run' ? 'font-weight:bold' : ''}` }, it.title),
			E('span', { 'style': it.state == 'wait' || it.state == 'skip' ? 'opacity:.6' : '' }, it.detail) ]));
}
// st — состояние окна (раскрытые разделы и журнал); collapse — прошедшие разделы свёрнуты в строку итога
function renderProg(p, running, st, collapse) {
	const head = p.done
		? E('div', { 'style': 'display:flex;gap:.6em;align-items:baseline;font-size:110%;margin-bottom:.6em' },
			[ stIcon(p.done.state), E('b', {}, p.done.text) ])
		: E('div', { 'style': 'display:flex;gap:.6em;align-items:baseline;font-size:110%;margin-bottom:.6em' },
			running ? [ stIcon('run'), E('b', {}, p.current ? `${p.current.title}: ${p.current.detail}` : _('running…')) ]
				: [ stIcon('ok'), E('b', {}, _('Done')) ]);
	const secs = p.secs.map((sec, i) => {
		const its = sec.blocks.flatMap(b => b.items);
		const res = its.find(x => /(^|\.)res$/.test(x.id)), spd = its.find(x => /(^|\.)spd$/.test(x.id));
		const busy = its.some(x => x.state == 'run');
		const body = sec.blocks.map(b => E('div', { 'style': 'margin:.2em 0 .4em' }, [
			b.title ? E('div', { 'style': 'opacity:.75;font-size:92%;margin:.2em 0' }, b.title) : '', progItems(b.items) ]));
		if (collapse && i < p.secs.length - 1 && !busy) {
			const d = E('details', { 'open': st.open[sec.title] ? '' : null, 'toggle': ev => { st.open[sec.title] = ev.target.open; } }, [
				E('summary', { 'style': 'cursor:pointer' }, [ res ? stIcon(res.state) : '', ' ', E('b', {}, sec.title),
					res ? E('span', { 'style': 'opacity:.85' }, ` — ${res.detail}${spd ? `; ${spd.detail}` : ''}`) : '' ]),
				E('div', { 'style': 'margin-left:1.4em' }, body) ]);
			return E('div', { 'style': 'margin:.3em 0' }, d);
		}
		return E('div', { 'style': 'margin:.5em 0' }, [ sec.title ? E('div', { 'style': 'font-weight:bold' }, sec.title) : '', ...body ]);
	});
	const log = E('pre', { 'style': 'white-space:pre-wrap;max-height:16em;overflow:auto;font-size:90%' }, p.raw.join('\n'));
	if (st.logOpen) requestAnimationFrame(() => { log.scrollTop = log.scrollHeight; });
	return E('div', {}, [ head, ...secs,
		p.raw.length ? E('details', { 'open': st.logOpen ? '' : null, 'toggle': ev => { st.logOpen = ev.target.open; }, 'style': 'margin-top:.6em' },
			[ E('summary', { 'style': 'cursor:pointer;opacity:.8' }, _('Log')), log ]) : '' ]);
}
// окно хода: poll() → {running, out}; опрос, пока идёт и окно открыто
function openProgress(title, poll, opts) {
	opts = opts || {};
	const st = { open: {}, logOpen: false };
	const body = E('div', { 'style': 'max-height:70vh;overflow:auto;min-width:min(46em,80vw)' }, E('em', {}, _('loading…')));
	const stop = opts.stop ? E('button', { 'class': 'cbi-button cbi-button-reset', 'click': () => opts.stop() }, opts.stopText || _('Stop')) : '';
	ui.showModal(title, [ body, E('div', { 'class': 'right', 'style': 'margin-top:.8em' }, [
		stop, ' ', E('button', { 'class': 'cbi-button', 'click': () => ui.hideModal() }, _('Close')) ]) ]);
	const tick = () => {
		if (!body.isConnected) return;
		poll().then(r => {
			const p = parseProgress(r.out);
			body.replaceChildren(renderProg(p, r.running, st, opts.collapse));
			if (r.running) return setTimeout(tick, opts.interval || 1000);
			if (stop) stop.disabled = true;
			if (opts.onDone) opts.onDone(p);
		}).catch(() => setTimeout(tick, 3000));
	};
	tick();
}

const HELD = {
	'да': [ _('held'), C.ok ], 'нет': [ _('moved'), C.warn ], 'нет_рег': [ _('no registration'), C.bad ], 'отказ': [ _('modem refused'), C.bad ]
};
// в таблице — значком (слова съедали место у полезных столбцов), слово — в подсказке и легенде
const HELD_ICON = { 'да': [ '✓', IC.ok ], 'нет': [ '↷', IC.warn ], 'нет_рег': [ '✕', IC.bad ], 'отказ': [ '✕', IC.bad ] };
const VERDICT = { 'ОТКРЫТО': [ _('no restrictions'), C.ok ], 'БЕЛЫЙ_СПИСОК': [ _('whitelist'), C.warn ], 'НЕТ_ИНТЕРНЕТА': [ _('no internet'), C.bad ] };
// фиксация из /etc/cell-scan.locked: «pref|manual|scan PCI|- EARFCN»
// с источником: режим «Сота» управляет только фиксацией «предпочтительная», ручную и поиска он не трогает
function lockText(m) {
	const [ k, p, e ] = (m || '').split(' ');
	if (!e) return m;
	const by = { pref: _('preferred cell'), manual: _('manual'), scan: _('search') }[k] || k;
	return `${p == '-' ? `EARFCN ${e}` : `PCI ${p} / EARFCN ${e}`} (${by})`;
}
// состояние предпочтительной соты (cell-scan pref-status): код [минуты]
function prefStateText(p) {
	const [ k, n ] = (p?.state || '').split(' ');
	const t = { off: _('off'), locked: _('locked'), waiting: _('waiting'),
		locked_bad: _('locked, but not on it or without internet for %s min').format(n),
		fallback: _('fallback to any cell, back in %s min').format(n) }[k] || p?.state || '—';
	return t + (p?.seen ? `; ${_('modem')}: ${p.seen}` : '');
}

// переход на вкладку страницы (ссылки из «Состояния»)
function goTab(name) {
	const a = document.querySelector(`.rf5g-page .cbi-tabmenu li[data-tab="${name}"] a`);
	if (a) { a.click(); a.scrollIntoView({ block: 'nearest' }); }
}
function tabLink(name, content) {
	return E('a', { 'href': '#', 'click': ev => { ev.preventDefault(); goTab(name); } }, content);
}
// канал в списке «Канал по умолчанию»: название (SSID, оператор) и вид
function uplinkTitle(u) {
	const kind = { modem: _('modem'), wifi: 'Wi-Fi', wan: 'WAN' }[u.type] || u.type || '';
	return `${u.label || u.iface}${kind ? ` — ${kind}` : ''}${u.health && u.health != 'up' ? ` (${_('no connection')})` : ''}`;
}
const FEATURES = [
	_('VPN for every LAN device through Happ subscriptions (xray): the servers work as in the Happ app, including whitelist bypass servers'),
	_('Server groups with automatic choice of the fastest server, or any server picked by hand'),
	_('Subscriptions: add, check, switch on and off, scheduled update — directly or through the own tunnel'),
	_('Cell check: which sites open directly through the modem and through the tunnel, plus speed'),
	_('Neighbour cell search: locks onto each cell and checks it; preferred cell with automatic fallback'),
	_('Modem restart by USB power, SIM guard, modem log'),
	_('Default channel and active modem selection (with luci-app-5gmodem — through it)'),
	_('Update from GitHub releases from this page or automatically, under whitelists through the tunnel')
];

// строка журнала модема: «ГГГГ-ММ-ДД ЧЧ:ММ:СС вид остальное»; st — поля ключ=значение
function parseLogLine(l) {
	const m = l.match(/^(\S+ \S+) (\S+) ?(.*)$/);
	if (!m) return { time: '', kind: '?', text: l, raw: l };
	const r = { time: m[1], kind: m[2], text: m[3], raw: l, kv: {} };
	for (const t of m[3].split(' ')) { const i = t.indexOf('='); if (i > 0) r.kv[t.slice(0, i)] = t.slice(i + 1); }
	if (r.kind == 'st') {
		const k = r.kv, iff = (k.if || '').split('/');
		r.bad = iff[0] == 'down' || (k.tun && k.tun != '204') || (k.mm && k.mm != 'connected');
		r.text = [ k.mm, k.tech, k.q ? `${k.q} %` : '', k.rsrp ? `RSRP ${k.rsrp}` : '',
			iff[0] ? `${k.iface || _('interface')} ${iff[0]}${iff[1] ? ` ${iff[1]}` : ''}` : '',
			k.tun ? `${_('tunnel')} ${k.tun}` : '', k.usberr && k.usberr != '0' ? _('USB errors in dmesg: %s').format(k.usberr) : '',
			k.dev ? `USB ${k.dev}` : '' ].filter(x => x).join(' · ');
	}
	else if (r.kind == 'usb') {
		r.bad = / remove /.test(` ${r.text} `);
		r.text = r.text.replace(/^add /, _('connected') + ' ').replace(/^remove /, _('disconnected') + ' ');
	}
	else if (r.kind == 'boot') r.text = _('router started (%s)').format(r.kv.uptime || '');
	return r;
}
const LOG_KIND = { st: _('state'), usb: 'USB', boot: _('boot'), mode: _('mode') };

// окно подтверждения в стиле LuCI (вместо confirm браузера): текст абзацами, «Отмена» и действие; → Promise<boolean>
function ask(title, text, okLabel, okClass) {
	return new Promise(res => {
		const done = v => { ui.hideModal(); res(v); };
		ui.showModal(title, [
			...[].concat(text).map(t => E('p', {}, t)),
			E('div', { 'class': 'right' }, [
				E('button', { 'class': 'cbi-button', 'click': () => done(false) }, _('Cancel')), ' ',
				E('button', { 'class': `cbi-button ${okClass || 'cbi-button-action'}`, 'click': () => done(true) }, okLabel || _('Continue'))
			])
		]);
	});
}

function row(title, value) {
	return [ E('div', { 'class': 'k' }, title), E('div', { 'class': 'v' }, value) ];
}

return view.extend({
	load: function() {
		return Promise.all([ callStatus(), callResults(), callSubs(), callUpdGet() ]);
	},

	// ---- состояние ----
	renderStatus: function(st) {
		const v = st.vpn || {};
		const alive = (v.servers || []).filter(x => x.alive).length;
		return E('div', { 'class': 'rf5g-kv' }, [
			row('VPN', v.running ? (v.api ? _('running') : _('service started, API does not answer')) : E('b', {}, _('not running'))),
			row(_('Traffic goes through'), (v.servers || []).length ? this.groupPicker(v) : '—'),
			row(_('Servers answering'), v.api ? _('%d of %d (checked every %d min)').format(alive, (v.servers || []).length, v.probe || 15) : '—'),
			row(_('Subscriptions'), (v.subs || []).length ? tabLink('subs', (v.subs || []).map(x => _('%s (copy %s)').format(x.name, fmtTime(x.cached))).join(', '))
				: tabLink('subs', _('add'))),
			row(_('Config built'), fmtTime(v.config_mtime)),
		].flat());
	},

	// ---- канал по умолчанию, модем, порт, фиксация: сетка строится один раз (в ней списки выбора — при опросе
	// не перестраиваются и не сворачиваются); текст — каждые 5 с, списки — по net_info раз в 30 с ----
	renderNet: function() {
		this.nv = { wan: E('div'), modem: E('div'), modemText: E('div'), port: E('div'), lock: E('div') };
		this.lteCb = E('input', { 'type': 'checkbox', 'change': ev => this.setLteReturn(ev.target) });
		return E('div', { 'class': 'rf5g-kv', 'style': 'margin-top:.5em' }, [
			row(_('Default route'), this.nv.wan),
			row(_('Modem'), [ this.nv.modem, this.nv.modemText ]),
			row(_('Modem port'), this.nv.port),
			row(_('Cell lock'), this.nv.lock),
			row(_('Return to LTE'), E('label', { 'title': _('At most once an hour; the connection drops for up to a minute. Turn off where there is no LTE.') },
				[ this.lteCb, ' ', _('if the modem stays on 3G/2G for over 15 minutes') ]))
		].flat());
	},

	updateNet: function(st) {
		const m = st.modem || {}, s = st.scan || {};
		this.nv.modemText.textContent = m.present
			? `${m.model || _('modem')}: ${m.state || '?'}${m.failed && m.failed != '--' ? ` (${m.failed})` : ''}; ` +
			  _('%s, %s, signal %s%%').format(m.operator || OPS[m.operator_code] || m.operator_code || _('operator ?'), m.tech || '?', m.signal || '?')
			: _('ModemManager does not see a modem');
		this.nv.port.textContent = m.port ? (/^cdc-wdm/.test(m.port) ? `${m.port} (MBIM/QMI)` : _('%s (AT, PPP — sim-guard will restart ModemManager)').format(m.port)) : '—';
		this.nv.lock.replaceChildren(tabLink('cell', s.locked ? `${lockText(s.locked)}${s.active ? ` (${_('search in progress')})` : ''}` : _('none — set up')));
		if (!this.lteCb.disabled) this.lteCb.checked = st.lte_return !== false;
		this.wanNow = st.wan;
		if (!this.wanSel) this.nv.wan.textContent = st.wan || '—';
	},

	drawNetInfo: function(ni) {
		this.ni = ni;
		const ups = ni.uplinks || [], ms = ni.modems || [];
		const cur = ups.length ? (ups.find(u => u.live) || ups.slice().sort((a, b) => a.metric - b.metric)[0]).iface : null;
		// список меняется, только если изменились каналы или выбор, и не трогается, пока в нём фокус
		const wk = JSON.stringify([ cur, ups.map(u => uplinkTitle(u)) ]);
		if (ups.length > 1 && wk != this.wanKey && document.activeElement !== this.wanSel) {
			this.wanKey = wk;
			this.wanSel = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto',
				'change': ev => this.setUplink(ev.target, cur) },
				ups.map(u => E('option', { 'value': u.iface, 'selected': u.iface == cur ? '' : null }, uplinkTitle(u))));
			this.nv.wan.replaceChildren(this.wanSel);
		}
		else if (ups.length <= 1) {
			this.wanSel = null; this.wanKey = null;
			this.nv.wan.textContent = this.wanNow || '—';
		}
		const mk = JSON.stringify([ ni.active_modem, ms.map(x => [ x.path, x.product, x.operator ]) ]);
		if (ms.length > 1 && mk != this.modemKey && document.activeElement !== this.modemSel) {
			this.modemKey = mk;
			this.modemSel = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;margin-bottom:.3em',
				'change': ev => this.setModem(ev.target, ni.active_modem) },
				ms.map(x => E('option', { 'value': x.path, 'selected': x.path == ni.active_modem ? '' : null },
					`${x.product || x.model || x.path}${x.operator ? ` — ${x.operator}` : ''} (USB ${x.path})`)));
			this.nv.modem.replaceChildren(this.modemSel);
		}
		else if (ms.length <= 1) {
			this.modemSel = null; this.modemKey = null;
			this.nv.modem.replaceChildren();
		}
	},

	loadNet: function() {
		return callNetInfo().then(ni => this.drawNetInfo(ni || {}));
	},

	setLteReturn: function(cb) {
		const on = cb.checked;
		cb.disabled = true;
		return callGuardSet(on).then(r => {
			if (!r.ok) { cb.checked = !on; ui.addNotification(null, E('p', errText(r)), 'warning'); }
		}).catch(e => {
			cb.checked = !on; ui.addNotification(null, E('p', e.message), 'warning');
		}).finally(() => { cb.disabled = false; });
	},

	setUplink: async function(sel, prev) {
		const u = (this.ni.uplinks || []).find(x => x.iface == sel.value);
		if (!u || !await ask(_('Default route'), _('Make %s the default channel? The router itself and the VPN go out through it.').format(uplinkTitle(u)))) {
			sel.value = prev; return;
		}
		sel.disabled = true;
		return callUplinkSet(sel.value).then(r => {
			ui.addNotification(null, E('p', r.ok ? _('Default channel: %s').format(uplinkTitle(u)) : errText(r)), r.ok ? 'info' : 'warning');
			this.wanKey = null;
			sel.disabled = false;
			return this.loadNet();
		});
	},

	setModem: async function(sel, prev) {
		const x = (this.ni.modems || []).find(m => m.path == sel.value);
		if (!x || !await ask(_('Modem'), _('Make %s the active modem? luci-app-5gmodem switches to it; the connection may drop for a while.').format(x.product || x.path))) {
			sel.value = prev; return;
		}
		sel.disabled = true;
		return callModemSwitch(sel.value).then(r => {
			ui.addNotification(null, E('p', r.ok ? _('Switching the modem, this takes up to a minute') : errText(r)), r.ok ? 'info' : 'warning');
			this.modemKey = null;
			sel.disabled = false;
			setTimeout(() => this.loadNet(), 15000);
		});
	},

	// ---- серверы VPN, как в Happ: группы по подписке и типу (сворачиваются), строка — сервер, нажатие — выбрать.
	// Список строится один раз; при опросе меняются только задержки и отметки (ничего не сворачивается и не прыгает) ----
	srvGroupOf: function(tag) {
		const name = tag.replace(/^(wl|rg)\//, ''), wl = tag.startsWith('wl/');
		const pfx = (this.subPfx || []).find(p => name.startsWith(p + ' '));
		return { key: `${pfx || ''}|${wl ? 'wl' : 'rg'}`, sub: pfx || _('Other'), wl,
			name: pfx ? name.slice(pfx.length + 1) : name };
	},

	drawServers: function(v) {
		this.srvV = v;
		this.srvKey = (v.servers || []).map(x => x.tag).sort().join('\n');
		this.srvRows = new Map();
		this.srvGroups = new Map();
		this.grpOpen = this.grpOpen || {};
		if (!(v.servers || []).length) {
			this.srvBox.replaceChildren(E('p', {}, _('No servers: update subscriptions.')));
			return;
		}
		const active = (v.groups || []).includes(v.select) ? (v.picks || {})[v.select] : v.select;
		const groups = [];
		for (const x of v.servers) {
			const g = this.srvGroupOf(x.tag);
			let G = this.srvGroups.get(g.key);
			if (!G) {
				G = { key: g.key, wl: g.wl, rows: [],
					title: `${g.sub} — ${g.wl ? _('whitelist bypass') : _('ordinary')}`,
					stat: E('span', { 'class': 's' }), body: E('div', { 'class': 'b' }) };
				this.srvGroups.set(g.key, G);
				groups.push(G);
			}
			// название целиком (переносится), под ним — какие группы сейчас ведут через сервер
			const r = { tag: x.tag, name: g.name, g: E('span', { 'class': 'g' }), d: E('span', { 'class': 'd' }) };
			r.el = E('div', { 'class': 'rf5g-srv', 'title': x.tag, 'click': () => this.pickServer(r) },
				[ E('span', { 'class': 'm' }), E('span', { 'class': 'n' }, [ g.name, r.g ]), r.d ]);
			G.rows.push(r);
			this.srvRows.set(x.tag, r);
			// по умолчанию раскрыта группа, через сервер которой идёт трафик или выбранный вручную
			if (!(g.key in this.grpOpen) && (x.tag == active || x.tag == v.select)) this.grpOpen[g.key] = true;
		}
		// обход белых списков — первыми
		groups.sort((a, b) => (b.wl - a.wl) || a.title.localeCompare(b.title));
		for (const G of groups) {
			G.el = E('div', { 'class': 'rf5g-grp' + (this.grpOpen[G.key] ? '' : ' closed') }, [
				E('div', { 'class': 'h', 'click': () => {
					this.grpOpen[G.key] = !this.grpOpen[G.key];
					G.el.classList.toggle('closed', !this.grpOpen[G.key]);
					if (this.grpOpen[G.key]) this.sortGroup(G);
				} }, [ E('span', { 'class': 'a' }, '▾'), E('span', { 'class': 't' }, G.title), G.stat ]),
				G.body ]);
		}
		this.srvSearch = this.srvSearch || '';
		const search = E('input', { 'class': 'cbi-input-text', 'type': 'text', 'placeholder': _('search by name'),
			'value': this.srvSearch, 'style': 'flex:1 1 12em;min-width:0',
			'input': ev => { this.srvSearch = ev.target.value; this.updateServers(this.srvV); } });
		const aliveCb = E('input', { 'type': 'checkbox', 'checked': this.srvAlive ? '' : null,
			'change': ev => { this.srvAlive = ev.target.checked; this.updateServers(this.srvV); } });
		this.srvBox.replaceChildren(E('div', {}, [
			E('div', { 'class': 'rf5g-row' }, [ search,
				E('label', { 'style': 'display:inline-flex;gap:.4em;align-items:center;white-space:nowrap' }, [ aliveCb, _('only answering') ]) ]),
			...groups.map(G => G.el)
		]));
		for (const G of groups) this.sortGroup(G);
		this.updateServers(v);
	},

	// порядок в группе: отвечающие по задержке, потом остальные — при построении и при раскрытии группы
	sortGroup: function(G) {
		const by = {};
		for (const x of this.srvV.servers || []) by[x.tag] = x;
		G.rows.sort((a, b) => {
			const x = by[a.tag] || {}, y = by[b.tag] || {};
			return (!!y.alive - !!x.alive) || ((x.alive && y.alive) ? x.delay - y.delay : 0) || a.name.localeCompare(b.name);
		});
		G.body.replaceChildren(...G.rows.map(r => r.el));
	},

	// нажатие на сервер — работать только через него; повторное нажатие на выбранный — обратно в «Авто»
	pickServer: function(r) {
		r.el.classList.add('busy');
		return this.setGroup(r.tag == this.srvV?.select ? 'auto' : r.tag).finally(() => r.el.classList.remove('busy'));
	},

		// группы кнопками над списком серверов (как в «Состоянии»)
	// выбор, через что идёт трафик: строки-переключатели (как серверы в списке). Группа — с сервером, который
	// она сейчас выбрала; отмечено то, через что идёт трафик; выбран сервер вручную — отдельная отмеченная строка
	// ---- журнал модема ----
	renderLog: function() {
		this.logFilter = this.logFilter || 'all';
		this.logN = this.logN || 300;
		this.logSum = E('div', { 'class': 'rf5g-kv', 'style': 'margin-bottom:.8em' });
		this.logBox = E('div');
		const fbtn = (k, t) => E('button', { 'class': 'cbi-button ' + (this.logFilter == k ? 'cbi-button-positive' : 'cbi-button-neutral'),
			'data-f': k, 'click': ev => {
				this.logFilter = k;
				ev.target.parentNode.querySelectorAll('button[data-f]').forEach(b => b.className = 'cbi-button ' + (b.dataset.f == k ? 'cbi-button-positive' : 'cbi-button-neutral'));
				this.drawLog();
			} }, t);
		const nSel = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto', 'change': ev => { this.logN = +ev.target.value; this.loadLog(); } },
			[ [ 300, _('last 300 lines') ], [ 2000, _('last 2000 lines') ], [ 0, _('whole file') ] ].map(([ v, t ]) =>
				E('option', { 'value': v, 'selected': v == this.logN ? '' : null }, t)));
		// где хранить и когда ротировать: заполняется из ответа modem_log (loadLog)
		this.logStore = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none' }, [
			E('option', { 'value': 'ram' }, _('in memory (lost on reboot)')),
			E('option', { 'value': 'flash' }, _('on flash (survives reboots)')) ]);
		this.logSize = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none' },
			[ 64, 128, 256, 512, 1024, 2048 ].map(k => E('option', { 'value': k }, k >= 1024 ? _('%d MB').format(k / 1024) : _('%d KB').format(k))));
		this.logKeep = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none' },
			[ 1, 2, 3, 5 ].map(k => E('option', { 'value': k }, `${k}`)));
		this.logPath = E('span', {});
		return E('div', {}, [
			E('p', { 'class': 'cbi-section-descr' }, _('modem-log writes the modem state every 5 minutes and every USB connect or disconnect. ' +
				'Problems are highlighted: interface down, tunnel did not answer, modem left USB.')),
			// настройки хранения — свёрнуты над записями (снизу на телефоне до них не долистать)
			E('details', { 'style': 'margin-bottom:.8em' }, [
				E('summary', { 'style': 'cursor:pointer' }, [ _('Log storage'), ': ', this.logPath ]),
				E('div', { 'style': 'margin-top:.6em' }, [
					E('div', { 'class': 'rf5g-row' }, [ _('Keep the log:'), this.logStore ]),
					E('div', { 'class': 'rf5g-row' }, [ _('Rotate at'), this.logSize ]),
					E('div', { 'class': 'rf5g-row' }, [ _('Old copies to keep:'), this.logKeep ]),
					E('p', { 'class': 'cbi-section-descr' }, _('A full file becomes modem.log.1, older copies shift and the oldest is deleted, ' +
						'so the log never takes more than its size × (copies + 1). On flash it survives reboots and firmware upgrades; ' +
						'switching moves the existing log.')),
					E('button', { 'class': 'cbi-button cbi-button-apply', 'click': ui.createHandlerFn(this, 'saveLogCfg') }, _('Save')) ]) ]),
			this.logSum,
			E('div', { 'class': 'rf5g-row' }, [ fbtn('all', _('All')), fbtn('events', _('Events')), fbtn('bad', _('Problems')), nSel,
				E('button', { 'class': 'cbi-button cbi-button-action', 'click': ui.createHandlerFn(this, 'loadLog') }, '↻'),
				E('button', { 'class': 'cbi-button cbi-button-neutral', 'click': ui.createHandlerFn(this, 'downloadLog') }, _('Download')) ]),
			this.logBox
		]);
	},

	loadLog: function() {
		return callModemLog(this.logN).then(r => {
			const c = r.cfg || {};
			// настройки — с роутера, пока их не трогали на странице
			if (!this.logCfgTouched && c.storage) {
				this.logStore.value = c.storage;
				this.logSize.value = c.size;
				if (this.logSize.value != c.size) this.logSize.append(E('option', { 'value': c.size, 'selected': '' }, _('%d KB').format(c.size)));
				this.logKeep.value = c.keep;
				if (this.logKeep.value != c.keep) this.logKeep.append(E('option', { 'value': c.keep, 'selected': '' }, `${c.keep}`));
				if (!this.logCfgBound) {
					this.logCfgBound = true;
					[ this.logStore, this.logSize, this.logKeep ].forEach(el => el.addEventListener('change', () => this.logCfgTouched = true));
				}
			}
			if (c.storage) this.logPath.textContent = (c.storage == 'flash' ? _('on flash') : _('in memory')) +
				', ' + (c.size >= 1024 ? _('%d MB').format(c.size / 1024) : _('%d KB').format(c.size)) + ' × ' + (c.keep + 1);
			this.logRows = (r.lines || []).map(parseLogLine);
			this.drawLog();
		});
	},

	saveLogCfg: function() {
		return callLogSet(this.logStore.value, +this.logSize.value, +this.logKeep.value).then(r => {
			ui.addNotification(null, E('p', r.ok ? _('Log settings saved') : errText(r)), r.ok ? 'info' : 'warning');
			if (r.ok) { this.logCfgTouched = false; return this.loadLog(); }
		});
	},

	drawLog: function() {
		const rows = this.logRows || [];
		const st = rows.filter(r => r.kind == 'st');
		const cnt = f => rows.filter(f).length;
		this.logSum.replaceChildren(...(rows.length ? [
			row(_('Period'), `${rows[0].time} — ${rows[rows.length - 1].time}`),
			row(_('Router boots'), `${cnt(r => r.kind == 'boot')}`),
			row(_('Modem left USB'), `${cnt(r => r.kind == 'usb' && r.bad)}`),
			row(_('State checks'), _('%d, interface down: %d, tunnel did not answer: %d').format(st.length,
				st.filter(r => (r.kv.if || '').startsWith('down')).length, st.filter(r => r.kv.tun && r.kv.tun != '204').length))
		].flat() : [ E('div', {}, _('The log is empty yet.')) ]));
		const f = this.logFilter;
		const shown = rows.filter(r => f == 'all' || (f == 'events' && r.kind != 'st') || (f == 'bad' && r.bad)).reverse();
		// записи, а не таблица: тема на телефоне раскладывает любую таблицу по ячейке в строку
		this.logBox.replaceChildren(shown.length ? E('div', {}, shown.slice(0, 2000).map(r =>
			E('div', { 'style': `padding:.4em 0;border-bottom:1px solid rgba(128,128,128,.2);${r.bad ? 'color:#e57373' : ''}` }, [
				E('div', { 'style': 'font-size:88%;opacity:.8' }, [ r.time, ' · ', E('b', {}, LOG_KIND[r.kind] || r.kind) ]),
				E('div', {}, r.text) ])))
			: E('p', {}, _('No lines for this filter.')));
	},

	downloadLog: function() {
		return callModemLog(0).then(r => {
			const a = E('a', { 'href': URL.createObjectURL(new Blob([ (r.lines || []).join('\n') + '\n' ], { type: 'text/plain' })),
				'download': 'modem.log' });
			document.body.appendChild(a); a.click(); a.remove();
		});
	},

	// над списком серверов — тот же выбор и подсказка
	renderGroups: function(v) {
		if (!(v.servers || []).length) return '';
		return E('div', { 'style': 'margin-bottom:.8em' }, [ this.groupPicker(v),
			E('div', { 'style': 'font-size:90%;opacity:.8;margin-top:.4em' },
				_('Tap a server below to use only it; tap it again or a group above to return to automatic choice.')) ]);
	},

	groupPicker: function(v) {
		const short = t => t == 'direct' ? _('directly') : t ? t.replace(/^(wl|rg)\//, '') : '';
		const manual = !(v.groups || []).includes(v.select) && v.select != 'direct' ? v.select : null;
		const opt = (sel, title, sub, click, tip) => E('div', { 'class': 'rf5g-srv' + (sel ? ' sel act' : ''), 'title': tip || '',
			'click': click }, [ E('span', { 'class': 'm' }), E('span', { 'class': 'n' }, [ E('b', {}, title),
				sub ? E('span', { 'class': 'g', 'style': 'font-size:92%' }, sub) : '' ]) ]);
		const pick = g => ev => { ev.currentTarget.classList.add('busy'); this.setGroup(g); };
		return E('div', { 'class': 'rf5g-grp', 'style': 'margin:0;max-width:40em' }, [
			...(v.groups || []).map(g => opt(g == v.select, GROUP_SHORT[g] || g,
				g == 'direct' ? '' : (v.api ? short((v.picks || {})[g]) || _('no server answers') : _('xray does not answer')),
				g == v.select ? null : pick(g), GROUP_TITLE[g])),
			manual ? opt(true, _('Chosen manually'), short(manual), () => goTab('servers'),
				_('Another server — on the “VPN servers” tab; tap a group to return to automatic choice')) : ''
		]);
	},

	// как часто xray проверяет серверы: каждая проверка — соединение с каждым сервером (трафик LTE)
	renderProbe: function(v) {
		const cur = v.probe || 15;
		const sel = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none',
			'change': ev => callProbeSet(+ev.target.value).then(r => ui.addNotification(null,
				E('p', r.ok ? _('Check interval saved, xray restarts') : errText(r)), r.ok ? 'info' : 'warning')) },
			[ 1, 5, 15, 30, 60 ].map(m => E('option', { 'value': m, 'selected': m == cur ? '' : null }, _('every %d min').format(m))));
		return E('p', {}, [ _('Check servers:'), ' ', sel, ' ',
			E('span', { 'style': 'opacity:.7' }, _('right after start — all at once; a dead server is noticed at the next check')) ]);
	},

	updateServers: function(v) {
		this.srvV = v;
		const key = (v.servers || []).map(x => x.tag).sort().join('\n');
		if (key != this.srvKey) return this.drawServers(v);
		const byTag = {};
		for (const x of v.servers || []) byTag[x.tag] = x;
		// какие группы сейчас ведут через сервер
		const pickedBy = {};
		for (const g in v.picks || {}) (pickedBy[v.picks[g]] = pickedBy[v.picks[g]] || []).push(GROUP_SHORT[g] || g);
		const active = (v.groups || []).includes(v.select) ? (v.picks || {})[v.select] : v.select;
		const q = (this.srvSearch || '').trim().toLowerCase();
		for (const c of this.subCnt || []) {
			const mine = (v.servers || []).filter(x => x.tag.replace(/^(wl|rg)\//, '').startsWith(c.pfx));
			if (!mine.length) continue;
			c.el.textContent = v.api ? _('%d of %d servers answer').format(mine.filter(x => x.alive).length, mine.length)
				: _('%d servers').format(mine.length);
		}
		for (const [ tag, r ] of this.srvRows) {
			const x = byTag[tag];
			r.el.style.display = (!this.srvAlive || x.alive) && (!q || r.name.toLowerCase().includes(q)) ? '' : 'none';
			r.el.classList.toggle('sel', tag == v.select);
			r.el.classList.toggle('act', tag == active);
			r.d.textContent = x.alive ? _('%s ms').format(x.delay) : _('no answer');
			r.d.style.color = delayColor(x);
			r.g.textContent = (pickedBy[tag] || []).join(', ');
			r.g.title = r.g.textContent ? _('picked by the group now') : '';
		}
		for (const G of this.srvGroups.values()) {
			const xs = G.rows.map(r => byTag[r.tag]), ok = xs.filter(x => x.alive);
			const best = ok.length ? Math.min(...ok.map(x => x.delay)) : null;
			G.stat.textContent = `${ok.length}/${xs.length}` + (best != null ? ` · ${_('%s ms').format(best)}` : '');
			// при поиске — раскрыть группы с найденным, пустые скрыть
			const shown = G.rows.some(r => r.el.style.display != 'none');
			G.el.style.display = shown ? '' : 'none';
			if (q) G.el.classList.toggle('closed', !shown);
			else G.el.classList.toggle('closed', !this.grpOpen[G.key]);
		}
	},

	setGroup: function(g) {
		return callSelect(g).then(r => {
			ui.addNotification(null, E('p', r.ok ? _('Selected: %s').format(GROUP_TITLE[g] || g.replace(/^(wl|rg)\//, '')) : _('Could not switch (%s)').format(r.code || errText(r))), r.ok ? 'info' : 'warning');
			return this.refresh();
		});
	},

	// ---- сота: обслуживающая, соседи, предпочтительная ----
	renderPref: function(p) {
		p = p || {};
		const inp = (v, w) => E('input', { 'class': 'cbi-input-text', 'type': 'number', 'value': v, 'style': `width:${w}em;min-width:${w}em` });
		this.prefMode = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none;white-space:nowrap' }, [
			[ 'off', _('off') ], [ 'soft', _('soft — fall back when the connection is lost') ], [ 'hard', _('hard — never fall back') ]
		].map(([ v, t ]) => E('option', { 'value': v, 'selected': v == p.mode ? '' : null }, t)));
		// сота — редактируемый список (ui.Combobox): соседи и соты из перебора, или своё «PCI:EARFCN»
		this.prefCell = p.pci && p.earfcn ? `${p.pci}:${p.earfcn}` : '';
		this.prefSaved = p.mode && p.mode != 'off' ? this.prefCell : '';
		this.cellChoices = this.prefCell ? { [this.prefCell]: `PCI ${p.pci} / EARFCN ${p.earfcn} / ${bandOf(p.earfcn)}` } : {};
		this.cellBox = E('div', { 'style': 'flex:1 1 auto;min-width:0' });
		this.drawCellPick();
		this.prefFail = inp(p.fail || 10, 7); this.prefRetry = inp(p.retry || 60, 7);
		this.prefState = E('span', {}, prefStateText(p));
		this.cellServing = E('div', {}, '');
		return E('div', {}, [
			this.cellServing,
			E('h4', {}, _('Preferred cell')),
			E('p', { 'class': 'cbi-section-descr' },
				_('The modem stays on the selected cell (PCI + EARFCN) and only in its band, even if a stronger one is nearby. ' +
				'Soft: if the modem is not on it or has no internet longer than the threshold, the lock is removed and the modem ' +
				'works on any cell; after “retry” it tries the selected one again. Hard: the lock is never removed — if the cell ' +
				'is switched off or reconfigured, there will be no connection. Pick a cell from the neighbours or enter it manually.')),
			E('p', {}, [ _('Mode:'), ' ', this.prefMode ]),
			E('div', {}, _('Cell:')),
			E('div', { 'class': 'rf5g-row', 'style': 'flex-wrap:nowrap;align-items:stretch' }, [ this.cellBox,
				E('button', { 'class': 'cbi-button cbi-button-action', 'title': _('Refresh neighbours (polls the modem)'), 'style': 'flex:none',
					'click': ui.createHandlerFn(this, 'loadCell') }, '↻') ]),
			// откат и повтор — отдельными строками (в одной на телефоне поля липли друг к другу)
			E('div', { 'class': 'rf5g-row' }, [ _('Fall back after'), this.prefFail, _('min without connection') ]),
			E('div', { 'class': 'rf5g-row' }, [ _('Retry after'), this.prefRetry, _('min') ]),
			E('p', {}, [ E('b', {}, _('State:')), ' ', this.prefState ]),
			// «Сохранить» и «Снять фиксацию» в одной строке; что делает снятие — в окне подтверждения
			E('div', { 'class': 'rf5g-row', 'style': 'flex-wrap:nowrap;align-items:stretch;margin-top:.8em' }, [
				E('button', { 'class': 'cbi-button cbi-button-apply', 'style': 'flex:1 1 0;max-width:16em;min-width:0;white-space:nowrap',
					'click': ui.createHandlerFn(this, 'savePref') }, _('Save')),
				E('button', { 'class': 'cbi-button cbi-button-action', 'style': 'flex:1 1 0;max-width:16em;min-width:0;white-space:nowrap',
					'click': () => this.confirmUnlock() }, _('Remove lock')) ])
		]);
	},

	// режим соты по последнему перебору: «PCI:EARFCN» → вердикт (только где модем удержался)
	knownVerdicts: function() {
		const v = {};
		(this.rows || []).forEach(r => {
			if (r.held != 'да' || !r.pci) return;
			const sp = r.test == 'speed' && parseFloat(r.tup) ? ', ' + _('tunnel ↑ %s Mbit/s').format(r.tup) : '';
			v[`${r.pci}:${r.earfcn}`] = (VERDICT_SHORT[r.verdict] || r.verdict) + sp;
		});
		return v;
	},

	loadCell: function() {
		return callCell().then(r => {
			const sv = r.serving, known = this.knownVerdicts();
			this.cellServing.replaceChildren(sv
				? E('p', {}, [ E('b', {}, _('Serving:')), ' ', `PCI ${sv.pci}, EARFCN ${sv.earfcn}, B${sv.band}, RSRP ${sv.rsrp} dBm, SINR ${sv.sinr} dB, ` +
					`eNB ${sv.enb || '?'}${known[`${sv.pci}:${sv.earfcn}`] ? ` — ${_('by search')}: ${known[`${sv.pci}:${sv.earfcn}`]}` : ''} `,
					sv.url ? E('a', { 'href': sv.url, 'target': '_blank', 'rel': 'noreferrer' }, _('tower on 4cells ↗')) : '' ])
				: E('p', {}, _('The modem is not on a cell now.')));
			const ch = {};
			(r.neighbours || []).forEach(n => {
				const k = `${n.pci}:${n.earfcn}`;
				const tags = [ sv && sv.pci == n.pci && sv.earfcn == n.earfcn ? _('serving cell now') : '', known[k] || '' ].filter(x => x).join(', ');
				ch[k] = `PCI ${n.pci} / EARFCN ${n.earfcn} / ${bandOf(n.earfcn)} / ${n.rsrp} dBm${tags ? ` — ${tags}` : ''}`;
			});
			// соты из перебора, которых сейчас не видно (например, выключены на ночь)
			Object.keys(known).filter(k => !(k in ch)).forEach(k => {
				const [ pci, e ] = k.split(':');
				ch[k] = `PCI ${pci} / EARFCN ${e} / ${bandOf(e)} — ${_('not visible now, by search')}: ${known[k]}`;
			});
			const cur = this.cellValue();
			if (cur && !(cur in ch)) { const [ pci, e ] = cur.split(':'); ch[cur] = `PCI ${pci} / EARFCN ${e} / ${bandOf(e)}`; }
			this.cellChoices = ch;
			this.prefCell = cur;
			this.drawCellPick();
		});
	},

	confirmUnlock: async function() {
		if (await ask(JOBS.unlock, [ JOB_HINT.unlock, _('The preferred cell (if on) locks the modem again within 2 minutes — switch it off first.') ]))
			return this.runJob('unlock');
	},

	drawCellPick: function() {
		this.cellCombo = new ui.Combobox(this.prefCell || null, this.cellChoices, {
			sort: false, optional: true, select_placeholder: _('— pick a cell or enter PCI:EARFCN —'), custom_placeholder: 'PCI:EARFCN'
		});
		const node = this.cellCombo.render();
		node.style.width = '100%';
		this.cellBox.replaceChildren(node);
	},

	// «PCI:EARFCN» из списка или введённое (допускается «PCI EARFCN», «PCI/EARFCN»); '' — не задано или не разобрано
	cellValue: function() {
		const v = String(this.cellCombo?.getValue() ?? this.prefCell ?? '').trim();
		const m = v.match(/^(\d+)\s*[:\/ ]\s*(\d+)$/);
		return m ? `${m[1]}:${m[2]}` : '';
	},

	savePref: async function() {
		const mode = this.prefMode.value;
		const [ pci, earfcn ] = this.cellValue().split(':');
		if (mode != 'off' && !earfcn)
			return ui.addNotification(null, E('p', _('Pick a cell or enter it as PCI:EARFCN, for example 159:3400')), 'warning');
		if (mode == 'hard' && !await ask(_('Preferred cell'), _('Hard lock: if this cell disappears, there will be no connection until the lock is removed here or with “Remove cell lock”. Continue?')))
			return;
		return callPrefSet(mode, pci || '', earfcn || '', this.prefFail.value, this.prefRetry.value).then(r => {
			ui.addNotification(null, E('p', r.ok ? (mode == 'off' ? _('Preferred cell is off') :
				_('Saved, the modem restarts on the selected cell (1–3 minutes)')) : errText(r)), r.ok ? 'info' : 'warning');
			if (r.ok) {
				this.prefSaved = mode != 'off' && pci ? `${pci}:${earfcn}` : '';
				this.drawResults(this.rows || []);
			}
			return this.refresh();
		});
	},

	// «Выбрать» в результатах поиска: сота сразу становится предпочтительной (режим — как задан, выключен — мягкий)
	usePref: async function(r) {
		const k = `${r.pci}:${r.earfcn}`;
		if (this.prefMode.value != 'hard' && !await ask(_('Preferred cell'),
			_('Make PCI %s / EARFCN %s (%s) the preferred cell? The modem restarts on it (1–3 minutes); if the connection is lost, it falls back to any cell.')
				.format(r.pci, r.earfcn, r.band), _('Make preferred'), 'cbi-button-apply'))
			return;
		if (!(k in this.cellChoices)) this.cellChoices[k] = `PCI ${r.pci} / EARFCN ${r.earfcn} / ${bandOf(r.earfcn)}`;
		this.prefCell = k;
		this.drawCellPick();
		if (this.prefMode.value == 'off') this.prefMode.value = 'soft';
		return this.savePref();
	},

	// ---- подписки ----
	renderSubs: function(d) {
		const subs = d.subs || [];
		this.subCnt = [];
		this.subPfx = subs.map(x => x.prefix).filter(x => x);
		const rows = subs.map(x => {
			const note = SUB_NOTE[x.status_text] || x.status_text;
			const st = x.status ? `${SUB_STATUS[x.status] || x.status} ${fmtTime(x.status_time)}${note ? ` (${note})` : ''}` : '—';
			const btn = (t, cls, fn) => E('button', { 'class': `cbi-button ${cls}`, 'click': ui.createHandlerFn(this, fn) }, t);
			// переключатель: выключенная подписка не скачивается и в конфиг не входит
			const sw = E('input', { 'type': 'checkbox', 'checked': x.enabled ? '' : null,
				'title': x.enabled ? _('Enabled — click to disable') : _('Disabled — click to enable'),
				'change': ev => { ev.target.disabled = true; this.enableSub(x.name, ev.target.checked); } });
			// серверов: «отвечают N из M» (обновляется опросом), без конфига — число из подписки
			const cnt = E('span', {}, x.servers ? _('%d servers').format(x.servers) : (x.cached ? _('copy %s').format(fmtTime(x.cached)) : ''));
			if (x.prefix) this.subCnt.push({ el: cnt, pfx: x.prefix + ' ' });
			const bad = x.status == 'fail' || x.status == 'empty';
			return E('div', { 'class': 'rf5g-sub', 'style': x.enabled ? '' : 'opacity:.6' }, [
				sw,
				E('div', { 'class': 'main' }, [
					E('div', {}, [ E('b', {}, x.name), x.prefix && x.prefix != x.name ? E('span', { 'style': 'opacity:.75' }, ` · ${x.prefix}`) : '',
						' · ', cnt ]),
					E('div', { 'class': 'meta' }, [ x.host || '', x.host ? ' · ' : '', E('span', { 'style': bad ? 'color:#c62828' : '' }, st) ])
				]),
				E('div', { 'class': 'btns' }, [
					btn(_('Edit'), 'cbi-button-edit', () => this.editSub(x.name)),
					btn(_('Check'), 'cbi-button-action', () => this.testSub(x.name)),
					btn(_('Delete'), 'cbi-button-remove', () => this.deleteSub(x.name))
				])
			]);
		});
		return E('div', {}, [
			subs.length ? E('div', {}, rows)
				: E('p', {}, _('No subscriptions.')),
			E('p', { 'style': 'margin-top:.8em' }, E('button', { 'class': 'cbi-button cbi-button-add', 'click': ui.createHandlerFn(this, () => this.editSub(null)) }, _('Add subscription')))
		]);
	},

	reloadSubs: function() {
		return callSubs().then(d => {
			this.subsBox.replaceChildren(this.renderSubs(d));
			if (this.srvV) this.updateServers(this.srvV);
		});
	},

	editSub: function(name) {
		return (name ? callSubGet(name) : Promise.resolve({ ENABLED: '1', DEV_OS: 'Android', LOCALE: 'ru' })).then(r => {
			if (r.error) return ui.addNotification(null, E('p', errText(r)), 'warning');
			const inp = {};
			const nameInp = E('input', { 'class': 'cbi-input-text', 'value': name || '', 'placeholder': _('latin letters: burger'), 'style': 'width:100%' });
			const field = (k, title, hint) => {
				inp[k] = E('input', { 'class': 'cbi-input-text', 'value': r[k] || '', 'placeholder': hint, 'style': 'width:100%',
					'type': k == 'HWID' || k == 'SUB_URL' ? 'password' : 'text', 'autocomplete': 'off' });
				return E('div', { 'class': 'cbi-value' }, [ E('label', { 'class': 'cbi-value-title' }, title), E('div', { 'class': 'cbi-value-field' }, inp[k]) ]);
			};
			const show = E('label', {}, [ E('input', { 'type': 'checkbox', 'change': ev => {
				[ 'HWID', 'SUB_URL' ].forEach(k => inp[k].type = ev.target.checked ? 'text' : 'password'); } }), ' ', _('show the link and HWID') ]);
			ui.showModal(name ? _('Subscription %s').format(name) : _('New subscription'), [
				E('p', { 'class': 'cbi-section-descr' },
					_('The headers must exactly match the device that already holds a slot in the subscription ' +
					'(capture them with tools/hdrlog.py on a computer). Subscriptions are downloaded again after saving.')),
				E('div', { 'class': 'cbi-value' }, [ E('label', { 'class': 'cbi-value-title' }, _('Name')), E('div', { 'class': 'cbi-value-field' }, nameInp) ]),
				...SUB_FIELDS.map(([ k, t, h ]) => field(k, t, h)),
				E('p', {}, show),
				E('div', { 'class': 'right' }, [
					E('button', { 'class': 'cbi-button', 'click': ui.hideModal }, _('Cancel')), ' ',
					E('button', { 'class': 'cbi-button cbi-button-positive', 'click': ui.createHandlerFn(this, () => {
						const v = k => inp[k].value.trim();
						return callSubSave(nameInp.value.trim(), name || '', v('SUB_URL'), v('UA'), v('HWID'), v('DEV_OS'), v('VER_OS'),
							v('MODEL'), v('LOCALE'), v('PREFIX'), r.ENABLED || '1').then(res => {
							if (res.error) return ui.addNotification(null, E('p', errText(res)), 'warning');
							ui.hideModal();
							ui.addNotification(null, E('p', _('Saved, subscriptions are updating in the background (up to a few minutes)')), 'info');
							return this.reloadSubs();
						});
					}) }, _('Save'))
				])
			]);
		});
	},

	testSub: function(name) {
		return callJobStartArg('sub_test', name).then(r => {
			if (r.error) return ui.addNotification(null, E('p', errText(r)), 'warning');
			this.showJob('sub_test', _('Subscription check: %s').format(name));
		});
	},

	enableSub: function(name, en) {
		return callSubEnable(name, en).then(() => this.reloadSubs());
	},

	deleteSub: async function(name) {
		if (!await ask(_('Delete'), _('Delete subscription %s? Its servers leave the config after the next update.').format(name), _('Delete'), 'cbi-button-remove')) return;
		return callSubDelete(name).then(r => {
			if (r.error) ui.addNotification(null, E('p', errText(r)), 'warning');
			return this.reloadSubs();
		});
	},

	renderUpdate: function(u) {
		this.updHours = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none;white-space:nowrap' }, [ 0, 1, 2, 3, 4, 6, 8, 12, 24 ].map(h =>
			E('option', { 'value': h, 'selected': h == u.hours ? '' : null }, h == 0 ? _('manually only') : h == 24 ? _('once a day (04:41)') : _('every %s h').format(h))));
		this.updTd = E('input', { 'class': 'cbi-input-text', 'type': 'number', 'min': 5, 'max': 600, 'value': u.timeout_direct, 'style': 'width:7em;min-width:7em' });
		this.updTt = E('input', { 'class': 'cbi-input-text', 'type': 'number', 'min': 10, 'max': 1800, 'value': u.timeout_tunnel, 'style': 'width:7em;min-width:7em' });
		this.updVia = E('input', { 'type': 'checkbox', 'checked': u.via_tunnel ? '' : null });
		return E('div', {}, [
			// по строке на настройку (в одну строку на телефоне поля и переключатель липли друг к другу)
			E('div', { 'class': 'rf5g-row' }, [ _('Update subscriptions:'), this.updHours ]),
			E('div', { 'class': 'rf5g-row' }, [ _('Download directly for up to'), this.updTd, _('s') ]),
			E('div', { 'class': 'rf5g-row' }, [ E('label', { 'style': 'display:inline-flex;gap:.5em;align-items:center' },
				[ this.updVia, _('Not downloaded directly —') + ' ' + _('via the own tunnel') ]) ]),
			E('div', { 'class': 'rf5g-row' }, [ _('via the tunnel for up to'), this.updTt, _('s') ]),
			E('p', { 'class': 'cbi-section-descr' }, _('Under whitelists the subscription site may be blocked directly — then it is downloaded ' +
				'through an already working bypass server (slow, hence the longer timeout). If it fails, the servers from the previous copy stay.')),
			E('button', { 'class': 'cbi-button cbi-button-apply', 'click': ui.createHandlerFn(this, () =>
				callUpdSet(+this.updHours.value, +this.updTd.value, +this.updTt.value, this.updVia.checked).then(r =>
					ui.addNotification(null, E('p', r.ok ? _('Update settings saved') : errText(r)), r.ok ? 'info' : 'warning'))) }, _('Save'))
		]);
	},

	// ---- обновление RF5G Toolbox из релизов GitHub (rf5g-upgrade): проверка — фоновым заданием,
	// при белых списках GitHub открывается только через туннель, это дольше таймаута rpc ----
	renderUpgrade: function(ver, u) {
		const auto = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none',
			'change': ev => callUpgradeAuto(+ev.target.value).then(r => ui.addNotification(null,
				E('p', r.ok ? _('Automatic update saved') : errText(r)), r.ok ? 'info' : 'warning')) },
			[ [ 0, _('never') ], [ 7, _('once a week') ], [ 30, _('once a month') ], [ 182, _('once every six months') ] ].map(([ d, t ]) =>
				E('option', { 'value': d, 'selected': d == (u.auto_days || 0) ? '' : null }, t)));
		this.upgVer = E('strong', {}, ver || '—');
		this.upgState = E('span', {});
		this.upgBtn = E('button', { 'class': 'cbi-button cbi-button-positive', 'style': 'display:none',
			'click': ui.createHandlerFn(this, 'runUpgrade') }, _('Install update'));
		return E('div', {}, [
			E('p', {}, [ _('Installed version:'), ' ', this.upgVer ]),
			E('p', {}, [
				E('button', { 'class': 'cbi-button cbi-button-action', 'click': ui.createHandlerFn(this, 'checkUpgrade') }, _('Check for updates')), ' ',
				this.upgBtn, ' ',
				E('a', { 'href': RELEASES, 'target': '_blank', 'rel': 'noreferrer' }, _('Releases on GitHub ↗')) ]),
			E('p', {}, this.upgState),
			E('div', { 'class': 'rf5g-row' }, [ _('Update automatically:'), auto ]),
			E('p', { 'class': 'cbi-section-descr' }, [
				_('The router checks GitHub at night (05:23) and installs a newer release by itself; xray restarts for a few seconds. ' +
					'Packages that are not downloaded directly go through the own tunnel.'),
				u.auto_last ? ' ' + _('Last successful check: %s.').format(new Date(u.auto_last * 1000).toLocaleString()) : '' ])
		]);
	},

	checkUpgrade: function() {
		this.upgBtn.style.display = 'none';
		this.upgState.replaceChildren(stIcon('run'), ' ', _('Checking GitHub… (under whitelists — via the tunnel, up to a minute)'));
		const wait = () => new Promise(res => setTimeout(res, 2000)).then(() => callJobStatus('upgrade_check'))
			.then(s => s.running ? wait() : s);
		return callJobStart('upgrade_check').then(r => r.error ? r : wait()).then(s => {
			if (s.error) return this.upgState.replaceChildren(stIcon('fail'), ' ', errText(s));
			let r = {};
			try { r = JSON.parse((s.out || '').split('\n').filter(l => l[0] == '{').pop() || '{}'); } catch (e) {}
			if (r.current) this.upgVer.textContent = r.current;
			if (!r.ok)
				return this.upgState.replaceChildren(stIcon('fail'), ' ', _('GitHub is unreachable (directly and via the tunnel)'));
			if (!r.update_available)
				return this.upgState.replaceChildren(stIcon('ok'), ' ', _('This is the latest version (%s)').format(r.latest));
			this.upgLatest = r.latest;
			this.upgBtn.textContent = _('Install %s').format(r.latest);
			this.upgBtn.style.display = '';
			this.upgState.replaceChildren(stIcon('warn'), ' ', _('Update available: %s').format(r.latest));
		});
	},

	runUpgrade: async function() {
		if (!await ask(_('Install update'), _('Install RF5G Toolbox %s? xray restarts (a few seconds without the tunnel), reload the page afterwards.').format(this.upgLatest), _('Install update'), 'cbi-button-positive'))
			return;
		return callJobStart('upgrade').then(r => {
			if (r.error) return ui.addNotification(null, E('p', errText(r)), 'warning');
			this.upgBtn.style.display = 'none';
			this.showJob('upgrade', JOBS.upgrade);
		});
	},

	// ---- фоновые задания ----
	runJob: async function(name) {
		if (name == 'modem_reset' && !await ask(JOBS.modem_reset, _('Restart the modem by cutting USB power? The connection drops for 1–3 minutes.')))
			return;
		return callJobStart(name).then(r => {
			if (r.error) return ui.addNotification(null, E('p', errText(r)), 'warning');
			this.showJob(name, JOBS[name] + (r.running ? ` (${_('already running')})` : ''));
		});
	},

	// окно хода задания; по окончании — строка итога под кнопками (по ней окно открывается снова)
	showJob: function(name, title) {
		openProgress(title, () => callJobStatus(name), { onDone: p => {
			if (name == 'subs_update' || name == 'sub_test') this.reloadSubs();
			const d = p.done || { state: 'ok', text: _('done') };
			this.jobOut.replaceChildren(E('div', { 'style': 'display:flex;gap:.6em;align-items:baseline' }, [
				E('span', { 'style': 'opacity:.7;white-space:nowrap' }, `${title}, ${new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}:`),
				stIcon(d.state), E('span', {}, d.text),
				E('a', { 'href': '#', 'style': 'white-space:nowrap', 'click': ev => { ev.preventDefault(); this.showJob(name, title); } }, _('details')) ]));
		} });
	},


	// ---- перебор сот ----
	startScan: function() {
		const mode = this.scanMode.value, max = parseInt(this.scanMax.value, 10) || 12, list = this.scanList.value.trim();
		return callScanStart(mode, max, list, this.scanTest.value).then(r => {
			if (r.error) return ui.addNotification(null, E('p', `${_('Search')}: ${errText(r)}`), 'warning');
			this.showScan();
			return this.refresh();
		});
	},

	// окно хода поиска: прошедшие соты свёрнуты в строку итога
	showScan: function() {
		openProgress(_('Neighbour cell search'), () => callScanStatus().then(s => ({ running: s.active, out: s.out })), {
			collapse: true, interval: 2000, stopText: _('Stop search'), stop: () => this.stopScan(),
			onDone: () => callResults().then(r => this.drawResults(r.rows || []))
		});
	},

	stopScan: async function() {
		// окно подтверждения заменяет окно хода поиска — после ответа оно открывается снова
		const ok = await ask(_('Stop search'), _('Stop the search? The cell lock is removed and the modem restarts.'), _('Stop search'), 'cbi-button-reset');
		if (ok) await callScanStop();
		this.showScan();
		return this.refresh();
	},

	resultRow: function(r) {
		const ok = r.held == 'да', h = HELD[r.held] || [ r.held, C.gray ], v = VERDICT[r.verdict] || [ r.verdict || '—', C.gray ];
		const [ wl, ex ] = ok ? siteItems(r.details) : [ [], [] ];
		const tun = !ok ? '' : r.tun == 'да' ? icon('✓', IC.ok, _('the tunnel via the bypass server works') + (r.tunt > 0 ? ', ' + _('came up in %s s').format(r.tunt) : ''))
			: r.tun == 'нет' ? icon('✕', IC.bad, _('the tunnel did not come up')) : icon('—', IC.gray, _('not checked: the default route is not via the modem'));
		const wg = !this.wgCol ? [] : [ !ok ? '' : r.wg == 'да' ? icon('✓', IC.ok, _('works through the modem'))
			: r.wg == 'нет' ? icon('✕', IC.bad, _('the server does not answer')) : icon('—', IC.gray, _('not checked: it does not go via the modem')) ];
		const speed = this.speedCols ? (ok ? [
			speedText(r.down, r.up, _('directly through the modem: download / upload') + (r.dsrc == 'ya' ? '; ' + _('download from the Yandex CDN — cloudflare is blocked') : ''),
				r.dsrc == 'ya' ? E('sup', {}, ' ya') : ''),
			speedText(r.tdown, r.tup, _('through the tunnel: download / upload (camera video goes as upload)'))
		] : [ '', '' ]) : [];
		const target = r.target == 'без фиксации' ? E('em', {}, _('without lock')) : r.target.replace(/^- /, 'EARFCN ').replace(/^(\d+) (\d+)$/, 'PCI $1 / $2');
		// модем удержался на соте — её можно сразу сделать предпочтительной (уже она — отметка)
		const k = `${r.pci}:${r.earfcn}`;
		const use = !ok || !r.pci ? '' : k == this.prefSaved ? chip(_('preferred cell now'), C.ok)
			: E('button', { 'class': 'cbi-button cbi-button-action', 'style': 'white-space:nowrap',
				'title': _('Make this cell the preferred one'), 'click': ui.createHandlerFn(this, 'usePref', r) }, _('Use this cell'));
		// цель и сота — без переносов внутри (на телефоне узкие столбцы ломали «PCI 159 / 3400» по слогам)
		return E('tr', {}, [
			use,
			E('span', { 'style': 'white-space:nowrap' }, target),
			icon(...(HELD_ICON[r.held] || [ '?', IC.gray ]), h[0] + (r.held == 'нет' ? ' — ' + _('the network moved the modem off the locked cell; the row shows where to') : '')),
			E('span', { 'style': 'white-space:nowrap' }, [ E('b', {}, `PCI ${r.pci}`), ` / ${r.earfcn} / ${r.band}`, r.enb ? E('br') : '', r.enb ? E('small', {}, `eNB ${r.enb}`) : '' ]),
			signalText(r.rsrp, r.sinr),
			ok ? chip(v[0], v[1]) : '—',
			E('span', {}, wl), E('span', {}, ex), tun, ...wg, ...speed,
			r.url ? E('a', { 'href': r.url, 'target': '_blank', 'rel': 'noreferrer', 'style': 'white-space:nowrap' }, _('tower ↗')) : ''
		].map(c => E('td', {}, c)));
	},

	resultTable: function(rows) {
		this.speedCols = rows.some(r => r.test == 'speed');
		this.wgCol = rows.some(r => r.wg == 'да' || r.wg == 'нет');
		const DIRECT = _('Direct ↓ / ↑'), TUNNEL = _('Tunnel ↓ / ↑');
		const head = [ '', _('Target'), _('Lock'), _('Cell'), _('Signal'), _('Mode'), _('Whitelist'), _('Outside the list'), _('Tunnel'),
			...(this.wgCol ? [ 'WireGuard' ] : []),
			...(this.speedCols ? [ DIRECT, TUNNEL ] : []), '4cells' ];
		const hint = {
			[_('Lock')]: _('whether the modem stayed on the locked cell: ✓ held, ↷ the network moved it elsewhere, ✕ no registration or the modem refused'),
			[DIRECT]: _('download / upload through the modem bypassing the tunnel, %s s per measurement: cloudflare; if blocked by the whitelist — download from the Yandex CDN (ya)').format(SPEED_T),
			[TUNNEL]: _('download / upload through the tunnel, %s s per measurement, if it came up on this cell; upload matters most for cameras').format(SPEED_T)
		};
		// широкая таблица — с прокруткой вбок (на телефоне тема разложила бы .table по ячейке в строку)
		return E('div', { 'class': 'rf5g-wide' }, E('table', {}, [ E('tr', {},
			head.map(x => E('th', { 'title': hint[x] || '' }, x))),
			...rows.map(r => this.resultRow(r)) ]));
	},

	renderResults: function(rows) {
		const runs = [ ...new Set(rows.map(r => r.run)) ].reverse();
		if (!runs.length) return E('p', {}, _('No results yet.'));
		if (!this.run || !runs.includes(this.run)) this.run = runs[0];
		const pick = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none;white-space:nowrap', 'change': ev => { this.run = ev.target.value; this.drawResults(rows); } },
			runs.map(r => {
				const f = rows.find(x => x.run == r), sel = rows.filter(x => x.run == r);
				const open = sel.filter(x => x.held == 'да' && x.verdict == 'ОТКРЫТО').length;
				let tail = _('no restrictions: %s').format(open);
				if (f.test == 'speed') {
					const best = Math.max(0, ...sel.filter(x => x.held == 'да').map(x => parseFloat(x.tup) || 0));
					tail = _('speed, tunnel upload up to %s').format(best ? `${best} ${_('Mbit/s')}` : '—');
				}
				return E('option', { 'value': r, 'selected': r == this.run ? '' : null },
					`${r} — ${OPS[f.plmn] || f.plmn}, ${f.mode == 'freq' ? _('frequencies') : _('cells')} ${sel.length}, ${tail}`);
			}));
		return E('div', {}, [
			E('p', {}, [ _('Run:'), ' ', pick ]),
			this.resultTable(rows.filter(r => r.run == this.run)),
			this.legend()
		]);
	},

	// легенда под таблицей: группы плиткой (два столбца, если экран позволяет), в группе — «значок  описание»
	legend: function() {
		const group = (title, note, items) => E('div', {}, [
			E('div', { 'style': 'font-weight:bold' }, title),
			note ? E('div', { 'style': 'opacity:.8;margin-bottom:.2em' }, note) : '',
			E('div', { 'style': 'display:grid;grid-template-columns:max-content 1fr;gap:.1em .7em;align-items:center' },
				items.flatMap(([ mark, text ]) => [ E('div', { 'style': 'white-space:nowrap' }, mark), E('div', {}, text) ]))
		]);
		return E('div', { 'class': 'cbi-section-descr', 'style': 'display:grid;grid-template-columns:repeat(auto-fit,minmax(24em,1fr));' +
			'gap:.8em 2.5em;line-height:1.45;margin-top:.6em' }, [
			group(_('Sites'), _('directly through the modem, bypassing the tunnel. Whitelist: ya.ru, gosuslugi.ru, vk.com; outside the list: google.com, 1.1.1.1, github.com'), [
				[ icon('✓', IC.ok), _('answered (HTTP code in the tooltip)') ],
				[ icon('!', IC.warn), _('answered with an error') ],
				[ icon('✕', IC.bad), _('no answer') ]
			]),
			group(_('Lock'), '', [
				[ icon('✓', IC.ok), _('held') ],
				[ icon('↷', IC.warn), _('the network moved the modem off the locked cell; the row shows where to') ],
				[ icon('✕', IC.bad), _('no registration') + ' / ' + _('modem refused') ]
			]),
			group(_('Cell mode'), '', [
				[ chip(_('no restrictions'), C.ok), _('something outside the whitelist opened') ],
				[ chip(_('whitelist'), C.warn), _('only listed sites opened') ],
				[ chip(_('no internet'), C.bad), _('nothing opened') ]
			]),
			group(_('Tunnel'), '', [
				[ icon('✓', IC.ok), _('came up via the bypass server') ],
				[ icon('✕', IC.bad), _('did not come up') ],
				[ icon('—', IC.gray), _('not checked: the default route is not via the modem') ]
			])
		]);
	},

	// ход поиска: шаг по последней строке вывода cell-scan, строки текущего прогона — из результатов
	renderProgress: function(s) {
		const all = (s.out || '').split('\n').filter(x => x.trim());
		const runId = (/^== (\S+ \S+)/.exec(all[0] || '') || [])[1];
		const p = parseProgress(s.out);
		let state, step = '';
		if (s.active) {
			state = chip(_('running'), C.info);
			const sec = p.secs[p.secs.length - 1];
			step = (sec ? sec.title : '') + (p.current ? ` — ${p.current.title}: ${p.current.detail}` : '');
		} else if (p.done) { state = chip(p.done.state == 'fail' ? _('interrupted') : _('finished'), p.done.state == 'fail' ? C.bad : C.ok); step = p.done.text; }
		// поиск, запущенный из консоли (без хода): по русским строкам вывода cell-scan
		else if (/прервано/.test(s.out || '')) state = chip(_('interrupted'), C.bad);
		else if (/итог в /.test(s.out || '')) state = chip(_('finished'), C.ok);
		else state = chip(_('not started'), C.gray);
		const cur = s.active && runId && this.rows ? this.rows.filter(r => r.run == runId) : [];
		return E('div', {}, [
			E('p', {}, [ E('b', {}, _('Search:')), ' ', state, ' ', step, ' ',
				s.out ? E('a', { 'href': '#', 'style': 'white-space:nowrap', 'click': ev => { ev.preventDefault(); this.showScan(); } },
					s.active ? _('search progress') : _('details')) : '',
				s.locked ? E('span', {}, [ ' ', chip(_('lock: %s').format(lockText(s.locked)), C.warn) ]) : '' ]),
			// под фиксацией модем соседей не показывает (X55 — вовсе): перебор возьмёт соты, увиденные раньше
			s.locked && !s.active ? E('p', { 'class': 'cbi-section-descr' }, [ stIcon('warn'), ' ',
				_('The modem is locked to a cell (%s): under the lock it does not report neighbours, so the search uses the cells seen before the lock. To see all neighbours, remove the lock in the “Cell” section.')
					.format(lockText(s.locked)) ]) : '',
			cur.length ? this.resultTable(cur) : ''
		]);
	},


	drawResults: function(rows) {
		this.rows = rows;
		this.resultsBox.replaceChildren(this.renderResults(rows));
	},

	refresh: function() {
		// таблица подписок — раз в 30 с: обновление идёт в фоне после сохранения
		this.tick = (this.tick || 0) + 1;
		if (this.tick % 6 == 0) this.reloadSubs();
		return callStatus().then(st => {
			this.statusBox.replaceChildren(this.renderStatus(st));
			this.updateNet(st);
			if (this.tick % 6 == 3) this.loadNet();
			if (this.tick % 12 == 7) this.loadLog();
			this.grpBox.replaceChildren(this.renderGroups(st.vpn || {}));
			this.updateServers(st.vpn || {});
			this.prefState.textContent = prefStateText(st.pref);
			const s = st.scan || {};
			// во время поиска — строки текущего прогона (результаты небольшие, раз в 5 с)
			const fresh = s.active ? callResults().then(r => { this.rows = r.rows || []; }) : Promise.resolve();
			fresh.then(() => this.scanProgress.replaceChildren(this.renderProgress(s)));
			this.btnStart.disabled = !!s.active;
			this.btnStop.disabled = !s.active;
			// перебор только что закончился — перечитать результаты
			if (this.scanActive && !s.active) callResults().then(r => this.drawResults(r.rows || []));
			this.scanActive = !!s.active;
		});
	},

	render: function([ st, res, subs, upd ]) {
		this.subsBox = E('div');
		this.subsBox.replaceChildren(this.renderSubs(subs));
		this.statusBox = E('div');
		this.srvBox = E('div');
		this.grpBox = E('div');
		this.srvFilter = 'all';
		this.jobOut = E('div', { 'style': 'margin:.3em 0' });
		this.scanProgress = E('div');
		this.resultsBox = E('div');
		this.scanMode = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none;white-space:nowrap' }, [
			E('option', { 'value': 'scan' }, _('neighbour cells (PCI + frequency)')),
			E('option', { 'value': 'scan-freq' }, _('frequencies (X55 — all known cells of the frequency)'))
		]);
		this.scanTest = E('select', { 'class': 'cbi-input-select', 'style': 'width:auto;max-width:none;white-space:nowrap' }, [
			E('option', { 'value': 'whitelist' }, _('no restrictions (whitelists)')),
			E('option', { 'value': 'speed' }, _('maximum speed'))
		]);
		this.scanMax = E('input', { 'class': 'cbi-input-text', 'type': 'number', 'min': 1, 'max': 30, 'value': 12, 'style': 'width:7em;min-width:7em' });
		this.scanList = E('input', { 'class': 'cbi-input-text', 'placeholder': _('empty — all neighbours; or 241:200 429:3048 / 100 3400'), 'style': 'width:28em;max-width:100%' });
		this.btnStart = E('button', { 'class': 'cbi-button cbi-button-apply', 'click': ui.createHandlerFn(this, 'startScan') }, _('Start search'));
		this.btnStop = E('button', { 'class': 'cbi-button cbi-button-reset', 'click': ui.createHandlerFn(this, 'stopScan') }, _('Stop'));

		this.statusBox.replaceChildren(this.renderStatus(st));
		const netBox = this.renderNet();
		this.updateNet(st);
		this.loadNet();
		this.loadLog();
		this.grpBox.replaceChildren(this.renderGroups(st.vpn || {}));
		this.drawServers(st.vpn || {});
		const prefBox = this.renderPref(st.pref);

		this.scanActive = !!st.scan?.active;
		this.btnStart.disabled = this.scanActive;
		this.btnStop.disabled = !this.scanActive;
		this.drawResults(res.rows || []);
		this.scanProgress.replaceChildren(this.renderProgress(st.scan || {}));
		poll.add(() => this.refresh(), 5);
		// соседи — один опрос модема при открытии страницы (дальше — кнопкой: AT на DW5821e не дёргать часто)
		this.loadCell();
		// пункт меню — в «Модем», если такой раздел появился (или пропал); меню обновится при следующем переходе
		callMenuCheck().catch(() => {});

		// вкладки LuCI (выбранная запоминается); в каждой — свой раздел
		const tab = (name, title, nodes) => E('div', { 'data-tab': name, 'data-tab-title': title },
			E('div', { 'class': 'cbi-section' }, nodes));
		const tabs = E('div', {}, [
			tab('status', _('Status'), [
				this.statusBox,
				netBox,
				// действия: кнопка слева, рядом — что она делает в одну строку (не влезло — «…», целиком в подсказке);
				// на телефоне описание под кнопкой
				E('h4', {}, _('Actions')),
				E('div', { 'class': 'rf5g-act', 'style': 'margin-bottom:.5em' },
					JOB_BUTTONS.flatMap(n => [
						E('button', { 'class': 'cbi-button cbi-button-action', 'click': ui.createHandlerFn(this, 'runJob', n) }, JOBS[n]),
						E('span', { 'style': 'min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis', 'title': JOB_HINT[n] }, JOB_HINT[n])
					])),
				this.jobOut
			]),
			tab('subs', _('Subscriptions'), [
				this.subsBox,
				E('h4', {}, _('Update')),
				this.renderUpdate(upd)
			]),
			tab('servers', _('VPN servers'), [
				this.grpBox,
				this.renderProbe(st.vpn || {}),
				this.srvBox
			]),
			// сота и поиск соседних — на одной вкладке: нашли подходящую — «Выбрать» в результатах
			tab('cell', _('Cell'), [
				prefBox,
				E('h4', {}, _('Neighbour cell search')),
				E('p', { 'class': 'cbi-section-descr' },
					_('The modem locks onto neighbour cells one by one. The “no restrictions” test checks sites from the whitelist ' +
					'and outside it on each cell (1.5–3 minutes per cell). “Maximum speed” does the same plus download and upload ' +
					'measurements, directly and through the tunnel (2.5–4 minutes per cell). The connection drops meanwhile; the lock is removed at the end.')),
				E('div', { 'class': 'rf5g-row' }, [ _('Looking for:'), this.scanTest ]),
				E('div', { 'class': 'rf5g-row' }, [ _('Mode:'), this.scanMode ]),
				E('div', { 'class': 'rf5g-row' }, [ _('at most'), this.scanMax, _('cells.') ]),
				E('div', { 'class': 'rf5g-row' }, [ _('List:'), this.scanList ]),
				E('div', { 'class': 'rf5g-row' }, [ this.btnStart, this.btnStop ]),
				this.scanProgress,
				E('h4', {}, _('Results')),
				E('p', { 'class': 'cbi-section-descr' }, _('“Use this cell” in a row makes the cell preferred right away; its settings are above.')),
				this.resultsBox
			]),
			tab('log', _('Modem log'), [ this.renderLog() ]),
			tab('upgrade', _('Version'), [
				E('p', {}, _('RF5G Toolbox is a set of tools for an OpenWrt router with an LTE/5G modem: a VPN for the whole LAN ' +
					'through Happ subscriptions, including under mobile operator whitelists, and tools to find a cell where the connection works.')),
				E('ul', { 'style': 'margin:.3em 0 1em 1.2em;list-style:disc' }, FEATURES.map(f => E('li', { 'style': 'margin:.2em 0' }, f))),
				this.renderUpgrade(st.version, upd)
			])
		]);
		// меню вкладок встаёт перед их контейнером — нужен родитель
		const page = E('div', { 'class': 'rf5g-page' }, [
			E('style', {}, PAGE_CSS),
			E('h2', {}, 'RF5G Toolbox'),
			tabs
		]);
		ui.tabs.initTabGroup(tabs.childNodes);
		return page;
	},

	handleSaveApply: null,
	handleSave: null,
	handleReset: null
});
