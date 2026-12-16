// 双客户端自动测试：验证建房/加入/大厅/倒计时开始、B 的机关+线索+逃脱实时同步到
// A 的进度榜、A 自己的 run 不受影响、断线重连恢复、房主转移。
// 运行：npm test（会自动在 3199 端口拉起服务器，测完关闭）
import { spawn } from 'node:child_process';
import WebSocket from 'ws';
import { PACKS } from '../src/data.js';

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
let passed = 0;
function assert(cond, label) {
  if (!cond) throw new Error(`断言失败: ${label}`);
  passed++;
  console.log(`  ✓ ${label}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Client {
  constructor(name) { this.name = name; this.state = null; this.notices = []; this.waiters = []; }
  async connect(code, token) {
    this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws?room=${code}`);
    this.ws.on('message', (data) => {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'state') {
        this.state = msg.state;
        this.waiters = this.waiters.filter((w) => !w(this.state));
      } else if (msg.type === 'notice' || msg.type === 'error') {
        this.notices.push(msg.message);
      }
    });
    await new Promise((resolve, reject) => {
      this.ws.once('open', resolve);
      this.ws.once('error', reject);
    });
    this.send({ type: 'auth', token });
    await this.waitFor((s) => s.progress.length >= 1, 'auth 后收到状态');
    return this;
  }
  send(obj) { this.ws.send(JSON.stringify(obj)); }
  waitFor(pred, label, timeoutMs = 15000) {
    if (this.state && pred(this.state)) return Promise.resolve(this.state);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${this.name} 等待超时: ${label}`)), timeoutMs);
      this.waiters.push((s) => {
        if (pred(s)) { clearTimeout(timer); resolve(s); return true; }
        return false;
      });
    });
  }
  me() { return this.state.progress.find((p) => p.playerId === this.playerId); }
  close() { try { this.ws.close(); } catch {} }
}

async function api(path, body) {
  const res = await fetch(BASE + path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${path} -> ${res.status} ${data.error || ''}`);
  return data;
}

function correctChoice(mech) {
  for (const pack of Object.values(PACKS)) {
    const q = pack.questions.find((x) => x.q === mech.q);
    if (q) return mech.options.indexOf(q.options[q.answer]);
  }
  throw new Error(`题库里找不到题目: ${mech.q}`);
}

async function main() {
  const server = spawn('node', ['server.js'], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => { serverLog += d; });
  server.stderr.on('data', (d) => { serverLog += d; });
  try {
    for (let i = 0; i < 50; i++) {
      try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {}
      await sleep(200);
    }
    console.log('== 静态与 API ==');
    const health = await (await fetch(`${BASE}/api/health`)).json();
    assert(health.ok, 'GET /api/health');
    const index = await (await fetch(`${BASE}/`)).text();
    assert(index.includes('progress-window'), '首页包含右上角进度窗口');
    assert((await fetch(`${BASE}/app.js`)).ok, 'GET /app.js');
    const meta = await (await fetch(`${BASE}/api/meta`)).json();
    assert(meta.themes.length === 5 && meta.packs.length === 3, 'meta: 5 主题 3 知识包');

    console.log('== 建房 / 加入 / 大厅 ==');
    const aCred = await api('/api/rooms', {
      nickname: '阿珍', theme: 'red-mansion', difficulty: 'easy', pack: 'english',
    });
    assert(/^[A-Z0-9]{6}$/.test(aCred.code), `房主建房得到 6 位房间码 ${aCred.code}`);
    const bCred = await api(`/api/rooms/${aCred.code}/join`, { nickname: '小明' });
    const A = await new Client('A').connect(aCred.code, aCred.token);
    A.playerId = aCred.playerId;
    const B = await new Client('B').connect(aCred.code, bCred.token);
    B.playerId = bCred.playerId;
    await A.waitFor((s) => s.progress.length === 2, 'A 看到大厅 2 人');
    assert(A.state.phase === 'lobby', '大厅阶段');
    assert(A.me().isHost && !B.me().isHost, '房主标记正确');

    console.log('== 准备 / 倒计时开始 ==');
    B.send({ type: 'ready', ready: true });
    await A.waitFor((s) => s.progress.every((p) => p.ready), '全员准备');
    A.send({ type: 'start' });
    await B.waitFor((s) => s.phase === 'countdown' || s.phase === 'racing', '进入倒计时');
    await B.waitFor((s) => s.phase === 'racing' && s.run, '倒计时结束正式开始', 8000);
    assert(B.state.run.lock.digits === 3, '简单档密码 3 位');
    assert(B.state.run.mechanisms.length === 4, '简单档 4 个机关');
    const aRoomLabels = JSON.stringify(A.state.run.rooms.map((r) => r.hotspots.map((h) => h.label)));
    const bRoomLabels = JSON.stringify(B.state.run.rooms.map((r) => r.hotspots.map((h) => h.label)));
    assert(aRoomLabels === bRoomLabels, '同种子：两边房间/热点布局一致');

    console.log('== B 独立闯关，A 进度榜实时同步 ==');
    let sawMechSync = false;
    let sawClueSync = false;
    for (let ri = 0; ri < B.state.run.rooms.length; ri++) {
      B.send({ type: 'move', roomIdx: ri });
      await B.waitFor((s) => s.run.currentRoomIdx === ri, `B 移动到房间 ${ri}`);
      for (const spot of [...B.state.run.rooms[ri].hotspots]) {
        const fresh = B.state.run.rooms[ri].hotspots.find((h) => h.id === spot.id);
        if (fresh.discovered) continue;
        B.send({ type: 'explore', hotspotId: spot.id });
        await B.waitFor(
          (s) => s.run.rooms[ri].hotspots.find((h) => h.id === spot.id)?.discovered,
          `B 探索 ${spot.label}`,
        );
        const active = B.state.run.mechanisms.find((m) => m.id === B.state.run.activeMechanismId);
        if (active) {
          B.send({ type: 'answer', mechanismId: active.id, choice: correctChoice(active) });
          await B.waitFor(
            (s) => s.run.mechanisms.find((m) => m.id === active.id)?.solved,
            'B 解开机关',
          );
          await A.waitFor(
            (s) => s.progress.find((p) => p.playerId === B.playerId).mechSolved >= 1,
            'A 进度榜看到 B 解机关',
          );
          sawMechSync = true;
        }
        if (B.state.run.clues.length >= 1 && !sawClueSync) {
          await A.waitFor(
            (s) => s.progress.find((p) => p.playerId === B.playerId).cluesFound >= 1,
            'A 进度榜看到 B 找到线索',
          );
          sawClueSync = true;
        }
      }
    }
    assert(sawMechSync, 'B 解机关实时同步到 A 的进度榜');
    assert(sawClueSync, 'B 找线索实时同步到 A 的进度榜');
    assert(B.state.run.mechanisms.every((m) => m.solved), 'B 机关全部解开');
    assert(B.state.run.clues.length === 3, 'B 线索集齐 3 条');
    const aSelf = A.state.progress.find((p) => p.playerId === A.playerId);
    assert(aSelf.mechSolved === 0 && aSelf.cluesFound === 0 && aSelf.score === 0,
      'A 自己的 run 不受 B 影响（机关/线索/分数均为 0）');

    console.log('== 密码锁限流与逃脱同步 ==');
    const password = [...B.state.run.clues].sort((x, y) => x.pos - y.pos).map((c) => c.digit).join('');
    const wrong = password === '000' ? '111' : '000';
    const scoreBefore = B.state.run.score;
    B.send({ type: 'password', code: wrong });
    await B.waitFor((s) => s.run.score === scoreBefore - 20, '密码输错扣 20 分');
    assert(true, '密码输错扣分（限流计数生效）');
    B.send({ type: 'password', code: password });
    await B.waitFor((s) => !!s.run.finishedAt, 'B 输入正确密码逃脱');
    await A.waitFor(
      (s) => s.progress.find((p) => p.playerId === B.playerId).finished,
      'A 进度榜看到 B 已逃脱',
    );
    const bOnA = A.state.progress.find((p) => p.playerId === B.playerId);
    assert(bOnA.rank === 1 && bOnA.finishTimeSec != null, 'B 在 A 的榜上排第 1 且有用时');
    assert(A.state.feed.some((f) => f.kind === 'finish'), 'A 收到 B 逃脱的动态');

    console.log('== 重连恢复 / 房主转移 ==');
    B.close();
    await sleep(400);
    const rejoin = await api(`/api/rooms/${aCred.code}/join`, { token: bCred.token });
    assert(rejoin.reconnected && rejoin.playerId === B.playerId, 'HTTP token 重连找回身份');
    const B2 = await new Client('B2').connect(aCred.code, bCred.token);
    B2.playerId = bCred.playerId;
    await B2.waitFor((s) => !!s.run?.finishedAt, '重连后恢复自己的逃脱状态');
    assert(B2.state.progress.length === 2, '重连后进度榜完整');
    A.close();
    await B2.waitFor(
      (s) => s.progress.find((p) => p.playerId === B.playerId).isHost,
      '房主离线后 B 成为新房主',
    );
    assert(true, '房主转移成功');
    B2.close();

    console.log(`\n全部 ${passed} 项断言通过 ✅`);
  } catch (err) {
    console.error('\n测试失败:', err.message);
    console.error('--- server log ---\n' + serverLog);
    process.exitCode = 1;
  } finally {
    server.kill();
  }
}
main();
