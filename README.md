# 知识游戏乐园 · 异设备进度同步试点（Render Free 版）

Phase 1 玩法：**异设备不同步玩法 + 右上角进度同步窗口**。

- 房主设置密室主题 / 难度 / 知识包，生成邀请链接和 6 位房间码；
- 2–6 位玩家在各自设备打开链接加入大厅，准备后房主开始，3 秒倒计时同时出发；
- 每人玩自己独立的一局：同一种子保证同一套题目、同一密码、同一热点分配，
  操作互不影响；
- 右上角悬浮进度窗口（可折叠）通过 WebSocket 实时同步所有人的昵称、在线状态、
  当前房间、机关进度、线索数、分数、用时、是否逃脱和实时排名，
  有人解开机关 / 找到线索 / 逃脱时会弹小提示；
- 进度由服务器根据校验过的操作计算，客户端不能伪造；正确答案不下发到客户端；
- 刷新或断线可用本地保存的 token 重连回自己的局和进度榜；房主离线自动转移。

单个 Node.js 服务同时提供静态页面、建房/加入 API 和 WebSocket，监听 `process.env.PORT`，
唯一依赖是 `ws`。房间状态只存在内存里。

## 本地运行

```bash
npm install
npm start          # http://localhost:3000
npm test           # 双客户端自动测试（自带拉起 3199 端口服务器）
```

## 部署到 Render Free

### 路线一：GitHub + Blueprint（推荐）

1. 把本目录推到一个 GitHub 仓库（仓库根目录就是本目录，
   包含 `render.yaml`、`package.json`、`server.js`）。
2. 登录 Render，点 **New → Blueprint**，选择该仓库。
3. Render 读取 `render.yaml`，预览将创建的 `knowledge-park-sync` Web Service
   （Node、Free 计划、新加坡区域、健康检查 `/api/health`），确认后 Apply。
4. 等部署完成，打开服务页面给出的 `https://knowledge-park-sync.onrender.com`
   形式的链接（名字被占用时 Render 会加后缀，以控制台显示为准），
   访问 `/api/health` 应返回 `{"ok":true,...}`。
5. 之后每次推送到默认分支都会自动重新部署（`autoDeploy: true`）。

### 路线二：GitHub + 手动建 Web Service

1. Render 里点 **New → Web Service**，连接 GitHub 仓库。
2. 设置：Runtime `Node`，Region `Singapore`，Plan `Free`，
   Build Command `npm install`，Start Command `npm start`，
   Health Check Path `/api/health`。
3. 环境变量加 `NODE_VERSION=20`（可选，`package.json` 已声明 `node >= 18`）。
4. Create Web Service，等部署完成打开给出的链接。

### 路线三：Docker

仓库里带 `Dockerfile`（node:20-alpine，只装生产依赖）。
在 Render 建 Web Service 时 Runtime 选 `Docker`，指向该仓库即可；
或把镜像推到公开镜像仓库后用 “Deploy an existing image”。
容器通过 `npm start` 启动，自动监听 Render 注入的 `PORT`，不要写死端口。

### 路线四：Render API（需要 API key）

适合以后由程序自动建服务。先在 Render 的 **Account Settings → API Keys**
创建一个 key（不要提交到仓库、不要发到聊天里），再拿到 Workspace ID（ownerId），
然后调用创建服务接口。**务必显式写 `"plan": "free"`**，并在响应里核对
实际 plan 是 free 再继续；如果接口拒绝免费计划或返回付费计划，停下来改走
路线一的控制台 Blueprint，不要直接接受付费。

```bash
export RENDER_API_KEY='...'        # 本地环境变量，不要写进文件
export RENDER_OWNER_ID='tea-...'   # Workspace Settings 里的 Workspace ID
export GITHUB_REPO='https://github.com/你的用户名/你的仓库'

curl -s -X POST https://api.render.com/v1/services \
  -H "Authorization: Bearer $RENDER_API_KEY" \
  -H "Content-Type: application/json" \
  -d "{
    \"type\": \"web_service\",
    \"name\": \"knowledge-park-sync\",
    \"ownerId\": \"$RENDER_OWNER_ID\",
    \"repo\": \"$GITHUB_REPO\",
    \"branch\": \"main\",
    \"autoDeploy\": \"yes\",
    \"envVars\": [{\"key\": \"NODE_VERSION\", \"value\": \"20\"}],
    \"serviceDetails\": {
      \"runtime\": \"node\",
      \"plan\": \"free\",
      \"region\": \"singapore\",
      \"healthCheckPath\": \"/api/health\",
      \"envSpecificDetails\": {
        \"buildCommand\": \"npm install\",
        \"startCommand\": \"npm start\"
      }
    }
  }"
```

## Render Free 的已知限制（重要）

- **15 分钟无访问会休眠**，下次打开要等约 1 分钟唤醒（页面可能先白屏/转圈）。
  约朋友玩之前，房主先自己打开链接把服务唤醒，再发邀请。
- **房间状态在内存里**：实例休眠、重启或重新部署后，所有房间和进行中的比赛都会消失，
  旧邀请链接失效，需要重新建房。比赛进行中只要有人在玩就有流量，不会休眠。
- 免费额度：每月 750 实例小时、5 GB 带宽、512 MB 内存 / 0.5 CPU。
  本试点页面加图片约 2.1 MB，图片带一天缓存，正常朋友局远低于带宽上限。
- 文件系统是临时的，本试点不写任何文件，没有影响。
- 只收集昵称，不收集其他个人信息；房间 2 小时无活动自动清理，
  比赛结束后 30 分钟清理。

## 结构

```
server.js          HTTP 静态托管 + API + WebSocket 入口
src/room.js        房间逻辑：大厅、倒计时、独立 run、服务器校验、进度广播、重连
src/data.js        五主题（各 4 间房）、四档难度、三知识包题库
public/            页面、样式、客户端脚本、场景与角色图片
test/two-client.mjs 双客户端自动测试
render.yaml        Render Blueprint
Dockerfile         Docker 部署路线
```

Phase 2 若要升级为全共享状态同步（大家操作同一局），把 `src/room.js` 里的
每人一份 `runs` 合并为一份 shared run 即可，房间/大厅/邀请/重连/进度广播层不用重写。
