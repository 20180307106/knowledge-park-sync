/* 掼蛋单局结算庆祝：头游烟火+庆祝乐，末游嘘声+滑稽乐，二/三游小星星。
   纯 Canvas + WebAudio 合成，不依赖外部音频；各端按自己名次播放。
   ParkCelebrate(place) place=1..4；静音开关记住选择（localStorage）。 */
(function(root){
"use strict";
var KEY = "park-celebrate-muted";
var audioCtx = null, overlay = null, rafId = 0, endTimer = 0;
function muted(){
  try { return localStorage.getItem(KEY) === "1"; } catch(e){ return false; }
}
function setMuted(v){
  try { localStorage.setItem(KEY, v ? "1" : "0"); } catch(e){}
}
function ctx(){
  if(!audioCtx){
    var AC = root.AudioContext || root.webkitAudioContext;
    if(!AC) return null;
    audioCtx = new AC();
  }
  if(audioCtx.state === "suspended") audioCtx.resume();
  return audioCtx;
}
function tone(freq, t0, dur, type, vol, slideTo){
  var ac = ctx(); if(!ac) return;
  var o = ac.createOscillator(), g = ac.createGain();
  o.type = type || "triangle";
  o.frequency.setValueAtTime(freq, t0);
  if(slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol || 0.16, t0 + 0.03);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(ac.destination);
  o.start(t0); o.stop(t0 + dur + 0.05);
}
function noiseBurst(t0, dur, vol, freq){
  var ac = ctx(); if(!ac) return;
  var len = Math.max(1, Math.floor(ac.sampleRate * dur));
  var buf = ac.createBuffer(1, len, ac.sampleRate);
  var data = buf.getChannelData(0);
  for(var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  var src = ac.createBufferSource(); src.buffer = buf;
  var f = ac.createBiquadFilter(); f.type = "bandpass";
  f.frequency.value = freq || 1800; f.Q.value = 0.8;
  var g = ac.createGain(); g.gain.value = vol || 0.12;
  src.connect(f); f.connect(g); g.connect(ac.destination);
  src.start(t0);
}
function playSound(place){
  if(muted()) return;
  var ac = ctx(); if(!ac) return;
  var t = ac.currentTime + 0.05;
  if(place === 1){
    /* 庆祝号角琶音 + 烟花爆响 */
    [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5].forEach(function(f, i){
      tone(f, t + i * 0.16, 0.42, "triangle", 0.18);
      tone(f / 2, t + i * 0.16, 0.42, "sine", 0.08);
    });
    tone(1318.5, t + 1.0, 0.8, "triangle", 0.16);
    for(var i = 0; i < 5; i++) noiseBurst(t + 0.2 + i * 0.55, 0.35, 0.10, 900 + i * 300);
  } else if(place === 4){
    /* wah-wah 滑稽下行 + 嘘声噪声 */
    [392, 370, 349, 311].forEach(function(f, i){
      tone(f, t + i * 0.42, 0.4, "sawtooth", 0.07, f * 0.94);
    });
    tone(233, t + 1.7, 0.9, "sawtooth", 0.08, 196);
    for(var j = 0; j < 3; j++) noiseBurst(t + 0.15 + j * 0.7, 0.55, 0.05, 5200);
  } else {
    /* 二/三游：小掌声 + 轻快两音 */
    for(var k = 0; k < 6; k++) noiseBurst(t + k * 0.13, 0.09, 0.07, 1600);
    tone(659.25, t + 0.1, 0.3, "triangle", 0.12);
    tone(783.99, t + 0.32, 0.45, "triangle", 0.12);
  }
}
function cleanup(){
  if(rafId) cancelAnimationFrame(rafId);
  rafId = 0;
  clearTimeout(endTimer);
  if(overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  overlay = null;
}
root.ParkCelebrate = function(place){
  if(!(place >= 1 && place <= 4) || typeof document === "undefined") return;
  cleanup();
  playSound(place);
  var wrap = document.createElement("div");
  wrap.setAttribute("data-park-celebrate", String(place));
  wrap.style.cssText = "position:fixed;inset:0;z-index:9998;pointer-events:none;"
    + "overflow:hidden;";
  var canvas = document.createElement("canvas");
  canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;";
  wrap.appendChild(canvas);
  var label = document.createElement("div");
  label.style.cssText = "position:absolute;top:12%;left:0;right:0;text-align:center;"
    + "font-size:clamp(26px,7vw,46px);font-weight:900;pointer-events:none;"
    + "text-shadow:0 2px 12px rgba(0,0,0,.35);";
  label.textContent = place === 1 ? "🎆 头游！太厉害了！"
    : place === 4 ? "👎 末游…嘘——下局打回来！"
    : place === 2 ? "🥈 二游，不错哦！" : "🥉 三游，继续加油！";
  label.style.color = place === 4 ? "#5b6b7a" : "#d97706";
  wrap.appendChild(label);
  if(place === 4){
    for(var i = 0; i < 7; i++){
      var boo = document.createElement("div");
      boo.textContent = i % 3 === 2 ? "👎" : "嘘——";
      boo.style.cssText = "position:absolute;font-weight:800;color:#7a8a99;"
        + "font-size:" + (18 + (i % 3) * 8) + "px;left:" + (6 + i * 13) + "%;"
        + "top:" + (22 + (i % 4) * 13) + "%;transform:rotate("
        + ((i % 2 ? -1 : 1) * 8) + "deg);";
      wrap.appendChild(boo);
    }
  }
  var btns = document.createElement("div");
  btns.style.cssText = "position:absolute;top:10px;right:10px;display:flex;gap:8px;"
    + "pointer-events:auto;";
  function mkBtn(text, fn){
    var b = document.createElement("button");
    b.type = "button"; b.textContent = text;
    b.style.cssText = "cursor:pointer;border-radius:999px;padding:7px 14px;"
      + "border:1px solid rgba(0,0,0,.2);background:rgba(255,255,255,.92);"
      + "color:#333;font-size:14px;";
    b.onclick = fn;
    return b;
  }
  btns.appendChild(mkBtn(muted() ? "🔇 已静音" : "🔊 声音开", function(){
    setMuted(!muted());
    this.textContent = muted() ? "🔇 已静音" : "🔊 声音开";
    if(!muted()) playSound(place);
  }));
  btns.appendChild(mkBtn("跳过", cleanup));
  wrap.appendChild(btns);
  document.body.appendChild(wrap);
  overlay = wrap;

  var dpr = Math.min(2, root.devicePixelRatio || 1);
  var W = root.innerWidth, H = root.innerHeight;
  canvas.width = W * dpr; canvas.height = H * dpr;
  var g = canvas.getContext("2d");
  g.scale(dpr, dpr);
  var parts = [], rockets = [], drops = [], stars = [];
  var colors = ["#f59e0b", "#ef4444", "#3b82f6", "#22c55e", "#a855f7", "#ec4899"];
  var start = performance.now();
  var dur = place === 1 ? 4200 : place === 4 ? 3400 : 2400;
  function burst(x, y){
    var c = colors[Math.floor(Math.random() * colors.length)];
    for(var i = 0; i < 70; i++){
      var a = Math.random() * Math.PI * 2, v = 1.5 + Math.random() * 4.2;
      parts.push({ x:x, y:y, vx:Math.cos(a) * v, vy:Math.sin(a) * v,
        life:1, decay:0.008 + Math.random() * 0.012, c:c,
        r:1.6 + Math.random() * 2.2 });
    }
  }
  if(place === 4){
    for(var d = 0; d < 110; d++)
      drops.push({ x:Math.random() * W, y:Math.random() * H,
        v:5 + Math.random() * 6, l:10 + Math.random() * 14 });
  }
  if(place === 2 || place === 3){
    for(var s2 = 0; s2 < 36; s2++)
      stars.push({ x:Math.random() * W, y:H + Math.random() * 80,
        v:1 + Math.random() * 2, r:3 + Math.random() * 5,
        ph:Math.random() * Math.PI * 2 });
  }
  var lastRocket = 0;
  function frame(now){
    var t = now - start;
    g.clearRect(0, 0, W, H);
    if(place === 1){
      if(t - lastRocket > 480 && t < dur - 900){
        lastRocket = t;
        rockets.push({ x:W * (0.15 + Math.random() * 0.7), y:H,
          vy:-(9 + Math.random() * 3), target:H * (0.18 + Math.random() * 0.3) });
      }
      rockets = rockets.filter(function(r){
        r.y += r.vy;
        g.fillStyle = "#fbbf24";
        g.beginPath(); g.arc(r.x, r.y, 3, 0, 7); g.fill();
        if(r.y <= r.target){ burst(r.x, r.y); return false; }
        return true;
      });
      parts = parts.filter(function(pt){
        pt.x += pt.vx; pt.y += pt.vy; pt.vy += 0.045; pt.vx *= 0.985;
        pt.life -= pt.decay;
        if(pt.life <= 0) return false;
        g.globalAlpha = Math.max(0, pt.life);
        g.fillStyle = pt.c;
        g.beginPath(); g.arc(pt.x, pt.y, pt.r, 0, 7); g.fill();
        return true;
      });
      g.globalAlpha = 1;
    } else if(place === 4){
      g.strokeStyle = "rgba(100,130,160,.55)"; g.lineWidth = 1.6;
      drops.forEach(function(dr){
        dr.y += dr.v; dr.x -= 1.2;
        if(dr.y > H){ dr.y = -20; dr.x = Math.random() * (W + 60); }
        g.beginPath(); g.moveTo(dr.x, dr.y);
        g.lineTo(dr.x - 3, dr.y + dr.l); g.stroke();
      });
      g.font = "64px serif"; g.textAlign = "center";
      g.fillText("☁️", W / 2, 90 + Math.sin(t / 500) * 5);
    } else {
      stars.forEach(function(st){
        st.y -= st.v; st.ph += 0.06;
        g.globalAlpha = 0.55 + Math.sin(st.ph) * 0.4;
        g.fillStyle = "#f59e0b";
        g.font = st.r * 4 + "px serif"; g.textAlign = "center";
        g.fillText("★", st.x, st.y);
      });
      g.globalAlpha = 1;
    }
    if(t < dur) rafId = requestAnimationFrame(frame);
    else cleanup();
  }
  rafId = requestAnimationFrame(frame);
  endTimer = setTimeout(cleanup, dur + 400);
};
root.ParkCelebrate.muted = muted;
root.ParkCelebrate.setMuted = setMuted;
root.ParkCelebrate.stop = cleanup;
})(typeof window !== "undefined" ? window : globalThis);
