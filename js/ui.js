// Küçük arayüz yardımcıları
export function h(tag, attrs = {}, ...kids) {
  const [t, ...cls] = tag.split(".");
  const e = document.createElement(t || "div");
  if (cls.length) e.className = cls.join(" ");
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (k === "html") e.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(e.style, v);
    else if (k in e && k !== "list") e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  for (const k of kids.flat(9)) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
const P = {
  back: "M20 11H7.8l5.6-5.6L12 4l-8 8 8 8 1.4-1.4L7.8 13H20z",
  menu: "M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z",
  gear: "M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.7 7.7 0 0 0-1.7-1L15 3h-4l-.4 2.9a7.7 7.7 0 0 0-1.7 1l-2.5-1-2 3.5L6.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1a7.7 7.7 0 0 0 1.7 1L11 21h4l.4-2.9a7.7 7.7 0 0 0 1.7-1l2.5 1 2-3.5zM13 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z",
  chip: "M9 2v2H7a3 3 0 0 0-3 3v2H2v2h2v2H2v2h2v2a3 3 0 0 0 3 3h2v2h2v-2h2v2h2v-2h2a3 3 0 0 0 3-3v-2h2v-2h-2v-2h2V9h-2V7a3 3 0 0 0-3-3h-2V2h-2v2h-2V2zm-1 6h8v8H8z",
  chat: "M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2z",
  db: "M12 3C7 3 4 4.6 4 6.5v11C4 19.4 7 21 12 21s8-1.6 8-3.5v-11C20 4.6 17 3 12 3zm0 2c3.9 0 6 1.1 6 1.5S15.9 8 12 8 6 6.9 6 6.5 8.1 5 12 5z",
  shield: "M12 2 4 5v6c0 5 3.4 9.7 8 11 4.6-1.3 8-6 8-11V5z",
  plus: "M11 5h2v14h-2zM5 11h14v2H5z",
  send: "M3 20.5 21 12 3 3.5v7l12 1.5-12 1.5z",
  img: "M21 19V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2zM8.5 13.5l2.5 3 3.5-4.5 4.5 6H5z",
  home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
  trash: "M6 19a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7H6zM19 4h-3.5l-1-1h-5l-1 1H5v2h14z",
  play: "M8 5v14l11-7z",
  stop: "M6 6h12v12H6z",
  more: "M12 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4zm0 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm0 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4z",
  edit: "M3 17.2V21h3.8L17.8 10l-3.8-3.8zM20.7 7a1 1 0 0 0 0-1.4l-2.3-2.3a1 1 0 0 0-1.4 0l-1.8 1.8 3.7 3.7z",
  refresh: "M17.6 6.4A8 8 0 1 0 19.7 14h-2.1a6 6 0 1 1-1.4-6.2L13 11h7V4z",
  share: "M18 16a3 3 0 0 0-2.4 1.2l-6.7-3.4a3 3 0 0 0 0-1.6l6.7-3.4A3 3 0 1 0 15 7l-6.7 3.4a3 3 0 1 0 0 3.2l6.7 3.4A3 3 0 1 0 18 16z",
  down: "M5 20h14v-2H5zM19 9h-4V3H9v6H5l7 7z",
  key: "M7 14a2 2 0 1 1 0-4 2 2 0 0 1 0 4zm5.6-4A6 6 0 1 0 12.6 14H16v4h4v-4h2v-4z",
  copy: "M16 1H4a2 2 0 0 0-2 2v14h2V3h12zm3 4H8a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11z",
};
export function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("fill", "currentColor");
  const p = document.createElementNS("http://www.w3.org/2000/svg", "path"); p.setAttribute("d", P[name] || ""); s.append(p);
  return s;
}
export function ib(name, onclick, title) { return h("button.ib", { onclick, title, "aria-label": title || name }, icon(name)); }

// Uygulamadaki Screen gibi: üst çubuk + içerik
export function screen(title, { back, left, actions = [] } = {}, ...body) {
  return h("div.screen", {},
    h("div.top", {}, left || (back ? ib("back", () => (typeof back === "function" ? back() : history.length > 1 ? history.back() : go("#/")), "Geri") : null), h("h1", {}, title), ...actions),
    h("div.body", {}, ...body));
}
export function go(hash) { if (location.hash !== hash) location.hash = hash; else window.dispatchEvent(new HashChangeEvent("hashchange")); }

let tt = null;
export function toast(msg, ms = 2600) {
  document.querySelectorAll(".toast").forEach(e => e.remove());
  const e = h("div.toast", {}, msg); document.body.append(e);
  clearTimeout(tt); tt = setTimeout(() => e.remove(), ms);
}
export function dialog(title, body, buttons) {
  return new Promise(res => {
    const close = v => { d.remove(); res(v); };
    const d = h("div.dlg", { onclick: e => { if (e.target === d) close(null); } },
      h("div.box", {}, h("h2", {}, title), body ? (typeof body === "string" ? h("div.sub", {}, body) : body) : null,
        h("div.btns", {}, ...buttons.map(b => h("button.btn" + (b.cls ? "." + b.cls : ""), { onclick: () => close(b.value ?? b.label) }, b.label)))));
    document.body.append(d);
    const f = d.querySelector("input,textarea"); f && setTimeout(() => f.focus(), 50);
  });
}
export async function confirmBox(title, text, yes = "Sil") {
  return (await dialog(title, text, [{ label: "Vazgeç", cls: "sec", value: false }, { label: yes, cls: "danger", value: true }])) === true;
}
export async function prompt(title, value = "", ok = "Kaydet") {
  const inp = h("input.in", { value });
  const r = await dialog(title, inp, [{ label: "Vazgeç", cls: "sec", value: false }, { label: ok, value: true }]);
  return r === true ? inp.value.trim() : null;
}
export function menuAt(x, y, items) {
  document.querySelectorAll(".menu,.scrim2").forEach(e => e.remove());
  const sc = h("div.scrim2", { style: { position: "fixed", inset: 0, zIndex: 40 }, onclick: () => { sc.remove(); m.remove(); } });
  const m = h("div.menu", {}, ...items.map(it => h("button" + (it.danger ? ".d" : ""), { onclick: () => { sc.remove(); m.remove(); it.on(); } }, it.label)));
  document.body.append(sc, m);
  const r = m.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(x, innerWidth - r.width - 8)) + "px";
  m.style.top = Math.max(8, Math.min(y, innerHeight - r.height - 8)) + "px";
}
// Uzun basma (telefonda) ve sağ tık
export function longPress(el, fn) {
  let t = null, sx = 0, sy = 0;
  el.addEventListener("contextmenu", e => { e.preventDefault(); fn(e.clientX, e.clientY); });
  el.addEventListener("touchstart", e => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; t = setTimeout(() => { t = null; el._lp = true; fn(sx, sy); }, 520); }, { passive: true });
  el.addEventListener("touchmove", e => { const p = e.touches[0]; if (Math.abs(p.clientX - sx) > 10 || Math.abs(p.clientY - sy) > 10) { clearTimeout(t); t = null; } }, { passive: true });
  el.addEventListener("touchend", () => { clearTimeout(t); t = null; });
  el.addEventListener("click", e => { if (el._lp) { el._lp = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);
}
export function pill(text, kind = "") { return h("span.pill" + (kind ? "." + kind : ""), {}, h("i"), text); }
export function seg(opts, value, onpick) {
  const box = h("div.seg");
  const draw = v => { box.replaceChildren(...opts.map(([val, lab]) => h("button" + (val === v ? ".on" : ""), { onclick: () => { draw(val); onpick(val); } }, lab))); };
  draw(value); return box;
}
export function ago(ms) {
  const s = Math.round((Date.now() - ms) / 1000);
  if (s < 60) return "az önce"; if (s < 3600) return Math.floor(s / 60) + " dk önce";
  if (s < 86400) return Math.floor(s / 3600) + " sa önce"; return Math.floor(s / 86400) + " gün önce";
}
