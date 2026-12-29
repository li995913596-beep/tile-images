// 小诺非阻塞 loader（同域静态优先，workers.dev 仅兜底）
// 用法（8 页 body 末尾，替换原 workers.dev script 一行，sales.html 不加）：
//   <script async src="js/xiaonuo-loader.js?v=rel28"></script>
// 设计：
// - 本文件本身 async 加载，注入的 widget 脚本也是 async，绝不阻塞库存查询/DOMContentLoaded。
// - 主源同域 /js/xiaonuo-widget.js（EdgeOne 静态托管，大陆可达）；
//   主源 onerror 或 8 秒未加载完 -> 兜底直连 workers.dev 一次（泰国侧静态故障时救急，
//   大陆兜底大概率不通但 async 挂起不阻塞页面）。
// - widget 内部各段都有 window.__xn* 守卫，主/兜底先后都加载到也不会重复
//   （visit 信标 __xnAccess 守卫保证不重复计数）。
// - 全部失败静默：库存查询、导航、新年静态配色（css）不受影响，只缺小诺本体。
(function () {
  if (window.__xnLoader) return;
  window.__xnLoader = true;
  var PRIMARY = "/js/xiaonuo-widget.js?v=rel29a";
  var FALLBACK = "https://noble-assistant.noble-kyson.workers.dev/widget.js?v=20261226c";
  var TIMEOUT_MS = 8000;
  var settled = false;

  function inject(src, onFail) {
    var s = document.createElement("script");
    s.src = src;
    s.async = true;
    s.onload = function () { settled = true; };
    s.onerror = function () { s.remove(); if (onFail) onFail(); };
    (document.body || document.documentElement).appendChild(s);
    return s;
  }

  function load() {
    var fallbackTried = false;
    function fallback() {
      if (settled || fallbackTried) return;
      fallbackTried = true;
      inject(FALLBACK, null); // 兜底再失败就静默，不重试、不报错
    }
    inject(PRIMARY, fallback);
    setTimeout(fallback, TIMEOUT_MS); // 主源挂起（弱网/被墙）时兜底；已加载则 settled 跳过
  }

  // DOM 就绪后再注入，避免与首屏库存查询抢连接；已就绪则立即。
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", load, { once: true });
  } else {
    load();
  }
})();
