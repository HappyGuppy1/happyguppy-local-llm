// Bu cihazda şifreli saklama: IndexedDB + AES-GCM.
// Anahtar tarayıcının içinde "dışarı alınamaz" olarak tutulur (telefondaki Keystore gibi).
const DB = "local-llm", VER = 1;
const STORES = ["kv", "chats", "images", "projects"];
let dbp = null;

function db() {
  if (!dbp) dbp = new Promise((ok, no) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  return dbp;
}
async function tx(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const r = fn(s);
    t.oncomplete = () => ok(r && "result" in r ? r.result : undefined);
    t.onerror = () => no(t.error);
  });
}
export const raw = {
  get: (s, k) => tx(s, "readonly", st => st.get(k)),
  put: (s, k, v) => tx(s, "readwrite", st => st.put(v, k)),
  del: (s, k) => tx(s, "readwrite", st => st.delete(k)),
  keys: (s) => tx(s, "readonly", st => st.getAllKeys()),
  clear: (s) => tx(s, "readwrite", st => st.clear()),
};

let keyp = null;
function key() {
  if (!keyp) keyp = (async () => {
    let k = await raw.get("kv", "__key");
    if (!k) {
      k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
      await raw.put("kv", "__key", k);
    }
    return k;
  })();
  return keyp;
}
const enc = new TextEncoder(), dec = new TextDecoder();

async function seal(id, value) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await key();
  const enc1 = d => crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(id) }, k, d);
  if (value instanceof Blob) return { iv, ct: await enc1(new Uint8Array(await value.arrayBuffer())), blob: value.type };
  // içinde .blob (görsel) olan kayıtlar: görsel ayrı şifrelenir
  if (value && value.blob instanceof Blob) {
    const iv2 = crypto.getRandomValues(new Uint8Array(12));
    const bct = await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv2, additionalData: enc.encode(id + "#blob") }, k, new Uint8Array(await value.blob.arrayBuffer()));
    const meta = { ...value, blob: null };
    return { iv, ct: await enc1(enc.encode(JSON.stringify(meta))), bin: { iv: iv2, ct: bct, type: value.blob.type } };
  }
  return { iv, ct: await enc1(enc.encode(JSON.stringify(value))), blob: null };
}
async function open(id, box) {
  if (!box) return null;
  const k = await key();
  const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.iv, additionalData: enc.encode(id) }, k, box.ct);
  if (box.blob) return new Blob([pt], { type: box.blob });
  const v = JSON.parse(dec.decode(pt));
  if (box.bin) {
    const b = await crypto.subtle.decrypt({ name: "AES-GCM", iv: box.bin.iv, additionalData: enc.encode(id + "#blob") }, k, box.bin.ct);
    v.blob = new Blob([b], { type: box.bin.type });
  }
  return v;
}

export const store = {
  async get(s, id) { return open(s + ":" + id, await raw.get(s, id)); },
  async put(s, id, v) { return raw.put(s, id, await seal(s + ":" + id, v)); },
  del: (s, id) => raw.del(s, id),
  keys: (s) => raw.keys(s),
  async all(s) { const out = []; for (const k of await raw.keys(s)) { try { const v = await store.get(s, k); if (v != null) out.push(v); } catch (e) {} } return out; },
  clear: (s) => raw.clear(s),
};

// Ayarlar: hızlı erişim için bellekte de tutulur
const DEF = { cid: "", br: "", hft: "", mode: "censored", idle: 30, cellMax: 60, lastChat: "" };
let cache = null;
export async function loadSettings() {
  if (!cache) { cache = { ...DEF, ...((await store.get("kv", "settings")) || {}) }; }
  return cache;
}
export function settings() { return cache || DEF; }
export async function saveSettings(patch) {
  const old = await loadSettings();
  // HF token değişince eski hesabın depo adı unutulsun
  if (patch.hft !== undefined && patch.hft !== old.hft && patch.hfRepo === undefined) patch = { ...patch, hfRepo: "" };
  cache = { ...old, ...patch };
  await store.put("kv", "settings", cache);
  return cache;
}
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
