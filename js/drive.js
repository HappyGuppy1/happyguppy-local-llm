// Anahtar kasası: kullanıcının KENDİ Google Drive'ının gizli uygulama klasörü (appDataFolder).
// Kasa şifresiyle şifrelenir; şifre hiçbir yere gönderilmez.
import { st, signIn, signedIn } from "./colab.js?v=12";

const NAME = "local-llm-kasa.json";
const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = u => btoa(String.fromCharCode(...new Uint8Array(u)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function derive(pass, salt) {
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 250000, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function gfetch(url, opt = {}) {
  if (!signedIn()) await signIn(true);
  const r = await fetch(url, { ...opt, headers: { Authorization: "Bearer " + st.token, ...(opt.headers || {}) } });
  if (!r.ok) {
    const t = await r.text();
    if (/has not been used|is disabled|accessNotConfigured/i.test(t)) throw new Error("Drive API açık değil (Colab kurulumu 3. adım)");
    throw new Error("Drive hatası " + r.status);
  }
  return r;
}
async function findId() {
  const q = encodeURIComponent("name='" + NAME + "'");
  const r = await (await gfetch("https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&fields=files(id)&q=" + q)).json();
  return r.files?.[0]?.id || null;
}
export async function backup(pass, data) {
  if (!pass || pass.length < 6) throw new Error("Kasa şifresi en az 6 karakter olmalı");
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await derive(pass, salt), enc.encode(JSON.stringify(data)));
  const body = JSON.stringify({ v: 1, salt: b64(salt), iv: b64(iv), ct: b64(ct), at: new Date().toISOString() });
  const id = await findId();
  if (id) {
    await gfetch("https://www.googleapis.com/upload/drive/v3/files/" + id + "?uploadType=media", { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
  } else {
    const bd = "kasa" + Math.random().toString(36).slice(2);
    const multi = "--" + bd + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n" + JSON.stringify({ name: NAME, parents: ["appDataFolder"] }) +
      "\r\n--" + bd + "\r\nContent-Type: application/json\r\n\r\n" + body + "\r\n--" + bd + "--";
    await gfetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart", { method: "POST", headers: { "Content-Type": "multipart/related; boundary=" + bd }, body: multi });
  }
}
export async function restore(pass) {
  const id = await findId();
  if (!id) throw new Error("Drive'da kasa yok. Önce bir cihazda yedekle.");
  const box = await (await gfetch("https://www.googleapis.com/drive/v3/files/" + id + "?alt=media")).json();
  try {
    const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(box.iv) }, await derive(pass, unb64(box.salt)), unb64(box.ct));
    return JSON.parse(dec.decode(pt));
  } catch (e) { throw new Error("Kasa şifresi yanlış"); }
}
