"""Local LLM · görsel üretme (FLUX.1-schnell, ZeroGPU, sansürlü).
Görsel diske yazılmaz, base64 metin olarak döner; istek kaydedilmez."""
import base64, io, json, os, random, re, unicodedata
import gradio as gr
import spaces
import torch
from diffusers import FluxPipeline
from transformers import AutoImageProcessor, AutoModelForImageClassification

V = 1
pipe = FluxPipeline.from_pretrained("black-forest-labs/FLUX.1-schnell", torch_dtype=torch.bfloat16,
                                    token=os.environ.get("HF_TOKEN") or None)
pipe.to("cuda")
NSFW_ID = "Falconsai/nsfw_image_detection"
nsfw_proc = AutoImageProcessor.from_pretrained(NSFW_ID)
nsfw_model = AutoModelForImageClassification.from_pretrained(NSFW_ID).to("cuda").eval()

BLOCK = ["nude", "naked", "nsfw", "sex", "porn", "erotic", "hentai", "topless", "bottomless", "nipple", "genital",
         "penis", "vagina", "pussy", "dick", "cock", "boob", "tits", "orgasm", "blowjob", "masturbat", "xxx",
         "undress", "striptease", "gore", "loli", "shota", "underage", "child porn",
         "ciplak", "seks", "cinsel", "erotik", "porno", "soyun", "memeler"]


def _norm(s):
    s = s.lower().replace("ı", "i")
    return "".join(c for c in unicodedata.normalize("NFKD", s) if not unicodedata.combining(c))


@spaces.GPU(duration=30)
def _draw(prompt, w, h, seed):
    g = torch.Generator("cuda").manual_seed(seed)
    img = pipe(prompt, width=w, height=h, num_inference_steps=4, guidance_scale=0.0, generator=g).images[0]
    with torch.no_grad():
        x = nsfw_proc(images=img, return_tensors="pt").to("cuda")
        p = nsfw_model(**x).logits.softmax(-1)[0]
    lab = nsfw_model.config.id2label
    nsfw = float(sum(p[i] for i, l in lab.items() if "nsfw" in l.lower()))
    return img, nsfw


def uret(prompt, width, height):
    prompt = str(prompt or "")[:1500]
    n = _norm(prompt)
    if any(re.search(r"(?<![a-z])" + re.escape(w), n) for w in BLOCK):
        return json.dumps({"hata": "Görsel engellendi."})
    w = int(min(1440, max(512, int(width or 1024) // 64 * 64)))
    h = int(min(1440, max(512, int(height or 1024) // 64 * 64)))
    img, nsfw = _draw(prompt, w, h, random.randint(0, 2**31 - 1))
    if nsfw > 0.5:
        return json.dumps({"hata": "Görsel engellendi."})
    b = io.BytesIO(); img.convert("RGB").save(b, "JPEG", quality=90)
    return json.dumps({"img": base64.b64encode(b.getvalue()).decode(), "v": V})


with gr.Blocks(title="Local LLM Görsel") as demo:
    gr.Markdown("Local LLM görsel servisi. Siteden kullanılır.")
    p = gr.Textbox(label="İstek"); wi = gr.Number(1024, label="Genişlik"); he = gr.Number(1024, label="Yükseklik")
    out = gr.Textbox(label="Sonuç")
    gr.Button("Üret").click(uret, [p, wi, he], out, api_name="uret")

demo.queue(default_concurrency_limit=2).launch()
