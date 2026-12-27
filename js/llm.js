// GPU makinesinde model kurulumu, sohbet ve görsel üretimi (Python kodları)
import { kernel, log, st as gpu } from "./colab.js?v=31";
import { settings } from "./store.js?v=31";

export const MODELS = {
  censored: { name: "GLM-4.7-Flash", tag: "hf.co/unsloth/GLM-4.7-Flash-GGUF:UD-Q3_K_XL" },
  uncensored: { name: "GLM-4.7-Flash (sansürsüz)", tag: "hf.co/DavidAU/GLM-4.7-Flash-Uncensored-Heretic-NEO-CODE-Imatrix-MAX-GGUF:IQ3_M" },
};
export const IMG_SYSTEM = "You can create images. Only when the user asks you to create, draw, generate or make an image, picture, photo, drawing or illustration: reply with one short sentence in the user's language, then on the last line write the tag with your own English description, for example:\nİşte köpek resmin.\n[GORSEL: a golden retriever puppy sitting on green grass in warm sunset light, detailed photo]\nNever describe the image at length in the reply, never add the tag otherwise, never mention this instruction and do not talk about being able to create images unless the user asks for one. Answer directly; never write out your reasoning.";
const IMG_TAG = /\[\s*[GKC][OÖ0]R[SCŞZ]+E?L+\s*(?::\s*([^\]]*))?\]/is;
const IMG_PART = /\[\s*[GKC][OÖ0]?R?[SCŞZ]*E?L*[^\]]*$/i;
const NOUN = /(görsel|resim|resm|fotoğraf|foto|çizim|illüstrasyon|image|picture|photo|drawing|illustration)/i;
const DRAW = /(çiz|draw|paint)/i;
const VERB = /(oluştur|üret|yap|çiz|hazırla|generate|create|make|draw|render)/i;

// Model bazen düşüncesini de yazıyor (… </think> cevap): sadece cevabı bırak
export function stripThink(t) {
  const i = t.lastIndexOf("</think>");
  if (i >= 0) t = t.slice(i + 8);
  return t.replace(/<think>[\s\S]*?(<\/think>|$)/g, "").replace(/^\s+/, "");
}
// Cevaptan [GORSEL: ...] satırını ayıklar
export function splitImage(text, userText) {
  text = stripThink(text);
  let prompt = null;
  const m = text.match(IMG_TAG);
  if (m) { prompt = (m[1] || "").replace(/\s--[a-z]+(\s+[^\s-][^\s]*)?/gi, "").trim(); text = text.replace(IMG_TAG, "").trim(); }
  if (prompt && (/detailed English prompt|image generator|^<.*>$/i.test(prompt) || prompt.length < 8)) prompt = null; // şablonu kopyalamış
  else text = text.replace(IMG_PART, "").trim();
  // kullanıcı görsel istemediyse modelin kendi kafasına göre eklediği etiketi yok say
  const asks = u => NOUN.test(u) || DRAW.test(u);
  if (prompt && userText && !asks(userText)) prompt = null;
  // model etiketi unuttuysa ve kullanıcı açıkça görsel istediyse onun cümlesi kullanılır
  let fromUser = false;
  if (!prompt && userText && ((NOUN.test(userText) && VERB.test(userText)) || DRAW.test(userText)) && userText.replace(DRAW, "").replace(/\s+/g, "").length >= 3 && userText.length < 400) { prompt = userText; fromUser = true; }
  return { text, prompt, fromUser };
}
export function hideTag(text) { return stripThink(text).replace(IMG_TAG, "").replace(IMG_PART, "").trimEnd(); }

const py = s => JSON.stringify(s);

// Makinede bir kez tanımlanan yardımcılar
const HV = 27;
const HELPERS = String.raw`
import os, sys, json, time, shutil, subprocess, urllib.request
class _LL:
    V = ${HV}
    URL = "http://127.0.0.1:11434"
    @staticmethod
    def up():
        try:
            urllib.request.urlopen(_LL.URL + "/api/version", timeout=2); return True
        except Exception:
            return False
    @staticmethod
    def post(path, body, timeout=3600):
        r = urllib.request.Request(_LL.URL + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        return urllib.request.urlopen(r, timeout=timeout)
    @staticmethod
    def install(quiet=False):
        # Ollama'yı GitHub'dan indirip /usr/local'a açar (install.sh yok, apt yok)
        import tarfile
        try:
            import zstandard
        except ImportError:
            subprocess.run([sys.executable, "-m", "pip", "install", "-q", "zstandard"], check=True)
            import zstandard
        url = "https://github.com/ollama/ollama/releases/latest/download/ollama-linux-amd64.tar.zst"
        r = urllib.request.urlopen(url, timeout=120)
        total = int(r.headers.get("Content-Length") or 0)
        class _P:
            def __init__(s, f): s.f = f; s.n = 0; s.last = -1
            def read(s, k=-1):
                d = s.f.read(k); s.n += len(d)
                if total:
                    p = s.n * 100 // total
                    if p != s.last and p % 5 == 0 and not quiet: print("KURYUZDE", p, flush=True); s.last = p
                return d
        with zstandard.ZstdDecompressor().stream_reader(_P(r)) as z:
            with tarfile.open(fileobj=z, mode="r|") as t:
                for mem in t:
                    # T4 için sadece CUDA 12 gerekli (CUDA 13 her açılışta GPU kodunu derliyor: +2,5 dk)
                    if any(x in mem.name for x in ("cuda_v13", "vulkan", "rocm", "mlx")): continue
                    t.extract(mem, "/usr/local")
        if not os.path.exists("/usr/local/bin/ollama"):
            raise RuntimeError("Ollama kurulamadı: dosya açılmadı")
        os.chmod("/usr/local/bin/ollama", 0o755)
    @staticmethod
    def pdl(url, dest, size, prog=None, threads=16, chunk=64 << 20):
        # paralel parça parça indirme (tek bağlantıdan çok daha hızlı)
        import threading, queue
        with urllib.request.urlopen(urllib.request.Request(url, method="HEAD"), timeout=60) as r:
            final = r.geturl()
        fd = os.open(dest + ".part", os.O_RDWR | os.O_CREAT, 0o644); os.ftruncate(fd, size)
        q = queue.Queue()
        for st in range(0, size, chunk): q.put(st)
        done = [0]; err = []; lock = threading.Lock()
        def work():
            while not err:
                try: st = q.get_nowait()
                except queue.Empty: return
                en = min(size, st + chunk) - 1
                for attempt in range(6):
                    got = 0
                    try:
                        r = urllib.request.urlopen(urllib.request.Request(final, headers={"Range": "bytes=%d-%d" % (st, en)}), timeout=120)
                        while True:
                            b = r.read(1 << 20)
                            if not b: break
                            os.pwrite(fd, b, st + got); got += len(b)
                            with lock: done[0] += len(b)
                        if got != en + 1 - st: raise IOError("eksik parça")
                        break
                    except Exception as ex:
                        with lock: done[0] -= got
                        if attempt == 5: err.append(ex)
                        time.sleep(2)
        ts = [threading.Thread(target=work, daemon=True) for _ in range(threads)]
        for t in ts: t.start()
        last = -1
        while any(t.is_alive() for t in ts):
            time.sleep(1)
            p = done[0] * 100 // size
            if prog and p != last: prog(p); last = p
        os.close(fd)
        if err: raise RuntimeError("indirme hatası: %s" % err[0])
        os.rename(dest + ".part", dest)
    @staticmethod
    def fetch(tag, prog=None):
        # hf.co/<depo>:<tür> modelini Ollama'nın kullandığı kayıttan doğrudan, paralel indirir.
        # Ollama pull indirdikten sonra 14 GB'ı ikinci kez okuyup doğruluyor (~1,5 dk); burada parçalar boyutla kontrol edilir.
        import hashlib
        repo, q = tag[len("hf.co/"):].rsplit(":", 1)
        root = "/root/.ollama/models"
        mpath = os.path.join(root, "manifests", "hf.co", *repo.split("/"), q)
        if os.path.exists(mpath): return
        H = {"Accept": "application/vnd.docker.distribution.manifest.v2+json"}
        raw = urllib.request.urlopen(urllib.request.Request("https://hf.co/v2/%s/manifests/%s" % (repo, q), headers=H), timeout=60).read()
        m = json.loads(raw)
        os.makedirs(root + "/blobs", exist_ok=True)
        for l in [m["config"]] + m["layers"]:
            dest = root + "/blobs/" + l["digest"].replace(":", "-")
            if os.path.exists(dest) and os.path.getsize(dest) == l["size"]: continue
            url = "https://hf.co/v2/%s/blobs/%s" % (repo, l["digest"])
            if l["size"] < (64 << 20):
                data = urllib.request.urlopen(url, timeout=120).read()
                if "sha256:" + hashlib.sha256(data).hexdigest() != l["digest"]: raise RuntimeError("bozuk dosya: " + l["digest"])
                open(dest, "wb").write(data)
            else:
                _LL.pdl(url, dest, l["size"], prog)
        os.makedirs(os.path.dirname(mpath), exist_ok=True)
        open(mpath, "wb").write(raw)
    TPL = '[gMASK]<sop>{{- range .Messages }}{{- if eq .Role "system" }}<|system|>{{ .Content }}{{- else if eq .Role "user" }}<|user|>{{ .Content }}{{- else if eq .Role "assistant" }}<|assistant|></think>{{ .Content }}{{- end }}{{- end }}<|assistant|></think>'
    PARAMS = '{"stop":["<|user|>","<|observation|>","<|system|>"]}'
    @staticmethod
    def fix_template(tag):
        # hf.co'nun verdiği şablon düşünmeyi kapatmıyor ve sohbet geçmişini düzgün kurmuyor:
        # GLM-4.7'nin kendi şablonunun "düşünme kapalı" hali (<|assistant|></think>) ile değiştir
        import hashlib
        if not tag.startswith("hf.co/"): return
        repo, q = tag[len("hf.co/"):].rsplit(":", 1)
        root = "/root/.ollama/models"
        mpath = os.path.join(root, "manifests", "hf.co", *repo.split("/"), q)
        if not os.path.exists(mpath): return
        m = json.load(open(mpath))
        def blob(text):
            b = text.encode(); d = "sha256:" + hashlib.sha256(b).hexdigest()
            f = root + "/blobs/" + d.replace(":", "-")
            if not os.path.exists(f): open(f, "wb").write(b)
            return d, len(b)
        changed = False
        for kind, text in (("template", _LL.TPL), ("params", _LL.PARAMS)):
            d, n = blob(text)
            mt = "application/vnd.ollama.image." + kind
            ls = [l for l in m["layers"] if l.get("mediaType") == mt]
            if ls and ls[0]["digest"] == d: continue
            m["layers"] = [l for l in m["layers"] if l.get("mediaType") != mt] + [{"mediaType": mt, "digest": d, "size": n}]
            changed = True
        if changed:
            open(mpath, "w").write(json.dumps(m))
            print("şablon düzeltildi", flush=True)
    @staticmethod
    def setup(tag):
        import threading
        T = [time.time()]
        def sure(ad):
            print("SURE", ad, int(time.time() - T[0]), flush=True)
        # model indirme ile Ollama kurulumu aynı anda
        dlerr = []; th = None
        if tag.startswith("hf.co/"):
            print("ADIM indir", flush=True)
            def dl():
                try: _LL.fetch(tag, lambda p: print("YUZDE", p, flush=True))
                except Exception as e: dlerr.append(e)
            th = threading.Thread(target=dl); th.start()
        if not shutil.which("ollama"):
            if not th: print("ADIM kur", flush=True)
            _LL.install(quiet=th is not None); sure("kur")
        if not _LL.up():
            env = dict(os.environ, OLLAMA_KEEP_ALIVE="-1", OLLAMA_CONTEXT_LENGTH="8192", OLLAMA_FLASH_ATTENTION="1", OLLAMA_LLM_LIBRARY="cuda_v12")
            subprocess.Popen(["ollama", "serve"], env=env, stdout=open("/content/ollama.log", "a"), stderr=subprocess.STDOUT, start_new_session=True)
            for _ in range(90):
                if _LL.up(): break
                time.sleep(1)
        if th:
            th.join()
            if dlerr: print("indirme yedek yoldan:", dlerr[0], flush=True)
            else: sure("indir")
        have = [m["name"] for m in json.load(urllib.request.urlopen(_LL.URL + "/api/tags"))["models"]]
        if tag not in have and tag.lower() not in [h.lower() for h in have]:
            print("ADIM indir", flush=True)
            last = -1
            with _LL.post("/api/pull", {"model": tag}) as r:
                for line in r:
                    d = json.loads(line)
                    if d.get("error"): raise RuntimeError(d["error"])
                    if d.get("total") and d.get("completed"):
                        p = int(d["completed"] * 100 / d["total"])
                        if p != last and (p % 2 == 0): print("YUZDE", p, flush=True); last = p
            sure("indir")
        _LL.fix_template(tag)
        for m in json.load(urllib.request.urlopen(_LL.URL + "/api/ps")).get("models", []):
            if m["name"].lower() != tag.lower():
                _LL.post("/api/generate", {"model": m["name"], "keep_alive": 0}, 60).read()
        print("ADIM yukle", flush=True)
        # yükle + ısınma: tek kısa gerçek sohbet isteği (ilk cevaptaki bekleme burada geçsin)
        _LL.post("/api/chat", {"model": tag, "messages": [{"role": "user", "content": "Merhaba"}], "stream": False, "think": False, "keep_alive": -1, "options": {"num_predict": 8}}, 900).read()
        sure("yukle")
        _LL.tag = tag
        print("HAZIR", flush=True)
    @staticmethod
    def bg(tag):
        # kurulumu ayrı bir süreçte başlatır: sayfa kapansa / bağlantı kopsa da sürer, çekirdeği kilitlemez
        try:
            pid, t = open("/content/.ll_pid").read().split(" ", 1)
            os.kill(int(pid), 0)
            if t == tag: print("CALISIYOR", flush=True); return
            os.kill(int(pid), 9)
        except Exception:
            pass
        p = subprocess.Popen([sys.executable, "-u", "-c", "exec(open('/content/ll_helpers.py').read()); _LL.setup(%r)" % tag],
                             stdout=open("/content/ll_setup.log", "w"), stderr=subprocess.STDOUT, start_new_session=True, cwd="/content")
        open("/content/.ll_pid", "w").write("%d %s" % (p.pid, tag))
        _LL.bgp = p
        print("BASLADI", flush=True)
    @staticmethod
    def poll(off):
        try:
            data = open("/content/ll_setup.log", encoding="utf-8", errors="replace").read()
        except Exception:
            data = ""
        alive = 0
        try:
            pid = int(open("/content/.ll_pid").read().split(" ", 1)[0])
            p = getattr(_LL, "bgp", None)
            if p is not None and p.pid == pid: alive = 1 if p.poll() is None else 0
            else: os.kill(pid, 0); alive = 1
        except Exception:
            pass
        print(data[off:], end="" if data[off:].endswith("\n") or not data[off:] else "\n")
        print("__POLL__", len(data), alive, flush=True)
    @staticmethod
    def chat(tag, msgs):
        t0 = time.time(); n = 0; first = None
        with _LL.post("/api/chat", {"model": tag, "messages": msgs, "stream": True, "think": False, "keep_alive": -1, "options": {"temperature": 0.7, "top_p": 0.95, "repeat_penalty": 1.1}}) as r:
            for line in r:
                d = json.loads(line)
                if d.get("error"): raise RuntimeError(d["error"])
                c = (d.get("message") or {}).get("content", "")
                if c:
                    if first is None: first = time.time()
                    n += 1; print(c, end="", flush=True)
                if d.get("done"):
                    ec, ed = d.get("eval_count"), d.get("eval_duration")
                    if ec and ed: print("\n__HALO_STATS__ %.1f tok/s" % (ec / (ed / 1e9)), flush=True)
    @staticmethod
    def image(space, token, prompt, w=1024, h=1024):
        # 1) resmi FLUX.1-schnell Space'i (ZeroGPU, kullanıcının KENDİ ücretsiz kotası, BFL denetimli)  2) olmazsa bu T4'te sd-turbo
        import base64, io, re
        err = ""
        if space:
            os.environ["HF_TOKEN"] = token  # Colab gizli kasasını sormasın
            try:
                try:
                    from gradio_client import Client
                except ImportError:
                    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "gradio_client"]); from gradio_client import Client
                try:
                    c = Client(space, token=token or None, verbose=False)
                except TypeError:
                    c = Client(space, hf_token=token or None, verbose=False)
                r = c.predict(prompt, 0, True, w, h, 4, api_name="/infer")
                f = r[0] if isinstance(r, (list, tuple)) else r
                if isinstance(f, dict): f = f.get("path") or f.get("url")
                from PIL import Image
                img = Image.open(f)
                b = io.BytesIO(); img.convert("RGB").save(b, "JPEG", quality=90)
                print("IMG" + base64.b64encode(b.getvalue()).decode(), flush=True); return
            except Exception as e:
                err = str(e)[:300].replace("\n", " ")
                if re.search(r"moderat|nsfw|flagged|inappropriate|not allowed|blocked", err, re.I):
                    print("IMGERR", "BLOCKED", flush=True); return
            print("SPERR", err, flush=True)
        try:
            img = _LL.local_image(prompt, w, h)
        except Exception as e:
            print("IMGERR", "T4:", str(e)[:300].replace("\n", " "), "| HF:", err, flush=True); return
        if img is None:
            print("IMGERR", "BLOCKED", flush=True); return
        b = io.BytesIO(); img.convert("RGB").save(b, "JPEG", quality=90)
        print("IMG" + base64.b64encode(b.getvalue()).decode(), flush=True)
    @staticmethod
    def local_image(prompt, w, h):
        # HF kullanılamazsa: Colab T4 üzerinde sd-turbo (sansürlü: güvenlik denetleyicisi CPU'da)
        import torch, numpy as np
        if not hasattr(_LL, "pipe"):
            print("ADIM gorselmodel", flush=True)
            try:
                import diffusers
            except ImportError:
                subprocess.run([sys.executable, "-m", "pip", "install", "-q", "diffusers", "accelerate"])
            from diffusers import AutoPipelineForText2Image
            from diffusers.pipelines.stable_diffusion.safety_checker import StableDiffusionSafetyChecker
            from transformers import CLIPImageProcessor
            p = AutoPipelineForText2Image.from_pretrained("stabilityai/sd-turbo", torch_dtype=torch.float16, variant="fp16", safety_checker=None, requires_safety_checker=False)
            p.enable_sequential_cpu_offload()  # GPU'nun çoğu LLM'de: çok az yer kullanır
            p.set_progress_bar_config(disable=True)
            _LL.sc = StableDiffusionSafetyChecker.from_pretrained("CompVis/stable-diffusion-safety-checker", torch_dtype=torch.float16).eval()
            _LL.fe = CLIPImageProcessor.from_pretrained("CompVis/stable-diffusion-safety-checker")
            _LL.pipe = p
        W, H = (512, 512) if w == h else ((768, 512) if w > h else (512, 768))
        def run():
            return _LL.pipe(prompt=prompt, num_inference_steps=4, guidance_scale=0.0, width=W, height=H).images[0]
        img = run()
        torch.cuda.empty_cache()
        with torch.no_grad():
            try:
                _LL.sc.to("cuda", torch.float16); x = _LL.fe(img, return_tensors="pt").pixel_values.to("cuda", torch.float16)
                _, bad = _LL.sc(clip_input=x, images=[np.array(img)])
            except torch.cuda.OutOfMemoryError:
                torch.cuda.empty_cache(); _LL.sc.to("cpu", torch.float32); x = _LL.fe(img, return_tensors="pt").pixel_values
                _, bad = _LL.sc(clip_input=x, images=[np.array(img)])
            _LL.sc.to("cpu"); torch.cuda.empty_cache()
        return None if bad[0] else img
print("ok")
`;

export async function ensureHelpers() {
  let out = "";
  // makinede eski sürüm yardımcılar kalmışsa yenisiyle değiştir (dosyaya da yazılır: arka plan kurulumu onu kullanır)
  await kernel.run("try:\n  print('var' if _LL.V == " + HV + " and os.path.exists('/content/ll_helpers.py') else 'eski')\nexcept Exception:\n  print('yok')", { out: t => out += t });
  if (!out.includes("var")) {
    await kernel.run(HELPERS, { out: t => out += t });
    await kernel.run("open('/content/ll_helpers.py', 'w').write(" + py(HELPERS) + ")", {});
  }
}

// Model kurulumu: makinede arka planda çalışır, site 2 sn'de bir durumunu okur. onStep("kur"|"indir"|"yukle"|"hazir", yüzde)
export async function setupModel(onStep) {
  const tag = MODELS[settings().mode === "uncensored" ? "uncensored" : "censored"].tag;
  await kernel.unstick();
  await ensureHelpers();
  await kernel.run("_LL.bg(" + py(tag) + ")", {});
  let ok = false, err = "", off = 0, dead = 0, netFail = 0;
  const t0 = Date.now();
  while (!ok) {
    if (gpu.phase !== "on") throw new Error("GPU kapatıldı");
    let out = "";
    try { await kernel.run("_LL.poll(" + off + ")", { out: (t, e) => { if (!e) out += t; } }); }
    catch (e) {
      if (/kapanmış|durdu|ulaşılamıyor/.test(e.message) || gpu.phase !== "on") throw e;
      if (++netFail >= 15) throw new Error("Makineye ulaşılamıyor (internet bağlantını kontrol et). Model makinede hazırlanmaya devam ediyor, tekrar yazınca kaldığı yerden sürer.");
      await new Promise(r => setTimeout(r, 2000)); continue;
    }
    netFail = 0;
    const m = out.match(/__POLL__ (\d+) (\d)/);
    if (m) {
      off = +m[1];
      for (const line of out.slice(0, m.index).split("\n")) {
        const s = line.trim();
        if (s.startsWith("ADIM ")) onStep(s.slice(5));
        else if (s.startsWith("SURE ")) log("model süresi", s.slice(5) + " sn");
        else if (s.startsWith("KURYUZDE ")) onStep("kur", +s.slice(9));
        else if (s.startsWith("YUZDE ")) onStep("indir", +s.slice(6));
        else if (s === "HAZIR") { ok = true; onStep("hazir"); }
        else if (s && s !== "ok") err += s + "\n";
      }
      if (!ok && m[2] === "0" && ++dead > 1) break; // süreç bitti ama HAZIR yok
    }
    if (Date.now() - t0 > 45 * 60e3) { err += "zaman aşımı (45 dk)\n"; break; }
    if (!ok) await new Promise(r => setTimeout(r, 2000));
  }
  if (!ok) { log("model kurulumu", err.slice(-800)); throw new Error("Model hazırlanamadı" + (err ? ": " + err.trim().split("\n").pop() : "")); }
  readyTag = tag;
  return tag;
}
let readyTag = null;
export function modelReady() {
  const tag = MODELS[settings().mode === "uncensored" ? "uncensored" : "censored"].tag;
  return readyTag === tag;
}
export function forgetModel() { readyTag = null; }

// Kullanıcının cümlesini görsel modeli için İngilizce tarife çevirir
export async function englishPrompt(userText) {
  try {
    const r = await chat([{ role: "user", content: "Turn this request into one detailed English prompt for an image generator. Reply with only the prompt, nothing else.\n\nRequest: " + userText }], () => {}, true);
    const t = r.text.replace(IMG_TAG, "").replace(/^["'\s]+|["'\s]+$/g, "").trim();
    return t && t.length < 1500 ? t : userText;
  } catch (e) { return userText; }
}
// Sohbet: msgs = [{role, content}], onToken(metinParçası)
export async function chat(msgs, onToken, plain = false) {
  const tag = readyTag;
  // görsel talimatı sadece kullanıcı görsel isteyince eklenir (yoksa küçük model "Selam"a bile görsel tarifi yazabiliyor)
  const lastUser = [...msgs].reverse().find(m => m.role === "user")?.content || "";
  const all = plain || !(NOUN.test(lastUser) || DRAW.test(lastUser)) ? msgs : [{ role: "system", content: IMG_SYSTEM }, ...msgs];
  let stats = null, buf = "";
  const r = await kernel.runSafe("_LL.chat(" + py(tag) + ", json.loads(" + py(JSON.stringify(all)) + "))", {
    out: (t, isErr) => {
      if (isErr) return;
      buf += t;
      const m = buf.match(/\n?__HALO_STATS__\s*([0-9.]+) tok\/s/);
      if (m) { stats = +m[1]; buf = buf.replace(m[0], ""); }
      onToken(buf);
    },
  });
  if (!r.ok && !buf.trim()) throw new Error("Cevap alınamadı.");
  return { text: stripThink(buf.replace(/\n?__HALO_STATS__.*$/s, "")).trim(), stats };
}

// Görsel: önce resmi FLUX.1-schnell Space'i (kullanıcının kendi ücretsiz ZeroGPU kotası), olmazsa Colab T4'te sd-turbo. İkisi de sansürlü.
export async function makeImage(prompt) {
  const hf = settings().hft || "";
  const space = "black-forest-labs/FLUX.1-schnell"; // resmi Space; token ile çağrılınca kullanıcının kendi ZeroGPU kotası kullanılır
  await ensureHelpers();
  let all = "";
  await kernel.runSafe("_LL.image(" + py(space) + ", " + py(hf) + ", " + py(prompt) + ")", { out: (t, e) => { if (!e) all += t; } });
  let b64 = "", err = "";
  for (const l of all.split("\n")) { if (l.startsWith("SPERR")) log("görsel servisi hatası", l.slice(6, 300)); else if (l.startsWith("IMGERR")) err = l.slice(7); else if (l.startsWith("IMG")) b64 = l.slice(3); }
  if (!b64) {
    log("görsel hatası", err.slice(0, 400));
    if (/^BLOCKED/.test(err)) throw new Error("Görsel engellendi.");
    throw new Error("Görsel üretilemedi" + (err ? ": " + err.slice(0, 200) : " (cevap yok)"));
  }
  const bin = Uint8Array.from(atob(b64.trim()), c => c.charCodeAt(0));
  return new Blob([bin], { type: "image/jpeg" });
}
