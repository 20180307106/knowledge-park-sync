/* 主题颜色按钮 + 弹出面板：只管首页 UI 开关与当前主题标记，
   切换本身仍走原 applyTheme（全站生效、刷新回莫兰迪，不记住选择）。 */
(function(){
  var btn = document.getElementById("themeOpenBtn");
  var mask = document.getElementById("themePanelMask");
  if(!btn || !mask) return;
  var closeBtn = document.getElementById("themePanelClose");
  var curName = document.getElementById("themeCurName");
  var curDots = document.getElementById("themeCurDots");

  function currentTheme(){
    var id = (window.state && state.theme) || document.documentElement.dataset.theme || "morandi";
    var list = window.THEME_OPTIONS || [];
    for(var i=0;i<list.length;i++) if(list[i].id === id) return list[i];
    return list[0] || { name:id, colors:[] };
  }
  function refreshLabel(){
    var t = currentTheme();
    if(curName) curName.textContent = t.name;
    if(curDots) curDots.innerHTML = (t.colors||[]).map(function(c){
      return '<i style="background:' + c + '"></i>';
    }).join("");
  }
  function open(){
    refreshLabel();
    mask.classList.remove("hidden");
    btn.setAttribute("aria-expanded","true");
    if(closeBtn) closeBtn.focus();
  }
  function close(){
    mask.classList.add("hidden");
    btn.setAttribute("aria-expanded","false");
    btn.focus();
  }
  btn.addEventListener("click", open);
  if(closeBtn) closeBtn.addEventListener("click", close);
  mask.addEventListener("click", function(e){ if(e.target === mask) close(); });
  document.addEventListener("keydown", function(e){
    if(e.key === "Escape" && !mask.classList.contains("hidden")) close();
  });
  /* 选完主题：更新按钮上的当前主题名/色点，稍停一下让用户看到选中态再收起 */
  var opts = document.getElementById("themeOpts");
  if(opts) opts.addEventListener("click", function(e){
    if(!e.target.closest(".theme-opt")) return;
    setTimeout(function(){ refreshLabel(); close(); }, 280);
  });
  /* 程序化切换主题时也同步按钮标记 */
  if(typeof window.applyTheme === "function"){
    var origApply = window.applyTheme;
    window.applyTheme = function(id){ origApply(id); refreshLabel(); };
  }
  refreshLabel();
})();
