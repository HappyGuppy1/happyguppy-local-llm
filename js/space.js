// Görsel servisi: izleyicinin KENDİ Hugging Face hesabında ücretsiz ZeroGPU Space'i (FLUX.1-schnell).
// Site Space'i kendisi kurar; kota izleyicinin kendi ücretsiz ZeroGPU kotasıdır.
import { settings, saveSettings } from "./store.js?v=22";
import { log } from "./colab.js?v=22";

const HF = "https://huggingface.co", NAME = "local-llm-gorsel", CODE_V = 1;
export const LICENSE_URL = "https://huggingface.co/black-forest-labs/FLUX.1-schnell";
const FILES = ["app.py", "requirements.txt", "README.md"];

async function hf(path, opt = {}) {
  const t = settings().hft; if (!t) throw new Error("Hugging Face token girilmemiş");
  return fetch(HF + path, { ...opt, headers: { Authorization: "Bearer " + t, ...(opt.headers || {}) } });
}
const json = (b) => ({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });

// FLUX.1-schnell lisansı bu hesapta kabul edilmiş mi?
export async function licenseOk() {
  try { const r = await hf("/black-forest-labs/FLUX.1-schnell/resolve/main/model_index.json", { cache: "no-store" }); return r.ok; }
  catch (e) { return false; }
}

async function upload(id) {
  const lines = [{ key: "header", value: { summary: "Local LLM görsel servisi v" + CODE_V } }];
  for (const f of FILES) {
    const txt = await (await fetch(new URL("../gorsel/" + f, import.meta.url), { cache: "no-store" })).text();
    lines.push({ key: "file", value: { path: f, content: btoa(unescape(encodeURIComponent(txt))), encoding: "base64" } });
  }
  const r = await hf("/api/spaces/" + id + "/commit/main", { method: "POST", headers: { "Content-Type": "application/x-ndjson" }, body: lines.map(l => JSON.stringify(l)).join("\n") });
  if (!r.ok) throw new Error("Görsel servisi yüklenemedi (" + r.status + ")");
}
async function setSecret(id) {
  await hf("/api/spaces/" + id + "/secrets", json({ key: "HF_TOKEN", value: settings().hft, description: "FLUX.1-schnell indirmek için" })).catch(() => {});
}

let busy = null;
// Space yoksa kurar, kod eskiyse günceller. {id} ya da hata fırlatır.
export function ensureSpace() { return busy || (busy = doEnsure().finally(() => { busy = null; })); }
async function doEnsure() {
  const s = settings();
  if (s.hfSpace && s.hfSpaceV === CODE_V) return { id: s.hfSpace };
  let id = s.hfSpace;
  if (!id) {
    const me = await (await hf("/api/whoami-v2")).json();
    if (!me.name) throw new Error("Hugging Face hesabı okunamadı");
    id = me.name + "/" + NAME;
  }
  const ex = await hf("/api/spaces/" + id);
  if (ex.status === 404 || ex.status === 401) {
    const r = await hf("/api/repos/create", json({ type: "space", name: id.split("/")[1], private: false, sdk: "gradio", hardware: "zero-a10g" }));
    const t = await r.text();
    if (!r.ok && r.status !== 409) { log("space create", r.status, t.slice(0, 300)); throw new Error("Görsel servisi kurulamadı (" + r.status + "): " + t.slice(0, 160)); }
  }
  await setSecret(id);
  await upload(id);
  // donanım isteği (oluştururken alınmadıysa)
  await hf("/api/spaces/" + id + "/hardware", json({ flavor: "zero-a10g" })).catch(() => {});
  await saveSettings({ hfSpace: id, hfSpaceV: CODE_V });
  log("görsel servisi hazırlandı", id);
  return { id };
}

// Space'in durumu: RUNNING | BUILDING | APP_STARTING | SLEEPING | PAUSED | RUNTIME_ERROR | BUILD_ERROR | ...
export async function status(id) {
  const r = await hf("/api/spaces/" + id + "/runtime", { cache: "no-store" });
  if (!r.ok) return { stage: "YOK" };
  const d = await r.json();
  // hesap yeniyken ZeroGPU verilmemiş olabilir: her bakışta tekrar iste
  if (d.hardware?.requested !== "zero-a10g" && d.hardware?.current !== "zero-a10g") await hf("/api/spaces/" + id + "/hardware", json({ flavor: "zero-a10g" })).catch(() => {});
  return { stage: d.stage, error: d.errorMessage || "", hardware: d.hardware?.current };
}
export async function wake(id) { await hf("/api/spaces/" + id + "/restart", { method: "POST" }).catch(() => {}); }
