/* A browser that was never used for this page takes the small settings (pp.*) from the last one, before anything else runs; one that was used leaves its own
   for the next. Both pages: <script src="…/first.js" data-url="…">. The server: pixel/lib/page-settings.mjs. A plain script that waits for the answer (it comes
   from this computer), and only until this browser has settings of its own. */
/* dark or light, before anything is drawn: pp_theme is what he chose last in either page (a cookie: the two pages are on two ports and don't see each other's localStorage) */
(function () { try { var m = /(?:^|; )pp_theme=(light|dark)/.exec(document.cookie), d = document.documentElement; if (m && m[1] === "light") d.dataset.theme = "light"; else if (m) delete d.dataset.theme; if (m && document.currentScript.dataset.side === "pixel") localStorage.setItem("pp.theme", m[1]); } catch (e) { /* dark */ } })();
(function () {
  try {
    var url = document.currentScript.dataset.url, mark = "pp.here", mine = {}, n = 0, i, k;
    if (localStorage.getItem(mark)) return;
    for (i = 0; i < localStorage.length; i++) { k = localStorage.key(i); if (k.indexOf("pp.") === 0) { mine[k] = localStorage.getItem(k); n++; } }
    var x = new XMLHttpRequest();
    if (n) {
      x.open("PUT", url);
      x.setRequestHeader("Content-Type", "application/json");
      x.onload = function () { if (x.status === 200) localStorage.setItem(mark, "1"); };
      x.send(JSON.stringify({ items: mine }));
      return;
    }
    x.open("GET", url, false);
    x.send();
    var items = x.status === 200 && JSON.parse(x.responseText).items;
    if (!items) return;
    for (k in items) localStorage.setItem(k, items[k]);
    localStorage.setItem(mark, "1");
  } catch (e) { /* without: everything is as on the first day */ }
})();
