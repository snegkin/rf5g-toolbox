#!/usr/bin/env python3
# Строки интерфейса для перевода: страница LuCI (_('…')), ошибки rpcd (err('…')) и ход выполнения скриптов
# (prog sec|sub|done|<состояние> … — шаблоны и названия шагов, VT=/ch= и параметры «~…»).
#   tools/i18n.py pot     — пересобрать luci-app-rf5g-toolbox/po/templates/rf5g-toolbox.pot
#   tools/i18n.py check   — какие строки не переведены или лишние в po/*/rf5g-toolbox.po
# Перевод добавлять в po/<язык>/rf5g-toolbox.po (msgmerge -U po/ru/rf5g-toolbox.po po/templates/rf5g-toolbox.pot).
import os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, 'luci-app-rf5g-toolbox')
JS = os.path.join(APP, 'htdocs/luci-static/resources/view/rf5g/main.js')
UC = os.path.join(APP, 'root/usr/share/rpcd/ucode/luci.rf5g')
SH = [os.path.join(ROOT, 'rf5g-toolbox/files/usr/bin', n) for n in ('cell-scan', 'sim-guard', 'rf5g-update', 'rf5g-upgrade')]
POT = os.path.join(APP, 'po/templates/rf5g-toolbox.pot')

SQ = r"'((?:[^'\\]|\\.)*)'"
DQ = r'"((?:[^"\\]|\\.)*)"'
STATES = 'wait|run|ok|warn|fail|skip'


def unq(s):
	return re.sub(r'\\(.)', r'\1', s)


def js_strings(path, fn):
	# fn('a' + 'b' …) — склейка литералов
	text = open(path, encoding='utf-8').read()
	out = []
	for m in re.finditer(r'\b' + fn + r'\(\s*(' + SQ + r'(?:\s*\+\s*' + SQ + r')*)', text):
		parts = re.findall(SQ, m.group(1))
		out.append((''.join(unq(p) for p in parts), path, text.count('\n', 0, m.start()) + 1))
	return out


def sh_strings(path):
	out = []
	for no, line in enumerate(open(path, encoding='utf-8'), 1):
		if line.lstrip().startswith('#'):
			continue
		add = lambda s: s and not s.startswith('$') and out.append((unq(s), path, no))
		for m in re.finditer(r'\bprog\s+(sec|sub)\s+' + DQ, line):
			add(m.group(2))
		for m in re.finditer(r'\bprog\s+done\s+(?:\$\([^)]*\)|\S+)\s+' + DQ, line):
			add(m.group(1))
		for m in re.finditer(r'\bprog\s+(?:' + STATES + r'|\$\w+)\s+\S+\s+(?:' + DQ + r'|\S+)\s+' + DQ, line):
			add(m.group(1) or '')
			add(m.group(2))
		for m in re.finditer(r'\b(?:VT|ch)=' + DQ, line):
			add(m.group(1))
		for m in re.finditer(r'"~([^"]+)"', line):
			add(m.group(1))
	return out


def collect():
	seen = {}
	for s, p, n in js_strings(JS, '_') + js_strings(UC, 'err') + [x for f in SH for x in sh_strings(f)]:
		if re.search(r'[A-Za-z]', s.replace('%s', '')):
			seen.setdefault(s, []).append(f'{os.path.relpath(p, ROOT)}:{n}')
	return seen


def po_str(s):
	return '"' + s.replace('\\', '\\\\').replace('"', '\\"').replace('\n', '\\n') + '"'


def read_po(path):
	msgs, cur, key = {}, None, None
	for line in open(path, encoding='utf-8'):
		line = line.strip()
		if line.startswith('msgid '):
			cur, key = [line[6:]], 'id'
			mid = None
		elif line.startswith('msgstr '):
			mid = ''.join(eval(x) for x in cur)
			cur, key = [line[7:]], 'str'
		elif line.startswith('"') and cur is not None:
			cur.append(line)
		elif not line and key == 'str':
			msgs[mid] = ''.join(eval(x) for x in cur)
			cur = key = None
	if key == 'str':
		msgs[mid] = ''.join(eval(x) for x in cur)
	msgs.pop('', None)
	return msgs


def main():
	cmd = sys.argv[1] if len(sys.argv) > 1 else 'check'
	strings = collect()
	if cmd == 'pot':
		with open(POT, 'w', encoding='utf-8') as f:
			f.write('msgid ""\nmsgstr "Content-Type: text/plain; charset=UTF-8"\n')
			for s in sorted(strings):
				f.write('\n#: ' + ' '.join(strings[s][:3]) + '\nmsgid ' + po_str(s) + '\nmsgstr ""\n')
		print(f'{len(strings)} строк → {os.path.relpath(POT, ROOT)}')
		return
	bad = 0
	podir = os.path.join(APP, 'po')
	for lang in sorted(os.listdir(podir)):
		path = os.path.join(podir, lang, 'rf5g-toolbox.po')
		if lang == 'templates' or not os.path.exists(path):
			continue
		po = read_po(path)
		miss = [s for s in strings if not po.get(s)]
		extra = [s for s in po if s not in strings]
		fmt = [s for s in strings if po.get(s) and s.count('%s') != po[s].count('%s')]
		for title, lst in (('не переведено', miss), ('лишнее', extra), ('не совпадает число %s', fmt)):
			for s in lst:
				print(f'{lang}: {title}: {s}')
		bad += len(miss) + len(fmt)
		print(f'{lang}: {len(strings) - len(miss)}/{len(strings)} переведено')
	sys.exit(1 if bad else 0)


main()
