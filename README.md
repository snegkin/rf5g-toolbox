# RF5G Toolbox

[English](README.en.md) · **Русский**

Набор для роутера OpenWrt с LTE/5G-модемом: VPN для всей LAN по подпискам **Happ** (панели Remnawave)
через sing-box — в том числе при **белых списках** мобильного оператора — и инструменты модема: поиск
соседних сот с проверкой «что открывается» и замером скорости, фиксация на выбранной соте, страж SIM и
перезапуск зависшего модема, журнал модема. Всё управляется со страницы LuCI «Службы → RF5G Toolbox»
(русский и английский).

Сделано для камер наблюдения гаражного кооператива: роутер с SIM-картой стоит на территории, интернет
только мобильный, оператор то и дело включает белые списки.

## Что умеет

- **VPN для LAN.** Подписка скачивается в формате Happ (xray JSON) с заголовками устройства, которое уже
  занимает место в подписке (HWID), и прямо на роутере переводится скриптом на ucode в конфиг sing-box.
  Группы: `auto` (urltest по всем серверам — при белых списках сам переходит на серверы обхода),
  `whitelist`, `regular`, `direct`; ручной выбор сервера — панель zashboard на :9090.
- **Подписки со страницы**: добавить, изменить (ссылка, заголовки устройства), проверить, выключить,
  удалить; расписание обновления; при белых списках подписка скачивается через уже работающий туннель.
  Не скачалась — остаются серверы прошлой копии.
- **Проверка соты**: сайты из белого списка и вне его напрямую через модем, туннель, по желанию — скорость
  скачивания и отдачи напрямую и через туннель. Итог: «без ограничений» / «белый список» / «нет интернета».
- **Поиск соседних сот**: модем по очереди фиксируется на каждой соседней соте (PCI + EARFCN) или частоте
  и проверяет её; результаты — таблицей со ссылками на базовые станции 4cells.ru. Ход — в окне с
  отметкой по каждому шагу.
- **Предпочтительная сота**: мягкая (при потере связи — откат на любую соту и повтор позже) или жёсткая.
- **Модем**: перезапуск снятием питания USB (VBUS) или `AT+CFUN=1,1`, страж SIM (вернуть физическую SIM с
  пустой eSIM), сторож связи для прошивок без luci-app-5gmodem, журнал `/root/modem.log`, режим USB MBIM/QMI.

## Проверенное железо

Роутер — **Cudy TR3000** (mediatek/filogic): OpenWrt 24.10.4 (opkg) и **25.12.6** (apk, с luci-app-5gmodem).
Операторы — Ростелеком (сеть T2, 25020) и МегаФон (25002).

| Модем | Чипсет | USB ID | Прошивка | Режим | Фиксация соты | Перебор частот | Заметки |
|---|---|---|---|---|---|---|---|
| Dell DW5821e | Snapdragon X20 (LTE Cat 16) | 413c:81d7 | T77W968.F1.0.0.4.9.GC.012 | MBIM; QMI работает, но не уживается с luci-app-5gmodem | да — EFS `pci_lock` + `earfcn_lock` | да | основной стенд |
| Dell DW5829e-eSIM | Snapdragon X20 (LTE) | 413c:81e4 | T77W968.F2.0.0.0.5.GC.001 | MBIM | да (как у DW5821e) | да | 2 антенны, eSIM |
| Dell DW5930e (Foxconn T99W175) | Snapdragon X55 (5G NR / LTE) | 05c6:90d5 | T99W175.F0.6.0.0.6.GC.004 | MBIM (`AT+USBSWITCH=90D5`) | `AT^LTE_LOCK` | да — фиксация всех известных сот частоты (до 8) | иногда зависает прошивка (`Status.Failure`, ~0,1 Мбит/с) — лечит перезапуск; RSSI в ModemManager занижен |

Другие модемы на Snapdragon X20/X55 с теми же AT-командами (Foxconn T77W968/T99W175, Telit LN960 и т. п.)
скорее всего тоже подойдут, но не проверялись. Сравнение модемов на одном месте — [docs/modems.md](docs/modems.md).

## Как устроено

```
LAN-клиенты (br-lan) ──nft tproxy──► sing-box :7895 ──► urltest «auto» ──► VLESS-серверы подписок
                                            │                               (обход БС + зарубежные)
роутер сам (cron, пакеты, NTP) ─ напрямую ──┘   socks 127.0.0.1:7896 — подписки и проверки через туннель
```

Пакеты (каталог репозитория — фид OpenWrt):

| Пакет | Что внутри |
|---|---|
| `rf5g-toolbox` | служба `/etc/init.d/rf5g` (sing-box под procd + таблица `inet rf5g`), `rf5g-update` (подписки → конфиг), конвертер `/usr/share/rf5g/convert.uc`, скрипты модема, hotplug, настройки `/etc/config/rf5g`, данные `/etc/rf5g/` (подписки `subs.d/*.conf`, кэш, `config.json`) |
| `luci-app-rf5g-toolbox` | страница «Службы → RF5G Toolbox», rpcd-плагин `luci.rf5g`, ACL и меню; логика — в тех же скриптах, плагин только проверяет аргументы и запускает их |
| `luci-i18n-rf5g-toolbox-ru` | русский перевод страницы и хода выполнения |

| Команда | Что делает |
|---|---|
| `rf5g-update [--test ИМЯ] [--offline]` | cron: скачать подписки (напрямую, не вышло — через свой туннель) → кэш → конфиг → `sing-box check` → перезапуск, если конфиг изменился |
| `cell-scan` | соседние соты; `test [--speed]` — проверка текущей; `scan [--speed] [N] [PCI:EARFCN…]`, `scan-freq` — перебор; `lock`/`lock-freq`/`unlock`; `pref` — предпочтительная сота (cron). Данные — `/root/cell-scan.tsv`, лог — `/root/cell-scan.log` |
| `sim-guard` | cron раз в 2 мин: модем завис 3 мин подряд → перезапуск (питание USB и `AT+CFUN=1,1` попеременно, не чаще раза в 10 мин, не больше 5 за загрузку); пустая eSIM → вернуть физическую SIM. `reset`, `status` |
| `lte-watchdog` | только без luci-app-5gmodem: нет связи или скорость < 50 КБ/с → сброс модема; туннель лежит → перезапуск rf5g; не помогло → перезагрузка (не чаще раза в час) |
| `modem-log` | журнал модема `/root/modem.log` (переживает перезагрузку): `stats`, `show` |
| `modem-mode` | режим USB модема MBIM/QMI, `revert` |
| `wifi-join` | подключить роутер клиентом Wi-Fi (запасной канал, установка пакетов при белых списках) |

С `PROGRESS=1` скрипты пишут ход выполнения в stderr строками `@sec`, `@sub`, `@<состояние>`, `@done`
с английскими шаблонами и параметрами — по ним страница рисует окно хода на языке интерфейса.

## Сборка пакетов

Нужен SDK OpenWrt под платформу роутера (для TR3000 — mediatek/filogic); сами пакеты не зависят от архитектуры.
Одной командой: `tools/build.sh /путь/к/SDK` → `private/pkg/rf5g/`, установка с подписками —
`tools/install.sh --pkg=private/pkg/rf5g root@<роутер> private/<имя>.conf …`. Вручную:

```sh
tar --zstd -xf openwrt-sdk-25.12.6-mediatek-filogic_gcc-14.3.0_musl.Linux-x86_64.tar.zst
cd openwrt-sdk-25.12.6-mediatek-filogic_gcc-14.3.0_musl.Linux-x86_64
echo "src-link rf5g /путь/к/этому/репозиторию" >> feeds.conf.default
./scripts/feeds update base packages luci rf5g
./scripts/feeds install rf5g-toolbox luci-app-rf5g-toolbox
make defconfig
make package/luci-base/host/compile NO_DEPS=1     # po2lmo и jsmin
make package/rf5g-toolbox/compile package/luci-app-rf5g-toolbox/compile NO_DEPS=1
find bin/packages -name '*rf5g*'
```

SDK 25.x собирает `.apk`, SDK 24.10 — `.ipk`. Установка:

```sh
scp bin/packages/*/rf5g/*.apk root@<роутер>:/tmp/
ssh root@<роутер> 'apk add --allow-untrusted /tmp/*rf5g*.apk'     # 24.10: opkg install /tmp/*.ipk
```

Подписки — файлы `/etc/rf5g/subs.d/<имя>.conf` по образцу `/usr/share/rf5g/sub.conf.example` или со
страницы LuCI. При установке поверх прежней версии (`happ-vpn`) скрипт `uci-defaults` переносит
подписки, кэш, настройки и cron в новые пути и удаляет старые файлы.

## Установка без сборки и настройка модема

С компьютера по SSH, каталог `tools/`:

- `setup.sh` — меню (whiptail): адрес роутера и сводка (прошивка, модем, оператор, APN, подписки), выбор
  и проверка подписок, APN модема по оператору, Wi-Fi, журнал модема, режим модема;
- `build.sh /путь/к/SDK` — собрать пакеты в `private/pkg/rf5g/`;
- `install.sh [--lte[=APN]] [--pkg=private/pkg/rf5g] root@<роутер> private/<имя>.conf …` — ставит sing-box и зависимости, копирует
  файлы пакетов (с `--pkg` — собранные пакеты), подписки, cron, включает службу; `--lte` — ещё и модем (APN, основной канал; на прошивке
  с luci-app-5gmodem — на его интерфейсе); luci-app-5gmodem ставится, если его нет (`--no-5gmodem` — не ставить);
- `wifi-join.sh root@<роутер> "Сеть"` — клиент Wi-Fi (при белых списках пакеты и подписки через LTE не скачать);
- `hdrlog.py`, `fetch_sub.sh`, `inspect_sub.py` — снять заголовки устройства Happ и проверить подписку;
- `cell-scan.sh` — перебор сот с компьютера с отчётом в `private/cell-scan/`;
- `bench.sh` — замер модема и серверов обхода.

```sh
python3 -I tools/hdrlog.py 8765 requests.log     # в Happ добавить http://<компьютер>:8765/sub
tools/fetch_sub.sh private/<имя>.conf /tmp/sub.json && python3 -I tools/inspect_sub.py /tmp/sub.json
tools/install.sh --lte root@<роутер> private/burger.conf private/panther.conf
```

Логи на роутере: `logread -e rf5g -e sing-box -e cell-scan -e sim-guard`.

## Перевод

Исходные строки английские: на странице — `_('…')`, в rpcd — `err('…')`, в скриптах — шаблоны хода.
`tools/i18n.py pot` пересобирает `luci-app-rf5g-toolbox/po/templates/rf5g-toolbox.pot`,
`tools/i18n.py check` показывает непереведённое в `po/*/rf5g-toolbox.po`. Новый язык — `po/<код>/rf5g-toolbox.po`.

## Документация

- [docs/router-cudy-tr3000.md](docs/router-cudy-tr3000.md) — роутер, модем, что настроено;
- [docs/modems.md](docs/modems.md) — сравнение трёх модемов на одном месте;
- [docs/findings.md](docs/findings.md) — грабли и проверенные тупики (HWID, белые списки, отвалы модемов, MBIM/QMI).

Подписки, HWID и ключи хранятся только в `private/` (не в git).

## Лицензия

[MIT](LICENSE). Проект сделан для себя: ПО поставляется «как есть», без гарантий и обязательств
поддержки — используйте на свой риск.
