import { store, loadSettings, saveSettings, settings, uid } from "./store.js?v=21";
import * as C from "./colab.js?v=21";
import * as L from "./llm.js?v=21";
import * as Y from "./sync.js?v=21";
import * as SP from "./space.js?v=21";
import { GUIDES } from "./guides.js?v=21";
import { h, icon, ib, screen, go, toast, dialog, confirmBox, prompt, menuAt, longPress, pill, seg, ago } from "./ui.js?v=21";

const VER = 21;
const GUIDE = { colab: "#/rehber/colab", kopru: "#/rehber/kopru", hf: "#/rehber/hf" };
const app = document.getElementById("app");
let cleanup = [];
function mount(el) { app.replaceChildren(el); scrollTo(0, 0); }
const onGpu = f => { const off = C.onChange(f); cleanup.push(off); };

// ---------------- ortak parçalar ----------------
function setupMissing() { const s = settings(); return !s.cid ? "cid" : !s.br ? "br" : !s.hft ? "hft" : Y.sy.state === "nokasa" ? "kasa" : null; }
function gpuPill() {
  const p = C.st.phase;
  if (p === "on") return pill("Bağlı · T4", "ok");
  if (p === "asking") return pill("Açılıyor · " + (C.st.note || ""), "warn");
  if (p === "closing") return pill("Kapanıyor…", "warn");
  return pill("Oturum kapalı");
}
function loginCard(after) {
  const err = h("div.err");
  const b = h("button.btn", {
    onclick: async () => {
      b.disabled = true; err.textContent = "";
      try { await C.signIn(false); await C.refresh().catch(() => {}); after && after(); }
      catch (e) { err.textContent = e.message; }
      b.disabled = false;
    }
  }, "Google ile giriş yap");
  const fix = h("button.btn.sec", { onclick: () => { localStorage.setItem("ll-adim-colab", String(GUIDES.colab.steps.findIndex(s => s.f))); go("#/rehber/colab"); } }, "Hata mı verdi? Client ID'yi değiştir");
  return h("div.card", {}, h("b", {}, "Google hesabınla giriş yap"), h("div.sub", {}, "GPU senin Google hesabının ücretsiz Colab hakkından açılır."), b, err, fix);
}

// Kasa şifresi: sohbetler/galeri kendi gizli Hugging Face deponda, bu şifreyle kilitli
function kasaCard(after) {
  const msg = h("div.sub"), p1 = h("input.in", { type: "password", placeholder: "Kasa şifresi (en az 6 karakter)", autocomplete: "new-password" });
  const p2 = h("input.in", { type: "password", placeholder: "Kasa şifresi tekrar", autocomplete: "new-password", style: { display: "none" } });
  let exists = null;
  const b = h("button.btn", { onclick: async () => {
    msg.style.color = ""; b.disabled = true; msg.textContent = "Bağlanıyor…";
    try {
      if (exists === null) exists = await Y.kasaExists();
      if (!exists && p2.style.display === "none") { p2.style.display = ""; b.disabled = false; msg.textContent = "İlk kez: şifreyi bir kez daha yaz. Unutursan sohbetler açılmaz."; return; }
      if (!exists && p1.value !== p2.value) throw new Error("İki şifre aynı değil");
      await Y.unlock(p1.value);
      msg.textContent = "✓ Bağlandı"; msg.style.color = "var(--ok)"; after && after();
    } catch (e) { msg.textContent = e.message; msg.style.color = "var(--bad)"; }
    b.disabled = false;
  } }, "Kasayı aç");
  return h("div.card", {}, h("b", {}, "Kasa şifresi"),
    h("div.sub", {}, "Sohbetlerin ve görsellerin kendi gizli Hugging Face deponda bu şifreyle kilitli durur. Telefonda ve bilgisayarda aynı şifreyi yazınca hepsi görünür."),
    p1, p2, b, msg);
}
function syncPill() {
  const s = Y.sy.state;
  if (s === "busy") return pill("Eşitleniyor…", "warn");
  if (s === "ready") return pill("Her cihazda · eşitlendi", "ok");
  if (s === "err") return pill("Eşitlenemedi: " + Y.sy.note, "bad");
  return null;
}

// ---------------- Ana sayfa ----------------
async function Home() {
  const projects = (await store.keys("projects")).length, chats = (await store.keys("chats")).length;
  const stat = (label, value, color) => h("div.stat", {}, h("b", { style: { color: color || "var(--text)" } }, value), h("span", {}, label));
  const big = (ic, title, sub, tint, to) => h("div.card.hi.tap.tile", { onclick: () => go(to), style: { borderColor: "var(--line)" } },
    h("div.ic", { style: { background: tint + "22", color: tint } }, icon(ic)), h("div.grow", {}, h("b", {}, title), h("div.sub", {}, sub)));
  const small = (ic, title, sub, to) => h("div.card.tap.tile.small", { onclick: () => go(to) }, h("div.ic", {}, icon(ic)), h("div.grow", {}, h("b", {}, title), h("div.sub", {}, sub)));
  const statsRow = h("div.stats", {},
    stat("Açık oturum", C.st.phase === "on" ? "1" : "0", C.st.phase === "on" ? "var(--text)" : "var(--warn)"),
    stat("Proje", String(projects)), stat("Sohbet", String(chats)));
  const miss = setupMissing();
  const setup = miss ? h("div.card", { style: { borderColor: "#3b4a7a" } },
    h("b", {}, "Kurulum"), h("div.sub", {}, "Her şey senin kendi hesaplarında çalışır. Üç kurulum sayfasını sırayla yap:"),
    step(1, "Google (Colab) anahtarı", !!settings().cid, GUIDE.colab),
    step(2, "Köprü (Cloudflare)", !!settings().br, GUIDE.kopru),
    step(3, "Hugging Face (görsel + sohbet deposu)", !!settings().hft && Y.sy.state !== "nokasa" && Y.sy.state !== "nohf", GUIDE.hf),
    h("button.btn.sec", { onclick: () => go("#/ayarlar") }, "Anahtarları yapıştır (Ayarlar)")) : null;
  const login = !miss && !C.signedIn() ? loginCard(() => route()) : null;
  mount(screen("Local LLM", { actions: [ib("gear", () => go("#/ayarlar"), "Ayarlar")] },
    setup, login, statsRow,
    h("div.label", {}, "GPU kaynakları"),
    big("chip", "Colab", "T4 ücretsiz · not defteri", "#8fa8ff", "#/projeler"),
    big("chat", "LLM", "Sohbet · görsel de üretir · galeri", "#5eead4", "#/llm"),
    h("div.label", {}, "Diğer"),
    small("img", "Galeri", "Üretilen görseller · her cihazda", "#/galeri"),
    small("shield", "Açık kaynaklar", "Açık GPU makineleri", "#/kaynaklar"),
    h("div.dim", { style: { textAlign: "center", marginTop: "8px" } }, "sürüm " + VER)));
  onGpu(() => { statsRow.firstChild.querySelector("b").textContent = C.st.phase === "on" ? "1" : "0"; });
}
function step(n, text, done, url) {
  return h("a", { href: url, style: { textDecoration: "none", color: "inherit" } },
    h("div.row", { style: { padding: "6px 0" } }, h("span.pill" + (done ? ".ok" : ""), {}, h("i"), done ? "Tamam" : String(n)), h("span.grow", {}, text), h("span", { style: { color: "var(--accent)" } }, done ? "" : "Aç ↗")));
}

// ---------------- Ayarlar ----------------
async function Settings() {
  const s = await loadSettings();
  const cid = h("input.in", { value: s.cid, placeholder: "…apps.googleusercontent.com", autocomplete: "off" });
  const br = h("input.in", { value: s.br, placeholder: "https://local-llm-kopru.….workers.dev", autocomplete: "off" });
  const hft = h("input.in", { value: s.hft, type: "password", placeholder: "hf_…", autocomplete: "off" });
  const msg = h("div.sub");
  const save = h("button.btn", {
    onclick: async () => {
      await saveSettings({ cid: cid.value.trim(), br: br.value.trim().replace(/\/+$/, ""), hft: hft.value.trim() });
      msg.textContent = "Kaydedildi ✓"; toast("Kaydedildi");
    }
  }, "Kaydet");
  const link = (t, u) => h("a", { href: u }, t + " →");
  const logPre = h("pre");
  mount(screen("Ayarlar", { back: "#/" },
    h("div.label", {}, "Kurulum"),
    h("div.card", {},
      h("label.field", {}, h("span", {}, "Google Client ID"), cid), h("div.dim", {}, link("Colab kurulumu", GUIDE.colab)),
      h("label.field", {}, h("span", {}, "Köprü adresi"), br), h("div.dim", {}, link("Köprü kurulumu", GUIDE.kopru)),
      h("label.field", {}, h("span", {}, "Hugging Face token"), hft), h("div.dim", {}, link("Hugging Face kurulumu", GUIDE.hf)),
      save, msg, h("div.dim", {}, "Anahtarlar bu cihazda şifreli durur. Client ID ve köprü adresi kasa açıkken diğer cihazlarına da kendiliğinden gider.")),
    h("div.label", {}, "LLM modeli"),
    h("div.card", {}, seg([["censored", "Sansürlü"], ["uncensored", "Sansürsüz"]], s.mode, v => { saveSettings({ mode: v }); toast("Model bir sonraki mesajda değişir"); }),
      h("div.sub", {}, "Sansürlü: normal GLM-4.7-Flash. Sansürsüz: aynı modelin ret davranışı kaldırılmış sürümü (siber güvenlik çalışmaları için). Model bir sonraki mesajda değişir.")),
    h("div.label", {}, "Görsel üretme"),
    h("div.card", {}, imgState(), h("div.sub", {}, "Sansürlü FLUX.1-schnell, senin Hugging Face hesabındaki ücretsiz GPU servisinde (site kendisi kurar). Servis hazır değilse ya da günlük ücretsiz kota bittiyse Colab GPU'nda daha basit bir modelle üretilir. Sohbette \"bir kedi resmi çiz\" gibi yazınca üretilir. Görseller kendi gizli Hugging Face deponda şifreli durur.")),
    h("div.label", {}, "Oturum"),
    h("div.card", {},
      h("b", {}, "Boşta kalınca kapat"), seg([[15, "15 dk"], [30, "30 dk"], [60, "1 sa"]], s.idle, v => saveSettings({ idle: v })),
      h("div.sub", {}, "Son işten sonra GPU bu süre açık kalır, sonra kendiliğinden kapanır (kotan boşa gitmesin). Bu sayfa açıkken çalışır."),
      h("b", {}, "Tek hücre en fazla"), seg([[30, "30 dk"], [60, "1 sa"], [180, "3 sa"]], s.cellMax, v => saveSettings({ cellMax: v })),
      h("div.sub", {}, "Bir hücre bu süreden uzun çalışırsa (ör. sonsuz döngü) durdurulur.")),
    h("div.label", {}, "Sohbet deposu (Hugging Face)"),
    Y.sy.state === "nokasa" ? kasaCard(() => route()) : Y.sy.state === "nohf" ? h("div.card", {}, h("div.sub", {}, "Önce Hugging Face token'ını kaydet.")) :
      h("div.card", {}, h("div.row", {}, h("b.grow", {}, "Sohbetler her cihazda"), syncPill()),
        h("div.sub", {}, "Depo: " + (settings().hfRepo || "…") + " (gizli, şifreli). Telefonda ve bilgisayarda aynı kasa şifresiyle aynı sohbetler görünür."),
        h("div.btns", {}, h("button.btn.sec", { onclick: async () => { await Y.syncNow(); toast(Y.sy.state === "err" ? Y.sy.note : "Eşitlendi ✓"); route(); } }, "Şimdi eşitle"),
          h("button.btn.sec", { onclick: async () => { if (await confirmBox("Bu cihazda kasa kapatılsın mı?", "Sohbetler bu cihazda kalır, ama yeni değişiklikler eşitlenmez. Tekrar açmak için şifre gerekir.")) { await Y.forget(); route(); } } }, "Bu cihazda kilitle"))),
    h("details.log", { ontoggle: () => { logPre.textContent = C.logLines.join("\n") || "boş"; } }, h("summary", {}, "Teknik kayıt (sürüm " + VER + ")"), logPre)));
}

// ---------------- Açık kaynaklar ----------------
async function Resources() {
  const list = h("div", { style: { display: "flex", flexDirection: "column", gap: "10px" } });
  const load = async () => {
    list.replaceChildren(h("div.sub", {}, "Yükleniyor…"));
    if (!C.signedIn()) { list.replaceChildren(loginCard(load)); return; }
    try {
      const rs = await C.refresh();
      if (!rs.length) { list.replaceChildren(h("div.card", {}, h("b", { style: { color: "var(--ok)" } }, "✓ Açık GPU yok"), h("div.sub", {}, "Kotan harcanmıyor."))); return; }
      list.replaceChildren(...rs.map(r => h("div.card", {},
        h("div.row", {}, h("div.grow", {}, h("b", {}, "Colab " + (r.runtimeSpec?.accelerator || "GPU")), h("div.dim.mono", {}, r.name.split("/").pop())), pill("Açık", "ok")),
        h("button.btn.danger", { onclick: async e => { e.target.disabled = true; await C.closeGpu(r.name); toast("Kapatıldı"); load(); } }, "Kapat"))),
        h("button.btn.danger", { onclick: async () => { for (const r of rs) await C.closeGpu(r.name); toast("Hepsi kapatıldı"); load(); } }, "Hepsini kapat"));
    } catch (e) { list.replaceChildren(h("div.err", {}, e.message)); }
  };
  mount(screen("Açık kaynaklar", { back: "#/", actions: [ib("refresh", load, "Yenile")] }, list));
  load();
}

// ---------------- Projeler (Colab not defteri) ----------------
async function Projects() {
  const ps = (await store.all("projects")).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  const list = ps.length ? ps.map(p => h("div.card.tap", { onclick: () => go("#/defter/" + p.id) },
    h("div.row", {}, h("b.grow", {}, p.name), h("span.pill", {}, h("i"), "T4 · ücretsiz")),
    p.desc ? h("div.sub", {}, p.desc) : null,
    h("div.dim", {}, p.cells.length + " hücre" + (p.ran ? " · son çalışma " + ago(p.ran) : ""))))
    : [h("div.empty", {}, "Henüz proje yok. Sağ alttaki + ile ilk not defterini oluştur.")];
  mount(h("div", {}, screen("Colab", { back: "#/" }, ...list), h("button.fab", { onclick: newProject, "aria-label": "Yeni proje" }, icon("plus"))));
}
async function newProject() {
  const name = h("input.in", { placeholder: "Proje adı" }), desc = h("input.in", { placeholder: "Açıklama (isteğe bağlı)" });
  const r = await dialog("Yeni Colab projesi", h("div", { style: { display: "flex", flexDirection: "column", gap: "10px" } }, name, desc),
    [{ label: "Vazgeç", cls: "sec", value: false }, { label: "Oluştur ve not defterini aç", value: true }]);
  if (r !== true) return;
  const p = { id: uid(), name: name.value.trim() || "Not defteri", desc: desc.value.trim(), created: Date.now(), updated: Date.now(),
    cells: [{ id: uid(), code: "!nvidia-smi --query-gpu=name,memory.total --format=csv", out: "" }] };
  await store.put("projects", p.id, p);
  go("#/defter/" + p.id);
}
async function Notebook(id) {
  const p = await store.get("projects", id);
  if (!p) return go("#/projeler");
  const save = () => { p.updated = Date.now(); return store.put("projects", p.id, p); };
  const sess = h("div.card");
  const drawSess = () => {
    const ph = C.st.phase;
    const err = h("div.err");
    sess.replaceChildren(
      h("div.row", {}, h("b.grow", {}, "Oturum"), gpuPill()),
      !C.signedIn() ? loginCard(drawSess) :
        ph === "on" ? h("button.btn.danger", { onclick: async () => { await C.closeGpu(); } }, "Oturumu kapat")
          : h("button.btn", { disabled: ph !== "off", onclick: async () => { try { await C.openGpu(); } catch (e) { err.textContent = e.message; } } }, ph === "asking" ? "Açılıyor…" : "Oturum aç"),
      err, h("div.dim", {}, "Boşta kalırsa " + settings().idle + " dk sonra kapanır. Oturum süreleri Ayarlar'dan gelir."));
  };
  onGpu(drawSess); drawSess();
  const cellsBox = h("div", { style: { display: "flex", flexDirection: "column", gap: "12px" } });
  const runCell = async (c, view) => {
    if (C.st.phase !== "on") { try { await C.openGpu(); } catch (e) { view.out.textContent = e.message; view.out.className = "out e"; return; } }
    c.out = ""; view.out.replaceChildren(); view.out.style.display = "block"; view.out.textContent = "Hücre çalışıyor…";
    view.runBtn.replaceChildren(icon("stop")); view.running = true;
    let first = true;
    const limit = setTimeout(() => { C.kernel.interrupt(); view.out.append(h("div.e", {}, "\nHücre süre sınırına ulaştı, durduruldu.")); }, (settings().cellMax || 60) * 60e3);
    try {
      await C.kernel.run(c.code, {
        out: (t, isErr) => { if (first) { view.out.textContent = ""; first = false; } c.out += t; view.out.append(isErr ? h("span.e", {}, t) : t); view.out.scrollTop = 1e9; },
        img: u => { if (first) { view.out.textContent = ""; first = false; } view.out.append(h("img", { src: u })); },
      });
      if (first) view.out.textContent = "✓ Bitti (çıktı yok)";
    } catch (e) { view.out.textContent = e.message; view.out.className = "out e"; }
    clearTimeout(limit);
    view.running = false; view.runBtn.replaceChildren(icon("play"));
    p.ran = Date.now(); save();
  };
  const views = [];
  const drawCells = () => {
    views.length = 0;
    cellsBox.replaceChildren(...p.cells.map((c, i) => {
      const ta = h("textarea.code", { value: c.code, spellcheck: false, oninput: () => { c.code = ta.value; grow(); save(); } });
      const grow = () => { ta.style.height = "auto"; ta.style.height = (ta.scrollHeight + 2) + "px"; }; requestAnimationFrame(grow);
      const out = h("pre.out", { style: { display: c.out ? "block" : "none" } }, c.out || "");
      const view = { out, running: false };
      view.runBtn = h("button.ib", { onclick: () => view.running ? C.kernel.interrupt() : runCell(c, view), "aria-label": "Çalıştır", style: { color: "var(--ok)" } }, icon("play"));
      views.push([c, view]);
      return h("div.cell", {}, ta, out, h("div.bar", {}, view.runBtn, h("span.grow.dim", {}, "[" + (i + 1) + "]"),
        h("button.ib", { onclick: () => { navigator.clipboard?.writeText(c.out || ""); toast("Kopyalandı"); }, "aria-label": "Çıktıyı kopyala" }, icon("copy")),
        h("button.ib", { onclick: async () => { if (await confirmBox("Hücreyi sil", "Bu hücre silinsin mi?")) { p.cells.splice(i, 1); await save(); drawCells(); } }, "aria-label": "Hücreyi sil" }, icon("trash"))));
    }));
  };
  drawCells();
  mount(screen(p.name, {
    back: "#/projeler", actions: [ib("more", e => menuAt(e.clientX, e.clientY, [
      { label: "Yeniden adlandır", on: async () => { const n = await prompt("Proje adı", p.name); if (n) { p.name = n; await save(); route(); } } },
      { label: "Projeyi sil", danger: true, on: async () => { if (await confirmBox("Proje silinsin mi?", "Tüm hücreler silinir.")) { await store.del("projects", p.id); go("#/projeler"); } } },
    ]), "Menü")]
  }, sess, cellsBox,
    h("div.btns", {}, h("button.btn.sec", { onclick: async () => { p.cells.push({ id: uid(), code: "", out: "" }); await save(); drawCells(); } }, "+ Kod hücresi"),
      h("button.btn.sec", { onclick: async () => { for (const [c, v] of [...views]) { await runCell(c, v); if (C.st.phase !== "on") break; } } }, "Tümünü çalıştır"))));
}

// ---------------- LLM sohbet ----------------
const chatState = { busy: false, model: "off", pct: 0, stats: null };
function groupOf(ms) {
  const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t = d0.getTime();
  return ms >= t ? "Bugün" : ms >= t - 864e5 ? "Dün" : ms >= t - 7 * 864e5 ? "Son 7 gün" : "Daha eski";
}
async function Llm(chatId) {
  const all = (await store.all("chats")).sort((a, b) => b.updated - a.updated);
  if (!chatId) { const last = settings().lastChat; chatId = all.find(c => c.id === last)?.id || all[0]?.id || null; }
  let chat = chatId ? all.find(c => c.id === chatId) : null;
  if (chat) saveSettings({ lastChat: chat.id });
  const root = h("div.chat");
  const msgs = h("div.msgs");
  const ta = h("textarea", { placeholder: "Mesaj yaz…", rows: 1, oninput: () => { ta.style.height = "auto"; ta.style.height = Math.min(160, ta.scrollHeight) + "px"; sendBtn.disabled = !ta.value.trim() || chatState.busy; } });
  const sendBtn = h("button.send", { disabled: true, onclick: () => send(), "aria-label": "Gönder" }, icon("send"));
  ta.addEventListener("keydown", e => { if (e.key === "Enter" && !e.shiftKey && matchMedia("(pointer:fine)").matches) { e.preventDefault(); send(); } });
  const mstate = h("div.mstate");
  const model = () => L.MODELS[settings().mode === "uncensored" ? "uncensored" : "censored"];
  const drawState = () => {
    const ph = C.st.phase;
    let t, k = "";
    if (chatState.model === "setup") { t = chatState.step === "indir" ? "Model indiriliyor · %" + (chatState.pct || 0) : chatState.step === "kur" ? "Model hazırlanıyor · kurulum" : "Model hazırlanıyor · yükleniyor"; k = "warn"; }
    else if (ph === "asking") { t = "Açılıyor · GPU makinesi isteniyor"; k = "warn"; }
    else if (ph === "on" && L.modelReady()) { t = model().name + (chatState.stats ? " · " + chatState.stats + " tok/s" : " · hazır"); k = "ok"; }
    else if (ph === "on") { t = "Oturum açık · model yüklenmedi"; }
    else t = "Model kapalı · mesaj yazınca başlar";
    mstate.replaceChildren(...[pill(t, k), ph === "on" ? h("button.btn.sm.sec", { onclick: async () => { await C.closeGpu(); L.forgetModel(); drawState(); } }, "Kapat") : null].filter(Boolean));
  };
  onGpu(() => { if (C.st.phase !== "on") L.forgetModel(); drawState(); });
  const drawMsgs = () => {
    if (!chat || !chat.messages.length) {
      msgs.replaceChildren(h("div.empty", {}, h("b", {}, model().name), "Mesaj yazınca GPU ve model kapalıysa kendiliğinden açılır (ilk açılış birkaç dakika sürer).", h("br"), h("br"), "Görsel de üretir: \"bir kedi resmi çiz\" yaz."));
      return;
    }
    msgs.replaceChildren(...chat.messages.map(m => msgView(m)));
    msgs.scrollTop = 1e9;
  };
  const msgView = m => {
    if (m.role === "user") return h("div.bub.me", {}, m.text);
    const b = h("div.bub.ai" + (m.error ? ".err" : "") + (m.pending ? ".dim" : ""), {}, m.text || (m.pending ? "…" : ""));
    if (m.stats) b.append(h("span.ft", {}, m.stats + " tok/s"));
    if (m.imgStatus === "gen") b.append(h("div.gen", {}, "Görsel üretiliyor…"));
    else if (m.imgStatus === "err") b.append(h("div.gen", { style: { color: "var(--bad)" } }, m.imgErr || "Görsel üretilemedi"));
    else if (m.image) {
      const img = h("img", { alt: m.imgPrompt || "", onclick: () => go("#/gorsel/" + m.image) });
      store.get("images", m.image).then(x => { if (x?.blob) img.src = URL.createObjectURL(x.blob); else img.replaceWith(h("div.gen", {}, "Görsel galeriden silinmiş.")); });
      b.append(img);
    }
    m._el = b; return b;
  };
  const persist = async () => { if (!chat) return; chat.updated = Date.now(); const clean = { ...chat, messages: chat.messages.map(({ _el, pending, ...x }) => x) }; await store.put("chats", chat.id, clean); Y.schedule(); };
  async function send() {
    const text = ta.value.trim(); if (!text || chatState.busy) return;
    if (!C.signedIn()) { try { await C.signIn(false); } catch (e) { toast(e.message); return; } }
    if (setupMissing() === "cid" || setupMissing() === "br") { toast("Önce kurulumu bitir (Ayarlar)"); return; }
    chatState.busy = true; sendBtn.disabled = true; ta.value = ""; ta.style.height = "auto";
    if (!chat) { chat = { id: uid(), title: text.slice(0, 40), created: Date.now(), updated: Date.now(), messages: [] }; saveSettings({ lastChat: chat.id }); history.replaceState(null, "", "#/llm/" + chat.id); }
    chat.messages.push({ role: "user", text, ts: Date.now() });
    const ai = { role: "assistant", text: "", ts: Date.now(), pending: true };
    chat.messages.push(ai); drawMsgs(); await persist();
    const setText = t => { ai.text = t; if (ai._el) { ai._el.firstChild ? (ai._el.firstChild.textContent = t) : ai._el.append(t); } msgs.scrollTop = 1e9; };
    try {
      if (C.st.phase !== "on") { setText("Model hazırlanınca cevaplanacak…"); await C.openGpu(); }
      if (!L.modelReady()) {
        chatState.model = "setup"; chatState.step = "kur"; drawState();
        setText("Model hazırlanıyor… (ilk açılışta birkaç dakika)");
        await L.setupModel((s, pct) => { chatState.step = s; if (pct != null) chatState.pct = pct; drawState(); });
        chatState.model = "on"; drawState();
      }
      setText("Yazıyor…"); const t0 = Date.now(); let first = false;
      const tick = setInterval(() => { if (!first) setText("Yazıyor… " + Math.round((Date.now() - t0) / 1000) + " sn"); }, 1000);
      const hist = chat.messages.filter(m => m !== ai && !m.error).slice(-30).map(m => ({ role: m.role, content: m.text }));
      let r;
      try { r = await L.chat(hist, t => { if (!first && t.trim()) { first = true; ai.pending = false; if (ai._el) ai._el.className = "bub ai"; } if (first) setText(L.hideTag(t)); }); }
      finally { clearInterval(tick); ai.pending = false; if (ai._el) ai._el.className = "bub ai"; }
      const sp = L.splitImage(r.text, text);
      ai.text = sp.text || (sp.prompt ? "" : "(boş cevap)"); ai.stats = r.stats; chatState.stats = r.stats;
      if (sp.prompt) { ai.imgPrompt = sp.prompt; ai.imgStatus = "gen"; }
      if (sp.prompt && sp.fromUser) { drawMsgs(); sp.prompt = await L.englishPrompt(sp.prompt); ai.imgPrompt = sp.prompt; }
      drawMsgs(); drawState(); await persist();
      if (sp.prompt) {
        try {
          const blob = await L.makeImage(sp.prompt);
          const img = { id: uid(), prompt: sp.prompt, created: Date.now(), blob };
          await store.put("images", img.id, img); Y.schedule();
          ai.image = img.id; ai.imgStatus = "done";
        } catch (e) { ai.imgStatus = "err"; ai.imgErr = e.message; }
        drawMsgs(); await persist();
      }
    } catch (e) {
      chatState.model = C.st.phase === "on" && L.modelReady() ? "on" : "off";
      ai.pending = false; ai.error = true; ai.text = "Hata: " + e.message; drawMsgs(); await persist(); drawState();
    }
    chatState.busy = false; sendBtn.disabled = !ta.value.trim();
  }
  // sol menü
  const drawer = h("div.drawer"), scrim = h("div.scrim", { onclick: () => root.classList.remove("dopen") });
  const drawDrawer = async () => {
    const list = (await store.all("chats")).sort((a, b) => b.updated - a.updated);
    const groups = {};
    for (const c of list) (groups[groupOf(c.updated)] ||= []).push(c);
    const items = [];
    for (const g of ["Bugün", "Dün", "Son 7 gün", "Daha eski"]) if (groups[g]) {
      items.push(h("div.dgrp", {}, g));
      for (const c of groups[g]) {
        const b = h("button.ditem" + (chat && c.id === chat.id ? ".on" : ""), { onclick: () => { root.classList.remove("dopen"); go("#/llm/" + c.id); } }, c.title || "Sohbet");
        longPress(b, (x, y) => menuAt(x, y, [
          { label: "Yeniden adlandır", on: async () => { const n = await prompt("Sohbet adı", c.title); if (n) { c.title = n; c.updated = Date.now(); await store.put("chats", c.id, c); Y.schedule(); if (chat?.id === c.id) chat.title = n; drawDrawer(); } } },
          { label: "Sil", danger: true, on: async () => { if (await confirmBox("Sohbet silinsin mi?", "Bu sohbet her cihazdan kalıcı olarak silinir.")) { await store.del("chats", c.id); Y.markDeleted("chats", c.id); if (chat?.id === c.id) { saveSettings({ lastChat: "" }); go("#/llm/yeni"); } else drawDrawer(); } } },
        ]));
        items.push(b);
      }
    }
    drawer.replaceChildren(
      h("div.dh", {}, "Sohbetler"),
      h("button.drow", { onclick: () => { root.classList.remove("dopen"); go("#/llm/yeni"); } }, icon("plus"), "Yeni sohbet"),
      h("button.drow", { onclick: () => go("#/galeri") }, icon("img"), "Galeri"),
      h("button.drow", { onclick: () => go("#/") }, icon("home"), "Ana sayfa"),
      h("div.dlist", {}, items.length ? items : h("div.dgrp", {}, "Henüz sohbet yok.")),
      h("div.dfoot", {}, "Sohbetler kendi gizli Hugging Face deponda, şifreli. Uzun basınca: yeniden adlandır / sil."));
  };
  // kaydırarak aç
  let sx = null;
  root.addEventListener("touchstart", e => { const x = e.touches[0].clientX; sx = x < 28 ? x : null; }, { passive: true });
  root.addEventListener("touchmove", e => { if (sx != null && e.touches[0].clientX - sx > 60) { sx = null; drawDrawer(); root.classList.add("dopen"); } }, { passive: true });
  const top = h("div.top", {}, ib("menu", () => { drawDrawer(); root.classList.add("dopen"); }, "Sohbetler"),
    h("h1", {}, chat?.title || "LLM"), ib("plus", () => go("#/llm/yeni"), "Yeni sohbet"));
  // eşitleme kurulmadıysa sohbetin üstünde açıkça söyle
  const sbar = h("div.sbar");
  const drawSync = () => {
    const st = Y.sy.state;
    if (st === "nohf") sbar.replaceChildren(h("a.btn.sec", { href: GUIDE.hf, style: { display: "grid", placeItems: "center", textDecoration: "none" } }, "Sohbetler her cihazda görünsün: Hugging Face kurulumu →"));
    else if (st === "nokasa") sbar.replaceChildren(h("button.btn.sec", { onclick: () => { localStorage.setItem("ll-adim-hf", String(GUIDES.hf.steps.findIndex(x => x.kasa))); go("#/rehber/hf"); } }, "Sohbetler her cihazda görünsün: kasa şifresi belirle →"));
    else if (st === "err") sbar.replaceChildren(h("div.err", {}, "Eşitlenemedi: " + Y.sy.note));
    else sbar.replaceChildren();
  };
  cleanup.push(Y.onSync(drawSync)); drawSync();
  root.append(top, mstate, sbar, msgs, h("div.compose", {}, h("div.in2", {}, ta, sendBtn)), scrim, drawer);
  root.style.height = "100dvh";
  drawState(); drawMsgs();
  mount(root);
  if (C.signedIn() && C.st.phase === "off") C.refresh().catch(() => {});
}

// ---------------- Galeri ----------------
async function Gallery() {
  const imgs = (await store.all("images")).sort((a, b) => b.created - a.created);
  const grid = h("div.grid", {}, ...imgs.map(x => h("img", { src: URL.createObjectURL(x.blob), alt: x.prompt, onclick: () => go("#/gorsel/" + x.id) })));
  mount(screen("Galeri", {
    back: true, actions: imgs.length ? [ib("trash", async () => {
      if (await confirmBox("Tüm görseller silinsin mi?", imgs.length + " görsel her cihazdan kalıcı olarak silinir. Geri alınamaz.", "Tümünü sil")) { for (const x of imgs) await Y.markDeleted("images", x.id); await store.clear("images"); route(); }
    }, "Tümünü sil")] : []
  }, imgs.length ? grid : h("div.empty", {}, "Henüz görsel yok. LLM sohbetinde \"… resmi çiz\" yaz.")));
}
async function ImageView(id) {
  const x = await store.get("images", id);
  if (!x) return go("#/galeri");
  const url = URL.createObjectURL(x.blob);
  const file = () => new File([x.blob], "local-llm-" + id.slice(0, 8) + ".jpg", { type: x.blob.type || "image/jpeg" });
  mount(screen("Görsel", { back: true },
    h("img.big", { src: url, alt: x.prompt }),
    h("div.sub", {}, x.prompt), h("div.dim", {}, ago(x.created)),
    h("div.btns", {},
      h("button.btn.sec", { onclick: async () => { try { await navigator.share({ files: [file()] }); } catch (e) { if (e.name !== "AbortError") toast("Paylaşılamadı"); } } }, "Paylaş"),
      h("button.btn.sec", { onclick: () => { const a = h("a", { href: url, download: file().name }); document.body.append(a); a.click(); a.remove(); } }, "Telefona indir")),
    h("button.btn.danger", { onclick: async () => { if (await confirmBox("Görsel silinsin mi?", "Her cihazdan kalıcı olarak silinir. Geri alınamaz.")) { await store.del("images", id); Y.markDeleted("images", id); history.back(); } } }, "Sil")));
}

// ---------------- yönlendirme ----------------

// ---------------- Kurulum rehberi (adım adım) ----------------
const CHECK = {
  cid: [/^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/i, "Bu bir Client ID değil. Sonu .apps.googleusercontent.com olmalı."],
  hft: [/^hf_[A-Za-z0-9]{20,}$/, "Bu bir Hugging Face token değil. hf_ ile başlamalı."],
  br: [/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i, "Bu bir köprü adresi değil. https:// ile başlayıp .workers.dev ile bitmeli."],
};
const LABEL = { cid: "Client ID", hft: "Hugging Face token", br: "Köprü adresi" };
async function Guide(name) {
  const G = GUIDES[name]; if (!G) return go("#/");
  const S = G.steps, sk = "ll-adim-" + name;
  let i = +localStorage.getItem(sk) || 0; if (!(i >= 0 && i < S.length)) i = 0;
  let kod = "";
  const dots = h("div.gdots"), main = h("div.guide"), prev = h("button.btn.sec", { onclick: () => { if (i > 0) { i--; draw(); } } }, "Geri");
  const next = h("button.btn", { onclick: () => { if (i < S.length - 1) { i++; draw(); } else { localStorage.removeItem(sk); go("#/"); } } });
  const copy = async (t, el) => { try { await navigator.clipboard.writeText(t); } catch (e) { const a = h("textarea", { value: t }); document.body.append(a); a.select(); try { document.execCommand("copy"); } catch (x) {} a.remove(); } if (el) { el.classList.add("ok"); setTimeout(() => el.classList.remove("ok"), 1500); } };
  main.addEventListener("click", e => { const b = e.target.closest("b.c"); if (b) copy(b.firstChild.textContent.trim(), b); });
  function draw() {
    const s = S[i], key = G.key;
    localStorage.setItem(sk, i);
    const parts = [h("div.gk", {}, "Adım " + i + " / " + (S.length - 1)), h("h2", {}, s.t), h("div.ph", { html: s.img })];
    if (s.u) parts.push(h("a.go", { href: s.u, target: "_blank", rel: "noopener" }, s.b + " ↗"));
    if (s.k) { const kb = h("button.btn.ok", { onclick: async () => { if (!kod) kod = await (await fetch("kopru/worker.js?v=" + VER)).text(); await copy(kod); kb.textContent = "Kopyalandı ✓"; setTimeout(() => kb.textContent = "Kodu kopyala", 1500); } }, "Kodu kopyala"); parts.push(kb); }
    parts.push(h("ol", { html: s.s.map(x => "<li>" + x + "</li>").join("") }));
    if (s.f) {
      const msg = h("div.sub"), inp = h("input.in", { value: settings()[key] || "", autocomplete: "off", spellcheck: false, type: key === "hft" ? "password" : "text", placeholder: LABEL[key] });
      const save = h("button.btn", { onclick: async () => {
        const v = inp.value.trim().replace(/\/+$/, "");
        if (!CHECK[key][0].test(v)) { msg.textContent = CHECK[key][1]; msg.style.color = "var(--bad)"; return; }
        await saveSettings({ [key]: v }); msg.textContent = "✓ Kaydedildi"; msg.style.color = "var(--ok)";
        setTimeout(() => next.click(), 700);
      } }, "Kaydet");
      parts.push(h("div.card", {}, h("b", {}, LABEL[key]), inp, save, msg));
    }
    if (name === "colab" && i === S.length - 1) {
      const err = h("div.sub");
      const b = h("button.btn", { onclick: async () => { try { await C.signIn(); b.textContent = "✓ Giriş yapıldı"; b.disabled = true; err.textContent = ""; } catch (e) { err.textContent = e.message; err.style.color = "var(--bad)"; } } }, C.signedIn() ? "✓ Giriş yapıldı" : "Google ile giriş yap");
      if (C.signedIn()) b.disabled = true;
      parts.push(h("div.card", {}, b, err));
    }
    if (s.kasa) parts.push(Y.sy.state === "ready" || Y.sy.state === "busy" ? h("div.card", {}, h("b", { style: { color: "var(--ok)" } }, "✓ Kasa açık"), h("div.sub", {}, "Sohbetlerin her cihazda.")) : kasaCard(() => setTimeout(() => next.click(), 700)));
    if (s.x) parts.push(h("p.gn", {}, h("b", {}, s.x)));
    parts.push(h("p.gn", {}, "Çizim temsilidir, gerçek ekran biraz farklı görünebilir."));
    main.replaceChildren(...parts);
    prev.disabled = i === 0;
    next.textContent = i === S.length - 1 ? "Bitti" : i === 0 ? "Başla" : "Sonraki adım";
    dots.replaceChildren(...S.map((_, j) => h("i" + (j <= i ? ".on" : ""))));
    scrollTo(0, 0);
  }
  draw();
  mount(screen(G.title, { back: "#/", actions: [dots] }, main, h("div.gnav", {}, prev, next)));
}

// Geliştirici testi: kısa ömürlü giriş anahtarını kopyalar (1 saat geçerli)
async function TestKey() {
  const msg = h("div.sub");
  const b = h("button.btn", { onclick: async () => {
    try { if (!C.signedIn()) await C.signIn(false);
      const j = JSON.stringify({ t: C.st.token, br: settings().br });
      try { await navigator.clipboard.writeText(j); } catch (e) { const a = h("textarea", { value: j }); document.body.append(a); a.select(); document.execCommand("copy"); a.remove(); }
      b.textContent = "Kopyalandı ✓"; msg.textContent = "Claude'a yapıştır. 1 saat sonra kendiliğinden geçersiz olur.";
    } catch (e) { msg.textContent = e.message; }
  } }, "Test anahtarını kopyala");
  mount(screen("Test", { back: "#/" }, h("div.card", {}, b, msg)));
}

async function route() {
  for (const f of cleanup) try { f(); } catch (e) {} cleanup = [];
  const p = location.hash.replace(/^#\/?/, "").split("/");
  try {
    switch (p[0]) {
      case "": return await Home();
      case "ayarlar": return await Settings();
      case "kaynaklar": return await Resources();
      case "projeler": return await Projects();
      case "defter": return await Notebook(p[1]);
      case "llm": return await Llm(p[1] === "yeni" ? "" : p[1], p[1] === "yeni");
      case "galeri": return await Gallery();
      case "gorsel": return await ImageView(p[1]);
      case "rehber": return await Guide(p[1]);
      case "test": return await TestKey();
      default: go("#/");
    }
  } catch (e) { C.log("ekran", e.message); mount(screen("Hata", { back: "#/" }, h("div.err", {}, e.message))); }
}

(async () => {
  await loadSettings();
  // köprü sayfasındaki "Siteye bağla" butonu adresi ?kopru= ile getirir
  const q = new URLSearchParams(location.search);
  const k = q.get("kopru") || "";
  if (/^https:\/\/[a-z0-9.-]+\.workers\.dev$/i.test(k)) { await saveSettings({ br: k }); history.replaceState(null, "", location.pathname + location.hash); setTimeout(() => toast("Köprü bağlandı ✓"), 300); }
  C.log("sürüm", VER);
  const had = await C.restoreToken(); // yenilemede tekrar giriş istemesin
  await Y.refreshState();
  // başka cihazdan yeni sohbet/görsel gelince ekranı tazele (yazı yazarken dokunma)
  let rev = 0;
  Y.onSync(s => {
    if ((s.rev || 0) === rev) return; rev = s.rev || 0;
    const r = location.hash.replace(/^#\/?/, "").split("/")[0];
    if (["", "galeri", "llm", "ayarlar"].includes(r) && !chatState.busy && document.activeElement?.tagName !== "TEXTAREA" && document.activeElement?.tagName !== "INPUT") route();
  });
  Y.start();
  if (settings().hft) SP.licenseOk().then(ok => ok && SP.ensureSpace()).catch(e => C.log("görsel servisi", e.message));
  window.addEventListener("hashchange", route);
  await route();
  if (had) C.refresh().then(() => { if (!location.hash || location.hash === "#/") route(); }).catch(() => {});
})();

function imgState() {
  const box = h("div", { style: { marginBottom: "8px" } }, h("b", {}, "Görsel servisi: "), "bakılıyor…");
  const set = (...k) => box.replaceChildren(h("b", {}, "Görsel servisi: "), ...k);
  (async () => {
    if (!settings().hft) return set("önce Hugging Face token gir");
    if (!(await SP.licenseOk())) return set("FLUX lisansını kabul etmen lazım. ", h("a", { href: SP.LICENSE_URL, target: "_blank" }, "Lisans sayfasını aç"), " → Agree and access repository");
    try {
      const { id } = await SP.ensureSpace(); const st = await SP.status(id);
      const T = { RUNNING: "✓ hazır", BUILDING: "kuruluyor (ilk kurulum 5-10 dk)…", APP_STARTING: "açılıyor…", SLEEPING: "uyuyor, ilk görselde uyanır", PAUSED: "durdurulmuş" };
      if (/ERROR/.test(st.stage)) { SP.wake(id); return set("hata verdi, yeniden başlatıldı. ", h("a", { href: "https://huggingface.co/spaces/" + id, target: "_blank" }, "Servisi aç")); }
      set(T[st.stage] || st.stage, " ", h("a", { href: "https://huggingface.co/spaces/" + id, target: "_blank" }, "Servisi aç"));
    } catch (e) { set("kurulamadı: " + e.message); }
  })();
  return box;
}
