"""Разбор подписки Happ в формате xray JSON (массив конфигов): пункты, серверы, транспорт.

    python3 -I tools/inspect_sub.py sub.json [--all]

Без --all показывает первые 4 сервера каждого пункта. Заглушка без HWID видна как vless 0.0.0.0:1.
"""
import json
import sys


def describe(o):
    s = o.get("settings", {})
    v = (s.get("vnext") or s.get("servers") or [s])[0]
    ss = o.get("streamSettings") or {}
    sec = ss.get("security")
    t = ss.get(f"{sec}Settings", {}) if sec else {}
    net = ss.get("network")
    ns = ss.get(f"{net}Settings", {}) if net else {}
    extra = {k: ns.get(k) for k in ("path", "host", "mode", "serviceName") if ns.get(k)}
    u = (v.get("users") or [{}])[0]
    return (f'{o.get("tag")} {o.get("protocol")} {v.get("address")}:{v.get("port")} '
            f'{net}/{sec} sni={t.get("serverName")} fp={t.get("fingerprint")} '
            f'flow={u.get("flow")} {"fragment" if "finalmask" in ss else ""} {extra or ""}')


def main():
    data = json.load(open(sys.argv[1]))
    show_all = "--all" in sys.argv
    print(len(data), "пунктов")
    for c in data:
        outs = [o for o in c.get("outbounds", []) if o.get("protocol") not in ("freedom", "blackhole", "dns")]
        bal = [b.get("tag") + ":" + b.get("strategy", {}).get("type", "")
               for b in c.get("routing", {}).get("balancers", [])]
        print("#", c.get("remarks"), "| серверов", len(outs), "| балансировщики", bal)
        for o in (outs if show_all else outs[:4]):
            print("   ", describe(o))
        if len(outs) > 4 and not show_all:
            print("    ...")


if __name__ == "__main__":
    main()
