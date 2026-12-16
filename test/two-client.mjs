// 双客户端模拟测试：用内存 FakeBus 冒充 Supabase channel，验证建房/加入/
// 准备/开始/同种子同布局/B 进展实时到 A 且 A 不受影响/密码扣分/逃脱排名/
// 再来一局/房主转移/迟到者状态同步。
import assert from 'node:assert';
import { RoomClient, FakeBus } from '../public/sync.js';
import { encodeRoomConfig, decodeRoomConfig } from '../public/game.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let passed = 0;
const check = (name, cond) => { assert.ok(cond, name); passed++; console.log(`  ✓ ${name}`); };

const bus = new FakeBus();
const settings = { theme: 'hospital', difficulty: 'easy', pack: 'english' };
const hostMe = { id: 'host00000001', nickname: '阿珍', joinedAt: 1000 };
const config = { settings, seed: 424242, hostId: hostMe.id, createdAt: Date.now() };

const round = decodeRoomConfig(encodeRoomConfig(config));
check('邀请链接配置编解码一致', round.seed === config.seed && round.settings.theme === 'hospital');

const toastsA = [];
const A = new RoomClient({
  transport: bus.transport(), code: 'ABC123', me: hostMe, config, isCreator: true,
  onToast: (t) => toastsA.push(t),
});
await A.join();
check('房主建房进入大厅', A.viewState().phase === 'lobby' && A.isHost);

const B = new RoomClient({
  transport: bus.transport(), code: 'ABC123',
  me: { id: 'guest0000002', nickname: '小明', joinedAt: 2000 }, config: null,
});
await B.join();
await sleep(50);
check('B 凭房间码同步到房间设置', B.config?.settings.theme === 'hospital' && B.config.seed === 424242);
check('A 大厅看到 B 在场', A.board().some((p) => p.nickname === '小明' && p.connected));
check('B 看到房主标记', B.board().find((p) => p.playerId === hostMe.id)?.isHost);

B.setReady(true);
await sleep(50);
check('A 看到 B 已准备', A.board().find((p) => p.playerId === B.me.id)?.ready === true);
check('非房主不能开始', !!B.startRace(false).error);
check('房主开始比赛', !A.startRace(false).error && A.phase === 'racing');
await sleep(50);
check('B 收到开始并生成自己的 run', B.phase === 'racing' && !!B.run);
check('倒计时阶段显示', A.viewState().phase === 'countdown');

const layout = (run) => JSON.stringify({
  pw: run.password,
  spots: run.rooms.flatMap((r) => r.hotspots.map((h) => h.kind)),
  qs: run.mechanisms.map((m) => [m.q, m.options, m.correct]),
});
check('同种子同密码/同热点/同题同选项', layout(A.run) === layout(B.run));
check('独立 run 对象互不共享', A.run !== B.run);

A.startsAt = Date.now() - 1000; B.startsAt = A.startsAt;

function solveOne(client) {
  const run = client.run;
  const spot = run.rooms.flatMap((r, ri) => r.hotspots.map((h) => ({ h, ri })))
    .find(({ h }) => h.kind === 'mechanism' && !h.discovered);
  if (run.currentRoomIdx !== spot.ri) client.act({ type: 'move', roomIdx: spot.ri });
  client.act({ type: 'explore', hotspotId: spot.h.id });
  const mech = run.mechanisms.find((m) => m.id === run.activeMechanismId);
  return client.act({ type: 'answer', mechanismId: mech.id, choice: mech.correct });
}
function findClue(client) {
  const run = client.run;
  const spot = run.rooms.flatMap((r, ri) => r.hotspots.map((h) => ({ h, ri })))
    .find(({ h }) => h.kind === 'clue' && !h.discovered);
  if (run.currentRoomIdx !== spot.ri) client.act({ type: 'move', roomIdx: spot.ri });
  return client.act({ type: 'explore', hotspotId: spot.h.id });
}
solveOne(B); findClue(B);
await sleep(50);
const bOnA = A.board().find((p) => p.playerId === B.me.id);
check('B 解机关+找线索实时同步到 A 进度榜', bOnA.mechSolved === 1 && bOnA.cluesFound === 1 && bOnA.score > 0);
const aOnA = A.board().find((p) => p.playerId === A.me.id);
check('A 自己的机关/线索/分数保持 0 不受影响', aOnA.mechSolved === 0 && aOnA.cluesFound === 0 && aOnA.score === 0);
check('A 收到 B 进展小提示', toastsA.some((t) => t.includes('小明')));

while (B.run.mechanisms.some((m) => !m.solved)) solveOne(B);
while (B.run.clues.length < B.run.password.length) findClue(B);
const scoreBefore = B.run.score;
const wrong = String((Number(B.run.password[0]) + 1) % 10) + B.run.password.slice(1);
B.act({ type: 'password', code: wrong });
check('密码输错扣 20 分', B.run.score === scoreBefore - 20);
B.act({ type: 'password', code: B.run.password });
await sleep(50);
const boardA = A.board();
check('B 逃脱后在 A 榜上排第 1 且有用时', boardA[0].playerId === B.me.id && boardA[0].finished && boardA[0].finishTimeSec != null);
check('A 动态里有 B 逃脱记录', A.feedLog.some((f) => f.kind === 'finish' && f.text.includes('小明')));

while (A.run.mechanisms.some((m) => !m.solved)) solveOne(A);
while (A.run.clues.length < A.run.password.length) findClue(A);
A.act({ type: 'password', code: A.run.password });
await sleep(50);
check('全员逃脱后进入 finished', A.phase === 'finished' && B.phase === 'finished');
check('终局排名按用时升序', A.board()[0].finishTimeSec <= A.board()[1].finishTimeSec);

const oldSeed = A.seed;
A.startRace(true);
await sleep(50);
check('再来一局换新种子且 B 同步', A.seed !== oldSeed && B.seed === A.seed && B.phase === 'racing' && !B.run.finishedAt);
check('新局同种子布局仍一致', layout(A.run) === layout(B.run));

await A.leave();
await sleep(50);
check('房主离线后 B 成为新房主', B.isHost === true);
check('B 榜上 A 显示离线', B.board().find((p) => p.playerId === A.me.id)?.connected === false);

const C = new RoomClient({
  transport: bus.transport(), code: 'ABC123',
  me: { id: 'guest0000003', nickname: '阿蓝', joinedAt: 3000 },
  config: { ...config, seed: B.seed },
});
await C.join();
await sleep(700);
check('迟到者同步到 racing 阶段与进度榜', C.phase === 'racing' && C.board().length >= 2);

console.log(`\n全部 ${passed} 项断言通过 ✅`);
process.exit(0);
