// 小诺挂件同域静态版 —— 由 noble-assistant/tools/build-widget.mjs 生成，勿手改。
// 公开接口同域 /api/assistant/{ask,all,visit}；管理接口直连 workers.dev（不代理）。

// ---- Access log beacon + device blacklist (all pages incl. admin) ----
// Records visit, shows full-screen block overlay for blacklisted devices.
// Device id only (no IP blocking). Clear-cache bypass is a known limit.
(function(){
  if (window.__xnAccess) return; window.__xnAccess = true;
  var API = location.hostname.endsWith(".xyz") ? "https://noble-assistant.noble-kyson.workers.dev/api" : "/api/assistant";
  var deviceId = "";
  try {
    deviceId = localStorage.getItem("xn_device_id") || "";
    if (!deviceId) {
      deviceId = (window.crypto && crypto.randomUUID) ? crypto.randomUUID()
        : "dev-" + Date.now() + "-" + Math.random().toString(36).slice(2, 12);
      localStorage.setItem("xn_device_id", deviceId);
    }
  } catch(e) { return; }
  window.__xnDeviceId = deviceId;
  function overlay(){
    if (document.getElementById("xn-blocked")) return;
    var d = document.createElement("div");
    d.id = "xn-blocked";
    d.style.cssText = "position:fixed;inset:0;z-index:2147483647;background:#141414;color:#e6c65c;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif;text-align:center;padding:24px";
    d.innerHTML = '<div style="font-size:26px;font-weight:700;letter-spacing:4px">无访问权限</div>' +
      '<div style="color:#cbd5e1;font-size:14px;margin-top:12px">此设备已被管理员停用，如有疑问请联系管理员。</div>';
    (document.body || document.documentElement).appendChild(d);
  }
  try { if (localStorage.getItem("xn_blocked") === "1") overlay(); } catch(e) {}
  function token(waitMs){
    return new Promise(function(resolve){
      var done = false;
      var timer = setTimeout(function(){ if (!done) { done = true; resolve(""); } }, waitMs);
      function finish(t){ if (!done) { done = true; clearTimeout(timer); resolve(t || ""); } }
      import("https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js").then(function(appMod){
        var apps = appMod.getApps();
        if (!apps.length) {
          // Admin module scripts may init Firebase after this widget runs;
          // poll briefly instead of giving up (account was always empty).
          var tries = 0;
          var iv = setInterval(function(){
            tries++;
            var a2 = appMod.getApps();
            if (a2.length) { clearInterval(iv); apps = a2; proceed(); }
            else if (tries >= 20) { clearInterval(iv); finish(""); }
          }, 250);
          return;
        }
        proceed();
        function proceed(){
        return import("https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js").then(function(authMod){
          var auth = authMod.getAuth(apps[0]);
          if (auth.currentUser) return auth.currentUser.getIdToken().then(finish).catch(function(){ finish(""); });
          var unsub = authMod.onAuthStateChanged(auth, function(u){
            unsub();
            if (u) u.getIdToken().then(finish).catch(function(){ finish(""); });
            else finish("");
          });
        });
        }
      }).catch(function(){ finish(""); });
    });
  }
  window.__xnToken = token;
  token(/admin\.html$/.test(location.pathname) ? 6000 : 2500).then(function(t){
    var headers = { "content-type": "application/json" };
    if (t) headers.authorization = "Bearer " + t;
    var payload = JSON.stringify({ deviceId: deviceId, page: location.pathname });
    // Direct to workers.dev first so the server sees the real visitor IP;
    // via the EdgeOne proxy it only sees the proxy node (SG/HK/US).
    // Mainland direct usually fails -> fall back to the same-domain proxy.
    var DIRECT = "https://noble-assistant.noble-kyson.workers.dev/api";
    function post(url, timeoutMs){
      var ctl = (window.AbortController && timeoutMs) ? new AbortController() : null;
      var tm = ctl ? setTimeout(function(){ ctl.abort(); }, timeoutMs) : null;
      return fetch(url, { method: "POST", headers: headers, keepalive: true,
        body: payload, signal: ctl ? ctl.signal : undefined })
        .then(function(r){ if (tm) clearTimeout(tm); if(!r.ok) throw Error("visit"); return r.json(); });
    }
    if (API.indexOf("/api/assistant") === 0) {
      return post(DIRECT + "/visit", 2500).catch(function(){ return post(API + "/visit", 0); });
    }
    return post(API + "/visit", 0);
  }).then(function(d){
    if (d && d.blocked) {
      try { localStorage.setItem("xn_blocked", "1"); } catch(e) {}
      overlay();
      setInterval(overlay, 1000);
    } else {
      try { localStorage.removeItem("xn_blocked"); } catch(e) {}
      var el = document.getElementById("xn-blocked");
      if (el) el.remove();
    }
  }).catch(function(){});
})();

(function(){
  // Admin backend: no Xiaonuo floating tab there (capacity tab only, below).
  if (/admin\.html$/.test(location.pathname)) return;
  if (window.__xiaonuoWidget) return; window.__xiaonuoWidget = true;
  var API = location.hostname.endsWith(".xyz") ? "https://noble-assistant.noble-kyson.workers.dev/api" : "/api/assistant";
  var host = document.createElement("div");
  host.style.cssText = "position:fixed;right:0;top:45%;z-index:2147483000;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif";
  var root = host.attachShadow({mode:"open"});
  root.innerHTML = `
  <style>
    *{box-sizing:border-box} button{cursor:pointer;border:none;font-family:inherit}
    #tab{background:none;padding:0;transform:translateX(38%);transition:transform .25s ease;touch-action:none;user-select:none;filter:drop-shadow(-3px 4px 10px rgba(0,0,0,.35))}
    #tab:hover,#tab.open{transform:translateX(0)}
    #tab img{width:68px;height:auto;pointer-events:none;display:block}
        #panel{display:none;position:fixed;right:12px;top:50%;transform:translateY(-50%);
      width:min(380px,calc(100vw - 24px));max-height:min(640px,calc(100vh - 40px));
      background:#fff;border-radius:16px;box-shadow:0 12px 40px rgba(0,0,0,.3);
      flex-direction:column;overflow:hidden}
    #head{background:#141414;color:#e6c65c;padding:13px 16px;font-weight:700;display:flex;justify-content:space-between;align-items:center}
    #head small{display:block;font-weight:400;opacity:.75;font-size:12px;margin-top:2px}
    #head img{width:auto;height:44px}
    #close{background:none;color:#fff;font-size:22px;line-height:1}
    #body{padding:14px 16px;display:flex;flex-direction:column;gap:12px;overflow-y:auto}
    label{font-size:13px;color:#555}
    #row{display:flex;gap:8px}
    #code{flex:1;border:1px solid #ddd;border-radius:10px;padding:11px 13px;font-size:16px;outline:none;text-transform:uppercase;min-width:0}
    #code:focus{border-color:#c8102e}
    #search{background:#141414;color:#e6c65c;border:1px solid #c9a227;border-radius:10px;padding:0 20px;font-size:15px;font-weight:700}
    #result{display:none;background:#f6f6f7;border:1px solid #e5e5e7;border-radius:12px;padding:12px 14px;font-size:14px;line-height:1.65;white-space:pre-wrap;word-break:break-word}
    #copy{display:none;background:#fff;border:1px solid #ddd;border-radius:999px;padding:6px 14px;font-size:13px;align-self:flex-start}
    .sec{font-size:14px;font-weight:700;color:#111;border-top:1px solid #eee;padding-top:12px}
    .grp{border:1px solid #eee;border-radius:12px;padding:10px 12px}
    .grp h4{margin:0 0 6px;font-size:14px;color:#c8102e}
    .grp div{font-size:13px;line-height:1.7;color:#333;word-break:break-word}
    .muted{font-size:12px;color:#999}
    .grp{padding:0;overflow:hidden}
    .grp-head{width:100%;display:flex;justify-content:space-between;align-items:center;background:#fff;padding:12px 14px;font-size:14px;text-align:left}
    .grp-head b{color:#c8102e}
    .grp-head .arr{color:#999;font-size:12px}
    .grp-body{display:none;padding:0 14px 12px}
    .grp-body.open{display:block}
    .line{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid #f0f0f0;font-size:13px}
    .line .q{color:#555;white-space:nowrap}
  </style>
  <button id="tab" title="小诺 · 在途查询"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAB/lBMVEXcno/l1tBXMyTUWRizlGxyWk3SYlFtSi4iGxevpZ7uqGSbXE2iYSHv7u775pvukjv303zl4tv39/ft1rbTtpaNFg/myanKqYqPJhVzCAf25MqtGBKLCwns28TaxKjUNye3l3ewJRfz8vDTRyvWVzLIJRtSAwLPKyKQNRh4FAzuZzG8o4fRu6TtWC7Lo3jQlk+uNRvWZTa0dzSuiWnv6+XMGA/HmnLv7ertSCytCwitZy/zdTSreE7LiErwJhH54bquRiqUNyW2hU7kw5mrVyrvGAeQaEvqt2uVRynxNhTLeDOyOCTsh0nLNRrJhTns5duRVy7od0fvqFXwRhjxxnb08ez0l0vjupPwu6jQd0i4nYLLCgX2hjvrCAK6gzrcwJ3t6OHu597Z08yVRhnYaEfXpFj2OSYIBwf22I/u5NWVYzTUy8Pqa0arRxmYc1V1SC9yJRCwaEzvVRx0NxNSFgq1KyHPiG85AQGyWRi0WU2ve2XrqWrm3tr38eWRKiGUe2QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABX/Vl1AAAAgHRSTlP/3f//////////////Ov///64E//////////7///7/////Lf//////////////////////bf//Tv//////////////////////////////rP//////R/////////////+Jmfj////////M////////////////////////r2z//3syXvMAACRaSURBVHja7Z2HXxpZ14CtMTF5d/elzRjqMKD0LhIEg8gCYsMejGvXGGNJYnr9179zzr0zDJYUnWTz/r7cWBF3z3NPvwXbDDDcOAz/m6PN8D8+fgP8BvgN8BvgN8D/cwD3bw1cNNyLqVRqc2NjcwbH5kYqtbj4vwLgdqc2Zx7ftdvtd2HQBxqPZ2Y2Prp/cQCY+M3HJLw6iAQwGM/jmZT71wVwbzy2XzKISdFEavGXBBiasX953G1ak44IegGkcPKNdqNREdcIXxrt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" alt="小诺"></button>
  <div id="panel">
    <div id="head">
      <div style="display:flex;align-items:center;gap:10px"><img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAMAAABlApw1AAAB/lBMVEXcno/l1tBXMyTUWRizlGxyWk3SYlFtSi4iGxevpZ7uqGSbXE2iYSHv7u775pvukjv303zl4tv39/ft1rbTtpaNFg/myanKqYqPJhVzCAf25MqtGBKLCwns28TaxKjUNye3l3ewJRfz8vDTRyvWVzLIJRtSAwLPKyKQNRh4FAzuZzG8o4fRu6TtWC7Lo3jQlk+uNRvWZTa0dzSuiWnv6+XMGA/HmnLv7ertSCytCwitZy/zdTSreE7LiErwJhH54bquRiqUNyW2hU7kw5mrVyrvGAeQaEvqt2uVRynxNhTLeDOyOCTsh0nLNRrJhTns5duRVy7od0fvqFXwRhjxxnb08ez0l0vjupPwu6jQd0i4nYLLCgX2hjvrCAK6gzrcwJ3t6OHu597Z08yVRhnYaEfXpFj2OSYIBwf22I/u5NWVYzTUy8Pqa0arRxmYc1V1SC9yJRCwaEzvVRx0NxNSFgq1KyHPiG85AQGyWRi0WU2ve2XrqWrm3tr38eWRKiGUe2QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABX/Vl1AAAAgHRSTlP/3f//////////////Ov///64E//////////7///7/////Lf//////////////////////bf//Tv//////////////////////////////rP//////R/////////////+Jmfj////////M////////////////////////r2z//3syXvMAACRaSURBVHja7Z2HXxpZ14CtMTF5d/elzRjqMKD0LhIEg8gCYsMejGvXGGNJYnr9179zzr0zDJYUnWTz/r7cWBF3z3NPvwXbDDDcOAz/m6PN8D8+fgP8BvgN8BvgN8D/cwD3bw1cNNyLqVRqc2NjcwbH5kYqtbj4vwLgdqc2Zx7ftdvtd2HQBxqPZ2Y2Prp/cQCY+M3HJLw6iAQwGM/jmZT71wVwbzy2XzKISdFEavGXBBiasX953G1ak44IegGkcPKNdqNREdcIXxrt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" alt="小诺">
      <div>小诺<small>诺宝在途查询</small></div></div>
      <button id="close">×</button>
    </div>
    <div id="body">
      <div><label>瓷砖编号 / 柜号 / 提单号</label>
        <div id="row"><input id="code" placeholder="比如 NB6600"><button id="search">查询</button></div>
      </div>
      <div id="result"></div>
      <button id="copy">复制结果</button>
      <button id="sec-toggle" class="sec" style="background:none;width:100%;display:flex;justify-content:space-between;align-items:center;padding-left:0;padding-right:0;text-align:left">
        <span>在途批次</span><span id="sec-arr" style="color:#999;font-size:12px;font-weight:400">展开 ▾</span>
      </button>
      <div id="all" style="display:none"><div class="muted">加载中…</div></div>
    </div>
  </div>`;
  document.body.appendChild(host);
  var tab=root.getElementById("tab"),panel=root.getElementById("panel"),
      code=root.getElementById("code"),result=root.getElementById("result"),
      copyBtn=root.getElementById("copy"),allBox=root.getElementById("all");
  var loaded=false;
  function fmtEta(eta){var p=eta.split("-");return Number(p[1])+"月"+Number(p[2])+"日";}
  function loadAll(){
    if(loaded)return; loaded=true;
    fetch(API+"/all").then(function(r){return r.json();}).then(function(d){
      allBox.innerHTML="";
      d.groups.forEach(function(g){
        var byCode={};
        g.containers.forEach(function(c){
          c.lines.forEach(function(l){
            var k=l.code||"—";
            if(!byCode[k])byCode[k]={qty:0,containers:{}};
            var q=parseFloat(l.qty); if(!isNaN(q))byCode[k].qty+=q;
            byCode[k].containers[c.container]=true;
          });
        });
        var codes=Object.keys(byCode).sort();
        var div=document.createElement("div");div.className="grp";
        var head=document.createElement("button");head.className="grp-head";
        head.innerHTML="<span><b>"+fmtEta(g.eta)+"</b> 到"+g.dest+"港 · "+g.containerCount+"柜 · "+codes.length+"款</span><span class='arr'>展开 ▾</span>";
        var body=document.createElement("div");body.className="grp-body";
        if(g.route.indexOf("林查班")>=0){var route=document.createElement("div");route.className="muted";route.textContent=g.route;body.appendChild(route);}
        codes.forEach(function(code){
          var line=document.createElement("div");line.className="line";
          var n=Object.keys(byCode[code].containers).length;
          line.innerHTML="<span>"+code+"</span><span class='q'>"+byCode[code].qty.toLocaleString()+" 箱 · "+n+"柜</span>";
          body.appendChild(line);
        });
        head.onclick=function(){
          var open=body.classList.toggle("open");
          head.querySelector(".arr").textContent=open?"收起 ▴":"展开 ▾";
        };
        div.appendChild(head);div.appendChild(body);
        allBox.appendChild(div);
      });
      var note=document.createElement("div");note.className="muted";
      note.textContent="数据更新 "+d.updated+"，到港后提柜以物流安排为准";
      allBox.appendChild(note);
    }).catch(function(){allBox.innerHTML='<div class="muted">加载失败，关掉重开试试</div>';loaded=false;});
  }
  function toggle(open){
    panel.style.display=open?"flex":"none";
    tab.classList.toggle("open",open);
    if(open){code.focus();}
  }
  // drag vertically along the right edge; a tap (no drag) toggles the panel
  var drag=null;
  tab.addEventListener("pointerdown",function(e){
    drag={y:e.clientY,top:host.getBoundingClientRect().top,moved:false};
    tab.setPointerCapture(e.pointerId);
  });
  tab.addEventListener("pointermove",function(e){
    if(!drag)return;
    var dy=e.clientY-drag.y;
    if(Math.abs(dy)>6)drag.moved=true;
    if(drag.moved){
      var t=Math.max(8,Math.min(window.innerHeight-110,drag.top+dy));
      host.style.top=t+"px";
    }
  });
  tab.addEventListener("pointerup",function(){
    if(drag&&!drag.moved)toggle(panel.style.display!=="flex");
    drag=null;
  });
  root.getElementById("close").onclick=function(){toggle(false);};
  document.addEventListener("pointerdown",function(e){
    if(panel.style.display==="flex"&&!host.contains(e.target))toggle(false);
  },true);
  root.getElementById("sec-toggle").onclick=function(){
    var show=allBox.style.display==="none";
    allBox.style.display=show?"block":"none";
    root.getElementById("sec-arr").textContent=show?"收起 ▴":"展开 ▾";
    if(show)loadAll();
  };
  function query(){
    var c=code.value.trim();
    if(!c){result.style.display="block";result.textContent="先输入编号，比如 NB6600。";copyBtn.style.display="none";code.focus();return;}
    result.style.display="block";result.textContent="查一下…";copyBtn.style.display="none";
    fetch(API+"/ask?q="+encodeURIComponent(c)).then(function(r){return r.json();})
      .then(function(d){result.textContent=d.answer;copyBtn.style.display="block";copyBtn.textContent="复制结果";})
      .catch(function(){result.textContent="网络有点问题，再点一次试试。";});
  }
  root.getElementById("search").onclick=query;
  code.addEventListener("keydown",function(e){if(e.key==="Enter")query();});
  copyBtn.onclick=function(){
    var t=result.textContent;
    function done(){copyBtn.textContent="已复制 ✓";}
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(t).then(done).catch(done);}
    else{var ta=document.createElement("textarea");ta.value=t;document.body.appendChild(ta);ta.select();
      try{document.execCommand("copy");}catch(e){} ta.remove();done();}
  };
})();

// ---- Copy shipment info buttons injected into inventory search results ----
// Only on inventory (index) and filter pages, whose cards share the same
// structure; other front pages load the widget for nav/banner/decoration
// and must not get copy buttons on unrelated cards.
(function(){
  if (window.__xiaonuoCopyShip) return; window.__xiaonuoCopyShip = true;
  if (!/(^|\/)(index\.html|filter\.html)?$/.test(location.pathname)) return;
  function template(code, spec, color, warehouse){
    return "1.ကုဒ်နိပတ်/编号：" + code + "\n" +
      "အလျားအနံ/规格：" + spec + "\n" +
      "အရောင်ကုဒ်色号：" + color + "\n" +
      "အရေအတွက်/数量：\n" +
      "ဂိုဒေါင်/仓库：" + warehouse;
  }
  function copyText(t, btn){
    var old=btn.innerHTML; function done(){ btn.innerHTML='<span style="color:#16a34a;font-size:15px;font-weight:700">✓</span>'; setTimeout(function(){btn.innerHTML=old;},1600); }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(t).then(done).catch(function(){ fallback(); });
    } else fallback();
    function fallback(){
      var ta=document.createElement("textarea"); ta.value=t;
      ta.style.cssText="position:fixed;opacity:0"; document.body.appendChild(ta);
      ta.select(); try{document.execCommand("copy");}catch(e){} ta.remove(); done();
    }
  }
  function makeBtn(getInfo){
    var b=document.createElement("button");
    b.title="复制出货信息";
    b.innerHTML='<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#c8102e" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>';
    b.style.cssText="display:inline-flex;vertical-align:middle;margin-left:7px;width:26px;height:26px;border-radius:50%;background:#fff;border:1px solid #e5e5e7;box-shadow:0 1px 4px rgba(0,0,0,.12);align-items:center;justify-content:center;cursor:pointer;padding:0";
    b.onclick=function(e){
      e.stopPropagation();
      var i=getInfo(); if(!i) return;
      copyText(template(i.code,i.spec,i.color,i.warehouse), b);
    };
    return b;
  }
  function enhance(){
    // mobile cards
    document.querySelectorAll(".card").forEach(function(card){
      if (card.dataset.xnCopy) return;
      // structural parse: children[1] is info column, its first div is the code title,
      // second div is "spec | 色号 color"; children[2] first div is warehouse badge.
      // (Regex over whole card text misread shade B0818-1 as code for NB6D610.)
      var info=card.children[1];
      var codeEl=info&&info.children[0];
      var code=codeEl?(codeEl.textContent||"").trim().split(/\s+/)[0]:"";
      var specLine=(info&&info.children[1])?info.children[1].textContent:"";
      var specM=specLine.match(/(\d{3,4}x\d{3,4})/);
      var colorM=specLine.match(/(?:色号|Color|สี)\s*([^|]+)/);
      var color=colorM?colorM[1].trim().split(/\s+/)[0]:"";
      var whEl=card.children[2]&&card.children[2].children[0];
      var warehouse=whEl?(whEl.textContent||"").trim():"";
      if(!code||!specM){
        // fallback: strip shade segment first so shade is never taken as code
        var text=(card.textContent||"").replace(/\s+/g," ")
          .replace(/(?:色号|Color|สี)\s*[A-Za-z0-9\-]+/," ");
        var codeM=text.match(/\b[A-Z][A-Z0-9]*\d[A-Z0-9\-]*\b/)||text.match(/\b\d{3,}[A-Z0-9\-]*\b/);
        specM=text.match(/(\d{3,4}x\d{3,4})/);
        if(!codeM||!specM) return;
        code=codeM[0];
        if(!warehouse){ var whM=text.match(/\b(k38|k39|c9|my|1号仓)\b/i); warehouse=whM?whM[1]:""; }
        if(!codeEl){
          card.querySelectorAll("div").forEach(function(d){
            if(!codeEl && d.children.length===0 && d.textContent.trim()===code) codeEl=d;
          });
        }
      }
      card.dataset.xnCopy="1";
      var spec=specM[1];
      if(codeEl) codeEl.appendChild(makeBtn(function(){return {code:code,spec:spec,color:color,warehouse:warehouse};}));
    });
    // desktop rows
    document.querySelectorAll(".result-row").forEach(function(row){
      if (row.dataset.xnCopy) return;
      var cells=row.children; if(cells.length<7) return;
      row.dataset.xnCopy="1";
      var code=(cells[1].innerText||"").split("\n")[0].trim();
      var spec=cells[2].textContent.trim(), color=cells[3].textContent.trim(),
          warehouse=cells[6].textContent.trim();
      var btn=makeBtn(function(){return {code:code,spec:spec,color:color,warehouse:warehouse};});
      if(cells[1].children.length)cells[1].insertBefore(btn,cells[1].children[0]);else cells[1].appendChild(btn);
    });
  }
  var obs=new MutationObserver(function(){ enhance(); });
  setInterval(enhance,1500);
  function start(){
    var target=document.getElementById("result")||document.body;
    obs.observe(target,{childList:true,subtree:true});
    enhance();
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start);
  else start();
})();


// ---- Reserve customer detail on front search results (user request 2026-12-29) ----
// Front pages already render reserveDetail when /api/inventory provides it;
// this fills it in from the read-only upstream when the edge API strips it.
// Skips cards/rows that already show the customer, so no duplicates once
// the edge API returns the detail itself.
(function(){
  if (window.__xnReserveDetail) return; window.__xnReserveDetail = true;
  if (!/(^|\/)(index\.html|filter\.html)?$/.test(location.pathname)) return;
  var UPSTREAM = "https://noble-inventory-live.noble-kyson.workers.dev/read";
  var map = null, fetching = false, fetchedAt = 0;
  function normWh(w){ return String(w||"").trim().toLowerCase().replace(/号仓$/,""); }
  function key(code,color,wh){ return String(code||"").trim().toLowerCase()+"|"+String(color||"").trim().toLowerCase()+"|"+normWh(wh); }
  function loadMap(){
    if (fetching || (map && Date.now()-fetchedAt < 60000)) return;
    fetching = true;
    var rows = [], after = null, pages = 0;
    function next(){
      fetch(UPSTREAM,{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({c:"inventory",n:200,after:after})})
      .then(function(r){ return r.json(); })
      .then(function(d){
        rows = rows.concat(d.rows||[]); pages++;
        if (d.more && pages < 10 && d.rows && d.rows.length){
          after = {k:d.rows[d.rows.length-1].k}; next(); return;
        }
        var m = {};
        rows.forEach(function(row){
          var it = row && row.d; if(!it || it.hidden) return;
          var list = Array.isArray(it.reservedList) ? it.reservedList : [];
          var detail = list.filter(function(r){ return r && r.customer && Number(r.qty!=null?r.qty:r.quantity) > 0; })
            .map(function(r){ return String(r.customer).trim()+"("+Number(r.qty!=null?r.qty:r.quantity)+")"; }).join("、");
          if (detail) m[key(it.code,it.color,it.warehouse)] = detail;
        });
        map = m; fetchedAt = Date.now(); fetching = false; enhance();
      })
      .catch(function(){ fetching = false; });
    }
    next();
  }
  function addDetail(container, detail){
    if (!container || !detail) return;
    if (container.querySelector(".xn-reserve-detail")) return;
    if ((container.textContent||"").indexOf(detail.split("(")[0]) >= 0) return;
    var div = document.createElement("div");
    div.className = "xn-reserve-detail";
    div.style.cssText = "margin-top:4px;font-size:12px;color:#c0392b;line-height:1.4";
    div.textContent = "客户：" + detail;
    container.appendChild(div);
  }
  function enhance(){
    var result = document.getElementById("result");
    if (!result || !/留货\s*[1-9]/.test(result.textContent||"")) return;
    if (!map){ loadMap(); return; }
    document.querySelectorAll(".card").forEach(function(card){
      var info = card.children[1];
      var codeEl = info && info.children[0];
      var code = codeEl ? (codeEl.textContent||"").trim().split(/\s+/)[0] : "";
      var specLine = (info && info.children[1]) ? info.children[1].textContent : "";
      var colorM = specLine.match(/(?:色号|Color|สี)\s*([^|]+)/);
      var color = colorM ? colorM[1].trim().split(/\s+/)[0] : "";
      var whEl = card.children[2] && card.children[2].children[0];
      var wh = whEl ? (whEl.textContent||"").trim() : "";
      if (code) addDetail(info, map[key(code,color,wh)]);
    });
    document.querySelectorAll(".result-row").forEach(function(row){
      var cells = row.children; if (cells.length < 7) return;
      var code = (cells[1].innerText||"").split("\n")[0].trim();
      addDetail(cells[5], map[key(code,cells[3].textContent.trim(),cells[6].textContent.trim())]);
    });
  }
  var obs = new MutationObserver(function(){ enhance(); });
  function start(){
    var target = document.getElementById("result") || document.body;
    obs.observe(target,{childList:true,subtree:true});
    enhance();
  }
  setInterval(enhance,1500);
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",start);
  else start();
})();

// ---- Hide overdue-reservation banner (user request 2026-12-27) ----
// Independent of CNY decoration. Restore: set HIDE_OVERDUE_BANNER=false
// and redeploy. Only hides #reserveBanner display; reservation data and
// the page's own logic are untouched.
(function(){
  var HIDE_OVERDUE_BANNER = true;
  if (!HIDE_OVERDUE_BANNER || window.__xnHideOverdue) return;
  window.__xnHideOverdue = true;
  function hide(){
    if (!document.getElementById("xn-hide-overdue-style")) {
      var st=document.createElement("style"); st.id="xn-hide-overdue-style";
      st.textContent = "#reserveBanner{display:none!important}";
      (document.head||document.documentElement).appendChild(st);
    }
    var el=document.getElementById("reserveBanner");
    if (el) el.style.setProperty("display","none","important");
  }
  hide();
  var obs=new MutationObserver(hide);
  function start(){ obs.observe(document.body,{childList:true,subtree:true}); hide(); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start);
  else start();
  setInterval(hide,2000);
})();

// ---- CNY 2027 decoration (all front pages with .app-nav) ----
// 撤下方法：把下面 CNY_2027 改成 false 重新部署，或删除本段。
(function(){
  var CNY_2027 = true;
  if (!CNY_2027 || window.__xnCny) return; window.__xnCny = true;
  function decorate(){
    if (!document.querySelector(".app-nav")) return;
    if (!document.getElementById("xn-cny-style")) {
      var st=document.createElement("style"); st.id="xn-cny-style";
      st.textContent =
        "body{background:linear-gradient(135deg,#fdfbf7,#fbf6ea)!important}" +
        ".search-box{border:1px solid #eee3c8}" +
        ".search-row input{border-color:#e3d5ae!important}" +
        ".search-row #btnSearch,.search-row #f_btn{background:#141414!important;color:#e6c65c!important;border:1px solid #c9a227!important;font-weight:700}" +
        ".search-row #btnRefresh{border-color:#e3d5ae!important;color:#8a6d1f!important}" +
        ".card{border:1px solid #eee3c8}" +
        ".result-table{border:1px solid #eee3c8}" +
        ".result-row{border-bottom:1px solid #f3ead2!important}" +
        ".app-nav .nav-item.active{background:#141414!important;color:#e6c65c!important}" +
        "#xn-cny-banner{clear:both}" +
        "@media(max-width:767px){" +
        ".app-nav{position:fixed!important;top:auto!important;bottom:0;left:0;right:0;z-index:900;border-bottom:none;border-top:1px solid #eee3c8;box-shadow:0 -2px 10px rgba(15,23,42,.08);padding-bottom:calc(5px + env(safe-area-inset-bottom))}" +
        "body{padding-bottom:calc(76px + env(safe-area-inset-bottom))}" +
        "}";
      document.head.appendChild(st);
    }
    var b=document.getElementById("xn-cny-banner");
    if (!b) {
      b=document.createElement("div"); b.id="xn-cny-banner";
      b.style.cssText="text-align:center;padding:12px 8px 9px;font-family:-apple-system,'PingFang SC','Microsoft YaHei',sans-serif";
      b.innerHTML='<div style="height:1px;background:linear-gradient(90deg,transparent,#c9a227,transparent);margin:0 28px 9px"></div>' +
        '<div style="color:#8a6d1f;font-size:13px;letter-spacing:6px;font-weight:700">✦ 新 年 快 乐 ✦</div>' +
        '<div style="color:#b3a06a;font-size:10px;letter-spacing:3px;margin-top:3px">NOBLE · 2027</div>';
      document.body.appendChild(b);
    }
    // banner stays in document flow after the last in-flow content block:
    // after search results when searched, right below search area when empty.
    // Never fixed, so it never covers cards; scroll to the end to see it.
    var kids=document.body.children, last=null;
    for (var i=0;i<kids.length;i++) {
      var el=kids[i];
      if (el===b || el.tagName==="SCRIPT" || el.tagName==="STYLE") continue;
      if (el.classList && el.classList.contains("app-nav")) continue;
      if (el.style && el.style.position==="fixed") continue;
      last=el;
    }
    if (last) { if (b.previousElementSibling!==last) last.after(b); }
    else if (b.parentNode!==document.body) document.body.appendChild(b);
    // warehouse badges -> pale gold (mobile cards + desktop rows)
    document.querySelectorAll(".card").forEach(function(card){
      var badge=card.children[2]&&card.children[2].children[0];
      if(badge && !badge.dataset.xnCny &&
         /^(k38|k39|c9|my|1|1号仓)$/i.test((badge.textContent||"").trim())){
        badge.dataset.xnCny="1";
        badge.style.background="#f7f0da"; badge.style.color="#8a6d1f"; }
    });
  }
  var obs=new MutationObserver(decorate);
  function start(){ obs.observe(document.body,{childList:true,subtree:true}); decorate(); }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",start);
  else start();
  setInterval(decorate,2000);
})();

// ---- Admin ETA-save confirm auto-approve (admin.html only) ----
// arrival_edit.js 保存到港信息弹原生 confirm，浏览器自动化会自动取消导致存不进去。
// 只自动确认到港信息保存这一条（文案结构严格匹配），删除/入库/改状态等其他确认走原 confirm。
(function(){
  if (location.pathname.indexOf("admin.html") < 0) return;
  if (window.__xnEtaConfirm) return; window.__xnEtaConfirm = true;
  var origConfirm = window.confirm;
  window.confirm = function(msg){
    var s = String(msg == null ? "" : msg);
    var isEtaSave =
      /确认更新 \d+ 行？$/.test(s.trim()) &&
      s.indexOf("来源：") >= 0 &&
      s.indexOf("→") >= 0 &&
      /(整票 \d+ 柜|仅柜 )/.test(s) &&
      /(预计到港日期|到港港口|转港港口|时间（泰国）)/.test(s) &&
      !/(删除|入库|出库|状态改为)/.test(s);
    if (isEtaSave) return true;
    return origConfirm.call(window, msg);
  };
})();

// ---- Admin database capacity tab (admin.html only, after login) ----
// Entry appears inside the logged-in admin nav; data from /api/capacity
// (daily snapshot, sizes/counts only). Remove this block to撤下.
(function(){
  if (!/admin\.html$/.test(location.pathname)) return;
  if (window.__xnCapacity) return; window.__xnCapacity = true;
  var API = "https://noble-assistant.noble-kyson.workers.dev";
  function mb(b){ return (b/1000000).toFixed(2) + " MB"; }
  function pct(used, limit){ return limit ? (used/limit*100) : 0; }
  function bar(used, limit){
    var p = pct(used, limit);
    var color = p >= 95 ? "#dc2626" : p >= 85 ? "#ea580c" : p >= 70 ? "#d97706" : "#16a34a";
    var w = Math.max(p, 0.6);
    return '<div style="position:relative;height:14px;background:#eef2f7;border-radius:7px;margin:8px 0 4px">' +
      '<div style="height:100%;width:' + w + '%;background:' + color + ';border-radius:7px"></div>' +
      '<div style="position:absolute;left:70%;top:-3px;width:2px;height:20px;background:#d97706"></div>' +
      '<div style="position:absolute;left:85%;top:-3px;width:2px;height:20px;background:#ea580c"></div>' +
      '<div style="position:absolute;left:95%;top:-3px;width:2px;height:20px;background:#dc2626"></div></div>' +
      '<div style="display:flex;justify-content:space-between;font-size:11px;color:#94a3b8"><span>0</span><span>70% 预警</span><span>85%</span><span>95%</span><span>上限</span></div>';
  }
  function num(v){ return v == null ? "—" : Number(v).toLocaleString(); }
  function usageBar(label, used, limit, unit){
    var p = pct(used || 0, limit);
    return '<div style="font-size:15px;margin-top:14px">' + label + '：<b style="font-size:20px">' +
      num(used) + '</b> / ' + num(limit) + ' ' + unit + ' · 已用 <b>' + p.toFixed(2) +
      '%</b> · 还剩 <b>' + num(Math.max(limit - (used || 0), 0)) + '</b> ' + unit + '</div>' +
      bar(used || 0, limit);
  }
  function usageHtml(c){
    var u = c.usage;
    if (!u) return '<h4 style="margin:18px 0 4px">今日用量（每天上限）</h4>' +
      '<p style="color:#94a3b8;font-size:13px">用量数据暂不可得（不是估算，等下次更新）。</p>';
    var lim = u.limits || {}, lv = u.live || {}, ac = u.account || {}, wk = u.workers || {};
    var scripts = Object.keys(wk.scripts || {}).map(function(k){
      return '<div style="display:flex;justify-content:space-between;padding:5px 0;color:#475569;font-size:13px"><span>' +
        k + '</span><span>' + num(wk.scripts[k]) + ' 次</span></div>';
    }).join("");
    return '<h4 style="margin:18px 0 2px">今日用量（每天上限）</h4>' +
      '<p style="color:#64748b;font-size:13px;margin:0">检索库存等操作消耗的数据库读写 · ' +
      (u.resetNote || "每天曼谷时间上午 7:00 重置") + ' · 用量更新 ' + (u.updatedAt || "—") + '</p>' +
      usageBar("正式库今日已读", lv.rowsRead, lim.rowsReadPerDay || 5000000, "行") +
      usageBar("正式库今日已写（上传）", lv.rowsWritten, lim.rowsWrittenPerDay || 100000, "行") +
      '<div style="color:#475569;font-size:13px;margin-top:8px;line-height:1.8">' +
      '正式库查询次数：读 ' + num(lv.readQueries) + ' 次 · 写 ' + num(lv.writeQueries) + ' 次<br>' +
      '账号全部库合计：已读 ' + num(ac.rowsRead) + ' 行（' + pct(ac.rowsRead || 0, lim.rowsReadPerDay || 5000000).toFixed(2) +
      '%）· 已写 ' + num(ac.rowsWritten) + ' 行（' + pct(ac.rowsWritten || 0, lim.rowsWrittenPerDay || 100000).toFixed(2) +
      '%）· 读查询 ' + num(ac.readQueries) + ' 次 · 写查询 ' + num(ac.writeQueries) + ' 次</div>' +
      usageBar("Workers 今日请求", wk.total, lim.workersRequestsPerDay || 100000, "次") + scripts +
      '<p style="color:#94a3b8;font-size:12px;margin-top:10px">' + (u.source || "实际值") +
      '，Cloudflare 统计有几分钟延迟。打开本页自动刷新最新快照。</p>';
  }
  function render(d){
    var c = d.capacity || {};
    var live = c.live || {}, acct = c.account || {}, counts = c.counts || {};
    var names = {inventory:"库存记录", in_transit:"在途记录", logs:"操作日志", boxes:"纸箱", grout:"美缝剂"};
    var rows = Object.keys(names).map(function(k){
      var v = counts[k];
      return '<div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #f1f5f9"><span>' +
        names[k] + '</span><b>' + (v == null ? "—" : Number(v).toLocaleString() + " 条") + '</b></div>';
    }).join("");
    var dbs = (acct.databases || []).map(function(x){
      return '<div style="display:flex;justify-content:space-between;padding:5px 0;color:#475569;font-size:13px"><span>' +
        x.name + '</span><span>' + mb(x.sizeBytes) + '</span></div>';
    }).join("");
    return '<h3 style="margin:4px 0 2px">数据库容量</h3>' +
      '<p style="color:#64748b;font-size:13px;margin:0 0 14px">Cloudflare D1 免费版 · 数据更新 ' + (c.updated || "—") + '（每天自动更新）</p>' +
      '<div style="font-size:15px">正式库 <b>' + (live.name || "") + '</b>：<b style="font-size:22px">' + mb(live.sizeBytes || 0) +
      '</b> / 500 MB · 已用 <b>' + pct(live.sizeBytes || 0, live.limitBytes).toFixed(2) + '%</b></div>' +
      bar(live.sizeBytes || 0, live.limitBytes) +
      '<div style="font-size:15px;margin-top:16px">账号总占用：<b>' + mb(acct.totalBytes || 0) + '</b> / 5 GB · 已用 <b>' +
      pct(acct.totalBytes || 0, acct.limitBytes).toFixed(2) + '%</b></div>' +
      bar(acct.totalBytes || 0, acct.limitBytes) + dbs +
      usageHtml(c) +
      '<h4 style="margin:18px 0 4px">记录条数</h4>' + rows +
      '<p style="color:#94a3b8;font-size:12px;margin-top:14px">占用到 70% / 85% / 95% 时进度条会变黄 / 橙 / 红预警。按现在增长速度，几十年用不完，不用担心。</p>';
  }
  function show(){
    document.querySelectorAll(".tab").forEach(function(t){ t.style.display = "none"; });
    var sec = document.getElementById("tab_capacity");
    if (sec) sec.style.display = "";
    var title = document.getElementById("vTitle");
    if (title) title.textContent = "数据库容量";
    document.querySelectorAll("#vSidebar nav button").forEach(function(b){ b.classList.remove("active"); });
    var btn = document.getElementById("xn-capacity-btn");
    if (btn) btn.classList.add("active");
    if (sec) {
      if (!sec.dataset.loaded) sec.innerHTML = '<p style="color:#64748b">加载容量数据…</p>';
      fetch(API + "/api/capacity?t=" + Date.now()).then(function(r){ return r.json(); }).then(function(d){
        sec.innerHTML = render(d) +
          '<button type="button" id="xn-capacity-refresh" style="margin-top:12px;padding:7px 16px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;cursor:pointer">立即刷新用量</button>';
        sec.dataset.loaded = "1";
        var rb = document.getElementById("xn-capacity-refresh");
        if (rb) rb.onclick = show;
      }).catch(function(){ if (!sec.dataset.loaded) sec.innerHTML = '<p style="color:#dc2626">容量数据加载失败，刷新页面再试。</p>'; });
    }
  }
  function inject(){
    var admin = document.getElementById("adminSection");
    var nav = document.querySelector("#vSidebar nav");
    if (!admin || !nav || document.getElementById("xn-capacity-btn")) return;
    if (admin.style.display === "none") return; // only after login
    var btn = document.createElement("button");
    btn.type = "button"; btn.id = "xn-capacity-btn"; btn.dataset.page = "capacity";
    btn.innerHTML = '<svg class="vIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5"/><path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3"/></svg>数据库容量';
    btn.onclick = show;
    nav.appendChild(btn);
    var sec = document.createElement("section");
    sec.id = "tab_capacity"; sec.className = "tab card";
    sec.style.display = "none"; sec.style.padding = "16px 18px";
    admin.appendChild(sec);
  }
  setInterval(inject, 1000);
  inject();
})();


// ---- Admin access-log tab (admin.html only, after login) ----
// Data from /api/access, verified server-side with the Firebase login token.
(function(){
  if (location.pathname.indexOf("admin.html") < 0) return;
  if (window.__xnAccessTab) return; window.__xnAccessTab = true;
  var API = "https://noble-assistant.noble-kyson.workers.dev";
  function esc(s){
    return String(s == null ? "" : s).split("&").join("&amp;").split("<").join("&lt;")
      .split(">").join("&gt;").split('"').join("&quot;");
  }
  function fmt(ts){
    if (!ts) return "—";
    var d = new Date(ts + 7 * 3600000);
    function p(n){ return (n < 10 ? "0" : "") + n; }
    return (d.getUTCMonth() + 1) + "月" + d.getUTCDate() + "日 " + p(d.getUTCHours()) + ":" + p(d.getUTCMinutes());
  }
  function authFetch(path, opts){
    opts = opts || {};
    return window.__xnToken(3000).then(function(t){
      if (!t) throw new Error("no-token");
      opts.headers = { "content-type": "application/json", authorization: "Bearer " + t };
      return fetch(API + path, opts).then(function(r){
        if (!r.ok) throw new Error("http " + r.status);
        return r.json();
      });
    });
  }
  function isProxyIp(ip){ return /^(43\.(174|168|146|153|154|155|156|157|158|159)\.|43\.17[0-9]\.)/.test(ip || ""); }
  function deviceCard(d, sameIp){
    var isNew = !d.note && (Date.now() - d.first_seen < 86400000);
    var title = d.note ? esc(d.note) : esc(d.model || "未知设备") + ' <span style="color:#dc2626;font-size:12px">未备注，点下面备注名字认人</span>';
    var tags = "";
    if (isNew) tags += '<span style="background:#dc2626;color:#fff;border-radius:8px;padding:1px 8px;font-size:11px;margin-left:6px">新设备</span>';
    if (d.blocked) tags += '<span style="background:#141414;color:#e6c65c;border-radius:8px;padding:1px 8px;font-size:11px;margin-left:6px">已拉黑</span>';
    if (d.device_id === window.__xnDeviceId) tags += '<span style="background:#e0f2fe;color:#0369a1;border-radius:8px;padding:1px 8px;font-size:11px;margin-left:6px">本机</span>';
    if (sameIp) tags += '<span style="background:#dcfce7;color:#15803d;border-radius:8px;padding:1px 8px;font-size:11px;margin-left:6px">与本机同IP · 可能是同事</span>';
    var meta = [d.model, d.os, d.browser].filter(Boolean).join(" · ");
    var proxyIp = isProxyIp(d.last_ip);
    var ipLine = proxyIp
      ? "IP " + esc(d.last_ip) + "（代理节点，非访客地区，靠备注认人）"
      : "IP " + esc(d.last_ip || "—") + (d.last_region ? "（" + esc(d.last_region) + "）" : "");
    return '<div style="border:1px solid ' + (isNew ? "#fca5a5" : "#e5e7eb") + ';background:' +
      (isNew ? "#fef2f2" : "#fff") + ';border-radius:10px;padding:12px 14px;margin:10px 0">' +
      '<div style="font-size:16px;font-weight:700">' + title + tags + '</div>' +
      '<div style="color:#475569;font-size:13px;margin-top:5px;line-height:1.7">' +
      (meta ? esc(meta) + "<br>" : "") +
      "首次 " + fmt(d.first_seen) + " · 最后 " + fmt(d.last_seen) + " · 共进 " + d.visits + " 次<br>" +
      ipLine +
      (d.account ? "<br>登录账号 " + esc(d.account) : "") + "</div>" +
      '<div style="margin-top:9px;display:flex;gap:8px;flex-wrap:wrap">' +
      '<button data-act="note" data-id="' + esc(d.device_id) + '" style="padding:6px 14px;border:1px solid #c9a227;background:#fff;color:#8a6d1f;border-radius:8px;cursor:pointer">备注名字</button>' +
      (d.blocked
        ? '<button data-act="unblock" data-id="' + esc(d.device_id) + '" style="padding:6px 14px;border:none;background:#16a34a;color:#fff;border-radius:8px;cursor:pointer">解除拉黑</button>'
        : '<button data-act="block" data-id="' + esc(d.device_id) + '" style="padding:6px 14px;border:none;background:#dc2626;color:#fff;border-radius:8px;cursor:pointer">拉黑此设备</button>') +
      "</div></div>";
  }
  function render(sec, d){
    var today = d.today || {};
    var devices = (d.devices || []).slice();
    var selfDev = devices.filter(function(x){ return x.device_id === window.__xnDeviceId; })[0];
    var selfIp = selfDev && !isProxyIp(selfDev.last_ip) ? selfDev.last_ip : "";
    function sameIpOf(x){ return !!selfIp && x.device_id !== window.__xnDeviceId && !isProxyIp(x.last_ip) && x.last_ip === selfIp; }
    devices.sort(function(a, b){
      var ra = a.device_id === window.__xnDeviceId ? 0 : sameIpOf(a) ? 1 : 2;
      var rb = b.device_id === window.__xnDeviceId ? 0 : sameIpOf(b) ? 1 : 2;
      return ra - rb;
    });
    var recent = (d.recent || []).slice(0, 20).map(function(v){
      return '<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-bottom:1px solid #f1f5f9;font-size:13px;color:#475569">' +
        "<span>" + fmt(v.ts) + "</span><span>" + esc(v.note || v.account || "未备注") + "</span><span>" + esc(v.page) + "</span><span>" + esc(v.ip) + "</span></div>";
    }).join("");
    sec.innerHTML = '<h3 style="margin:4px 0 2px">访问记录</h3>' +
      '<p style="color:#64748b;font-size:12px;margin:0 0 6px">每 30 秒自动刷新 · 最后更新 ' + fmt(Date.now()) +
      ' <button id="xn-access-refresh" style="margin-left:8px;padding:3px 12px;border:1px solid #c9a227;background:#fff;color:#8a6d1f;border-radius:8px;cursor:pointer">立即刷新</button></p>' +
      '<p style="color:#64748b;font-size:13px;margin:0 0 6px">今天共进 ' + (today.visits || 0) + " 次 · " +
      (today.devices || 0) + " 台设备 · 累计 " + devices.length + " 台设备（记录保留 180 天）</p>" +
      '<p style="color:#94a3b8;font-size:12px;margin:0">红色的是 24 小时内第一次出现、还没备注的新设备。拉黑只认设备，不拉 IP。' +
      (selfIp ? "与本机同 IP 的设备已排在前面，可能是同事。" : "本机当前是代理节点 IP，不做同 IP 判断，靠备注认人。") + '</p>' +
      devices.map(function(x){ return deviceCard(x, sameIpOf(x)); }).join("") +
      '<h4 style="margin:18px 0 4px">最近访问</h4>' + recent;
    var rb = sec.querySelector("#xn-access-refresh");
    if (rb) rb.onclick = function(){ load(sec, true); };
    sec.querySelectorAll("button[data-act]").forEach(function(btn){
      btn.onclick = function(){
        var id = btn.dataset.id, act = btn.dataset.act;
        if (act === "note") {
          var name = prompt("给这台设备备注名字（比如：小王的手机）", "");
          if (name === null) return;
          authFetch("/api/access/device", { method: "POST", body: JSON.stringify({ deviceId: id, note: name }) })
            .then(function(){ load(sec); }).catch(function(){ alert("保存失败，刷新再试"); });
        } else {
          var blocked = act === "block";
          if (blocked && id === window.__xnDeviceId && !confirm("这是你本机，拉黑后你自己也进不来，确定？")) return;
          if (blocked && !confirm("拉黑后这台设备打开系统只看到「无访问权限」，确定？")) return;
          authFetch("/api/access/device", { method: "POST", body: JSON.stringify({ deviceId: id, blocked: blocked }) })
            .then(function(){ load(sec); }).catch(function(){ alert("操作失败，刷新再试"); });
        }
      };
    });
  }
  function load(sec, silent){
    if (!silent) sec.innerHTML = '<p style="color:#64748b">加载访问记录…</p>';
    authFetch("/api/access").then(function(d){ render(sec, d); })
      .catch(function(){ if (!silent) sec.innerHTML = '<p style="color:#dc2626">加载失败：确认已登录后台，刷新页面再试。</p>'; });
  }
  setInterval(function(){
    var sec = document.getElementById("tab_access");
    if (sec && sec.style.display !== "none" && !document.hidden) load(sec, true);
  }, 30000);
  function show(){
    document.querySelectorAll(".tab").forEach(function(t){ t.style.display = "none"; });
    var sec = document.getElementById("tab_access");
    if (sec) sec.style.display = "";
    var title = document.getElementById("vTitle");
    if (title) title.textContent = "访问记录";
    document.querySelectorAll("#vSidebar nav button").forEach(function(b){ b.classList.remove("active"); });
    var btn = document.getElementById("xn-access-btn");
    if (btn) btn.classList.add("active");
    if (sec) load(sec);
  }
  function inject(){
    var admin = document.getElementById("adminSection");
    var nav = document.querySelector("#vSidebar nav");
    if (!admin || !nav || document.getElementById("xn-access-btn")) return;
    if (admin.style.display === "none") return;
    var btn = document.createElement("button");
    btn.type = "button"; btn.id = "xn-access-btn"; btn.dataset.page = "access";
    btn.innerHTML = '<svg class="vIcon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>访问记录';
    btn.onclick = show;
    nav.appendChild(btn);
    var sec = document.createElement("section");
    sec.id = "tab_access"; sec.className = "tab card";
    sec.style.display = "none"; sec.style.padding = "16px 18px";
    admin.appendChild(sec);
  }
  setInterval(inject, 1000);
  inject();
})();

// ---- Admin sidebar polish (admin.html only) ----
// Narrower drawer, hidden scrollbar, full button labels. CSS only;
// remove this block to restore the original sidebar look.
(function(){
  if (location.pathname.indexOf("admin.html") < 0) return;
  if (document.getElementById("xn-admin-nav-style")) return;
  var st = document.createElement("style");
  st.id = "xn-admin-nav-style";
  st.textContent =
    ":root{--side:208px}" +
    "#vSidebar{width:var(--side);box-sizing:border-box;padding:18px 10px 10px}" +
    "#vSidebar .brand{padding:0 8px 16px;gap:9px}" +
    "#vSidebar .brand svg{width:30px;flex-shrink:0}" +
    "#vSidebar .brand strong{font-size:17px}" +
    "#vSidebar nav{overflow-y:auto;overflow-x:hidden;scrollbar-width:none;-ms-overflow-style:none;padding-right:0}" +
    "#vSidebar nav::-webkit-scrollbar{display:none;width:0;height:0}" +
    "#vSidebar nav small{margin:18px 12px 5px}" +
    "#vSidebar button{box-sizing:border-box;width:100%;display:flex;align-items:center;gap:10px;" +
    "background:transparent;color:#c5d8d6;font-size:14px;font-weight:500;line-height:1.35;" +
    "padding:9px 12px;margin:2px 0;border:none;border-radius:9px;box-shadow:none;" +
    "white-space:nowrap;overflow:visible;text-align:left;cursor:pointer}" +
    "#vSidebar button:hover{background:#1d4a4a;color:#fff}" +
    "#vSidebar button.active{background:#087c6d;color:#fff}" +
    "#vSidebar button .vIcon{width:18px;height:18px;flex-shrink:0}" +

    "#vSidebar #btnLogout{background:transparent;color:#f0b4a8;border-top:1px solid rgba(255,255,255,.13);" +
    "border-radius:0;margin-top:8px;padding-top:12px}" +
    "#vSidebar #btnLogout:hover{background:#1d4a4a;color:#fff}" +
    "@media(max-width:850px){#vSidebar{width:min(176px,72vw)!important;min-width:0!important;max-width:176px!important;padding:14px 8px 8px}" +
    "#vSidebar .brand{padding:0 6px 12px;gap:7px}#vSidebar .brand svg{width:26px}" +
    "#vSidebar .brand strong{font-size:15px}#vSidebar .brand small{font-size:11px;white-space:nowrap}" +
    "#vSidebar nav small{margin:14px 8px 4px}" +
    "#vSidebar button{gap:8px;padding:8px 10px;font-size:14px}" +

    "#adminSection{margin-left:0}}";
  (document.head || document.documentElement).appendChild(st);
})();
