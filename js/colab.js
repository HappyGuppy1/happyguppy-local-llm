// Google girişi + resmi Colab API + köprü üzerinden Jupyter çekirdeği
import { settings, store } from "./store.js?v=31";

const API = "https://colaboratory.googleapis.com/v1beta";
const SCOPES = "https://www.googleapis.com/auth/colaboratory";
const listeners = new Set();
export const logLines = [];
export function log(...a) {
  const s = new Date().toTimeString().slice(0, 8) + " " + a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ");
  logLines.push(s); if (logLines.length > 300) logLines.shift();
}
export const st = { token: null, exp: 0, user: null, runtime: null, phase: "off", note: "", err: "" };
// phase: off | asking | connecting | on | closing
export function onChange(f) { listeners.add(f); return () => listeners.delete(f); }
function emit() { for (const f of listeners) try { f(st); } catch (e) {} }
function setPhase(p, note = "") { st.phase = p; st.note = note; emit(); }

// ---------- giriş ----------
let tc = null, waiting = null;
function gisReady() {
  return new Promise((ok, no) => {
    let n = 0; const t = setInterval(() => {
      if (window.google?.accounts?.oauth2) { clearInterval(t); ok(); }
      else if (++n > 100) { clearInterval(t); no(new Error("Google girişi yüklenemedi")); }
    }, 100);
  });
}
// Sayfa yenilense de 1 saatlik giriş korunur (şifreli, yalnız bu cihazda)
export async function restoreToken() {
  try { const t = await store.get("kv", "tok"); if (t && t.exp > Date.now() + 60e3) { st.token = t.token; st.exp = t.exp; emit(); } } catch (e) {}
  return signedIn();
}
export function signedIn() { return !!st.token && Date.now() < st.exp; }
export async function signIn(silent = false) {
  const cid = settings().cid;
  if (!cid) throw new Error("Önce Ayarlar'dan Google Client ID'yi kaydet");
  await gisReady();
  if (!tc || tc._cid !== cid) {
    tc = google.accounts.oauth2.initTokenClient({
      client_id: cid, scope: SCOPES,
      callback: r => {
        const w = waiting; waiting = null;
        if (r.error) { w && w.no(new Error(r.error === "access_denied" ? "Giriş reddedildi" : "Giriş hatası: " + r.error)); return; }
        st.token = r.access_token; st.exp = Date.now() + (r.expires_in - 120) * 1000;
        localStorage.setItem("signedOnce", "1");
        store.put("kv", "tok", { token: st.token, exp: st.exp }).catch(() => {});
        emit(); w && w.ok();
      },
      error_callback: e => { const w = waiting; waiting = null; w && w.no(new Error(e.type === "popup_closed" ? "Giriş penceresi kapandı" : "Giriş açılamadı")); },
    });
    tc._cid = cid;
  }
  return new Promise((ok, no) => { waiting = { ok, no }; tc.requestAccessToken({ prompt: silent ? "" : (localStorage.getItem("signedOnce") ? "" : "consent") }); });
}
async function token() {
  if (!signedIn()) await signIn(true);
  return st.token;
}
export async function api(path, opt = {}) {
  const t = await token();
  const r = await fetch(API + path, { ...opt, headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", ...(opt.headers || {}) } });
  const txt = await r.text();
  let j = {}; try { j = txt ? JSON.parse(txt) : {}; } catch (e) { j = { raw: txt }; }
  if (!r.ok) {
    log("api", path, r.status, j.error?.message || txt.slice(0, 200));
    if (r.status === 401) { st.token = null; store.del("kv", "tok").catch(() => {}); emit(); }
    const m = j.error?.message || ("HTTP " + r.status);
    throw new Error(/quota|exhaust|unavailable|capacity|RESOURCE/i.test(m) ? "Google GPU kotası dolu, sonra dene" : m);
  }
  return j;
}

// ---------- GPU makinesi ----------
export async function listRuntimes() { return (await api("/runtimes")).runtimes || []; }
export async function refresh() {
  const rs = await listRuntimes();
  const keep = rs.find(r => r.name === localStorage.getItem("rt")) || rs[0] || null;
  if (keep) { if (st.runtime?.name !== keep.name) kernel.reset(); st.runtime = keep; st.lastUse = st.lastUse || Date.now(); localStorage.setItem("rt", keep.name); setPhase("on"); }
  else if (st.phase !== "asking") { st.runtime = null; kernel.reset(); setPhase("off"); }
  return rs;
}
export async function openGpu() {
  if (st.runtime && st.phase === "on") return st.runtime;
  // açık kalmış bir makine varsa yenisini isteme, onu kullan
  try { await refresh(); if (st.runtime) return st.runtime; } catch (e) { log("liste", e.message); }
  setPhase("asking", "GPU makinesi isteniyor");
  try {
    let op = await api("/runtimes", { method: "POST", body: JSON.stringify({ runtimeSpec: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" } }) });
    for (let i = 0; i < 20 && !op.done; i++) op = await api("/" + op.name + ":wait?timeout=30s");
    if (op.error) throw new Error(/quota|exhaust|unavailable|capacity|RESOURCE/i.test(op.error.message || "") ? "Google GPU kotası dolu, sonra dene" : (op.error.message || "GPU verilmedi"));
    if (!op.done) throw new Error("Google GPU'yu zamanında vermedi, tekrar dene");
    st.runtime = op.response; localStorage.setItem("rt", st.runtime.name);
    st.lastUse = Date.now();
    setPhase("on");
    log("gpu açık", st.runtime.name);
    return st.runtime;
  } catch (e) {
    if (/concurrent assignments/i.test(e.message)) {
      // Google zaten bir makine vermiş: onu bulup kullan
      try { await refresh(); if (st.runtime) return st.runtime; } catch (x) {}
      setPhase("off");
      throw new Error("Hesabında zaten açık bir GPU var. Ana sayfa → Açık kaynaklar'dan kapatıp tekrar dene.");
    }
    setPhase("off"); throw e;
  }
}
export async function closeGpu(name) {
  name = name || st.runtime?.name; if (!name) return;
  if (st.runtime?.name === name) setPhase("closing", "Kapanıyor");
  try { await api("/" + name, { method: "DELETE" }); } catch (e) { log("kapat", e.message); }
  if (st.runtime?.name === name) { st.runtime = null; kernel.reset(); localStorage.removeItem("rt"); setPhase("off"); }
}
async function conn() {
  const rt = st.runtime; if (!rt) throw new Error("GPU kapalı");
  const exp = Date.parse(rt.connectionInfo?.expireTime || 0);
  if (!exp || exp - Date.now() < 5 * 60e3) {
    const fresh = await api("/" + rt.name);
    st.runtime = { ...rt, ...fresh };
  }
  const br = settings().br;
  if (!/^https:\/\//.test(br)) throw new Error("Köprü kurulmamış. Ayarlar → Köprü");
  return { base: br + "/" + new URL(st.runtime.connectionInfo.url).host, token: st.runtime.connectionInfo.token };
}
async function rfetch(path, opt = {}) {
  const c = await conn();
  const r = await fetch(c.base + path, { ...opt, headers: { "Content-Type": "application/json", "X-Colab-Runtime-Proxy-Token": c.token } });
  const t = await r.text();
  if (!r.ok) { log("makine", opt.method || "GET", path, r.status, t.slice(0, 200)); throw new Error(r.status === 404 ? "GPU makinesi kapanmış" : "Makine cevabı " + r.status); }
  return t ? JSON.parse(t) : {};
}

// ---------- Python çekirdeği ----------
const uuid = () => crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2);
export const kernel = {
  id: null, ws: null, session: uuid(), pending: new Map(), opening: null,
  reset() { try { this.ws && this.ws.close(); } catch (e) {} this.ws = null; this.id = null; this.opening = null; for (const p of this.pending.values()) p.drop(); this.pending.clear(); },
  async ensure() {
    if (this.ws && this.ws.readyState === 1) return;
    if (this.opening) return this.opening;
    this.opening = (async () => {
      const key = "k:" + st.runtime.name;
      if (!this.id) {
        const ks = await rfetch("/api/kernels");
        const saved = localStorage.getItem(key);
        this.id = (Array.isArray(ks) && (ks.find(k => k.id === saved) || ks[0]))?.id
          || (await rfetch("/api/kernels", { method: "POST", body: JSON.stringify({ name: "python3" }) })).id;
        localStorage.setItem(key, this.id);
      }
      const c = await conn();
      const ws = new WebSocket(c.base.replace(/^http/, "ws") + "/api/kernels/" + this.id + "/channels?session_id=" + this.session + "&_t=" + encodeURIComponent(c.token));
      await new Promise((ok, no) => {
        const t = setTimeout(() => no(new Error("Makineye bağlanılamadı (zaman aşımı)")), 25000);
        ws.onopen = () => { clearTimeout(t); ok(); };
        ws.onerror = () => { clearTimeout(t); no(new Error("Makineye canlı bağlantı kurulamadı")); };
      });
      ws.onmessage = ev => this.onMsg(ev);
      ws.onclose = e => {
        log("bağlantı kapandı", e.code);
        if (this.ws === ws) this.ws = null;
        for (const p of this.pending.values()) p.drop();
      };
      this.ws = ws;
    })();
    try { await this.opening; } finally { this.opening = null; }
  },
  onMsg(ev) {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    const pid = m.parent_header?.msg_id, p = pid && this.pending.get(pid);
    if (!p) return;
    const t = m.msg_type || m.header?.msg_type, c = m.content || {};
    if (t === "stream") p.out(c.text, c.name === "stderr");
    else if (t === "execute_result" || t === "display_data") {
      if (c.data?.["image/png"]) p.img("data:image/png;base64," + c.data["image/png"]);
      else if (c.data?.["image/jpeg"]) p.img("data:image/jpeg;base64," + c.data["image/jpeg"]);
      else if (c.data?.["text/plain"]) p.out(c.data["text/plain"] + "\n");
    }
    else if (t === "error") p.out((c.traceback || [c.ename + ": " + c.evalue]).join("\n").replace(/\x1b\[[0-9;]*m/g, "") + "\n", true, true);
    else if (t === "execute_reply") p.replied = true, p.status = c.status;
    else if (t === "status" && c.execution_state === "idle" && p.started) p.finish();
    else if (t === "status" && c.execution_state === "busy") p.started = true;
  },
  // Kodu çalıştırır. on.out(text, isErr), on.img(dataUrl). Bağlantı koparsa makine boşalana kadar bekler.
  async run(code, on = {}) {
    st.lastUse = Date.now();
    await this.ensure();
    const id = uuid();
    return new Promise((resolve, reject) => {
      const p = {
        started: false, replied: false, status: "ok", err: false,
        out: (t, e, isErr) => { if (isErr) p.err = true; on.out && on.out(t, e); },
        img: u => on.img && on.img(u),
        finish: () => { this.pending.delete(id); st.lastUse = Date.now(); resolve({ ok: !p.err && p.status !== "error", dropped: false }); },
        drop: () => { this.pending.delete(id); this.waitIdle().then(() => resolve({ ok: !p.err, dropped: true }), reject); },
      };
      this.pending.set(id, p);
      this.ws.send(JSON.stringify({
        header: { msg_id: id, username: "local-llm", session: this.session, msg_type: "execute_request", version: "5.3", date: new Date().toISOString() },
        parent_header: {}, metadata: {}, channel: "shell",
        content: { code, silent: false, store_history: false, user_expressions: {}, allow_stdin: false, stop_on_error: true },
      }));
    });
  },
  async waitIdle() {
    let fails = 0;
    for (let i = 0; i < 2400; i++) {
      try { const k = await rfetch("/api/kernels/" + this.id); fails = 0; if (k.execution_state === "idle") return; }
      catch (e) {
        if (!/kapanmış/.test(e.message)) {
          // internet yok / köprü cevap vermiyor: sonsuza kadar bekleme
          if (++fails >= 20) throw new Error("Makineye ulaşılamıyor (internet bağlantını kontrol et). Model makinede hazırlanmaya devam ediyor, tekrar yazınca kaldığı yerden sürer.");
          await new Promise(r => setTimeout(r, 1500)); continue;
        }
        // çekirdek yok: makine mi kapandı, yoksa Python mu çöktü (bellek)?
        const id = this.id; this.reset();
        let alive = false; try { const ks = await rfetch("/api/kernels"); alive = Array.isArray(ks); } catch (e2) {}
        log("çekirdek kayboldu", id, alive ? "makine açık" : "makine kapalı");
        if (alive) throw new Error("Makinedeki Python durdu (bellek yetmemiş olabilir). Tekrar dene, model açık kalır.");
        throw e;
      }
      await new Promise(r => setTimeout(r, 1500));
    }
  },
  // önceki sayfadan kalmış, takılı bir hücre çekirdeği kilitliyorsa durdur
  async unstick() {
    if (this.pending.size) return;
    try {
      if (!this.id) await this.ensure();
      const k = await rfetch("/api/kernels/" + this.id);
      if (k.execution_state === "busy") { log("çekirdek meşgul, durduruluyor"); await this.interrupt(); await new Promise(r => setTimeout(r, 1500)); }
    } catch (e) { if (/kapanmış/.test(e.message)) throw e; }
  },
  async interrupt() { if (this.id) try { await rfetch("/api/kernels/" + this.id + "/interrupt", { method: "POST", body: "{}" }); } catch (e) {} },
  // Bizim Python kodumuz için (IPython ! komutu yok): çıktı ayrıca dosyaya yazılır, bağlantı koparsa dosyadan okunur
  async runSafe(code, on = {}) {
    const f = "/content/.out_" + uuid().slice(0, 8);
    let got = "";
    const wrapped = "import sys as _s, io as _io\n_hf=open(" + JSON.stringify(f) + ",'w')\nclass _T(_io.TextIOBase):\n  def __init__(s,o): s.o=o\n  def write(s,x): _hf.write(x); _hf.flush(); return s.o.write(x)\n  def flush(s): s.o.flush()\n_so=_s.stdout; _s.stdout=_T(_so)\ntry:\n  exec(compile(" + JSON.stringify(code) + ",'<hücre>','exec'), globals())\nfinally:\n  _s.stdout=_so; _hf.close()";
    const r = await this.run(wrapped, { ...on, out: (t, e) => { if (!e) got += t; on.out && on.out(t, e); } });
    if (r.dropped) {
      await this.ensure();
      let full = "";
      await this.run("print(open(" + JSON.stringify(f) + ").read(), end='')", { out: t => full += t });
      if (full.length > got.length) on.out && on.out(full.slice(got.length), false);
    }
    return r;
  },
};

// Boşta kalınca kapat (sayfa açıkken)
setInterval(() => {
  if (st.phase !== "on" || !st.runtime) return;
  if (kernel.pending.size) { st.lastUse = Date.now(); return; }
  const idle = (settings().idle || 30) * 60e3;
  if (st.lastUse && Date.now() - st.lastUse > idle) { log("boşta, kapatılıyor"); closeGpu(); }
}, 30e3);
