# RF5G Toolbox — LTE/5G-роутер под белыми списками: VPN по подпискам Happ (sing-box), модем, поиск сот.
# Пакет для фида OpenWrt: feeds.conf — «src-link rf5g /путь/к/репозиторию», затем
#   ./scripts/feeds update rf5g && ./scripts/feeds install -a -p rf5g && make package/rf5g-toolbox/compile
include $(TOPDIR)/rules.mk

PKG_NAME:=rf5g-toolbox
PKG_VERSION:=1.0.0
PKG_RELEASE:=1
PKG_LICENSE:=MIT
PKG_MAINTAINER:=snegkin

include $(INCLUDE_DIR)/package.mk

define Package/rf5g-toolbox
  SECTION:=net
  CATEGORY:=Network
  TITLE:=RF5G Toolbox: VPN by Happ subscriptions, LTE modem and cell tools
  DEPENDS:=+sing-box +curl +ca-bundle +kmod-nft-tproxy +ucode +ucode-mod-fs
  PKGARCH:=all
endef

define Package/rf5g-toolbox/description
  Transparent proxy of the LAN through sing-box using Happ subscriptions (whitelist bypass
  servers first), subscription updates with a fallback through the own tunnel, LTE modem
  guard (USB power cycling, SIM slot recovery), modem log, neighbour cell search for cells
  without whitelists or with the best speed, preferred cell lock (X20/X55 Dell modems).
endef

define Package/rf5g-toolbox/conffiles
/etc/config/rf5g
/etc/rf5g/
endef

define Build/Compile
endef

define Package/rf5g-toolbox/install
	$(CP) ./files/* $(1)/
	echo "$(PKG_VERSION)" > $(1)/usr/share/rf5g/version
endef

$(eval $(call BuildPackage,rf5g-toolbox))
