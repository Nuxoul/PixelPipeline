/* A browser that was never used for this page takes the small settings (pp.*) from the last one, before anything else runs; one that was used leaves its own
   for the next. Both pages: <script src="…/first.js" data-url="…">. The server: pixel/lib/page-settings.mjs. A plain script that waits for the answer (it comes
   from this computer), and only until this browser has settings of its own. */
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
