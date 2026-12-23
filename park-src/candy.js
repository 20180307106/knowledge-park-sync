/* 糖果风展示层交互：分类筛选 / 星星进度 / 随机一局 / 顶栏图标 / 底部导航。
   纯展示，不动玩法与协议。分类与参考图一致：冒险/益智/学习/创意/运动/更多。 */
(function(){
  "use strict";
  var ORDER = ["balloon","match","spot","memory","race","escape","guandan","mahjong","pet","uno","werewolf"];
  var CATS = {
    adventure: ["escape","race","werewolf"],
    puzzle:    ["match","spot","memory"],
    learning:  ["balloon","guandan","mahjong"],
    creative:  ["pet","uno","match"],
    sports:    ["race","balloon","guandan"],
    all:       ORDER.slice()
  };
  /* 前六款卡片配图用参考图裁切图块（丛林/积木猫/火箭/数字/绘画/恐龙） */
  var TILES = { balloon:"ref-tile-number", match:"ref-tile-block", spot:"ref-tile-dino",
                memory:"ref-tile-color", race:"ref-tile-space", escape:"ref-tile-jungle" };
  var curCat = "all";
  function cards(){ return Array.prototype.slice.call(document.querySelectorAll("#gameGrid .card")); }
  function tagCards(){
    var show = CATS[curCat] || ORDER;
    cards().forEach(function(card, i){
      var id = ORDER[i] || "";
      var vis = show.indexOf(id) >= 0;
      if(card.style.display !== (vis ? "" : "none")) card.style.display = vis ? "" : "none";
      var tile = TILES[id], img = card.querySelector(".card-scene img");
      if(tile && img && img.getAttribute("src") !== "park-assets/" + tile + ".webp"){
        delete img.dataset.b64;
        img.setAttribute("src", "park-assets/" + tile + ".webp");
      }
    });
  }
  function setCat(cat){
    curCat = cat;
    document.querySelectorAll(".candy-cat").forEach(function(b){
      b.classList.toggle("on", b.dataset.cat === cat);
    });
    tagCards();
  }
  document.querySelectorAll(".candy-cat").forEach(function(b){
    b.addEventListener("click", function(){
      setCat(b.dataset.cat);
      var g = document.querySelector(".candy-main");
      if(g) g.scrollIntoView({behavior:"smooth", block:"start"});
    });
  });
  var seeAll = document.querySelector("#candySeeAll");
  if(seeAll) seeAll.addEventListener("click", function(){ setCat("all"); });
  var grid = document.querySelector("#gameGrid");
  if(grid && window.MutationObserver){
    new MutationObserver(function(){ tagCards(); }).observe(grid, {childList:true});
  }
  tagCards();

  /* 模式/知识包/主题区移到热门游戏之后，首页顺序与参考图一致 */
  var main = document.querySelector(".candy-main");
  if(main){
    [".themebar", ".packbar", ".modebar"].forEach(function(sel){ /* 逐个插到 main 后，逆序插入得 模式→知识包→主题 */
      var el = document.querySelector(sel);
      if(el && el.parentNode) el.parentNode.insertBefore(el, main.nextSibling);
    });
  }

  /* 星星进度卡：镜像顶栏星星分（真实游玩累计） */
  function syncStars(){
    var n = parseInt((document.querySelector("#starCount") || {}).textContent || "0", 10) || 0;
    var num = document.querySelector("#candyStarNum");
    var bar = document.querySelector("#candyStarBar");
    if(num) num.textContent = n + " / 700";
    if(bar) bar.style.width = Math.min(100, n / 7) + "%";
  }
  var starEl = document.querySelector("#starCount");
  if(starEl && window.MutationObserver){
    new MutationObserver(syncStars).observe(starEl, {childList:true, characterData:true, subtree:true});
  }
  syncStars();

  /* 随机来一局：点一张当前可见卡片的开始钮 */
  function randomGame(){
    var visible = cards().filter(function(c){ return c.style.display !== "none"; });
    if(!visible.length) return;
    var btn = visible[Math.floor(Math.random() * visible.length)].querySelector("button");
    if(btn) btn.click();
  }
  var rand = document.querySelector("#candyRandom");
  if(rand) rand.addEventListener("click", randomGame);
  var gift = document.querySelector("#candyGiftBtn");
  if(gift) gift.addEventListener("click", randomGame);
  var trophy = document.querySelector("#candyTrophyBtn");
  if(trophy) trophy.addEventListener("click", function(){
    var el = document.querySelector(".candy-rail .progress");
    if(el) el.scrollIntoView({behavior:"smooth", block:"center"});
  });
  /* 声音钮：结算特效静音开关（与庆祝特效共用 localStorage 键） */
  var sound = document.querySelector("#candySoundBtn");
  function soundIcon(){
    var muted = false;
    try { muted = localStorage.getItem("park-celebrate-muted") === "1"; } catch(e){}
    if(sound) sound.textContent = muted ? "🔇" : "🔊";
    return muted;
  }
  if(sound){
    soundIcon();
    sound.addEventListener("click", function(){
      try { localStorage.setItem("park-celebrate-muted", soundIcon() ? "0" : "1"); } catch(e){}
      soundIcon();
    });
  }

  /* 底部导航：首页 / 游戏 / 知识包 / 主题，全部对应真实功能 */
  function goHome(){
    var back = document.querySelector("#backBtn");
    var gameView = document.querySelector("#gameView");
    if(gameView && !gameView.classList.contains("hidden") && back) back.click();
  }
  var nav = { home:function(){ goHome(); window.scrollTo({top:0, behavior:"smooth"}); },
    games:function(){ goHome(); var g = document.querySelector(".candy-main");
      if(g) g.scrollIntoView({behavior:"smooth", block:"start"}); },
    packs:function(){ goHome(); var p = document.querySelector(".packbar");
      if(p) p.scrollIntoView({behavior:"smooth", block:"start"}); },
    theme:function(){ var t = document.querySelector("#themeOpenBtn"); if(t) t.click(); } };
  document.querySelectorAll(".candy-nav button").forEach(function(b){
    b.addEventListener("click", function(){
      document.querySelectorAll(".candy-nav button").forEach(function(x){ x.classList.remove("on"); });
      b.classList.add("on");
      if(nav[b.dataset.nav]) nav[b.dataset.nav]();
    });
  });
})();
