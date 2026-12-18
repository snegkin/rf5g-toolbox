#!/bin/sh
# Сборка пакетов rf5g-toolbox, luci-app-rf5g-toolbox и luci-i18n-rf5g-toolbox-ru в SDK OpenWrt.
#   tools/build.sh /путь/к/openwrt-sdk-…        — SDK 25.x собирает .apk, SDK 24.10 — .ipk
# Пакеты кладутся в private/pkg/rf5g/; поставить на роутер: tools/install.sh --pkg=private/pkg/rf5g …
# Пакеты без кода (PKGARCH all), поэтому зависимости (xray-core, curl…) не собираются — NO_DEPS=1;
# из хостовых инструментов нужны только po2lmo и jsmin (luci-base/host).
set -e
SDK=${1:?usage: $0 /path/to/openwrt-sdk}
REPO=$(cd "$(dirname "$0")/.." && pwd)
OUT="$REPO/private/pkg/rf5g"
cd "$SDK"
[ -x scripts/feeds ] || { echo "$SDK: не SDK OpenWrt" >&2; exit 1; }
# фид — этот репозиторий; путь обновляется (репозиторий мог переехать или переименоваться)
sed -i "/^src-link rf5g /d" feeds.conf.default; echo "src-link rf5g $REPO" >> feeds.conf.default
# base, packages и luci — для luci.mk и проверки зависимостей; клонируются один раз
for f in base packages luci; do [ -d feeds/$f ] || ./scripts/feeds update $f; done
./scripts/feeds update rf5g
./scripts/feeds install rf5g-toolbox luci-app-rf5g-toolbox
# ядро — только для проверки зависимостей (собирается и ставится из репозиториев OpenWrt)
./scripts/feeds install xray-core
[ -f .config ] || make defconfig
[ -x staging_dir/hostpkg/bin/po2lmo ] || make package/luci-base/host/compile NO_DEPS=1
rm -f bin/packages/*/rf5g/*rf5g-toolbox*
make package/rf5g-toolbox/compile package/luci-app-rf5g-toolbox/compile NO_DEPS=1
mkdir -p "$OUT"; rm -f "$OUT"/*rf5g-toolbox*
cp bin/packages/*/rf5g/*rf5g-toolbox* "$OUT/"
ls -l "$OUT"
