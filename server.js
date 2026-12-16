// 知识游戏乐园 · 异设备进度同步试点（Render Free 单服务版）
// 一个 Node 进程同时提供：静态页面、建房/加入 API、WebSocket 实时进度广播。
// 房间状态只存在内存里：实例重启/休眠后房间会消失（免费版的已知取舍，见 README）。
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { Room } from './src/room.js';
import { DIFFICULTIES, THEMES, PACKS } from './src/data.js';

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'public');
const rooms = new Map(); // code -> Room

const CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // 去掉易混淆字符
function roomCode() {
  return Array.from({ length: 6 }, () => CODE_CHARS[randomInt(CODE_CHARS.length)]).join('');
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res, obj, status = 200) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) throw new Error('body too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname.slice(1));
  const filePath = normalize(join(PUBLIC_DIR, rel));
  if (!filePath.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end('forbidden'); }
  try {
    const data = await readFile(filePath);
    const ext = extname(filePath).toLowerCase();
    res.writeHead(200, {
      'content-type': MIME[ext] || 'application/octet-stream',
      // 图片缓存一天省流量；页面与脚本不缓存，保证更新即时生效
      'cache-control': ['.webp', '.png', '.jpg'].includes(ext)
        ? 'public, max-age=86400'
        : 'no-cache',
      'x-content-type-options': 'nosniff',
    });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    if (url.pathname === '/api/health') {
      return sendJson(res, { ok: true, service: 'knowledge-park-sync', rooms: rooms.size });
    }
    if (url.pathname === '/api/meta') {
      return sendJson(res, {
        themes: Object.values(THEMES).map((t) => ({
          id: t.id, name: t.name, emoji: t.emoji, intro: t.intro, image: t.rooms[0].image,
        })),
        difficulties: Object.values(DIFFICULTIES).map((d) => ({
          id: d.id, name: d.name, mechanisms: d.mechanisms,
          passwordDigits: d.passwordDigits, hints: d.hints,
        })),
        packs: Object.values(PACKS).map((p) => ({ id: p.id, name: p.name, emoji: p.emoji })),
      });
    }
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
      const body = await readJsonBody(req);
      for (let attempt = 0; attempt < 8; attempt++) {
        const code = roomCode();
        if (rooms.has(code)) continue;
        const room = new Room(code, body);
        rooms.set(code, room);
        return sendJson(res, { code, ...room.hostCredentials });
      }
      return sendJson(res, { error: '创建房间失败，请重试' }, 500);
    }
    const joinMatch = url.pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{6})\/join$/);
    if (joinMatch && req.method === 'POST') {
      const room = rooms.get(joinMatch[1].toUpperCase());
      if (!room) return sendJson(res, { error: '房间不存在或已过期' }, 404);
      const { status, body } = room.join(await readJsonBody(req));
      return sendJson(res, body, status);
    }
    if (req.method === 'GET') return serveStatic(req, res, url.pathname);
    res.writeHead(405); res.end('method not allowed');
  } catch {
    return sendJson(res, { error: '服务器开小差了，请重试' }, 500);
  }
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const code = (url.searchParams.get('room') || '').toUpperCase();
  const room = /^[A-Z0-9]{6}$/.test(code) ? rooms.get(code) : null;
  if (!room) {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    room.attach(ws);
    ws.on('message', (data) => room.handleMessage(ws, data.toString()));
    ws.on('close', () => room.detach(ws));
    ws.on('error', () => room.detach(ws));
  });
});

// 心跳：清掉僵尸连接；同时清理过期房间（2 小时无活动 / 结束后 30 分钟）
const sweeper = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { try { ws.terminate(); } catch {} continue; }
    ws.isAlive = false;
    try { ws.ping(); } catch {}
  }
  for (const [code, room] of rooms) {
    if (room.expired()) { room.closeAll(); rooms.delete(code); }
  }
}, 30000);
sweeper.unref();

server.listen(PORT, '0.0.0.0', () => {
  console.log(`knowledge-park-sync listening on :${PORT}`);
});
