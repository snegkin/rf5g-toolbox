# Роутер Cudy TR3000 и LTE-модем

## Железо и прошивка

- Cudy TR3000 v1 (U-Boot layout), mediatek/filogic, aarch64_cortex-a53, 512 МБ RAM, overlay 48 МБ.
- OpenWrt 24.10.4. Сборка «под LTE»: ModemManager, luci-app-3ginfo-lite, modemband, sms-tool,
  luci-app-ttl, travelmate, SSClash (выключен).
- LAN `br-lan` 192.168.10.1/24 (не пересекается с 192.168.1.x дома и 192.168.2.x кооператива).
  Точки Wi-Fi: `Cudy-ACD2` (2,4 ГГц, канал 6), `Cudy-ACD2-5G` (5 ГГц, канал 36).
- Пока настраивался дома: клиент Wi-Fi `wwan` (phy1-sta0), адрес 192.168.1.216, зона wan.
  Для SSH с домашней сети добавлено правило **`Allow-SSH-WAN`** (TCP 22 с wan) — **убрать**,
  когда роутер уедет на территорию.
- 16.12.2026 второй экземпляр (или перепрошивка): «Cudy TR3000 256MB v1», **OpenWrt 25.12.6** (apk),
  overlay 178 МБ, sing-box из репозитория — **1.13.21**: конвертер и `sing-box check` без правок,
  туннель и tproxy LAN работают. В сборке пакеты `5gmodem-*` (свой набор для модемов),
  ModemManager установлен, но не в автозапуске; интерфейса `lte` нет — сторож LTE в cron не добавлен.
- 18.12.2026: TR3000 128 МБ (после сброса — OpenWrt 25.12.6, 5gmodem 4.2.13) переведён на RF5G Toolbox 1.1.0
  с **xray** вместо sing-box (пакет sing-box удалён, overlay занят 16,7 МБ, свободно 34 МБ). Причина —
  в docs/findings.md, «Переход на xray».
## Модем

- Dell DW5930e = Foxconn T99W175, Snapdragon X55 (5G NR / LTE), в USB-переходнике, режим **MBIM**
  (`cdc_mbim`, `/dev/cdc-wdm0`, `wwan0`), USB-ID 05c6:90d5.
- SIM Ростелеком (оператор 25020 — сеть T2). На SIM включён FDN, модем показывает `lock: sim-pin2` —
  передаче данных не мешает.
- Интерфейсы `modem2`/`modem3` из прошивки указывают на USB-хаб (`…/1-1/1-1.4`) и модем не видят.
  Заведён свой:

```sh
uci set network.lte=interface
uci set network.lte.proto=modemmanager
uci set network.lte.device=/sys/devices/platform/soc/11200000.usb/usb1/1-1
uci set network.lte.apn=internet.rtk.ru  # если connect даёт Failure — модем завис, mmcli --reset
uci set network.lte.allowedauth=none
uci set network.lte.iptype=ipv4
uci set network.lte.metric=10          # основной канал
uci set network.wwan.metric=50         # Wi-Fi — запасной
uci add_list firewall.@zone[1].network=lte
uci commit network; uci commit firewall; /etc/init.d/firewall reload; ifup lte
```

  Путь устройства брать из `mmcli -m <N>` (поле `device`). Резервные копии до изменения:
  `/etc/config/network.bak-lte-2026-12-15`, `/etc/config/firewall.bak-lte-2026-12-15`.
- Адрес от оператора — CGNAT 100.64.0.0/10; DNS 95.167.167.95/96.
- Состояние: `mmcli -m 1 | grep -E "state|access tech|signal"`, `ifstatus lte`.

## Второй модем

Dell DW5829e (Snapdragon X20, только LTE) — в тот же порт работает с тем же интерфейсом `lte`,
сигнал на месте лучше, чем у DW5930e. Подробности — docs/findings.md.

## Стенд на OpenWrt 25.12 с luci-app-5gmodem (16.12.2026)

- Установка только `tools/install.sh --lte root@<роутер> private/*.conf` с нуля после сброса
  (проверено 16.12): 5gmodem создаёт интерфейс `modem`, подставляет APN по SIM, install.sh делает его
  основным, ставит cron (`rf5g-update`, `modem-log`, `sim-guard`) и привязывает переключатель `mode`.
- Доступ с домашней сети: `tools/wifi-join.sh root@192.168.10.1 "сеть"` (подключение + правило
  администратора); адрес роутера в домашней сети — от DHCP (был .241, после сброса .242).
- **USB-порт TR3000 — 3.0** (шина usb2, SuperSpeed), но модемы в переходниках идут по USB 2.0 (шина usb1,
  480 Мбит/с, 500 мА). В документации 5gmodem: DW5821e на USB 2.0 падал через 10 с после подключения
  (пиковый ток передачи), на SuperSpeed-переходнике работал часами.
- **Питание USB управляемое**: регулятор `usb-vbus` (GPIO 521, только `regulator-boot-on`), единственный
  потребитель — контроллер `xhci-mtk` (`11200000.usb`). Отвязать контроллер на 5 с — VBUS выключается,
  модем стартует с холода:
  `echo 11200000.usb > /sys/bus/platform/drivers/xhci-mtk/unbind; sleep 5; echo 11200000.usb > /sys/bus/platform/drivers/xhci-mtk/bind`.
  `reboot_modem.sh usbpower` у 5gmodem (`disable` порта) питание не снимает.
- **Программная перезагрузка роутера** (reboot, SMS «reboot») питание USB не снимает, и DW5821e после
  неё каждый раз виснет на инициализации MBIM («Transaction timed out → modem is unusable»). Лечит
  `sim-guard` через ~3 мин (снятие VBUS); отключение электричества — нормальный холодный старт.
- Кнопки: `reset` (не трогаем) и ползунок `mode` (BTN_0, switch) — перезапуск модема (`sim-guard reset`).

## Прочее на роутере

- `/etc/sysupgrade.conf`: /etc/rf5g/, /usr/share/rf5g/, /usr/bin/rf5g-update, /usr/bin/lte-watchdog,
  /etc/init.d/rf5g — сохраняются при обновлении прошивки и попадают в `sysupgrade -b`.
  Копия настроек от 15.12.2026 — `private/router-backup/` (с паролями Wi-Fi и подписками, вне git).
  RF5G Toolbox (с ним xray-core) после перепрошивки ставить заново (`tools/install.sh`), пакеты — через
  туннель или Wi-Fi, если LTE с белыми списками.

- NTP: `ntp1.vniiftri.ru ntp2.vniiftri.ru ntp.msk-ix.ru 0.ru.pool.ntp.org 0.openwrt.pool.ntp.org`.
- cron: `41 */6 * * * /usr/bin/rf5g-update`, `*/2 * * * * /usr/bin/lte-watchdog` (сброс зависшего модема).
- Трафик LAN-клиента через tproxy проверен 15.12.2026: клиент Wi-Fi `Cudy-ACD2` через LTE с белыми
  списками выходит в интернет через туннель.
- TTL-фикс оператора не настраивался.
