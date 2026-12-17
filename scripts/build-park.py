#!/usr/bin/env python3
"""把游客版单文件 HTML 改造成联机版站点：
- 48 处内联图片去重抽成 park-assets/*.webp.b64（文本通道可推送），
  页面运行时 img 加载失败自动 fetch .b64 解码（与密室试点同一机制）；
- 注入联机房间层 park-src/room.js + room.css + Supabase CDN + 公开配置；
- 旧联机密室试点首页保留为 escape-sync.html；
- 输出 public/ 与 docs/ 双份（docs 为 GitHub Pages 发布目录）。
用法: python3 scripts/build-park.py [游客版HTML路径]
"""
import hashlib, os, re, shutil, sys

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

# 3) 注入 CSS / 配置 / 房间层
css = open(os.path.join(ROOT, "park-src/room.css"), encoding="utf-8").read()
html = html.replace("</head>", f"<style>\n{css}\n</style>\n</head>", 1)

config = open(os.path.join(ROOT, "public/config.js"), encoding="utf-8").read()
url = re.search(r"SUPABASE_URL\s*=\s*'([^']+)'", config).group(1)
key = re.search(r"SUPABASE_ANON_KEY\s*=\s*'([^']+)'", config).group(1)
assert "YOUR-" not in url and "YOUR-" not in key, "Supabase 配置还是占位符"
room_js = open(os.path.join(ROOT, "park-src/room.js"), encoding="utf-8").read()
table_js = ""
for name in ("table-guandan-uno.js", "table-mahjong-werewolf.js"):
    tp = os.path.join(ROOT, "park-src", name)
    if os.path.exists(tp):
        table_js += open(tp, encoding="utf-8").read() + "\n"
        print("table engine:", name)
inject = (
    '<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.min.js"></script>\n'
    f'<script>window.PARK_SUPABASE = {{ url: "{url}", key: "{key}" }};</script>\n'
    # 图片 .b64 运行时解码兜底（GitHub Pages 上只有 .b64 文本文件）
    "<script>document.addEventListener('error',function(e){var t=e.target;"
    "if(t&&t.tagName==='IMG'&&/\\.webp$/.test(t.getAttribute('src')||'')&&!t.dataset.b64){"
    "t.dataset.b64=1;var src=t.getAttribute('src');"
    "fetch(src+'.b64').then(function(r){return r.text();}).then(function(b){"
    "var bin=atob(b.trim()),arr=new Uint8Array(bin.length);"
    "for(var i=0;i<bin.length;i++)arr[i]=bin.charCodeAt(i);"
    "t.src=URL.createObjectURL(new Blob([arr],{type:'image/webp'}));"
    "}).catch(function(){});}},true);</script>\n"
    f"<script>\n{table_js}\n{room_js}\n</script>\n"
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
    print(d, "index.html", len(html), "bytes; assets", len(assets))
print("done")
