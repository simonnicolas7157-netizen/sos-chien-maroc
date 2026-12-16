const ALLOWED_ORIGINS = new Set([
  "https://sos-chien-maroc.fr",
  "https://www.sos-chien-maroc.fr"
]);

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const headers = {
      "Cache-Control": "no-store",
      "Content-Type": "application/json; charset=utf-8",
      "Vary": "Origin"
    };
    if (ALLOWED_ORIGINS.has(origin)) {
      headers["Access-Control-Allow-Origin"] = origin;
      headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
      headers["Access-Control-Allow-Headers"] = "Content-Type";
    }

    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return new Response(JSON.stringify({ error: "Origin not allowed" }), { status: 403, headers });
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      headers.Allow = "GET, POST, OPTIONS";
      return new Response(JSON.stringify({ error: "Method not allowed" }), { status: 405, headers });
    }

    if (!env?.COMPTEUR || typeof env.COMPTEUR.get !== "function" ||
        (request.method === "POST" && typeof env.COMPTEUR.put !== "function")) {
      return new Response(JSON.stringify({ error: "KV binding COMPTEUR is not configured correctly" }), {
        status: 503,
        headers
      });
    }

    try {
      const stored = await env.COMPTEUR.get("total");
      if (stored !== null && !/^(0|[1-9]\d*)$/.test(stored)) {
        return new Response(JSON.stringify({ error: "Stored counter value is invalid" }), { status: 500, headers });
      }
      const total = stored === null ? 0 : Number(stored);
      if (!Number.isSafeInteger(total) || total < 0 ||
          (request.method === "POST" && total === Number.MAX_SAFE_INTEGER)) {
        return new Response(JSON.stringify({ error: "Stored counter value is outside the supported range" }), {
          status: 500,
          headers
        });
      }
      const value = request.method === "POST" ? total + 1 : total;
      if (request.method === "POST") {
        await env.COMPTEUR.put("total", String(value));
      }
      return new Response(JSON.stringify({ total: value }), { headers });
    } catch {
      return new Response(JSON.stringify({ error: "KV storage operation failed" }), { status: 503, headers });
    }
  }
};
