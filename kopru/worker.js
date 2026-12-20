// Local LLM köprüsü: tarayıcıdan Colab makinesine bağlanmak için.
// Hiçbir şey kaydetmez; isteği alır, Colab'ın istediği başlığı ekleyip iletir.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
  "Access-Control-Allow-Headers": "content-type,x-colab-runtime-proxy-token",
  "Access-Control-Max-Age": "3600",
};
const HOST = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.prod\.r\.colab\.dev$/;

export default {
  async fetch(req) {
    if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
    const u = new URL(req.url);
    const parts = u.pathname.split("/");
    const host = (parts[1] || "").toLowerCase();
    if (!HOST.test(host)) return new Response("Local LLM köprüsü çalışıyor", { headers: CORS });

    const tok = req.headers.get("x-colab-runtime-proxy-token") || u.searchParams.get("_t");
    u.searchParams.delete("_t");
    const target = "https://" + host + "/" + parts.slice(2).join("/") + u.search;

    const h = new Headers();
    for (const k of ["content-type", "accept", "upgrade", "connection", "sec-websocket-key", "sec-websocket-version", "sec-websocket-protocol", "sec-websocket-extensions"]) {
      const v = req.headers.get(k);
      if (v) h.set(k, v);
    }
    if (tok) h.set("X-Colab-Runtime-Proxy-Token", tok);

    if ((req.headers.get("upgrade") || "").toLowerCase() === "websocket") {
      return fetch(target, { headers: h });
    }
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : await req.arrayBuffer();
    const r = await fetch(target, { method: req.method, headers: h, body });
    const out = new Response(r.body, r);
    for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
    return out;
  },
};
