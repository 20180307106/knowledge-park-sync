# 知识游戏乐园 · 异设备进度同步试点（Netlify + Supabase 免绑卡版）

Phase 1 玩法：**异设备不同步玩法 + 右上角进度同步窗口**。

- 房主设置密室主题 / 难度 / 知识包，生成邀请链接和 6 位房间码；
  邀请链接里编码了本局设置和种子，朋友点开填昵称即可进房，
  只输房间码也能加入（设置靠房间内同步拿到）；
- 2–6 位玩家在各自设备加入大厅，准备后房主开始，3 秒倒计时同时出发；
- 每人玩自己独立的一局：同一种子保证同一套题目、同一密码、同一热点分配，
  操作互不影响；
- 右上角悬浮进度窗口（可折叠）实时同步所有人的昵称、颜色、在线状态、
  当前房间、机关进度、线索数、分数、用时、是否逃脱和实时排名，
  有人解开机关 / 找到线索 / 逃脱时会弹小提示；
- 刷新可重连回自己的局（进度保存在本机浏览器）；房主离线自动转移；
  终局排名、房主再来一局、快捷短语、队伍动态、线索本、背包都齐。

## 架构（为什么不用绑卡）

之前试过 Render 免费版，但它要求绑银行卡验证身份，所以换成两个都免绑卡的免费服务：

- **Netlify Free（免费）**：托管静态网页；
- **Supabase Realtime（免费）**：只用 Broadcast + Presence 做房间实时同步，
  不建数据库表、不存玩家数据。

游戏逻辑全部在浏览器里（`public/game.js` + `public/sync.js`）。
**诚实说明**：没有服务器权威，答案和密码在客户端代码里，进度由客户端上报——
朋友间玩没问题，但不防作弊。只收集昵称，不收集其他个人信息。
房间没有服务器存档：所有人离开后房间就不存在了，邀请链接创建 2 小时后过期，
重新开一局即可。

## 上线步骤（房主做一次，约 10 分钟）

### 1. 开通 Supabase（免费，不用绑卡）

1. 打开 https://supabase.com ，点 **Start your project**，用 GitHub 账号登录；
2. **New project**：名字随便填（如 `knowledge-park`），
   Region 选 **Singapore**，Plan 选 **Free**；
3. 设置一个数据库密码并自己保存好（本试点其实用不到数据库，
   但建项目时必须设；不要把这个密码发给任何人或写进代码）；
4. 等项目创建完成（约 1–2 分钟），进 **Settings → API**，复制两个值：
   - **Project URL**（形如 `https://xxxx.supabase.co`）
   - **anon / publishable key**（公开密钥，可以放在网页里；
     千万不要复制 `service_role` key）
5. 把这两个值填进仓库的 `public/config.js`（替换占位符），提交推送。

### 2. 部署到 Netlify（免费，不用绑卡）

1. 打开 https://app.netlify.com/signup ，用 GitHub 账号注册/登录（Free 免费计划）；
2. **Add new project → Import an existing project**，选 GitHub 仓库 `knowledge-park-sync`；
3. 其余保持默认（仓库里的 `netlify.toml`
   已写好构建命令和发布目录），点 **Deploy**；
4. 部署完成后得到一个 `https://xxxx.netlify.app` 链接，
   这就是发给朋友的乐园链接。之后每次推送代码都会自动重新部署。

### 3. 玩

打开链接 → 创建房间 → 复制邀请链接发给朋友 → 朋友在各自手机打开、
填昵称进大厅 → 全员准备 → 房主开始。

## 免费额度与注意事项

- **Supabase Free**：Realtime 同时在线连接上限 200、每月 200 万条消息，
  朋友局远用不完。**项目连续 1 周没人用会被自动暂停**，这时联机会连不上；
  恢复方法：登录 Supabase 控制台打开该项目，点 **Restore project**，
  等一两分钟即可（数据本来就不存，恢复后照常玩）。
  建议约朋友玩之前，房主先打开乐园链接建个房试一下能不能连上。
- **Netlify Free**：免费，每月 300 credits 硬上限、不会自动扣费；
  本试点页面加图片约 2.4MB，朋友局远低于上限。
- 两边都不需要绑银行卡；如果页面要求绑卡，说明选错了付费计划，
  退回选 Free。

## 本地开发

```bash
npm start   # 解码图片并在 http://localhost:3000 预览
npm test    # 双客户端模拟测试（内存假通道，不联网）
```

没填 Supabase 配置时，页面会显示配置说明，并提供「本地演示」：
一位模拟玩家陪你跑完整局，方便预览界面和玩法。

图片在仓库里以 base64 文本存放（`public/assets/**/*.webp.b64`，
因为代码推送通道只支持文本），构建时由 `scripts/decode-assets.mjs`
解码回 `.webp`（Netlify 的 buildCommand 已自动执行）。

## 结构

```
public/index.html   页面
public/app.js       界面渲染与交互（含本地演示模拟玩家）
public/game.js      游戏核心逻辑（种子布局/机关/线索/密码/计分/排名）
public/sync.js      房间同步层（Supabase Broadcast+Presence / 假通道）
public/data.js      五主题、四难度、三知识包题库
public/config.js    Supabase 配置（填 Project URL + anon key）
public/assets/      场景与角色图片（.webp.b64 文本存放）
netlify.toml        Netlify 构建配置
test/two-client.mjs 双客户端模拟测试
legacy-render/      旧 Render 版（需绑卡，已停用，仅留档）
```

Phase 2 若要升级为全共享状态同步（大家操作同一局），把每人一份 run
合并为一份 shared run 并通过 broadcast 同步操作即可，大厅/邀请/进度层不用重写。

## 联机乐园（十一款）

首页 `index.html` 是游客版十一款游戏的联机版：单人 / 同屏多人 / 邀请码异步 /
**联机房间（真同步）**。联机房间里房主选游戏建房、发邀请链接，朋友各自设备进
大厅准备后一起开始；掼蛋、麻将、UNO、狼人杀是真人同桌同一局（房主权威 +
种子 + 动作日志重演，空位电脑补），其余游戏同种子各自玩、右上角实时进度窗。
原来的联机密室试点保留在 `escape-sync.html`。

构建：`python3 scripts/build-park.py`（从游客版单文件 HTML 生成 public/ 与 docs/
双份，图片抽为 park-assets/*.webp.b64 运行时解码）。房间层源码在 `park-src/`。
本地验证：`node test/park-room.mjs`、`node test/park-table-all.mjs`
（双页面假通道；真 Supabase 大厅同步此前已验证）。
