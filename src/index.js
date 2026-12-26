const PRIVATE_IPV4 = /^(?:10\.|127\.|0\.|169\.254\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/i;

function normaliseHost(value) {
  const host = String(value || "").trim().toLowerCase().replace(/\.$/, "");
  if (!host || host.length > 253 || host.includes("*") || host.includes("/") || host.includes(":")) return null;
  if (!/^(?=.{1,253}$)[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/.test(host)) return null;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local")) return null;
  if (PRIVATE_IPV4.test(host) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host) || host.includes("..")) return null;
  if (host === "0.0.0.0" || host === "::1") return null;
  return host;
}

function envHosts(env) {
  return String(env.ALLOWED_HOSTS || "")
    .split(",")
    .map(normaliseHost)
    .filter(Boolean);
}

async function getHosts(env) {
  if (env.MOUNTAIN_PROXY_KV) {
    const stored = await env.MOUNTAIN_PROXY_KV.get("allowed-hosts", "json");
    if (Array.isArray(stored)) return stored.map(normaliseHost).filter(Boolean);
  }
  return envHosts(env);
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }
  });
}

function authorised(request, env) {
  const expected = env.ADMIN_PASSWORD;
  const supplied = request.headers.get("authorization") || "";
  return Boolean(expected && supplied.startsWith("Bearer ") && supplied.slice(7) === expected);
}

function proxyUrl(raw, base) {
  try {
    const url = new URL(raw, base);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    if (url.port && url.port !== "80" && url.port !== "443") return null;
    const host = normaliseHost(url.hostname);
    if (!host) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function proxyPath(url) {
  return "/api/proxy?url=" + encodeURIComponent(url.href);
}

class LinkRewriter {
  constructor(attribute, sourceUrl) {
    this.attribute = attribute;
    this.sourceUrl = sourceUrl;
  }
  element(element) {
    const value = element.getAttribute(this.attribute);
    if (!value || value.startsWith("#") || /^(?:data:|blob:|javascript:|mailto:|tel:)/i.test(value)) return;
    const destination = proxyUrl(value, this.sourceUrl);
    if (!destination) {
      if (this.attribute === "href") element.removeAttribute("href");
      return;
    }
    element.setAttribute(this.attribute, proxyPath(destination));
  }
}

async function handleProxy(request, env) {
  if (request.method !== "GET") return new Response("Only GET requests are supported.", { status: 405 });
  const raw = new URL(request.url).searchParams.get("url");
  if (!raw) return new Response("Missing destination URL.", { status: 400 });

  const destination = proxyUrl(raw);
  if (!destination) return new Response("That destination URL is not allowed.", { status: 400 });

  const allowed = await getHosts(env);
  if (!allowed.includes(destination.hostname)) {
    return new Response("This hostname is not on the Mountain Proxy allowlist. Ask an administrator to approve it.", {
      status: 403,
      headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }
    });
  }

  let upstream;
  try {
    upstream = await fetch(destination.href, {
      method: "GET",
      redirect: "manual",
      headers: {
        "user-agent": "MountainProxy/1.0 (authorised web access)",
        "accept": request.headers.get("accept") || "text/html,application/xhtml+xml,application/json,*/*"
      }
    });
  } catch {
    return new Response("The destination could not be reached.", { status: 502 });
  }

  if (upstream.status >= 300 && upstream.status < 400) {
    const location = upstream.headers.get("location");
    if (!location) return new Response("The destination redirected without a location.", { status: 502 });
    const next = proxyUrl(location, destination.href);
    if (!next || !allowed.includes(next.hostname)) {
      return new Response("The destination redirected to a hostname that is not approved.", { status: 403 });
    }
    return Response.redirect(new URL(proxyPath(next), request.url), 302);
  }

  const type = upstream.headers.get("content-type") || "application/octet-stream";
  const headers = new Headers({
    "content-type": type,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer"
  });

  if (type.includes("text/html")) {
    return new HTMLRewriter()
      .on("a", new LinkRewriter("href", destination.href))
      .on("link", new LinkRewriter("href", destination.href))
      .on("img", new LinkRewriter("src", destination.href))
      .on("script", new LinkRewriter("src", destination.href))
      .on("iframe", new LinkRewriter("src", destination.href))
      .on("form", new LinkRewriter("action", destination.href))
      .on("source", new LinkRewriter("src", destination.href))
      .transform(new Response(upstream.body, { status: upstream.status, headers }));
  }

  return new Response(upstream.body, { status: upstream.status, headers });
}

async function handleAdmin(request, env) {
  if (!authorised(request, env)) return json({ error: "Unauthorised" }, 401);
  if (request.method === "GET") {
    return json({ hosts: await getHosts(env), persistent: Boolean(env.MOUNTAIN_PROXY_KV) });
  }
  if (request.method === "PUT") {
    if (!env.MOUNTAIN_PROXY_KV) return json({ error: "KV is not configured. Add the KV namespace binding to enable editing." }, 503);
    let body;
    try { body = await request.json(); } catch { return json({ error: "Invalid JSON body" }, 400); }
    if (!Array.isArray(body.hosts) || body.hosts.length > 100) return json({ error: "Send a hosts array with at most 100 entries." }, 400);
    const hosts = [...new Set(body.hosts.map(normaliseHost).filter(Boolean))];
    if (hosts.length !== body.hosts.length) return json({ error: "One or more hostnames are invalid. Use exact hostnames only." }, 400);
    await env.MOUNTAIN_PROXY_KV.put("allowed-hosts", JSON.stringify(hosts));
    return json({ hosts, persistent: true });
  }
  return json({ error: "Method not allowed" }, 405);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/api/health") return json({ name: "Mountain Proxy", status: "ok" });
    if (url.pathname === "/api/admin/hosts") return handleAdmin(request, env);
    if (url.pathname === "/api/proxy") return handleProxy(request, env);
    if (url.pathname.startsWith("/api/")) return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  }
};
