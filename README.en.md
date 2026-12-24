# RF5G Toolbox

**English** · [Русский](README.md)

A toolbox for an OpenWrt router with an LTE/5G modem: VPN for the whole LAN from **Happ** subscriptions
(Remnawave panels) via xray — including under mobile operator **whitelists** — plus modem tools:
neighbour cell search that checks what is reachable and measures speed, locking onto a chosen cell,
a SIM guard and restart of a hung modem, and a modem log. Everything is managed from the LuCI page
“Modem → RF5G Toolbox” (without luci-app-5gmodem — “Services → RF5G Toolbox”), in English and Russian.

Built for the surveillance cameras of a garage cooperative: the router with a SIM card sits on site,
mobile internet is the only option, and the operator keeps switching whitelists on.

## Features

- **VPN for the LAN.** A subscription is downloaded in the Happ format (xray JSON) with the headers of the
  device that already holds a slot in it (HWID). These are xray configs already, so the servers are taken as
  they are and everything that works in Happ works here (current Reality, `finalmask` fragmentation); a ucode
  script adds tproxy, server checks (at start, then every 15 min; the interval is set on the page) and
  groups around them. Groups: `auto` (the fastest of the servers that
  answer — under whitelists it switches to bypass servers by itself), `whitelist`, `regular`, `direct-wl` (direct
  while the direct path works, through bypass servers under whitelists; checked every minute), `direct`; any
  server can be picked by hand, even one that fails the check — on the page (groups as buttons, servers in the
  “VPN servers” table with latency) or with `rf5g-select`.
- **Subscriptions from the page**: add, edit (link, device headers), check, disable, delete; update
  schedule; under whitelists a subscription is downloaded through the already working tunnel. If it fails,
  the servers from the previous copy stay.
- **Cell check**: sites in and outside the whitelist directly through the modem, the tunnel, and optionally
  download/upload speed directly and through the tunnel. Verdict: “no restrictions” / “whitelist” / “no internet”.
- **Neighbour cell search**: the modem locks onto each neighbour cell (PCI + EARFCN) or frequency in turn and
  checks it; results go into a table with links to base stations on 4cells.ru. Progress is shown in a window
  with a mark for every step.
- **Preferred cell**: soft (falls back to any cell when the connection is lost and retries later) or hard.
- **Modem**: restart by cutting USB power (VBUS) or `AT+CFUN=1,1`, SIM guard (switch back to the physical
  SIM from an empty eSIM), connection watchdog for firmware without luci-app-5gmodem, modem log (in memory
  or on flash, rotated), USB mode MBIM/QMI.
- **Updates** from GitHub releases with a button or by themselves once a week / month / six months. Under
  whitelists GitHub and the OpenWrt repository are reached through the own tunnel (the xray inbound
  127.0.0.1:7896 accepts both SOCKS and HTTP).

## Tested hardware

Router — **Cudy TR3000** (mediatek/filogic): OpenWrt 24.10.4 (opkg) and **25.12.6** (apk, with luci-app-5gmodem).
Operators — Rostelecom (T2 network, 25020) and MegaFon (25002), Russia.

| Modem | Chipset | USB ID | Firmware | Mode | Cell lock | Frequency scan | Notes |
|---|---|---|---|---|---|---|---|
| Dell DW5821e | Snapdragon X20 (LTE Cat 16) | 413c:81d7 | T77W968.F1.0.0.4.9.GC.012 | MBIM; QMI works but does not get along with luci-app-5gmodem | yes — EFS `pci_lock` + `earfcn_lock` | yes | main test modem |
| Dell DW5829e-eSIM | Snapdragon X20 (LTE) | 413c:81e4 | T77W968.F2.0.0.0.5.GC.001 | MBIM | yes (same as DW5821e) | yes | 2 antennas, eSIM |
| Dell DW5930e (Foxconn T99W175) | Snapdragon X55 (5G NR / LTE) | 05c6:90d5 | T99W175.F0.6.0.0.6.GC.004 | MBIM (`AT+USBSWITCH=90D5`) | `AT^LTE_LOCK` | yes — locks all known cells of the frequency (up to 8) | firmware sometimes hangs (`Status.Failure`, ~0.1 Mbit/s) — a restart fixes it; RSSI in ModemManager is understated |

Other Snapdragon X20/X55 modems with the same AT commands (Foxconn T77W968/T99W175, Telit LN960, etc.)
will probably work too but have not been tested. A side-by-side comparison (in Russian): [docs/modems.md](docs/modems.md).

## How it works

```
LAN clients (br-lan) ──nft tproxy──► xray :7895 ──► leastPing "auto" ──► servers of the subscriptions (as in Happ)
                                        │                                 (whitelist bypass + foreign)
the router itself (cron, packages, NTP) ────┘ direct;  socks 127.0.0.1:7896 — subscriptions and checks via the tunnel
                                            xray API 127.0.0.1:10085, metrics (server latency) :11111
```

Packages (the repository directory is an OpenWrt feed):

| Package | Contents |
|---|---|
| `rf5g-toolbox` | service `/etc/init.d/rf5g` (xray under procd + nft table `inet rf5g`), `rf5g-update` (subscriptions → config), converter `/usr/share/rf5g/convert.uc`, modem scripts, hotplug, settings `/etc/config/rf5g`, data `/etc/rf5g/` (subscriptions `subs.d/*.conf`, cache, `config.json`) |
| `luci-app-rf5g-toolbox` | the page “Modem → RF5G Toolbox” (without luci-app-5gmodem — “Services → RF5G Toolbox”), rpcd plugin `luci.rf5g`, ACL and menu; the logic lives in the same scripts, the plugin only validates arguments and runs them |
| `luci-i18n-rf5g-toolbox-ru` | Russian translation of the page and progress |

| Command | What it does |
|---|---|
| `rf5g-update [--test NAME] [--offline]` | cron: download subscriptions (directly, otherwise via the own tunnel) → cache → config → `xray -test` → restart if the config changed |
| `rf5g-select [list \| TARGET]` | where the LAN traffic goes: `auto`, `whitelist`, `regular`, `direct-wl`, `direct` or a server tag (`wl/…`, `rg/…`) — on the fly through the xray API, the choice is kept in `/etc/config/rf5g`; without an argument — what is selected, `list` — servers and latency |
| `cell-scan` | neighbour cells; `test [--speed]` — check the current cell; `scan [--speed] [N] [PCI:EARFCN…]`, `scan-freq` — search; `lock`/`lock-freq`/`unlock`; `pref` — preferred cell (cron). On each cell it waits up to 90 s for the tunnel and checks the router’s WireGuard (if any) through the modem. Data — `/root/cell-scan.tsv`, log — `/root/cell-scan.log` |
| `rf5g-direct-check` | cron every minute, only when `direct-wl` is selected: the router itself requests addresses outside whitelists (gstatic, Cloudflare); two failures in a row — LAN traffic through `whitelist`, the first success — direct again. The path is in `/tmp/rf5g/route` |
| `sim-guard` | cron every 2 min: modem hung for 3 min → restart (USB power and `AT+CFUN=1,1` alternately, at most once per 10 min and 5 times per boot); empty eSIM → back to the physical SIM; on 3G/2G for over 15 min with LTE allowed → back to LTE (at most once an hour, drops the link for up to a minute; a checkbox on the page turns it off); registered but the data session is gone for 4 min → reconnect the interface, after two failures restart the modem, then hourly. `reset`, `status` |
| `lte-watchdog` | only without luci-app-5gmodem: no connection or speed < 50 KB/s → modem reset; tunnel down → restart rf5g; no help → reboot (at most once an hour) |
| `modem-log` | modem log: in memory `/var/log/modem.log` or on flash `/etc/rf5g/log/modem.log` (`rf5g.log.storage`), rotated by size; `stats`, `show`, `add`, `path` |
| `rf5g-upgrade` | `check`, `install` — update from GitHub releases; `auto` — on schedule (cron, `rf5g.upgrade.auto` days). If a package or its dependencies do not download directly — retry through the own tunnel |
| `modem-mode` | modem USB mode MBIM/QMI, `revert` |
| `wifi-join` | connect the router as a Wi-Fi client (backup uplink, installing packages under whitelists) |

With `PROGRESS=1` the scripts write progress to stderr as `@sec`, `@sub`, `@<state>`, `@done` lines with
English templates and arguments; the page renders the progress window from them in the UI language.

Console messages and logs of the scripts are in Russian.

## Building the packages

You need the OpenWrt SDK for the router's target (mediatek/filogic for the TR3000); the packages themselves
are architecture-independent. One command: `tools/build.sh /path/to/SDK` → `private/pkg/rf5g/`, install with
subscriptions: `tools/install.sh --pkg=private/pkg/rf5g root@<router> private/<name>.conf …`. By hand:

```sh
tar --zstd -xf openwrt-sdk-25.12.6-mediatek-filogic_gcc-14.3.0_musl.Linux-x86_64.tar.zst
cd openwrt-sdk-25.12.6-mediatek-filogic_gcc-14.3.0_musl.Linux-x86_64
echo "src-link rf5g /path/to/this/repository" >> feeds.conf.default
./scripts/feeds update base packages luci rf5g
./scripts/feeds install rf5g-toolbox luci-app-rf5g-toolbox
make defconfig
make package/luci-base/host/compile NO_DEPS=1     # po2lmo and jsmin
make package/rf5g-toolbox/compile package/luci-app-rf5g-toolbox/compile NO_DEPS=1
find bin/packages -name '*rf5g*'
```

SDK 25.x builds `.apk`, SDK 24.10 builds `.ipk`. Install:

```sh
scp bin/packages/*/rf5g/*.apk root@<router>:/tmp/
ssh root@<router> 'apk add --allow-untrusted /tmp/*rf5g*.apk'     # 24.10: opkg install /tmp/*.ipk
```

Subscriptions are files `/etc/rf5g/subs.d/<name>.conf` following `/usr/share/rf5g/sub.conf.example`, or
added from the LuCI page. When installed over the previous version (`happ-vpn`), the `uci-defaults` script
moves subscriptions, cache, settings and cron jobs to the new paths and removes the old files. The zashboard panel
(sing-box Clash API) is gone: an update from 1.0.x removes it, the server is picked on the LuCI page.

## Upgrading from 1.0.x (sing-box) to 1.1 (xray)

Since 1.1 the tunnel runs on xray instead of sing-box. The `xray-core` package (about 10 MB) comes from the
OpenWrt repository, and under LTE whitelists downloads.openwrt.org is blocked: upgrade with the page button
while the router has ordinary internet (Wi-Fi, wired). Otherwise the install fails and 1.0.x stays.
Since 1.1.1 an update retries the install through the own tunnel when the repository is blocked directly.
After the upgrade sing-box is not needed: `apk del sing-box` (or `opkg remove sing-box`) frees ~40 MB.
On 128 MB flash sing-box and xray do not fit together — run `apk del sing-box` first, then
`tools/install.sh` from a computer. The zashboard panel is removed; servers are picked on the LuCI page.

## Installing without building, modem setup

From a computer over SSH, directory `tools/` (menus and messages in Russian):

- `setup.sh` — whiptail menu: router address and summary (firmware, modem, operator, APN, subscriptions),
  choosing and checking subscriptions, modem APN by operator, Wi-Fi, modem log, modem mode;
- `build.sh /path/to/SDK` — build the packages into `private/pkg/rf5g/`;
- `install.sh [--lte[=APN]] [--pkg=private/pkg/rf5g] root@<router> private/<name>.conf …` — installs xray and dependencies, copies
  the package files (with `--pkg` — installs the built packages), subscriptions, cron jobs, enables the service; `--lte` also sets up the modem (APN,
  default route; with luci-app-5gmodem — on its interface); installs luci-app-5gmodem if missing (`--no-5gmodem` — don't);
- `wifi-join.sh root@<router> "SSID"` — Wi-Fi client (under whitelists packages and subscriptions cannot be downloaded via LTE);
- `hdrlog.py`, `fetch_sub.sh`, `inspect_sub.py` — capture the Happ device headers and check a subscription;
- `cell-scan.sh` — run a cell search from a computer with a report in `private/cell-scan/`;
- `bench.sh` — benchmark the modem and bypass servers.

```sh
python3 -I tools/hdrlog.py 8765 requests.log     # in Happ add http://<computer>:8765/sub
tools/fetch_sub.sh private/<name>.conf /tmp/sub.json && python3 -I tools/inspect_sub.py /tmp/sub.json
tools/install.sh --lte root@<router> private/burger.conf private/panther.conf
```

Logs on the router: `logread -e rf5g -e xray -e cell-scan -e sim-guard`.

## Translations

Source strings are English: `_('…')` on the page, `err('…')` in rpcd, progress templates in the scripts.
`tools/i18n.py pot` regenerates `luci-app-rf5g-toolbox/po/templates/rf5g-toolbox.pot`,
`tools/i18n.py check` lists untranslated strings in `po/*/rf5g-toolbox.po`. A new language goes to `po/<code>/rf5g-toolbox.po`.

## Documentation (in Russian)

- [docs/router-cudy-tr3000.md](docs/router-cudy-tr3000.md) — router, modem, configuration;
- [docs/modems.md](docs/modems.md) — three modems compared at one location;
- [docs/findings.md](docs/findings.md) — pitfalls and dead ends (HWID, whitelists, modem drop-outs, MBIM/QMI).

Subscriptions, HWIDs and keys are kept only in `private/` (not in git).

## License

[MIT](LICENSE). This is a personal project: the software is provided "as is", without warranty or any
support obligations — use at your own risk.
