// Sohbet/galeri eşitleme: kullanıcının KENDİ gizli Hugging Face deposu.
// Her şey kasa şifresiyle (PBKDF2 → AES-GCM) şifrelenip öyle yüklenir; Hugging Face içeriği okuyamaz.
import { store, raw, settings, saveSettings } from "./store.js?v=31";
import { log } from "./colab.js?v=31";

const HF = "https://huggingface.co", REPO_NAME = "local-llm-veri";
const listeners = new Set();
export const sy = { state: "off", note: "", last: 0, repo: null };
// state: nohf | nokasa | ready | busy | err
export function onSync(f) { listeners.add(f); return () => listeners.delete(f); }
function emit() { for (const f of listeners) try { f(sy); } catch (e) {} }

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => { let s = ""; const a = new Uint8Array(u); for (let i = 0; i < a.length; i += 0x8000) s += String.fromCharCode(...a.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function hf(path, opt = {}) {
  const t = settings().hft; if (!t) throw new Error("Hugging Face token girilmemiş");
  const r = await fetch(HF + path, { ...opt, headers: { Authorization: "Bearer " + t, ...(opt.headers || {}) } });
  if (r.status === 401) throw new Error("Hugging Face token geçersiz");
  return r;
}
async function repo() {
  if (sy.repo && settings().hfRepo === sy.repo) return sy.repo;
  const cached = settings().hfRepo;
  if (cached) return (sy.repo = cached);
  const me = await (await hf("/api/whoami-v2")).json();
  if (!me.name) throw new Error("Hugging Face hesabı okunamadı");
  const id = me.name + "/" + REPO_NAME;
  const r = await hf("/api/repos/create", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type: "dataset", name: REPO_NAME, private: true }) });
  if (!r.ok && r.status !== 409) throw new Error("Depo açılamadı (" + r.status + "). Token'ın Write yetkisi olmalı.");
  await saveSettings({ hfRepo: id });
  return (sy.repo = id);
}
async function readText(path) {
  const r = await hf("/datasets/" + (await repo()) + "/resolve/main/" + path + "?x=" + Date.now(), { cache: "no-store" });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Okunamadı " + path + " (" + r.status + ")");
  return r.text();
}
async function commit(ops, summary, retry = true) {
  const lines = [{ key: "header", value: { summary } }];
  for (const o of ops) lines.push(o.del ? { key: "deletedFile", value: { path: o.path } } : { key: "file", value: { path: o.path, content: btoa(unescape(encodeURIComponent(o.text))), encoding: "base64" } });
  const r = await hf("/api/datasets/" + (await repo()) + "/commit/main", { method: "POST", headers: { "Content-Type": "application/x-ndjson" }, body: lines.map(l => JSON.stringify(l)).join("\n") });
  if (r.status === 404 && retry) {
    // depo silinmiş (ya da başka hesap): hatırlananı unut, yeniden aç ve bir kez daha dene
    log("hf depo bulunamadı, yeniden açılıyor", sy.repo);
    sy.repo = null; await saveSettings({ hfRepo: "" });
    return commit(ops, summary, false);
  }
  if (!r.ok) { const t = await r.text(); log("hf commit", r.status, t.slice(0, 300)); throw new Error("Hugging Face'e yazılamadı (" + r.status + ")"); }
}

// ---------- kasa ----------
let K = null;
async function loadKey() { if (!K) K = (await raw.get("kv", "__kasa")) || null; return K; }
async function derive(pass, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function seal(obj, k = K) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, enc.encode(JSON.stringify(obj)));
  const out = new Uint8Array(12 + ct.byteLength); out.set(iv); out.set(new Uint8Array(ct), 12);
  return b64(out);
}
async function unseal(text, k = K) {
  const a = unb64(text.trim());
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: a.slice(0, 12) }, k, a.slice(12))));
}
export async function kasaExists() { return (await readText("kasa.json")) != null; }
export async function unlock(pass) {
  if (!pass || pass.length < 6) throw new Error("Kasa şifresi en az 6 karakter olmalı");
  const kj = await readText("kasa.json");
  let k;
  if (kj) {
    const info = JSON.parse(kj); k = await derive(pass, unb64(info.salt));
    try { const c = await unseal(info.check, k); if (c !== "local-llm") throw 0; } catch (e) { throw new Error("Kasa şifresi yanlış"); }
  } else {
    const salt = crypto.getRandomValues(new Uint8Array(16)); k = await derive(pass, salt);
    await commit([{ path: "kasa.json", text: JSON.stringify({ v: 1, salt: b64(salt), check: await seal("local-llm", k) }) }, { path: "README.md", text: "Local LLM verileri. Şifreli, elle değiştirme.\n" }], "kasa");
  }
  await raw.put("kv", "__kasa", k); K = k;
  await refreshState(); await syncNow();
}
export async function forget() { await raw.del("kv", "__kasa"); K = null; await refreshState(); }
export async function refreshState() {
  if (!settings().hft) sy.state = "nohf";
  else if (!(await loadKey())) sy.state = "nokasa";
  else if (sy.state !== "busy" && sy.state !== "err") sy.state = "ready";
  emit(); return sy.state;
}

// ---------- silme kayıtları (başka cihazlara iletmek için) ----------
export async function markDeleted(kind, id) {
  const t = (await store.get("kv", "tomb")) || { chats: {}, images: {} };
  t[kind][id] = Date.now(); await store.put("kv", "tomb", t); schedule();
}

// ---------- eşitleme ----------
let running = null, again = false, timer = null;
export function schedule(ms = 1500) { clearTimeout(timer); timer = setTimeout(() => syncNow().catch(() => {}), ms); }
export async function syncNow() {
  if (running) { again = true; return running; }
  running = (async () => {
    let changed = false;
    try {
      if ((await refreshState()) !== "ready") return false;
      sy.state = "busy"; emit();
      changed = await doSync();
      if (changed) sy.rev = (sy.rev || 0) + 1;
      sy.state = "ready"; sy.note = ""; sy.last = Date.now();
    } catch (e) {
      log("eşitleme", e.message);
      // internet kısa süre koptuysa kırmızı uyarı gösterme, sonraki denemede düzelir
      if (/Failed to fetch|NetworkError|Load failed/i.test(e.message)) { sy.state = K ? "ready" : sy.state; sy.note = ""; schedule(15000); }
      else { sy.state = "err"; sy.note = e.message; }
    }
    emit();
    return changed;
  })();
  try { return await running; } finally { running = null; if (again) { again = false; schedule(300); } }
}
async function doSync() {
  const it = await readText("index.txt");
  const idx = it ? await unseal(it) : { chats: {}, images: {}, cfg: {} };
  idx.chats ||= {}; idx.images ||= {}; idx.cfg ||= {};
  const tomb = (await store.get("kv", "tomb")) || { chats: {}, images: {} };
  const ops = []; let changed = false, idxDirty = false;

  // sohbetler
  const local = {}; for (const c of await store.all("chats")) local[c.id] = c;
  for (const [id, r] of Object.entries(idx.chats)) {
    const l = local[id];
    if (r.d) { if (l && (l.updated || 0) <= r.d) { await store.del("chats", id); changed = true; } delete tomb.chats[id]; continue; }
    if (tomb.chats[id]) continue;
    if (!l || r.u > (l.updated || 0)) {
      const t = await readText("chats/" + id + ".txt"); if (!t) continue;
      const c = await unseal(t); c.updated = r.u; await store.put("chats", id, c); local[id] = c; changed = true;
    }
  }
  for (const [id, d] of Object.entries(tomb.chats)) {
    if (!idx.chats[id]?.d) { idx.chats[id] = { d }; ops.push({ path: "chats/" + id + ".txt", del: true, maybe: true }); idxDirty = true; }
    delete tomb.chats[id];
  }
  for (const c of Object.values(local)) {
    const r = idx.chats[c.id];
    if (r?.d && r.d >= (c.updated || 0)) continue;
    if (!r || r.d || (c.updated || 0) > r.u || r.t !== c.title) {
      ops.push({ path: "chats/" + c.id + ".txt", text: await seal(c) });
      idx.chats[c.id] = { t: c.title, u: c.updated || Date.now() }; idxDirty = true;
    }
  }
  // görseller (değişmez: yalnız ekleme/silme)
  const limg = new Set(await store.keys("images"));
  for (const [id, r] of Object.entries(idx.images)) {
    if (r.d) { if (limg.has(id)) { await store.del("images", id); changed = true; } delete tomb.images[id]; continue; }
    if (tomb.images[id] || limg.has(id)) continue;
    const t = await readText("images/" + id + ".txt"); if (!t) continue;
    const x = await unseal(t);
    await store.put("images", id, { id, prompt: x.prompt, created: x.created, blob: new Blob([unb64(x.b64)], { type: x.type || "image/jpeg" }) });
    limg.add(id); changed = true;
  }
  for (const [id, d] of Object.entries(tomb.images)) {
    if (!idx.images[id]?.d) { idx.images[id] = { d }; ops.push({ path: "images/" + id + ".txt", del: true, maybe: true }); idxDirty = true; }
    delete tomb.images[id];
  }
  for (const id of limg) {
    if (idx.images[id]) continue;
    const x = await store.get("images", id); if (!x?.blob) continue;
    ops.push({ path: "images/" + id + ".txt", text: await seal({ prompt: x.prompt, created: x.created, type: x.blob.type, b64: b64(await x.blob.arrayBuffer()) }) });
    idx.images[id] = { c: x.created }; idxDirty = true;
  }
  // ayarlar: eksik olanı depodan al, değişeni depoya yaz
  const s = settings(), keys = ["cid", "br", "mode"], fill = {};
  for (const k of keys) { if (!s[k] && idx.cfg[k]) fill[k] = idx.cfg[k]; else if (s[k] && s[k] !== idx.cfg[k]) { idx.cfg[k] = s[k]; idxDirty = true; } }
  if (Object.keys(fill).length) { await saveSettings(fill); changed = true; }

  await store.put("kv", "tomb", tomb);
  if (idxDirty) {
    // var olmayan dosyayı silmeye çalışmak commit'i bozar: yalnız depoda olanları sil
    const real = [];
    for (const o of ops) { if (o.del && o.maybe) { if (await readText(o.path) == null) continue; } real.push(o); }
    real.push({ path: "index.txt", text: await seal(idx) });
    await commit(real, "eşitleme");
  }
  return changed;
}
// açılışta, arada bir ve sekmeye dönünce
export function start() {
  refreshState().then(() => syncNow()).catch(() => {});
  setInterval(() => { if (document.visibilityState === "visible") syncNow().catch(() => {}); }, 60000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") syncNow().catch(() => {}); });
}
