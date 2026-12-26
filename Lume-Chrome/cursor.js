function mountCursor(opts, studio, preview) {
  if (!preview) globalThis.lumeRemove?.();
  const controller = new AbortController();
  const listen = (name, fn) =>
    window.addEventListener(name, fn, {
      capture: true,
      passive: true,
      signal: controller.signal,
    });
  const host = document.createElement("div");
  host.style.cssText =
    "all:initial!important;position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483647!important;overflow:hidden!important";
  const root = host.attachShadow({ mode: "closed" });
  const css = document.createElement("style");
  const arrow = document.createElement("div");
  const fill = { Preto: "#111", Branco: "#fff", Lima: "#baff59" }[opts.kind];
  // Each glyph uses the same 40-unit grid. Offsets keep the active point stable.
  function glyph(name) {
    const size = Number(opts.size) || 32;
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    const [hx, hy, d] = {
      arrow: [4, 3, "M4 3 L31 24 L19 24 L25 35 L19 38 L13 26 L4 34 Z"],
      hover: [
        14,
        3,
        "M11 23 V6.5 C11 2 17 2 17 6.5 V17 C17 13 23 13 23 17 V19 C23 15 29 15 29 19 V21 C29 17 35 18 35 22 V26 Q35 32 30 37 H16 Q14 33 10 30 L4 23 C1 19 6 16 9 20 Z",
      ],
      text: [
        20,
        20,
        "M10 5 Q16 5 20 8 Q24 5 30 5 V10 Q22.5 10 22.5 14 V26 Q22.5 30 30 30 V35 Q24 35 20 32 Q16 35 10 35 V30 Q17.5 30 17.5 26 V14 Q17.5 10 10 10 Z",
      ],
      loading: [
        20,
        20,
        "M20 4 A16 16 0 1 1 4 20 A3.5 3.5 0 0 1 11 20 A9 9 0 1 0 20 11 A3.5 3.5 0 0 1 20 4 Z",
      ],
    }[name];
    svg.setAttribute("viewBox", "0 0 40 40");
    svg.setAttribute("width", size);
    svg.setAttribute("height", size);
    svg.dataset.icon = name;
    if (!preview)
      svg.style.cssText =
        "position:absolute;left:" +
        (-hx * size) / 40 +
        "px;top:" +
        (-hy * size) / 40 +
        "px;opacity:0;transition:opacity 85ms ease-out";
    const path = document.createElementNS(ns, "path");
    for (const [k, v] of Object.entries({
      d,
      fill,
      stroke: opts.kind === "Preto" ? "white" : "#171918",
      "stroke-width": 2,
      "stroke-linejoin": "round",
    }))
      path.setAttribute(k, v);
    svg.append(path);
    if (name === "loading") {
      path.style.transformOrigin = "20px 20px";
      path.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
        { duration: 850, iterations: Infinity },
      );
    }
    return svg;
  }
  if (preview) {
    preview.replaceChildren(
      ...["arrow", "hover", "text", "loading"].map(glyph),
    );
    return;
  }
  let state = "arrow",
    lastTarget,
    nativeCursor,
    lastRead = 0,
    poll;
  const icons = {};
  const dynamic = fill && opts.states !== false;
  function setState(next) {
    if (next === state) return;
    icons[state].style.opacity = "0";
    state = next;
    icons[state].style.opacity = "1";
  }
  function hitsText(el, px, py) {
    if (getComputedStyle(el).userSelect === "none") return false;
    const range = document.caretRangeFromPoint(px, py);
    const node = range?.startContainer;
    if (node?.nodeType !== Node.TEXT_NODE || !el.contains(node)) return false;
    const i = range.startOffset;
    range.setStart(node, Math.max(i - 1, 0));
    range.setEnd(node, Math.min(i + 1, node.length));
    return [...range.getClientRects()].some(
      (r) => px >= r.left && px <= r.right && py >= r.top && py <= r.bottom,
    );
  }
  function detect() {
    if (!dynamic || x === undefined) return;
    const px = Math.floor(x),
      py = Math.floor(y);
    let el = document.elementFromPoint(px, py);
    if (!el) return setState("arrow");
    while (el.shadowRoot) {
      const child = el.shadowRoot.elementFromPoint(px, py);
      if (!child || child === el) break;
      el = child;
    }
    const chain = [];
    for (let n = el; n; n = n.getRootNode()?.host) chain.push(n);
    const near = (selector) => chain.some((n) => n.closest(selector));
    if (near('[aria-busy="true"],[data-lume-cursor="loading"]'))
      return setState("loading");
    const now = performance.now();
    if (el !== lastTarget || now - lastRead > 220) {
      // Read the site's cursor without our hiding rule. Restore before painting.
      css.disabled = true;
      try {
        nativeCursor = getComputedStyle(el).cursor.split(",").pop().trim();
      } finally {
        css.disabled = false;
      }
      lastRead = now;
      lastTarget = el;
    }
    if (["progress", "wait"].includes(nativeCursor)) return setState("loading");
    if (
      near('[data-lume-cursor="arrow"],:disabled,[aria-disabled="true"]') ||
      nativeCursor === "not-allowed"
    )
      return setState("arrow");
    if (
      near(
        '[data-lume-cursor="text"],textarea,input:is(:not([type]),[type=text],[type=email],[type=tel],[type=password],[type=search],[type=url],[type=number])',
      ) ||
      el.isContentEditable
    )
      return setState("text");
    if (
      near(
        '[data-lume-cursor="hover"],a[href],button,select,summary,label[for],input,[role="button"],[role="link"],[role="tab"],[role="menuitem"],[role="checkbox"],[role="switch"]',
      ) ||
      nativeCursor === "pointer"
    )
      return setState("hover");
    if (
      ["text", "vertical-text"].includes(nativeCursor) ||
      (nativeCursor === "auto" && hitsText(el, px, py))
    )
      return setState("text");
    setState("arrow");
  }
  if (fill) {
    css.textContent =
      "html,html *,html *::before,html *::after {cursor:none!important}";
    document.documentElement.append(css, host);
    arrow.style.cssText =
      "position:absolute;left:0;top:0;visibility:hidden;filter:drop-shadow(0 2px 2px #0005);transform-origin:0 0;will-change:transform";
    for (const name of dynamic
      ? ["arrow", "hover", "text", "loading"]
      : ["arrow"]) {
      icons[name] = glyph(name);
      arrow.append(icons[name]);
    }
    icons.arrow.style.opacity = "1";
    root.append(arrow);
    if (dynamic)
      poll = setInterval(() => {
        if (!frame) detect();
      }, 140);
  }
  let x,
    y,
    a,
    b,
    last,
    frame,
    press = -500;
  function draw(now) {
    const dt = Math.max(1, Math.min(50, now - last));
    last = now;
    const alpha =
      opts.smooth > 0
        ? 1 - Math.exp(-dt / (now - press < 95 ? 14 : opts.smooth * 1.15))
        : 1;
    x += (a - x) * alpha;
    y += (b - y) * alpha;
    detect();
    arrow.style.transform =
      "translate3d(" +
      x +
      "px," +
      y +
      "px,0) scale(" +
      (1 - 0.18 * Math.max(0, 1 - (now - press) / 190)) +
      ")";
    frame =
      Math.abs(a - x) + Math.abs(b - y) > 0.08 || now - press < 200
        ? requestAnimationFrame(draw)
        : 0;
  }
  function move(e) {
    if (!fill || !e.isTrusted) return;
    a = e.clientX;
    b = e.clientY;
    if (x === undefined) {
      x = a;
      y = b;
      arrow.style.visibility = "visible";
    }
    if (!frame) {
      last = performance.now() - 10;
      frame = requestAnimationFrame(draw);
    }
  }
  listen("pointermove", move);
  listen("pointerout", (e) => {
    if (!e.relatedTarget) {
      arrow.style.visibility = "hidden";
      cancelAnimationFrame(frame);
      frame = 0;
      x = undefined;
    }
  });
  listen("pointerdown", (e) => {
    if (!e.isTrusted) return;
    chrome.runtime
      .sendMessage({
        type: "point",
        studio,
        x: e.clientX / innerWidth,
        y: e.clientY / innerHeight,
        at: Date.now(),
      })
      .catch(() => {});
    if (!fill) return;
    press = performance.now();
    arrow.style.visibility = "visible";
    move(e);
    if (opts.ring) {
      const ring = document.createElement("div");
      ring.style.cssText =
        "position:absolute;border:3px solid #baff62;width:54px;height:54px;border-radius:50%;left:" +
        (e.clientX - 30) +
        "px;top:" +
        (e.clientY - 30) +
        "px";
      root.prepend(ring);
      ring.animate(
        [{ transform: "scale(.2)" }, { transform: "scale(1.25)", opacity: 0 }],
        { duration: 420, easing: "ease-out" },
      ).onfinish = () => ring.remove();
    }
  });
  const timer = setInterval(async () => {
    try {
      if (!chrome.runtime.id) remove();
    } catch {
      remove();
    }
  }, 1000);
  function remove() {
    clearInterval(timer);
    clearInterval(poll);
    controller.abort();
    cancelAnimationFrame(frame);
    css.remove();
    host.remove();
    delete globalThis.lumeRemove;
  }
  globalThis.lumeRemove = remove;
  listen("pagehide", remove);
}
