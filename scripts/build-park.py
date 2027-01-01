#!/usr/bin/env python3
"""把游客版单文件 HTML 改造成联机版站点：
- 48 处内联图片去重抽成 park-assets/*.webp.b64（文本通道可推送），
  页面运行时 img 加载失败自动 fetch .b64 解码（与密室试点同一机制）；
- 注入联机房间层 park-src/room.js + room.css + Supabase CDN + 公开配置；
- 旧联机密室试点首页保留为 escape-sync.html；
- 输出 public/ 与 docs/ 双份（docs 为 GitHub Pages 发布目录）。
用法: python3 scripts/build-park.py [游客版HTML路径]
"""
import hashlib, json, os, re, shutil, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.expanduser(
    "~/workspace/your_files/zhi-shi-you-xi-le-yuan-you-ke-ban/zhi-shi-you-xi-le-yuan-you-ke-ban.html")

html = open(SRC, encoding="utf-8").read()

# 1) 抽图片
assets = {}  # md5 -> (filename, b64)
def repl(m):
    b64 = m.group(1)
    h = hashlib.md5(b64.encode()).hexdigest()
    if h not in assets:
        assets[h] = (f"img{len(assets):02d}.webp", b64)
    return "park-assets/" + assets[h][0]
html = re.sub(r"data:image/webp;base64,([A-Za-z0-9+/=]+)", repl, html)
print(f"images: {len(assets)} unique")

# 1.5) 扩充知识包：英语商务为主 160 道，其余各包 85 道（park-src/extra-*.json）
_m = re.search(r"PACKS = (\[.*?\]);\n", html, re.S)
assert _m, "找不到 PACKS"
_packs = json.loads(_m.group(1))
_extra = {"en": json.load(open(os.path.join(ROOT, "park-src/extra-en.json"), encoding="utf-8"))}
for _f in ("extra-langs.json", "extra-topics.json"):
    _extra.update(json.load(open(os.path.join(ROOT, "park-src", _f), encoding="utf-8")))
for _pack in _packs:
    _add = _extra.get(_pack["key"], [])
    _terms = {i["term"] for i in _pack["items"]}
    for _i, _item in enumerate(_add):
        assert _item["term"] not in _terms, f"题库重复 {_pack['key']} {_item['term']}"
        assert len(_item["distractors"]) == 3 and _item["answer"] not in _item["distractors"]
        _terms.add(_item["term"])
        _item = dict(_item)
        _item.setdefault("key", f"{_pack['key']}-x{_i}")
        _item.setdefault("sourceKind", _pack["items"][0].get("sourceKind", "topic"))
        _pack["items"].append(_item)
    print("pack", _pack["key"], len(_pack["items"]))
    if _pack["key"] == "en":
        _pack["tagline"] = "商务英语为主 · 外贸职场"
# 1.6) 新增「销售 SOP」知识包（虹霸销售SOP，100 道情景题，park-src/sales-sop-pack.json）
_sop = json.load(open(os.path.join(ROOT, "park-src/sales-sop-pack.json"), encoding="utf-8"))
assert len({i["question"] for i in _sop}) == len(_sop), "销售SOP题干重复"
for _item in _sop:
    assert len(_item["distractors"]) == 3 and _item["answer"] not in _item["distractors"]
assert all(p["key"] != "sop" for p in _packs), "销售SOP包已存在"
_packs.append({"key": "sop", "name": "销售 SOP", "tagline": "虹霸销售流程 · 情景判断",
               "kind": "topic", "items": _sop})
print("pack sop", len(_sop))
# 1.7) 新增「人力资源」知识包（100 道情景题，park-src/hr-pack.json）
_hr = json.load(open(os.path.join(ROOT, "park-src/hr-pack.json"), encoding="utf-8"))
assert len(_hr) == 100, f"人力资源题量应为100，实际{len(_hr)}"
assert len({i["question"] for i in _hr}) == len(_hr), "人力资源题干重复"
for _item in _hr:
    assert len(_item["distractors"]) == 3 and _item["answer"] not in _item["distractors"]
assert all(p["key"] != "hr" for p in _packs), "人力资源包已存在"
_packs.append({"key": "hr", "name": "人力资源", "tagline": "招聘绩效薪酬 · 情景判断",
               "kind": "topic", "items": _hr})
print("pack hr", len(_hr))
# 1.8) 新增「综合知识」知识包（100 道四选一，park-src/comprehensive-pack.json）
_comp = json.load(open(os.path.join(ROOT, "park-src/comprehensive-pack.json"), encoding="utf-8"))
assert len(_comp) == 100, f"综合知识题量应为100，实际{len(_comp)}"
assert len({i["question"] for i in _comp}) == len(_comp), "综合知识题干重复"
for _item in _comp:
    assert len(_item["distractors"]) == 3 and _item["answer"] not in _item["distractors"]
assert all(p["key"] != "comp" for p in _packs), "综合知识包已存在"
_packs.append({"key": "comp", "name": "综合知识", "tagline": "历史地理科学 · 综合素养",
               "kind": "topic", "items": _comp})
print("pack comp", len(_comp), "total packs", len(_packs),
      "total items", sum(len(p["items"]) for p in _packs))
html = html[:_m.start(1)] + json.dumps(_packs, ensure_ascii=False) + html[_m.end(1):]

# 2) 文案与模式按钮
html = html.replace("<title>知识游戏乐园（游客版）</title>",
                    "<title>知识游戏乐园 · 联机版</title>")
html = html.replace('知识游戏乐园<span class="guest">游客版</span>',
                    '知识游戏乐园<span class="guest">联机版</span>')
html = html.replace(
    '<button data-playmode="invite" aria-pressed="false">邀请码联机 · 各自设备</button>',
    '<button data-playmode="invite" aria-pressed="false">邀请码联机 · 各自设备</button>'
    '<button data-playmode="room" aria-pressed="false">联机房间 · 真同步</button>')
html = html.replace(
    "一个人玩、2–4 个人同屏对战，或用邀请码和朋友在各自手机上玩同一局。",
    "一个人玩、2–4 个人同屏对战，或开联机房间和朋友在各自手机上进同一个大厅一起玩，右上角实时看全员进度。")
html = html.replace(
    "邀请码联机则各自打开链接、粘贴邀请码进同一局。",
    "联机房间则各自打开邀请链接进同一个大厅，准备好一起开始；邀请码版保留作异步备用。")
html = html.replace(
    "九个知识包每包 50 条，出题真随机、问法会变",
    "十二个知识包共 1140 道题（英语包 160 道以商务英语为主，销售 SOP、人力资源与综合知识包各 100 道，其余八包各 85 道），出题真随机、问法会变")
html = html.replace(
    "每包 50 条，十一款游戏共用同一个题池",
    "英语包 160 道以商务英语为主、销售 SOP、人力资源与综合知识包各 100 道、其余知识包各 85 道，十一款游戏共用同一个题池；第十二款「猜猜我是谁」是独立派对游戏，不使用知识包")

# 2.1) 主题颜色：展开区收成一个按钮，点击弹出颜色设置面板（park-src/theme-panel.*）
_theme_old = """    <div class="themebar">
      <h2>主题颜色</h2>
      <p class="sub">十二套和正式版一样的配色：浅色四套、深色八套鎏金。点选立即换全园颜色（刷新页面会回到莫兰迪）。</p>
      <div class="theme-opts" id="themeOpts"></div>
    </div>"""
_theme_new = """    <div class="themebar">
      <button type="button" class="theme-open-btn" id="themeOpenBtn" aria-haspopup="dialog" aria-expanded="false">
        <span>🎨 主题颜色</span>
        <span class="theme-cur"><span class="dots" id="themeCurDots" aria-hidden="true"></span><span id="themeCurName">海边落日</span></span>
        <span class="theme-arrow" aria-hidden="true">›</span>
      </button>
      <p class="sub">油画风景系列 · 十二套。点按钮打开面板选颜色，立即换全园（刷新页面会回到海边落日）。</p>
    </div>
    <div class="theme-panel-mask hidden" id="themePanelMask">
      <div class="theme-panel" role="dialog" aria-modal="true" aria-label="主题颜色设置">
        <div class="theme-panel-head"><h2>🎨 主题颜色</h2>
          <button type="button" class="theme-panel-close" id="themePanelClose" aria-label="关闭主题颜色面板">✕</button></div>
        <p class="sub">油画风景系列 · 十二套，点选立即换全园颜色（刷新页面会回到海边落日）。</p>
        <div class="theme-opts" id="themeOpts"></div>
      </div>
    </div>"""
assert html.count(_theme_old) == 1, f"主题区锚点不唯一({html.count(_theme_old)})"
html = html.replace(_theme_old, _theme_new)
print("theme panel patch ok")

# 2.15) 主题全部清空换油画风景系列十二套（旧十二套不保留）
# 核心四色语义同原体系：core-1 主色 / core-2 深色文字或夜底 / core-3 浅底或雾色 / core-4 强调
_OIL_LIGHT = [
    ("sunset",    "#E76F51", "#264653", "#FDE8D7", "#F4A261", "#D95D43", "#B23A2E", "#2E7D5B", "#3A86A8", "#7B6DAD", "#D96C47"),
    ("monet",     "#5E8C7B", "#234236", "#DCEEE6", "#E8A2BF", "#D67BA8", "#B85450", "#4E7C59", "#7FB3D5", "#9B7EDE", "#C98A5E"),
    ("sunflower", "#D9A441", "#4A3520", "#FFF3D6", "#E9B949", "#D96C4A", "#BC4749", "#6A994E", "#5DA9C5", "#8E6BA8", "#B5651D"),
    ("maple",     "#C7512C", "#4A2418", "#FBE3D3", "#E9A13B", "#C7512C", "#A93226", "#6B8E4E", "#7FA8B8", "#8A5A7D", "#A44A24"),
    ("lavender",  "#7B6DAD", "#352A52", "#E9E2F7", "#E9C46A", "#C77DAB", "#B85450", "#5E8C61", "#8ECAE6", "#7B6DAD", "#C98A5E"),
    ("snowpeak",  "#5B8DB8", "#1E3A4C", "#EAF4FB", "#F2C572", "#D98A9E", "#B85450", "#4E8577", "#7FC8E8", "#7D8CC4", "#C98A5E"),
    ("stream",    "#3E7C4F", "#17301F", "#DFF0E2", "#A7C957", "#C97B63", "#B23A48", "#2E7D4F", "#4FA3A5", "#6D8EA0", "#A9713F"),
    ("desert",    "#C98A3D", "#4A2E1B", "#F7E8CF", "#E07A3F", "#C96F4A", "#A93226", "#7A8B3D", "#7FB3C8", "#9C6B8A", "#B5651D"),
    ("sakura",    "#D97FA6", "#4A2A3A", "#FDEAF2", "#A8C686", "#D97FA6", "#C0395A", "#5E9367", "#8ECAE6", "#B583B8", "#C98A7D"),
    ("wheat",     "#C9A227", "#3D3A1E", "#FBF3D9", "#7FB3D5", "#D98A6A", "#BC4749", "#6A994E", "#6EC1E4", "#8E7CC3", "#B98A3D"),
]
_OIL_DARK = [
    ("starry",    "#1D3557", "#0B132B", "#8ECAE6", "#FFC300", "#EF7AA0", "#FF7A7A", "#7FB069", "#48CAE4", "#9D7BDE", "#F77F00"),
    ("aurora",    "#0F3D3E", "#06181F", "#9AD1C8", "#7CF2C8", "#EF7AA0", "#FF7A7A", "#6EE7A8", "#48CAE4", "#9D7BDE", "#E0A458"),
]
def _oil_core(t):
    return (f':root[data-theme="{t[0]}"]{{--core-1:{t[1]};--core-2:{t[2]};--core-3:{t[3]};--core-4:{t[4]};\n'
            f'  --rose:{t[5]};--bad:{t[6]};--good:{t[7]};--sky:{t[8]};--violet:{t[9]};--terra:{t[10]}}}')
# 默认 :root = 海边落日（明亮款，搭参考图横幅）
html, _n = re.subn(r':root\{\n  /\* 莫兰迪.*?\n\}\n', """:root{
  /* 油画风景系列默认：海边落日——珊瑚橙、海蓝、桃子奶油 */
  color-scheme:light;
  --core-1:#E76F51; --core-2:#264653; --core-3:#FDE8D7; --core-4:#F4A261;
  --bg:#FBE3D3; --surface:#FFF8F0; --surface2:#FDE8D7; --text:#264653; --dim:#6B7A72;
  --border:#F0C9AE; --sage:#C75B39; --sage-deep:#A84A2E; --on-sage:#FFF8F0;
  --sky:#3A86A8; --sky-soft:#CDE6EF; --rose:#D95D43; --rose-soft:#F6CFC2; --on-rose:#FFF3EE;
  --violet:#7B6DAD; --violet-soft:#DDD5EF; --camel:#F4A261; --camel-soft:#FBE0C4;
  --terra:#D96C47; --good:#2E7D5B; --bad:#B23A2E; --shadow:0 10px 28px rgba(180,90,50,.16);
  --radius:18px;
  --hero-bg:linear-gradient(180deg,#F6B17A 0%,#FBD9B8 55%,#FDE8D7 100%);
  --hero-text:#264653; --hero-dim:#5A6B62;
  --sky-grad:linear-gradient(180deg,#8ECAE6,#FDE8D7 78%);
  --track-grad:linear-gradient(180deg,#CDE6EF 0 34%,#8A7A68 34% 100%);
  --glow-1:rgba(231,111,81,.28); --glow-2:rgba(244,162,97,.26);
}
""", html, count=1, flags=re.S)
assert _n == 1, "默认主题块锚点未找到"
# 浅色核心色 + 浅色派生选择器（派生公式保留）
_light_css = ("/* 油画风景浅色十套 */\n" + "\n".join(_oil_core(t) for t in _OIL_LIGHT) + "\n"
              + ",".join(f':root[data-theme="{t[0]}"]' for t in _OIL_LIGHT) + "{")
html, _n = re.subn(r'/\* 浅色三套.*?:root\[data-theme="blush"\],:root\[data-theme="matcha"\],:root\[data-theme="pearl"\]\{', _light_css, html, count=1, flags=re.S)
assert _n == 1, "浅色主题块锚点未找到"
_dark_css = ("/* 油画风景深色两套：星夜 / 极光 */\n" + "\n".join(_oil_core(t) for t in _OIL_DARK) + "\n"
             + ",".join(f':root[data-theme="{t[0]}"]' for t in _OIL_DARK) + "{")
html, _n = re.subn(r'/\* 深色八套.*?:root\[data-theme="caramel"\],:root\[data-theme="graphite"\]\{', _dark_css, html, count=1, flags=re.S)
assert _n == 1, "深色主题块锚点未找到"
html = html.replace(':root[data-theme="caramel"]{--sage-deep:#d9a06b}\n', "")
# THEME_OPTIONS 换油画系列（色点+名称+一句话意境）
_OIL_OPTS = """var THEME_OPTIONS = [
  { id:"sunset", name:"海边落日", desc:"珊瑚橙 · 海蓝，晚霞落在海面上（默认）", colors:["#E76F51","#264653","#FDE8D7","#F4A261"] },
  { id:"starry", name:"梵高星夜", desc:"深蓝夜空 · 金黄漩涡，星星在转", colors:["#1D3557","#FFC300","#8ECAE6","#0B132B"] },
  { id:"monet", name:"莫奈睡莲", desc:"雾蓝绿 · 粉紫，池面浮着光", colors:["#5E8C7B","#E8A2BF","#DCEEE6","#7FB3D5"] },
  { id:"sunflower", name:"向日葵田", desc:"金黄 · 赭石 · 橄榄绿，整片田在发光", colors:["#D9A441","#F4D35E","#FFF3D6","#6A994E"] },
  { id:"maple", name:"秋日枫林", desc:"橙红 · 金 · 深棕，落叶铺满小路", colors:["#C7512C","#E9A13B","#FBE3D3","#4A2418"] },
  { id:"lavender", name:"普罗旺斯薰衣草", desc:"紫色花海 · 麦金，风里有香气", colors:["#7B6DAD","#E9C46A","#E9E2F7","#352A52"] },
  { id:"snowpeak", name:"雪山晨光", desc:"冰蓝 · 晨金 · 雪白，山尖先亮起来", colors:["#5B8DB8","#F2C572","#EAF4FB","#1E3A4C"] },
  { id:"stream", name:"森林溪流", desc:"苔绿 · 溪蓝，林间水声潺潺", colors:["#3E7C4F","#4FA3A5","#DFF0E2","#A7C957"] },
  { id:"desert", name:"沙漠驼铃", desc:"沙金 · 陶土红，驼队走过落日", colors:["#C98A3D","#E07A3F","#F7E8CF","#4A2E1B"] },
  { id:"sakura", name:"樱花庭院", desc:"樱粉 · 嫩绿，花瓣落在石阶上", colors:["#D97FA6","#A8C686","#FDEAF2","#4A2A3A"] },
  { id:"aurora", name:"极光之夜", desc:"墨绿夜空 · 极光青紫，光带在流动", colors:["#0F3D3E","#7CF2C8","#9D7BDE","#06181F"] },
  { id:"wheat", name:"田园麦浪", desc:"麦金 · 天青，风吹过整片田野", colors:["#C9A227","#7FB3D5","#FBF3D9","#3D3A1E"] }
];"""
html, _n = re.subn(r'var THEME_OPTIONS = \[.*?\n\];', _OIL_OPTS, html, count=1, flags=re.S)
assert _n == 1, "THEME_OPTIONS 锚点未找到"
assert 'theme: "morandi"' in html
html = html.replace('theme: "morandi"', 'theme: "sunset"')
for _old_name in ("雾粉奶油", "抹茶燕麦", "雾蓝珍珠", "酒红鎏金", "青绿深海",
                  "橄榄玫瑰", "藏蓝灰紫", "森绿夜紫", "紫藤夜幕", "焦糖咖啡", "石墨玫瑰"):
    assert _old_name not in html, f"旧主题残留 {_old_name}"
assert '"morandi"' not in html and 'data-theme="wine"' not in html
print("oil painting themes patch ok")

# 2.2) 糖果风展示层（参考图同款风格）+ 移除绿团团/祖米/管理员人物形象
# hero 换成蓝天大标题版式（保留 #heroBubble 引导气泡），角色图函数换通用图标，
# 角色名文案统一换通用称呼；玩法/协议/题库不动。
_hero_re = re.compile(r'    <div class="hero">.*?\n    </div>\n', re.S)
_hero_new = '''    <div class="hero candy-hero">
      <img class="candy-hero-img" src="park-assets/ref-hero.webp" alt="边玩边学知识乐园大冒险" />
      <div class="candy-hero-foot">
        <span class="candy-sub">⭐ 十二款游戏 · 十二个知识包 · 1140 道题</span>
        <span class="bubble" id="heroBubble">欢迎来到知识乐园！选个知识包，再挑一款游戏开玩吧。</span>
      </div>
    </div>

    <div class="candy-cats" role="group" aria-label="游戏分类">
      <button type="button" class="candy-cat" data-cat="adventure"><span class="ic" style="background:linear-gradient(135deg,#8b5cf6,#6d28d9)">🎮</span>冒险</button>
      <button type="button" class="candy-cat" data-cat="puzzle"><span class="ic" style="background:linear-gradient(135deg,#f472b6,#db2777)">🧠</span>益智</button>
      <button type="button" class="candy-cat" data-cat="learning"><span class="ic" style="background:linear-gradient(135deg,#fbbf24,#f59e0b)">123</span>学习</button>
      <button type="button" class="candy-cat" data-cat="creative"><span class="ic" style="background:linear-gradient(135deg,#4ade80,#16a34a)">🎨</span>创意</button>
      <button type="button" class="candy-cat" data-cat="sports"><span class="ic" style="background:linear-gradient(135deg,#38bdf8,#2563eb)">⚽</span>运动</button>
      <button type="button" class="candy-cat on" data-cat="all"><span class="ic" style="background:linear-gradient(135deg,#a78bfa,#7c3aed)">✨</span>更多</button>
    </div>
'''
html, _n = _hero_re.subn(_hero_new, html, count=1)
assert _n == 1, "hero 锚点未找到"

# 顶栏：用户胶囊（参考图头像+昵称+星星分）+ 右上图标钮（礼物=随机开局/奖杯=星星进度/声音=结算音效开关）
_top_old = """<header class="topbar"><div class="topbar-in">
  <div class="brand"><span id="brandChars"></span>知识游戏乐园<span class="guest">联机版</span></div>
  <div class="spacer"></div>
  <div class="stars" title="本次游玩累计星星分，刷新页面重置"><span class="star">★</span><span id="starCount">0</span></div>"""
_top_new = """<header class="topbar"><div class="topbar-in">
  <div class="brand candy-user"><img class="candy-avatar" src="park-assets/ref-avatar.webp" alt="玩家头像" />
    <span class="candy-user-txt"><b>你好，玩家！👋</b>
    <span class="stars" title="本次游玩累计星星分，刷新页面重置"><span class="star">⭐</span><span id="starCount">0</span></span></span>
    <span class="guest">联机版</span></div>
  <div class="spacer"></div>
  <div class="candy-top-icons">
    <button type="button" id="candyGiftBtn" aria-label="随机来一局" title="随机来一局">🎁</button>
    <button type="button" id="candyTrophyBtn" aria-label="星星进度" title="星星进度">🏆</button>
    <button type="button" id="candySoundBtn" aria-label="结算音效开关" title="结算音效开关">🔊</button>
  </div>"""
assert html.count(_top_old) == 1, "顶栏锚点不唯一"
html = html.replace(_top_old, _top_new)
# 热门游戏 + 右侧栏（参考图 POPULAR GAMES + 奖励/进度/提示卡，内容为真实数据与入口）
_grid_old = '<div class="grid" id="gameGrid"></div>'
_grid_new = """<div class="candy-main">
      <div class="candy-games">
        <div class="candy-games-head"><h2>🎲 热门游戏</h2>
          <button type="button" class="candy-seeall" id="candySeeAll">查看全部</button></div>
        <div class="grid" id="gameGrid"></div>
      </div>
      <aside class="candy-rail">
        <div class="candy-card reward"><h3>🎁 随机奖励局</h3>
          <p>不知道玩哪款？点一下随机挑一款开局！</p>
          <img class="candy-reward-img" src="park-assets/ref-ducks.webp" alt="两只戴蝴蝶结的白鸭子站在蓝天花丛前" width="512" height="512" />
          <button type="button" class="candy-btn" id="candyRandom">随机开局</button></div>
        <div class="candy-card progress"><h3>⭐ 星星进度</h3>
          <p>本次游玩累计，刷新重置。</p>
          <div class="candy-bar"><i id="candyStarBar"></i></div>
          <p id="candyStarNum">0 / 700</p>
          <span class="candy-rail-emoji" aria-hidden="true">🏆</span></div>
        <div class="candy-card tip"><h3>💡 联机小提示</h3>
          <p>选「联机房间 · 真同步」建房，把邀请链接发给朋友，进同一个大厅一起玩！</p>
          <span class="candy-rail-emoji" aria-hidden="true">💡</span></div>
      </aside>
    </div>"""
assert html.count(_grid_old) == 1, "游戏网格锚点不唯一"
html = html.replace(_grid_old, _grid_new)
# 底部导航（每个按钮对应真实功能）
html = html.replace("</main>", '''</main>
<nav class="candy-nav" aria-label="乐园导航">
  <button type="button" class="on" data-nav="home"><span class="ic">🏠</span>首页</button>
  <button type="button" data-nav="games"><span class="ic">🎮</span>游戏</button>
  <button type="button" data-nav="packs"><span class="ic">📚</span>知识包</button>
  <button type="button" data-nav="theme"><span class="ic">🎨</span>主题</button>
</nav>''', 1)
# 角色图函数 -> 通用图标（养成小伙伴用蛋/星星，结算与大厅用通用图形）
_char_old = '''var ELEPHANT_IMGS = {
  daily: "park-assets/img00.webp",
  happy: "park-assets/img01.webp",
  sad: "park-assets/img02.webp",
  grumpy: "park-assets/img03.webp"
};
function elephantImg(size, mood){
  var src = ELEPHANT_IMGS[mood] || ELEPHANT_IMGS.daily;
  return '<img class="char-img" src="' + src + '" alt="绿色小象绿团团" style="height:' + size + 'px" />';
}
function catImg(size){
  return '<img class="char-img" src="park-assets/img04.webp" alt="园长黑猫祖米" style="height:' + size + 'px" />';
}
function duckImg(size){
  return '<img class="char-img" src="park-assets/img05.webp" alt="管理员白鸭" style="height:' + size + 'px" />';
}'''
_char_new = '''function elephantImg(size, mood){
  var face = { daily:"🥚", happy:"🌟", sad:"🌧️", grumpy:"💤" }[mood] || "🥚";
  return '<span class="generic-char" role="img" aria-label="养成小伙伴" style="font-size:' + size + 'px">' + face + '</span>';
}
function catImg(size){
  return '<span class="generic-char" role="img" aria-label="乐园星星" style="font-size:' + size + 'px">⭐</span>';
}
function duckImg(size){
  return '<span class="generic-char" role="img" aria-label="乐园气球" style="font-size:' + size + 'px">🎈</span>';
}'''
assert html.count(_char_old) == 1, "角色图函数锚点不唯一"
html = html.replace(_char_old, _char_new)
html = html.replace(
    '  $("#brandChars").innerHTML = elephantImg(34);\n'
    '  $("#heroElephant").innerHTML = elephantImg(148);\n'
    '  $("#heroCat").innerHTML = catImg(132);',
    '')
# 角色名文案 -> 通用称呼（顺序：先长后短）
for _a, _b in [("绿团团养成小屋", "养成小屋"), ("照顾绿团团七天", "照顾小伙伴七天"),
               ("看看它会长成什么样的小象", "看看它会长成什么样"),
               ("我是绿团团！选个知识包", "欢迎来到知识乐园！选个知识包"),
               ("我是绿团团！这七天就拜托你照顾啦", "你好呀！这七天就拜托你照顾啦"),
               ("绿团团 · 小小饲养员", "养成小屋 · 小小饲养员"),
               ("绿团团", "小伙伴"), ("园长祖米", "乐园小助手"), ("祖米", "小助手"),
               ("去园长那儿的正式版乐园", "去正式版乐园"),
               ("管理员白鸭站在书架前", "通天书架前"),
               ("图书管理员 · 咕咕", "记忆图书馆")]:
    html = html.replace(_a, _b)
assert "绿团团" not in html and "祖米" not in html, "角色名残留"
print("candy style + character removal patch ok")

# 2.5) 单人版掼蛋补丁：进贡/还贡/抗贡 + 每局排行榜（锚点必须唯一，防游客版改版后静默失效）
def gd_patch(old, new):
    global html
    assert html.count(old) == 1, f"掼蛋补丁锚点不唯一({html.count(old)}): {old[:60]}"
    html = html.replace(old, new)

gd_patch(
    "var revealedFor = -1, viewer = 0, roundBombs = [0,0,0,0], roundKnowledge = false, roundOver = false;",
    "var revealedFor = -1, viewer = 0, roundBombs = [0,0,0,0], roundKnowledge = false, roundOver = false;\n"
    "  var prevOrder = null; /* 上一局名次，进贡依据 */")
gd_patch(
    "打到 A 并在 A 这一局获胜的队伍是总冠军。队友出完后你接风领出。</details>",
    "打到 A 并在 A 这一局获胜的队伍是总冠军。队友出完后你接风领出。"
    "首局无贡；之后每局先按上局名次进贡：单下末游向头游进贡最大牌（逢人配不上贡），"
    "头游还一张不超过 10 的牌，末游先出；双下末游贡头游、三游贡二游，各自还贡，末游先出；"
    "进贡方合计握有双大王（双下两人合计）则抗贡免贡，头游先出。"
    "还贡不能还逢人配，也不能把刚收到的贡牌原样退回。每局结束先看排行榜再进下一局。</details>")
gd_patch(
    "if(place[0]===1) myHeads++;",
    "if(place[0]===1) myHeads++;\n"
    "    if(window.ParkCelebrate) ParkCelebrate(place[0]); /* 头游烟火/末游嘘声 */")
gd_patch(
    "leaderSeat = head; levelTeam = winTeam;",
    "leaderSeat = head; levelTeam = winTeam; prevOrder = order.slice();")
gd_patch(
    'lines: [rankLine, "熊猫圆圆说：掼蛋讲究配合',
    'lines: [gdBoardText(order, gain, winTeam), "熊猫圆圆说：掼蛋讲究配合')
gd_patch(
    'lines.push("熊猫圆圆说：',
    'lines.push(gdBoardText(order, gain, winTeam));\n      lines.push("熊猫圆圆说：')
gd_patch(
    '+ \'<div class="score-big">★ \' + totalScore + "</div>"',
    '+ \'<div class="score-big">★ \' + totalScore + "</div>" + gdBoardHTML(order, gain, winTeam)')
gd_patch(
    '，先打过 A 的队伍夺冠。</p>"',
    '，先打过 A 的队伍夺冠。<br>" + esc(gdTributePreview(order)) + "</p>"')
single_js = open(os.path.join(ROOT, "park-src/guandan-single.js"), encoding="utf-8").read()
gd_patch("  function newRound(){", single_js + "  function newRound(){")
gd_patch(
    """    pushLog(log, "第 " + roundNo + " 局 · 打 " + gdRankLabel(level) + "，红桃"
      + gdRankLabel(level) + "是逢人配。" + esc(seats[current].name) + " 先出。");
    if(!mp){""",
    """    pushLog(log, "第 " + roundNo + " 局 · 打 " + gdRankLabel(level) + "，红桃"
      + gdRankLabel(level) + "是逢人配。");
    gdTributeFlow(function(){
    if(!mp){""")
gd_patch(
    """          advance();
        });
    } else advance();
  }
  newRound();""",
    """          advance();
        });
    } else advance();
    });
  }
  newRound();""")
# 知识答题掼蛋（单人入口选版本 + 回合答题门）
gd_patch(
    "function gameGuandan(){ startGuandan(false); }\nfunction gameGuandanMP(){ startGuandan(true); }",
    "function gameGuandan(){ gdChooseVersion(false); }\n"
    "function gameGuandanMP(){ gdChooseVersion(true); }\n"
    "function gdChooseVersion(mp){\n"
    "  if(state.invite){ startGuandan(mp, state.invite.qz ? 1 : 0); return; }\n"
    "  var panel = $(\"#gamePanel\");\n"
    "  panel.innerHTML = '<div class=\"result\" style=\"text-align:left;\">'\n"
    "    + '<h3 style=\"margin:8px 0;font-size:20px;\">♠ 选掼蛋版本</h3>'\n"
    "    + '<p><b>经典掼蛋</b>：进贡、还贡、抗贡，每局结束看排行榜。开局有知识彩蛋答题得逢人配。</p>'\n"
    "    + '<p><b>知识答题掼蛋</b>：每单局每人最多答 3 道' + esc(state.pack.name) + '包知识题，游戏中随机时机出题（30 秒倒计时），答对直接出牌，答错或超时自动【不要】轮到下一位，领出答错/超时轮到下家领出；答满 3 道后这一局不再答题，正常出牌。电脑同样最多 3 道、约七成答对。进贡与排行榜同样适用。</p>'\n"
    "    + '<div class=\"row-btns\"><button class=\"btn\" id=\"gdVerClassic\">经典掼蛋</button>'\n"
    "    + '<button class=\"btn rose\" id=\"gdVerQuiz\">知识答题掼蛋</button></div></div>';\n"
    "  $(\"#gdVerClassic\").onclick = function(){ $(\"#gameTitle\").textContent = \"掼蛋牌桌\"; startGuandan(mp, 0); };\n"
    "  $(\"#gdVerQuiz\").onclick = function(){ $(\"#gameTitle\").textContent = \"掼蛋牌桌 · 知识答题\"; startGuandan(mp, 1); };\n"
    "}")
gd_patch("function startGuandan(mp){", "function startGuandan(mp, quiz){\n  var quizMode = !!quiz, quizAnswered = false;\n  var quizCount = [0,0,0,0], quizTurnNo = [0,0,0,0], quizSchedule = [[],[],[],[]];")
gd_patch(
    "每局结束先看排行榜再进下一局。</details>\";",
    "每局结束先看排行榜再进下一局。\" + (quizMode ? \"本局是<b>知识答题掼蛋</b>：每单局每人最多答 3 道题，游戏中随机时机出题（30 秒倒计时），答对直接出牌，答错或超时自动【不要】并轮到下一位，领出者答错/超时轮到下家领出；答满 3 道后这一局不再答题，正常出牌。电脑同样最多 3 道、约七成答对。\" : \"\") + \"</details>\";")
gd_patch(
    "  function advance(){\n    if(over) return;\n    if(placements()){ settleRound(); return; }\n    var seat = seats[current];",
    "  function advance(){\n    if(over) return;\n"
    "    if(quizMode && !quizAnswered && !placements()){ if(gdQuizMaybeTrigger()) return; quizAnswered = true; }\n"
    "    if(placements()){ settleRound(); return; }\n    var seat = seats[current];")
gd_patch(
    """    if(lastPlay && current===lastPlay.seat){ lastPlay = null; passes = 0; }
    advance();
  }
  function applyPass(seatIdx){""",
    """    if(lastPlay && current===lastPlay.seat){ lastPlay = null; passes = 0; }
    quizAnswered = false;
    advance();
  }
  function applyPass(seatIdx){""")
gd_patch(
    """      current = nextActive(seatIdx);
      if(lastPlay && current===lastPlay.seat){ lastPlay = null; passes = 0; }
    }
    advance();
  }
  function settleRound(){""",
    """      current = nextActive(seatIdx);
      if(lastPlay && current===lastPlay.seat){ lastPlay = null; passes = 0; }
    }
    quizAnswered = false;
    advance();
  }
  function settleRound(){""")
gd_patch(
    '    gdTributeFlow(function(){\n    if(!mp){',
    '    quizAnswered = false; gdQuizResetRound(); /* 下一单局答题计数重置 */\n    gdTributeFlow(function(){\n    if(!mp && !quizMode){')
gd_patch(
    '  if(cfg.g === "guandan") s += " · 四人组队打一局";',
    '  if(cfg.g === "guandan") s += cfg.qz ? " · 知识答题掼蛋" : " · 经典掼蛋";')
gd_patch(
    "  var prevOrder = null; /* 上一局名次，进贡依据 */",
    "  var prevOrder = null; /* 上一局名次，进贡依据 */\n  var prevWeakest = -1; /* 上一局最弱座位，均衡发牌防连续烂牌 */")
gd_patch(
    "    hands = [0,1,2,3].map(function(i){ return gdSortHand(deck.slice(i*27, i*27+27), level); });",
    "    hands = gdBalancedHands(deck); /* 每局重新随机洗牌 + 强度均衡 */")
gd_patch(
    '      + (finished.indexOf(idx)>=0 ? " · 已出完" : "") + "</div>"',
    '      + (finished.indexOf(idx)>=0 ? " · 已出完" : "")'
    '      + (quizMode ? " · 答题 " + quizCount[idx] + "/3" + (quizCount[idx]>=3 ? " 答满✓" : "") : "") + "</div>"')
gd_patch(
    '      + \'<span class="stat">两队级数 <b>\' + gdRankLabel(teamLevels[0]) + " : " + gdRankLabel(teamLevels[1]) + "</b></span>"\n'
    '      + \'<span class="stat">得分 <b>\' + scoreEstimate() + "</b></span></div>";',
    '      + \'<span class="stat">两队级数 <b>\' + gdRankLabel(teamLevels[0]) + " : " + gdRankLabel(teamLevels[1]) + "</b></span>"\n'
    '      + \'<span class="stat">得分 <b>\' + scoreEstimate() + "</b></span>"'
    '      + (quizMode ? \'<span class="stat">本局答题 <b>\' + quizCount[viewer] + "/3</b>"'
    '          + (quizCount[viewer]>=3 ? " 答满✓正常玩" : " · 还剩 " + (3-quizCount[viewer]) + " 道") + "</span>" : "")'
    '      + "</div>";')
# 牌局题全部四选一：强制正向选择题（题干+4选项+唯一答案），不用反向/挖空/判断变式
gd_patch(
    "/* 知识彩蛋题：答对得奖励，答错也不罚，讲清答案再继续 */",
    "/* 牌局专用出题：全部四选一选择题，不做反向/挖空/判断变式 */\n"
    "function makeChoiceQuestion(item){\n"
    "  var opts = shuffle([item.answer].concat(pickDistractors(item.answer, item.distractors,\n"
    "    state.pack.items.map(function(i){ return i.answer; }), 4)));\n"
    "  return { kind:\"choice\", prompt:item.question, answer:item.answer, options:opts };\n"
    "}\n"
    "/* 知识彩蛋题：答对得奖励，答错也不罚，讲清答案再继续 */")
gd_patch(
    "  var item = drawFreshItems(gameId, 1)[0];\n  var q = makeQuestion(item);",
    "  var item = drawFreshItems(gameId, 1)[0];\n  var q = makeChoiceQuestion(item); /* 牌局彩蛋全部选择题 */")
print("card choice-only patch ok")
# 牌型三段式特效 + 嘲讽道具（单人/同屏/邀请码本地特效，与游客版一致）
gd_patch(
    "  function seatBox(idx){\n    var s = seats[idx];\n    var rel = idx===(viewer+2)%4 ? \"对家\" : idx===(viewer+1)%4 ? \"下家\" : \"上家\";\n    var teamTag = teamOf(idx)===teamOf(viewer)",
    "  function gdFxMount(){ if(window.ParkGdFx) ParkGdFx.mountTaunt({"
    " rootEl:panel,"
    " getState:function(){ return { mySeat:viewer, finished:finished.slice(),"
    " active:!over && !roundOver && (!mp || seats[current].human) }; },"
    " onThrow:null }); }\n"
    "  function gdFxPlay(seatIdx, combo){ if(window.ParkGdFx)"
    " ParkGdFx.playCombo({ combo:combo, actor:seatIdx,"
    " finished:finished.slice(),"
    " isFinished:function(s){ return finished.indexOf(s)>=0; } }); }\n"
    "  function seatBox(idx){\n    var s = seats[idx];\n    var rel = idx===(viewer+2)%4 ? \"对家\" : idx===(viewer+1)%4 ? \"下家\" : \"上家\";\n    var teamTag = teamOf(idx)===teamOf(viewer)")
gd_patch(
    "    return '<div class=\"seat-box' + (current===idx && !over ? \" now\" : \"\") + '\">'"
    "\n      + '<div class=\"s-name\">' + avatar + esc(s.name)"
    "\n      + ' <span class=\"s-tag\">' + rel + \"</span>\" + teamTag + \"</div>\"",
    "    return '<div data-gd-seat=\"' + idx + '\" class=\"seat-box'"
    " + (current===idx && !over ? \" now\" : \"\") + '\">'"
    "\n      + '<div class=\"s-name\">' + avatar + esc(s.name)"
    "\n      + ' <span class=\"s-tag\">' + rel + \"</span>\" + teamTag + \"</div>\"")
gd_patch(
    """        + ' 领出，想出什么牌型都可以</div><div class="tc-cards"><span class="pcard back sm"></span></div>';
    }
    return hud + board + '<div class="felt"><div class="seat-row">'
      + seatBox((viewer+1)%4) + seatBox((viewer+2)%4) + seatBox((viewer+3)%4)
      + '</div><div class="table-center">' + center + "</div></div>";""",
    """        + ' 领出，想出什么牌型都可以</div><div class="tc-cards"><span class="pcard back sm"></span></div>';
    }
    gdFxMount();
    return hud + board + '<div class="felt"><div class="seat-row">'
      + seatBox((viewer+1)%4) + seatBox((viewer+2)%4) + seatBox((viewer+3)%4)
      + '</div><div class="table-center">' + center + "</div></div>"
      + '<div data-gd-seat="' + viewer + '" class="gd-self-seat">'
      + esc(seats[viewer].name) + (mp ? "" : "（我）") + " · 还剩 <b>"
      + hands[viewer].length + "</b> 张"
      + (finished.indexOf(viewer)>=0 ? " · 已出完" : "") + "</div>";""")
gd_patch(
    """    revealedFor = -1;
    if(placements()){ renderTable(); later(settleRound, 1000); return; }""",
    """    gdFxPlay(seatIdx, combo); /* 三段式特效，已出完免疫 */
    revealedFor = -1;
    if(placements()){ renderTable(); later(settleRound, 1000); return; }""")
print("guandan fx patch ok")
print("guandan balanced patch ok")
print("guandan quiz patch ok")
print("guandan single patch ok")


# 2.6) 第十二款独立游戏「猜猜我是谁」（不使用知识包，引擎 park-src/whoami.js）
def who_patch(old, new):
    global html
    assert html.count(old) == 1, f"猜猜我是谁补丁锚点不唯一({html.count(old)}): {old[:60]}"
    html = html.replace(old, new)

who_patch(
    '    desc:"你和电脑玩家一起玩，6 人简版或 9 人标准版。狼人夜里刀人，预言家验人，女巫救人毒人，白天发言投票，找出藏在村民里的狼。" }\n];',
    '    desc:"你和电脑玩家一起玩，6 人简版或 9 人标准版。狼人夜里刀人，预言家验人，女巫救人毒人，白天发言投票，找出藏在村民里的狼。" },\n'
    '  { id:"whoami", name:"猜猜我是谁", who:"派对牌桌 · 独立游戏", icon:"🎭", emoji:"🎭🐰🦁🐼",\n'
    '    alt:"猜猜我是谁派对牌桌",\n'
    '    desc:"独立派对游戏，不使用知识包：每人头顶一张自己看不见的动物牌，轮流提是非问题、划掉候选，猜猜自己是谁。" }\n];')
# 卡片场景：emoji 款不用图片
who_patch(
    """    card.innerHTML = '<div class="card-scene"><img src="'+g.img+'" alt="'+esc(g.alt)+'" loading="lazy" />'""",
    """    card.innerHTML = '<div class="card-scene">'
      + (g.emoji ? '<div class="who-card-scene" aria-hidden="true">' + g.emoji + '</div>'
                 : '<img src="'+g.img+'" alt="'+esc(g.alt)+'" loading="lazy" />')""")
who_patch(
    """  el.innerHTML = '<img src="' + g.img + '" alt="' + esc(g.alt) + '" />'""",
    """  el.innerHTML = (g.emoji
      ? '<div class="who-card-scene big" aria-hidden="true">' + g.emoji + '</div>'
      : '<img src="' + g.img + '" alt="' + esc(g.alt) + '" />')""")
who_patch('"单人游玩：十一款游戏随便挑，分数记在右上角。"',
          '"单人游玩：十二款游戏随便挑，分数记在右上角。"')
who_patch(
    '  $("#gamePackTag").textContent = state.pack.name + " \u00b7 " + state.pack.items.length + " \u6761"',
    '  $("#gamePackTag").textContent = g.id === "whoami"\n'
    '    ? "\u72ec\u7acb\u6d3e\u5bf9\u6e38\u620f \u00b7 \u4e0d\u4f7f\u7528\u77e5\u8bc6\u5305"\n'
    '    : state.pack.name + " \u00b7 " + state.pack.items.length + " \u6761"')
who_patch("uno:gameUnoMP, werewolf:gameWerewolfMP })[g.id]();",
          "uno:gameUnoMP, werewolf:gameWerewolfMP, whoami:gameWhoAmIMP })[g.id]();")
who_patch("uno:gameUno, werewolf:gameWerewolf })[g.id]();",
          "uno:gameUno, werewolf:gameWerewolf, whoami:gameWhoAmI })[g.id]();")
who_patch(
    '  werewolf:"真人加电脑玩家一起玩：每位真人轮流接手看身份、夜里行动和投票，电脑玩家会发言推理。屠边规则，终局身份全公开。"',
    '  werewolf:"真人加电脑玩家一起玩：每位真人轮流接手看身份、夜里行动和投票，电脑玩家会发言推理。屠边规则，终局身份全公开。",\n'
    '  whoami:"2–4 人轮流交接设备：每人头顶一张自己看不见的动物牌，轮到谁谁提问或猜，交接时有遮挡屏防偷看。"')
who_patch(
    """function inviteDesc(cfg){
  var g = gameById(cfg.g), p = packByKey(cfg.p);""",
    """function inviteDesc(cfg){
  var g = gameById(cfg.g), p = packByKey(cfg.p);
  if(cfg.g === "whoami") return "猜猜我是谁 · 独立派对游戏（不使用知识包）";""")
# 邀请码异步不支持：选了 whoami 时禁用生成并说明，知识包选择隐藏
who_patch(
    """  label("选知识包");
  c.appendChild(chipRow(PACKS.map(function(p){ return {label:p.name, sub:p.tagline}; }),
    Math.max(0, PACKS.findIndex(function(p){ return p.key === invDraft.pack; })),
    function(i){ invDraft.pack = PACKS[i].key; invDraft.code = ""; invDraft.cfg = null; renderInviteSetup(); }));""",
    """  if(invDraft.game === "whoami"){
    label("知识包");
    var wp = document.createElement("p"); wp.className = "hint";
    wp.textContent = "🎭 猜猜我是谁是独立派对游戏，不使用知识包；它需要大家同桌实时轮流，邀请码异步不支持——请用单人、同屏，或「联机房间 · 真同步」开房一起玩。";
    c.appendChild(wp);
  } else {
  label("选知识包");
  c.appendChild(chipRow(PACKS.map(function(p){ return {label:p.name, sub:p.tagline}; }),
    Math.max(0, PACKS.findIndex(function(p){ return p.key === invDraft.pack; })),
    function(i){ invDraft.pack = PACKS[i].key; invDraft.code = ""; invDraft.cfg = null; renderInviteSetup(); }));
  }""")
who_patch(
    """  genRow.innerHTML = '<button class="btn rose" id="invGen">生成邀请码</button>';""",
    """  genRow.innerHTML = invDraft.game === "whoami"
    ? '<button class="btn rose" id="invGen" disabled>邀请码异步不支持这款</button>'
    : '<button class="btn rose" id="invGen">生成邀请码</button>';""")
html = html.replace("单人游玩：十一款游戏随便挑", "单人游玩：十二款游戏随便挑")
print("whoami patch ok")

# 3) 注入 CSS / 配置 / 房间层
css = open(os.path.join(ROOT, "park-src/room.css"), encoding="utf-8").read()
css += "\n" + open(os.path.join(ROOT, "park-src/theme-panel.css"), encoding="utf-8").read()
css += "\n" + open(os.path.join(ROOT, "park-src/candy.css"), encoding="utf-8").read()
css += "\n" + open(os.path.join(ROOT, "park-src/gd-fx.css"), encoding="utf-8").read()
css += "\n" + open(os.path.join(ROOT, "park-src/whoami.css"), encoding="utf-8").read()
html = html.replace("</head>", f"<style>\n{css}\n</style>\n</head>", 1)
_b64_handler = ("<script>document.addEventListener('error',function(e){var t=e.target;"
    "if(t&&t.tagName==='IMG'&&/\\.webp$/.test(t.getAttribute('src')||'')&&!t.dataset.b64){"
    "t.dataset.b64=1;var src=t.getAttribute('src');"
    "fetch(src+'.b64').then(function(r){return r.text();}).then(function(b){"
    "var bin=atob(b.trim()),arr=new Uint8Array(bin.length);"
    "for(var i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);"
    "t.src=URL.createObjectURL(new Blob([arr],{type:'image/webp'}));"
    "}).catch(function(){});}},true);</script>\n")
html = html.replace("</head>", _b64_handler + "</head>", 1)

config = open(os.path.join(ROOT, "public/config.js"), encoding="utf-8").read()
url = re.search(r"SUPABASE_URL\s*=\s*'([^']+)'", config).group(1)
key = re.search(r"SUPABASE_ANON_KEY\s*=\s*'([^']+)'", config).group(1)
assert "YOUR-" not in url and "YOUR-" not in key, "Supabase 配置还是占位符"
room_js = open(os.path.join(ROOT, "park-src/room.js"), encoding="utf-8").read()
table_js = ""
for name in ("celebrate.js", "gd-fx.js", "table-guandan-uno.js", "table-mahjong-werewolf.js", "whoami.js"):
    tp = os.path.join(ROOT, "park-src", name)
    if os.path.exists(tp):
        table_js += open(tp, encoding="utf-8").read() + "\n"
        print("table engine:", name)
inject = (
    '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"></script>\n'
    f'<script>window.PARK_SUPABASE = {{ url: "{url}", key: "{key}" }};</script>\n'
    f"<script>\n{table_js}\n{room_js}\n"
    + open(os.path.join(ROOT, "park-src/theme-panel.js"), encoding="utf-8").read()
    + "\n" + open(os.path.join(ROOT, "park-src/candy.js"), encoding="utf-8").read()
    + "\n</script>\n"
)
html = html.replace("</body>", inject + "</body>", 1)

# 4) 写 public/ 与 docs/，旧试点首页改名保留
for d in ("public", "docs"):
    base = os.path.join(ROOT, d)
    pilot = os.path.join(base, "index.html")
    esc = os.path.join(base, "escape-sync.html")
    if os.path.exists(pilot) and "联机密室" in open(pilot, encoding="utf-8").read()[:2000]:
        shutil.copyfile(pilot, esc)
        print(d, "pilot index -> escape-sync.html")
    with open(pilot, "w", encoding="utf-8") as f:
        f.write(html)
    adir = os.path.join(base, "park-assets")
    os.makedirs(adir, exist_ok=True)
    for name, b64 in assets.values():
        with open(os.path.join(adir, name + ".b64"), "w") as f:
            f.write(b64)
    refdir = os.path.join(ROOT, "park-src/ref-assets")
    for fn in os.listdir(refdir):
        shutil.copyfile(os.path.join(refdir, fn), os.path.join(adir, fn))
    print(d, "index.html", len(html), "bytes; assets", len(assets))
print("done")
