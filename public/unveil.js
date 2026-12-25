/* unveil.js — runs before the page is drawn for the first time, so it can't be part of the app's own script.
 * Coming from the old design (src/lib/unveil-state.ts), the browser hands over its last picture of that page
 * (a view transition across two pages). It's kept as it is here, with the new design hidden over it, until
 * src/ui/unveil.ts moves them. If that never happens, it's over by itself. */
(function () {
  try {
    if (sessionStorage.getItem("fumen.unveil") !== "new") return;
    sessionStorage.removeItem("fumen.unveil");
  } catch (e) {
    return;
  }
  var root = document.documentElement;
  var style = document.createElement("style");
  style.textContent =
    "@view-transition { navigation: auto; }" +
    ".unveiling body { overflow: hidden; }" +
    ".unveiling #app { view-transition-name: fresh; background: var(--bg-base, #181014); }" +
    ".unveiling #unveil { position: fixed; inset: 0; z-index: 1; overflow: hidden; pointer-events: none; view-transition-name: unveil; }" +
    // without the picture (the browser can't): the app itself is what's hidden and shown
    ".unveiling.no-picture #app { position: relative; z-index: 2; clip-path: inset(0 0 0 100%); }" +
    "::view-transition { background: #0d0c12; }" +
    "::view-transition-group(*), ::view-transition-old(*), ::view-transition-new(*) { animation: none; mix-blend-mode: normal; }" +
    "::view-transition-group(root) { animation: unveil-hold 20s linear; }" +
    "::view-transition-new(root) { opacity: 0; }" +
    "::view-transition-group(unveil) { z-index: 2; }" +
    "::view-transition-group(fresh) { z-index: 3; }" +
    "::view-transition-new(fresh) { clip-path: inset(0 0 0 100%); }" +
    "@keyframes unveil-hold { from, to { opacity: 1; } }";
  document.head.append(style);
  root.classList.add("unveiling");
  var state = (window.__unveil = { picture: null, end: end });
  function end() {
    clearTimeout(late);
    root.classList.remove("unveiling", "no-picture");
    var stage = document.getElementById("unveil");
    if (stage) stage.remove();
    if (state.picture) state.picture.skipTransition();
    // leaving this page later on is an ordinary leave
    style.remove();
  }
  var late = setTimeout(end, 15000);
  function begin(picture) {
    if (document.getElementById("unveil")) return;
    var stage = document.createElement("div");
    stage.id = "unveil";
    document.body.append(stage);
    state.picture = picture;
    if (picture) [picture.ready, picture.finished].forEach(function (p) { p.catch(function () {}); });
    else root.classList.add("no-picture");
  }
  if ("onpagereveal" in window) addEventListener("pagereveal", function (e) { begin(e.viewTransition || null); }, { once: true });
  else addEventListener("DOMContentLoaded", function () { begin(null); }, { once: true });
})();
