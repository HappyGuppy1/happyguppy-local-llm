{
const $ = id => document.getElementById(id);
const API = "https://colaboratory.googleapis.com/v1beta";
const SCOPES = "https://www.googleapis.com/auth/colaboratory https://www.googleapis.com/auth/drive.appdata";
const st = { token: null, exp: 0, runtime: null, kernel: null };

const log = (...a) => { $("log").textContent += a.map(x => typeof x === "string" ? x : JSON.stringify(x)).join(" ") + "\n"; };
const say = t => { $("state").textContent = t; };
const get = k => { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } };
const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

$("cid").value = get("cid");
$("hft").value = get("hft");
{ // köprü sayfasındaki "Siteye bağla" butonu adresi ?kopru= ile getirir
  const k = new URLSearchParams(location.search).get("kopru") || "";
  if (/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(k)) { set("br", k); history.replaceState(null, "", location.pathname); setTimeout(() => say("Köprü bağlandı ✓"), 0); }
}
$("br").value = get("br");
$("save").onclick = () => { set("cid", $("cid").value.trim()); set("hft", $("hft").value.trim()); set("br", $("br").value.trim().replace(/\/+$/, "")); say("Kaydedildi"); };

// Colab makinesine köprü üzerinden gidilir (tarayıcı gerekli başlığı kendisi gönderemiyor)
function bridge() {
  const b = get("br");
  if (!/^https:\/\//.test(b)) throw new Error("Önce köprü adresini yapıştır ve Kaydet");
  return b + "/" + new URL(st.runtime.connectionInfo.url).host;
}

let tc = null;
function tokenClient() {
  const cid = get("cid");
  if (!cid) { say("Önce Client ID yapıştır ve Kaydet"); return null; }
  if (!window.google?.accounts?.oauth2) { say("Google girişi yükleniyor, tekrar dene"); return null; }
  if (!tc) tc = google.accounts.oauth2.initTokenClient({
    client_id: cid, scope: SCOPES,
    callback: r => {
      if (r.error) { say("Giriş hatası: " + r.error); log("login", r); return; }
      st.token = r.access_token; st.exp = Date.now() + (r.expires_in - 60) * 1000;
      say("Giriş yapıldı"); log("login ok, scopes:", r.scope);
      $("open").disabled = false; refresh();
    }
  });
  return tc;
}
$("login").onclick = () => { const c = tokenClient(); if (c) c.requestAccessToken({ prompt: st.token ? "" : "consent" }); };

async function api(path, opt = {}) {
  if (!st.token || Date.now() > st.exp) throw new Error("Giriş süresi doldu, tekrar giriş yap");
  const r = await fetch(API + path, { ...opt, headers: { Authorization: "Bearer " + st.token, "Content-Type": "application/json", ...(opt.headers || {}) } });
  const t = await r.text();
  let j = {}; try { j = t ? JSON.parse(t) : {}; } catch (e) { j = { raw: t }; }
  if (!r.ok) { log(path, r.status, j); throw new Error((j.error && j.error.message) || ("HTTP " + r.status)); }
  return j;
}

async function refresh() {
  try {
    const sub = await api("/subscription");
    log("abonelik:", sub.tier);
    const l = await api("/runtimes");
    const rt = (l.runtimes || [])[0];
    if (rt) use(rt); else { st.runtime = null; say("Giriş yapıldı, GPU kapalı"); $("close").disabled = true; $("run").disabled = true; }
  } catch (e) { say(e.message); }
}

function use(rt) {
  st.runtime = rt; st.kernel = null;
  const a = rt.runtimeSpec || {};
  say("GPU açık: " + (a.accelerator || "?"));
  log("runtime:", rt.name, rt.connectionInfo && rt.connectionInfo.url);
  $("close").disabled = false; $("run").disabled = false;
}

$("open").onclick = async () => {
  $("open").disabled = true; say("GPU isteniyor…");
  try {
    let op = await api("/runtimes", { method: "POST", body: JSON.stringify({ runtimeSpec: { variant: "VARIANT_GPU", accelerator: "T4", shape: "SHAPE_STANDARD" } }) });
    for (let i = 0; i < 20 && !op.done; i++) op = await api("/" + op.name + ":wait?timeout=30s");
    if (op.error) throw new Error(op.error.message || "GPU verilmedi");
    use(op.response);
  } catch (e) {
    say(/quota|exhaust|unavailable|capacity/i.test(e.message) ? "Google GPU kotası dolu, sonra dene" : e.message);
  }
  $("open").disabled = false;
};

$("close").onclick = async () => {
  if (!st.runtime) return;
  say("Kapatılıyor…");
  try { await api("/" + st.runtime.name, { method: "DELETE" }); } catch (e) { log("kapat", e.message); }
  if (st.ws) st.ws.close();
  st.runtime = null; st.kernel = null; say("GPU kapalı");
  $("close").disabled = true; $("run").disabled = true;
};

// Jupyter on the runtime
async function rfetch(path, opt = {}) {
  const ci = st.runtime.connectionInfo;
  const r = await fetch(bridge() + path, { ...opt, headers: { "Content-Type": "application/json", "X-Colab-Runtime-Proxy-Token": ci.token } });
  const t = await r.text();
  log("makine", opt.method || "GET", path, r.status, t.slice(0, 200));
  if (!r.ok) throw new Error("Makine cevabı " + r.status);
  return t ? JSON.parse(t) : {};
}

function uuid() { return crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2); }

async function kernel() {
  if (st.kernel && st.ws && st.ws.readyState === 1) return;
  if (!st.kernel) {
    const ks = await rfetch("/api/kernels");
    st.kernel = (Array.isArray(ks) && ks[0]) ? ks[0].id : (await rfetch("/api/kernels", { method: "POST", body: "{}" })).id;
    log("kernel:", st.kernel);
  }
  const ci = st.runtime.connectionInfo;
  const ws = new WebSocket(bridge().replace(/^http/, "ws") + "/api/kernels/" + st.kernel + "/channels?_t=" + encodeURIComponent(ci.token));
  st.ws = ws;
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error("Makineye canlı bağlantı kurulamadı")); setTimeout(() => no(new Error("Bağlantı zaman aşımı")), 20000); });
  log("websocket açık");
  ws.onmessage = ev => {
    let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
    const t = m.msg_type || (m.header && m.header.msg_type), c = m.content || {};
    log("<-", m.channel || "", t, c.execution_state || c.name || c.status || "");
    if (t === "stream") $("out").textContent += c.text;
    else if (t === "execute_result" || t === "display_data") $("out").textContent += ((c.data && c.data["text/plain"]) || "") + "\n";
    else if (t === "error") $("out").textContent += c.ename + ": " + c.evalue + "\n";
    else if (t === "status" && c.execution_state === "idle" && st.busy) { st.busy = false; say("GPU açık, hücre bitti"); $("run").disabled = false; }
  };
  ws.onclose = e => { log("websocket kapandı", e.code, e.reason || ""); st.ws = null; };
}

$("run").onclick = async () => {
  $("run").disabled = true; $("out").textContent = ""; say("Çalışıyor…");
  try {
    await kernel();
    const id = uuid();
    st.busy = true;
    st.ws.send(JSON.stringify({
      header: { msg_id: id, username: "local-llm", session: uuid(), msg_type: "execute_request", version: "5.3", date: new Date().toISOString() },
      parent_header: {}, metadata: {}, channel: "shell",
      content: { code: $("code").value, silent: false, store_history: true, user_expressions: {}, allow_stdin: false, stop_on_error: true }
    }));
  } catch (e) { say(e.message); $("run").disabled = false; }
};
// geliştirici testi: 1 saatlik giriş anahtarını kopyalar
$("diag").onclick = async () => {
  const t = JSON.stringify({ t: st.token, b: get("br") });
  try { await navigator.clipboard.writeText(t); say("Kopyalandı"); } catch (e) { log(t); say("Kayda yazıldı"); }
};
}
