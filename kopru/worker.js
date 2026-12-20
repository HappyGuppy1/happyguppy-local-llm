// Local LLM köprüsü: tarayıcıdan Colab makinesine bağlanmak için.
// Hiçbir şey kaydetmez; isteği alır, Colab'ın istediği başlığı ekleyip iletir.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "content-type,x-colab-runtime-proxy-token",
  "Access-Control-Max-Age": "3600",
};
const SITE = "https://happyguppy1.github.io/happyguppy-local-llm/";
const PAGE = o => `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local LLM köprüsü</title></head>
<body style="margin:0;background:#120d0b;color:#f3ede9;font:18px system-ui,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;text-align:center">
<div style="padding:24px"><p style="font-size:22px;font-weight:700">✓ Local LLM köprüsü çalışıyor</p><p style="color:#b9aea8;font-size:14px">sürüm 2</p>
<a href="${SITE}?kopru=${encodeURIComponent(o)}" style="display:block;background:#ff4a1c;color:#fff;text-decoration:none;font-weight:700;padding:18px 28px;border-radius:14px;font-size:20px">Siteye bağla</a></div></body></html>`;
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.prod\.r\.colab\.dev$/;

export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const parts = u.pathname.split("/");
    const host = (parts[1] || "").toLowerCase();
    if (!HOST.test(host)) return new Response(PAGE(u.origin), { headers: { ...CORS, "content-type": "text/html; charset=utf-8" } });

    const tok = req.headers.get("x-colab-runtime-proxy-token") || u.searchParams.get("_t");
    u.searchParams.delete("_t");
    const target = "https://" + host + "/" + parts.slice(2).join("/") + u.search;

    const h = new Headers();
    for (const k of ["content-type", "accept"]) {
      const v = req.headers.get(k);
      if (v) h.set(k, v);
    }
    if (tok) h.set("X-Colab-Runtime-Proxy-Token", tok);

    if ((req.headers.get("upgrade") || "").toLowerCase() === "websocket") {
      // iki ucu da köprü tutar, mesajları karşıya aktarır
      h.set("Upgrade", "websocket");
      const up = await fetch(target, { headers: h });
      const far = up.webSocket;
      if (!far) return new Response("Makine bağlantısı kurulamadı: " + up.status, { status: 502, headers: CORS });
      far.accept();
      const [client, near] = Object.values(new WebSocketPair());
      near.accept();
      near.addEventListener("message", e => { try { far.send(e.data); } catch (x) {} });
      far.addEventListener("message", e => { try { near.send(e.data); } catch (x) {} });
      near.addEventListener("close", e => { try { far.close(1000, "kapandı"); } catch (x) {} });
      far.addEventListener("close", e => { try { near.close(1000, "kapandı"); } catch (x) {} });
      far.addEventListener("error", () => { try { near.close(1011, "makine hatası"); } catch (x) {} });
      return new Response(null, { status: 101, webSocket: client });
    }
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer();
    const r = await fetch(target, { method: req.method, headers: h, body });
    const out = new Response(r.body, r);
    for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
    return out;
  },
};
