# new Env:('小米电池换新价监控-自选机型')
# cron: */30 * * * *

#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
严格匹配版小米/红米电池监控脚本：
1. 支持 WATCH_LIST 严格匹配，避免型号混淆
2. 配置区域提供全量 107 款机型标准名称（2026-12-01 线上实测），方便直接复制
3. 价格变动触发青龙通知
4. 兜底：接口全失败不覆盖旧价、部分失败保留旧价、关注项未匹配到就报警；
   价格文件保存全部型号，换关注列表后仍有基线价
"""

import requests
import json
import os
import sys
import time


def _prepare_ql_notify_paths():
    """加入常见青龙通知模块路径，兼容不同青龙目录布局。"""
    paths = [os.path.dirname(os.path.abspath(__file__))]
    ql_dir = os.environ.get("QL_DIR")
    if ql_dir:
        paths.append(os.path.join(ql_dir, "scripts"))
    paths.extend(["/ql/scripts", "/ql/data/scripts"])
    for path in paths:
        if path and os.path.isdir(path) and path not in sys.path:
            sys.path.insert(0, path)


def ql_notify(title, content):
    """优先调用青龙面板系统通知，不使用模拟通知。"""
    _prepare_ql_notify_paths()
    errors = []

    # 青龙常见 notify.py：优先 send，其次兼容 send_notify。
    try:
        import notify
        for name in ("send", "send_notify"):
            sender = getattr(notify, name, None)
            if callable(sender):
                try:
                    sender(title, content)
                    print(f"✅ 已通过青龙系统通知发送：{title}")
                    return True
                except Exception as exc:
                    errors.append(f"notify.{name}: {exc}")
    except Exception as exc:
        errors.append(f"notify: {exc}")

    # 兼容旧版 sendNotify.py 的类、实例方法或函数形式。
    try:
        import sendNotify
        sender = getattr(sendNotify, "sendNotify", None)
        if callable(sender):
            try:
                sender().send(title, content)
            except (AttributeError, TypeError):
                sender(title, content)
            print(f"✅ 已通过青龙系统通知发送：{title}")
            return True
    except Exception as exc:
        errors.append(f"sendNotify: {exc}")

    print("⚠️ 未找到可用的青龙系统通知模块，请检查青龙通知配置。")
    if errors:
        print("通知诊断：" + " | ".join(errors[-2:]))
    return False

# ================= 配置区域 =================

# 1. 关注列表：从下方的【参考列表】中复制完整名称粘贴到这里。
# 只有在这里的机型才会被监控和通知。如果留空 [] 则监控所有机型。
WATCH_LIST = [
    # 2026-12-01 实测：14 Pro / K70 已改名，加了容量后缀；15 未改名。
    # goods_id：14 Pro 换新 2230000992（127.2元），15 换新 2230003289（127.2元），
    # K70 换新 2230000998（127.2元）。升级版不在关注列表里。
    "Xiaomi 13 电池换新服务（4500mAh）",
    "Xiaomi 13 电池升级服务（4850mAh）",
    "Xiaomi 14 Pro 电池换新服务（4880mAh）",
    "Xiaomi 14 Pro 电池升级服务（5140mAh）",
]

# 2. 参考列表（当前所有可用机型名称，直接复制到上面的 WATCH_LIST 即可）：
# 共 107 款机型（2026-12-01 按线上实测更新），一行一款，按大类分组：小米 / 红米 / Note / 其他
# Pro / S / Ultra / Max / 至尊版等小型号各占一行，直接复制到 WATCH_LIST 即可
# 这里用的是网页选型号时显示的名字（接口 buy_option），不是商品名：
# 网页写“小米10”，商品名写“Xiaomi 10”；网页写“Xiaomi 13 电池换新服务（4500mAh）”，
# 商品名没写容量。脚本运行时两种名字都认，不会因为抄网页名就匹配不上。
# 例外：Civi 4 Pro 两款的网页名缺右括号（小米接口数据截断），这里保留正确的商品名。
REFERENCE_MODELS = [
    # --- 小米（38 款）https://www.mi.com/shop/buy/detail?product_id=13396 ---
    "小米9 电池换新服务",
    "小米9 透明版 电池换新服务",
    "小米10 电池换新服务",
    "小米10S 电池换新服务",
    "小米10 Pro 电池换新服务",
    "小米10 至尊纪念版 电池换新服务",
    "小米10 至尊纪念透明版 电池换新服务",
    "小米11 电池换新服务",
    "小米11 Pro 电池换新服务",
    "小米11 Ultra 电池换新服务",
    "Xiaomi 12 电池换新服务",
    "Xiaomi 12 Pro 天玑版 电池换新服务",
    "Xiaomi 12 Pro 电池换新服务",
    "Xiaomi 12X 电池换新服务",
    "Xiaomi 12S 电池换新服务",
    "Xiaomi 12S Pro 电池换新服务",
    "Xiaomi 12S Ultra 电池换新服务",
    "Xiaomi 13 电池换新服务（4500mAh）",
    "Xiaomi 13 电池升级服务（4850mAh）",
    "Xiaomi 13 Pro 电池换新服务（4820mAh）",
    "Xiaomi 13 Pro 电池升级服务（5361mAh）",
    "Xiaomi 13 Ultra 电池升级服务（5500mAh）",
    "Xiaomi 14 电池换新服务（4610mAh）",
    "Xiaomi 14 电池升级服务（4795mAh）",
    "Xiaomi 14 Pro 电池换新服务（4880mAh）",
    "Xiaomi 14 Pro 电池升级服务（5140mAh）",
    "Xiaomi 14 Ultra 电池换新服务",
    "Xiaomi 15 电池换新服务",
    "Xiaomi 15 Pro 电池换新服务",
    "Xiaomi 15 Ultra 电池换新服务",
    "Xiaomi 15S Pro 电池换新服务",
    "Xiaomi 17 电池换新服务",
    "Xiaomi 17 Pro 电池换新服务",
    "Xiaomi 17 Pro Max 电池换新服务",
    "Xiaomi 17 Ultra 电池换新服务",
    "Xiaomi 17 Max 电池换新服务",
    "Xiaomi 17T 电池换新服务",
    "Xiaomi 17T Pro 电池换新服务",
    # --- 红米（30 款）https://www.mi.com/shop/buy/detail?product_id=1230802569 ---
    "Redmi K70 至尊版 电池换新服务",
    "Redmi K30 电池换新服务",
    "Redmi K30 5G 电池换新服务",
    "Redmi K30 至尊纪念版 电池换新服务",
    "Redmi K30i 5G 电池换新服务",
    "Redmi K30S 至尊纪念版 电池换新服务",
    "Redmi K30 Pro 电池换新服务",
    "Redmi K40 电池换新服务",
    "Redmi K40S 电池换新服务",
    "Redmi K40 Pro 电池换新服务",
    "Redmi K40 Pro+ 电池换新服务",
    "Redmi K40 游戏增强版 电池换新服务",
    "Redmi K50 电池换新服务",
    "Redmi K50 Pro 电池换新服务",
    "Redmi K50 电竞版 电池换新服务（含冠军版）",
    "Redmi K50至尊版 电池换新服务",
    "Redmi K60E 电池换新服务",
    "Redmi K60 电池换新服务",
    "Redmi K60 Pro 电池换新服务",
    "Redmi K60至尊版 电池换新服务",
    "Redmi K70E 电池换新服务",
    "Redmi K70 电池换新服务（5000mAh）",
    "Redmi K70 电池升级服务（5220mAh）",
    "Redmi K70 Pro 电池换新服务",
    "REDMI K80 电池换新服务",
    "REDMI K80 Pro 电池换新服务",
    "REDMI K80 至尊版 电池换新服务",
    "REDMI K90 电池换新服务",
    "REDMI K90 Pro Max 电池换新服务",
    "REDMI K90 至尊版 电池换新服务",
    # --- Note（29 款）https://www.mi.com/shop/buy/detail?product_id=13389 ---
    "Redmi Note 8 Pro 电池换新服务",
    "Redmi Note 9 4G 电池换新服务",
    "Redmi Note 10 Pro 电池换新服务",
    "Redmi Note 11 4G 电池换新服务",
    "Redmi Note 11 5G 电池换新服务",
    "Redmi Note11R 电池换新服务",
    "Redmi Note 11 Pro 电池换新服务",
    "Redmi Note 11 Pro+ 电池换新服务",
    "Redmi Note 11T Pro 电池换新服务",
    "Redmi Note 11T Pro+ 电池换新服务",
    "Redmi Note 12R 电池换新服务",
    "Redmi Note 12 潮流版 电池换新服务",
    "Redmi Note 12 Pro 电池换新服务",
    "Redmi Note 12 Pro极速版 电池换新服务",
    "Redmi Note 12 Pro+ 电池换新服务",
    "Redmi Note 12 Turbo 电池换新服务",
    "Redmi Note 12T Pro 电池换新服务",
    "Redmi Note 13 电池换新服务",
    "Redmi Note 13 Pro 电池换新服务",
    "Redmi Note 13 Pro+ 电池换新服务",
    "Redmi Note 13R 电池换新服务",
    "Redmi Note 13R Pro 电池换新服务",
    "Redmi Note 14 电池换新服务",
    "Redmi Note 14 Pro 电池换新服务",
    "Redmi Note 14 Pro+ 电池换新服务",
    "Redmi Note 15R 电池换新服务",
    "Redmi Note 15 电池换新服务",
    "Redmi Note 15 Pro 电池换新服务",
    "Redmi Note 15 Pro+ 电池换新服务",
    # --- 其他（10 款）https://www.mi.com/shop/buy/detail?product_id=1230802571 ---
    "Xiaomi Civi 4 Pro 电池换新服务（4700mAh）",
    "Xiaomi Civi 2 电池换新服务",
    "Xiaomi  Civi 3 电池换新服务",
    "Xiaomi Civi 4 Pro 电池升级服务（4930mAh）",
    "Xiaomi Civi 5 Pro 电池换新服务",
    "Redmi Turbo 3 电池换新服务",
    "REDMI Turbo 4 电池换新服务",
    "REDMI Turbo 4 Pro 电池换新服务",
    "REDMI Turbo 5 电池换新服务",
    "REDMI Turbo 5 Max 电池换新服务",
]

# 3. 监控的系列 ID（无需改动）
# 核对网页（2026-12-01 已打开确认，页面标题与系列名一致）：
#   小米数字系列：https://www.mi.com/shop/buy/detail?product_id=13396
#   Redmi K系列：https://www.mi.com/shop/buy/detail?product_id=1230802569
#   Redmi Note系列：https://www.mi.com/shop/buy/detail?product_id=13389
#   其它系列(Civi/Turbo等)：https://www.mi.com/shop/buy/detail?product_id=1230802571
# 注意：Redmi K 系列的 1230802569 在网页端会跳转到父商品 13388，
# 但 2026-12-01 实测两个 ID 调 API 返回的 30 款型号、goods_id、价格完全一致，
# 所以这个 ID 没错，不用改成 13388。
PRODUCT_SERIES = {
    # 小米数字系列：https://www.mi.com/shop/buy/detail?product_id=13396
    "13396": "小米数字系列",
    # Redmi K系列：https://www.mi.com/shop/buy/detail?product_id=1230802569
    "1230802569": "Redmi K系列",
    # Redmi Note系列：https://www.mi.com/shop/buy/detail?product_id=13389
    "13389": "Redmi Note系列",
    # 其它系列(Civi/Turbo等)：https://www.mi.com/shop/buy/detail?product_id=1230802571
    "1230802571": "其它系列(Civi/Turbo等)",
}
# ===========================================

# 与 ql_github_monitor_script.py 的 github_monitor_stable.json 放在同一配置目录，
# 可在青龙面板“配置文件”中直接查看；也支持用环境变量覆盖路径。
PRICE_FILE = os.getenv("MI_BATTERY_PRICE_FILE", "/ql/data/config/mi_battery_strict_prices.json")

HEADERS = {
    'accept': 'application/json, text/plain, */*',
    'origin': 'https://www.mi.com',
    'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
}

def _web_name(web_names, info):
    """取网页上选型号时显示的名字。

    同一次接口返回里有两套名字：goods_info.name（商品名）和
    buy_option 里的名字（网页选型号列表显示的名字），两者用
    prop_cfg_id=350 的 prop_value_id 对应。12 款两者不一样，
    例如网页写“小米10”，商品名写“Xiaomi 10”；网页写
    “Xiaomi 13 电池换新服务（4500mAh）”，商品名没写容量。
    优先用网页名；网页名残缺（Civi 4 Pro 两款缺右括号）时用商品名。
    """
    prop_value_id = None
    for prop in info.get('prop_list', []) or []:
        if prop.get('prop_cfg_id') == 350:
            prop_value_id = prop.get('prop_value_id')
            break
    web_name = web_names.get(prop_value_id) if prop_value_id is not None else None
    api_name = (info.get('name') or '').strip()
    if web_name and '（' in web_name and '）' not in web_name:
        return api_name  # 网页名截断残缺，用商品名
    return (web_name or '').strip() or api_name


def get_series_data(pid):
    """拉取一个系列的商品列表，失败重试 3 次，仍失败返回 (None, {})。

    返回 (goods_list, web_names)：web_names 是 prop_value_id -> 网页显示名，
    用来把商品名换成网页上看到的名字。
    """
    url = f"https://api2.order.mi.com/product/view?product_id={pid}&version=2"
    h = HEADERS.copy()
    h['referer'] = f'https://www.mi.com/shop/buy/detail?product_id={pid}'
    last_exc = None
    for attempt in range(1, 4):
        try:
            resp = requests.get(url, headers=h, timeout=10)
            data = resp.json()
            if data.get('code') == 200:
                goods = data.get('data', {}).get('goods_list')
                if isinstance(goods, list):
                    web_names = {}
                    for option in data.get('data', {}).get('buy_option', []) or []:
                        for entry in option.get('list', []) or []:
                            if entry.get('name'):
                                web_names[entry.get('prop_value_id')] = entry['name']
                    return goods, web_names
                print(f"⚠️ 系列 {pid} 返回结构异常：goods_list 不是列表")
                return None, {}
            print(f"⚠️ 系列 {pid} 接口返回 code={data.get('code')}（第 {attempt} 次）")
        except Exception as exc:  # 网络超时 / JSON 解析失败等
            last_exc = exc
            print(f"⚠️ 系列 {pid} 请求失败（第 {attempt} 次）：{exc}")
        if attempt < 3:
            time.sleep(2)
    if last_exc is not None:
        print(f"❌ 系列 {pid} 重试 3 次仍失败：{last_exc}")
    return None, {}

def main():
    # 青龙配置目录在部分新安装中可能尚未创建。
    os.makedirs(os.path.dirname(PRICE_FILE), exist_ok=True)
    old_prices = {}
    if os.path.exists(PRICE_FILE):
        try:
            with open(PRICE_FILE, 'r', encoding='utf-8') as f:
                saved_prices = json.load(f)
            # 兼容旧格式：{"商品ID": 127.2}；新格式为
            # {"商品ID": {"name": "型号名称", "price": 127.2}}。
            if isinstance(saved_prices, dict):
                for saved_gid, saved_value in saved_prices.items():
                    raw = saved_value.get("price") if isinstance(saved_value, dict) else saved_value
                    try:
                        old_prices[str(saved_gid)] = float(raw)
                    except (TypeError, ValueError):
                        continue
        except Exception as exc:
            print(f"⚠️ 读取历史价格失败，将按首次运行处理：{exc}")

    new_prices = {}
    notifications = []
    failed_series = []
    seen_names = set()

    print(f"{'状态':<4} | {'机型':<35} | {'当前价格':<8} | {'变动'}")
    print("-" * 65)

    for pid, series_name in PRODUCT_SERIES.items():
        goods_list, web_names = get_series_data(pid)
        if not goods_list:
            # 失败的系列不静默跳过：记下来，后面决定是否写文件。
            failed_series.append(f"{series_name}({pid})")
            continue

        for item in goods_list:
            info = item.get('goods_info', {}) or {}
            api_name = (info.get('name') or '').strip()
            # 显示和匹配都用网页名；同时认商品名，旧写法复制过来也能用。
            name = _web_name(web_names, info)
            gid_raw = info.get('goods_id')
            if not name or gid_raw is None:
                print(f"⚠️ 跳过一条无名称/无商品 ID 的记录：{info}")
                continue
            gid = str(gid_raw)
            try:
                price = float(info.get('price'))
            except (TypeError, ValueError):
                print(f"⚠️ 跳过 {name}：价格无法解析：{info.get('price')!r}")
                continue
            if price <= 0:
                print(f"⚠️ 跳过 {name}：价格异常：{price}")
                continue
            seen_names.add(name)
            seen_names.add(api_name)

            # 保存全部型号的价格（不只关注项），换关注列表后仍有基线价可比。
            new_prices[gid] = {"name": name, "price": price}

            # 严格匹配逻辑：只对关注项打印和通知，避免 K70/K70 Pro 这类混淆。
            # 网页名和商品名都认，例如 WATCH_LIST 写网页名
            # “Xiaomi 13 电池换新服务（4500mAh）”也能匹配到商品名没写容量的那条。
            if WATCH_LIST and name not in WATCH_LIST and api_name not in WATCH_LIST:
                continue

            old_price = old_prices.get(gid)

            status_tag = "👀"
            change_msg = ""
            if old_price is not None and old_price != price:
                status_tag = "🔔"
                change_msg = f"变动: {old_price} -> {price}"
                notifications.append(f"【{name}】价格变动！\n当前: {price}元\n上次: {old_price}元")

            print(f"{status_tag:<4} | {name:<35} | {price:<8} | {change_msg}")

    # 兜底 1：4 个系列全挂，说明接口/网络出了问题，直接退出，不覆盖旧价格文件。
    if failed_series and not new_prices:
        print(f"❌ 全部系列拉取失败（{', '.join(failed_series)}），本次不写价格文件、不通知。")
        return

    # 兜底 2：部分系列失败时，保留旧文件里那些没拉到的型号，不让它们被“清零”。
    if failed_series:
        kept = 0
        try:
            with open(PRICE_FILE, 'r', encoding='utf-8') as f:
                saved = json.load(f)
            if isinstance(saved, dict):
                for saved_gid, saved_value in saved.items():
                    if str(saved_gid) not in new_prices and isinstance(saved_value, dict) and saved_value.get("price") is not None:
                        new_prices[str(saved_gid)] = saved_value
                        kept += 1
        except Exception as exc:
            print(f"⚠️ 部分系列失败，但读取旧价格补全时出错：{exc}")
        print(f"⚠️ 部分系列拉取失败（{', '.join(failed_series)}），已保留 {kept} 条旧价格。")

    # 兜底 3：关注项在线上没匹配到（改名/下架），必须报警，不能静默跳过。
    # 注意：修好 WATCH_LIST 之前，每 30 分钟运行都会发一次这个提醒。
    unmatched = [w for w in WATCH_LIST if w not in seen_names] if WATCH_LIST else []
    if unmatched:
        for w in unmatched:
            print(f"⚠️ 关注项未匹配到任何线上型号（可能改名/下架）：{w}")
        ql_notify("小米电池监控配置异常",
                  "以下关注型号在线上没找到，请更新 WATCH_LIST：\n" + "\n".join(f"· {w}" for w in unmatched))

    with open(PRICE_FILE, 'w', encoding='utf-8') as f:
        json.dump(new_prices, f, ensure_ascii=False, indent=4)
    print(f"已保存 {len(new_prices)} 款型号价格到 {PRICE_FILE}")

    if notifications:
        ql_notify("小米电池价格变动预警", "\n\n".join(notifications))

if __name__ == '__main__':
    main()
