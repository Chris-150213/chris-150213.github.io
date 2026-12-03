const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sessionSeconds = 8 * 60 * 60;
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));
const fromBase64 = (value) => Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
const now = () => Math.floor(Date.now() / 1000);

function json(value, status = 200, headers = {}) {
  return Response.json(value, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

function fail(message, status) {
  throw json({ error: message }, status);
}

async function body(request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") {
    fail("无效的请求格式。", 415);
  }
  if (!request.body) fail("请填写表单。", 400);
  const reader = request.body.getReader();
  const buffer = new Uint8Array(32_768);
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > buffer.length) {
      await reader.cancel();
      fail("提交的内容过长。", 413);
    }
    buffer.set(value, length);
    length += value.length;
  }
  try {
    const value = JSON.parse(decoder.decode(buffer.subarray(0, length)));
    if (value && typeof value === "object" && !Array.isArray(value)) return value;
  } catch {}
  fail("无效的表单内容。", 400);
}

async function digest(value) {
  return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))));
}

async function isPasswordCorrect(password, verifier) {
  const [secret, expected] = verifier.split(".").map(fromBase64);
  const key = await crypto.subtle.importKey("raw", secret, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return crypto.subtle.verify("HMAC", key, expected, encoder.encode(password));
}

function dataKey(env) {
  return crypto.subtle.importKey("raw", fromBase64(env.BUGS_DATA_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decodeReport(key, row, admin) {
  const { id, nonce, ciphertext, created_at, status, visible } = row;
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(nonce), additionalData: encoder.encode(id) }, key, fromBase64(ciphertext));
  const { title, description } = JSON.parse(decoder.decode(plaintext));
  return {
    ...(admin ? { id, visible: Boolean(visible) } : {}),
    title, description, createdAt: created_at, status,
  };
}

async function limit(request, env, name, attempts, seconds) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const key = await digest(`${env.BUGS_DATA_KEY}\n${name}\n${ip}`);
  const time = now();
  const row = await env.DB.prepare(`
    INSERT INTO rate_limits (key, expires_at, attempts) VALUES (?, ?, 1)
    ON CONFLICT (key) DO UPDATE SET
      attempts = CASE WHEN expires_at <= ? THEN 1 ELSE attempts + 1 END,
      expires_at = CASE WHEN expires_at <= ? THEN excluded.expires_at ELSE expires_at END
    RETURNING attempts, expires_at
  `).bind(key, time + seconds, time, time).first();
  if (row.attempts > attempts) {
    throw json({ error: "操作过于频繁，请稍后再试。" }, 429, { "Retry-After": String(row.expires_at - time) });
  }
  if (row.attempts === 1) {
    await env.DB.prepare("DELETE FROM rate_limits WHERE expires_at <= ?").bind(time).run();
  }
}

async function session(request, env) {
  const token = request.headers.get("Cookie")?.match(/(?:^|;\s*)bccl_feedback=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
  if (!token) return null;
  const hash = await digest(token);
  const row = await env.DB.prepare("SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?").bind(hash, now()).first();
  return row?.token_hash ?? null;
}

function sessionCookie(token, maxAge) {
  return `bccl_feedback=${token}; Max-Age=${maxAge}; Path=/bugs/; Secure; HttpOnly; SameSite=Strict`;
}

async function login(request, env) {
  await limit(request, env, "login", 6, 900);
  const { password } = await body(request);
  if (typeof password !== "string" || password.length > 256 || !await isPasswordCorrect(password, env.BUGS_ADMIN_VERIFIER)) {
    fail("密码错误。", 401);
  }
  const token = toBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
  const time = now();
  const old = await session(request, env);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ? OR token_hash = ?").bind(time, old),
    env.DB.prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)").bind(await digest(token), time + sessionSeconds),
  ]);
  return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, sessionSeconds) });
}

async function submit(request, env) {
  await limit(request, env, "submit", 5, 600);
  const input = await body(request);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (!title || title.length > 100 || !description || description.length > 4000) {
    fail("请输入标题（1–100 字）和正文（1–4000 字）。", 400);
  }
  const id = crypto.randomUUID();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({ title, description }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: encoder.encode(id) }, await dataKey(env), plaintext);
  await env.DB.prepare("INSERT INTO reports (id, nonce, ciphertext, created_at) VALUES (?, ?, ?, ?)")
    .bind(id, toBase64(nonce), toBase64(new Uint8Array(ciphertext)), now()).run();
  return json({ ok: true }, 201);
}

async function list(url, env, admin) {
  const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) fail("无效的分页参数。", 400);
  const filter = admin ? "position < ?" : "visible = 1 AND position < ?";
  const { results } = await env.DB.prepare(`SELECT * FROM reports WHERE ${filter} ORDER BY position DESC LIMIT 21`).bind(before).all();
  if (!results.length) return json({ reports: [], next: null });
  const page = results.slice(0, 20);
  const key = await dataKey(env);
  return json({ reports: await Promise.all(page.map((row) => decodeReport(key, row, admin))), next: results.length > 20 ? page.at(-1).position : null });
}

async function manage(request, env, id) {
  const row = await env.DB.prepare("SELECT * FROM reports WHERE id = ?").bind(id).first();
  if (!row) fail("没有这条反馈。", 404);
  if (request.method === "GET") return json(await decodeReport(await dataKey(env), row, true));
  const { status, visible } = await body(request);
  if (!["pending", "working", "resolved"].includes(status) || typeof visible !== "boolean") {
    fail("无效的处理状态。", 400);
  }
  await env.DB.prepare("UPDATE reports SET status = ?, visible = ? WHERE id = ?").bind(status, Number(visible), id).run();
  return json({ ok: true });
}

async function api(request, env, url) {
  const { pathname } = url;
  const { method } = request;
  if (method !== "GET" && request.headers.get("Origin") !== url.origin) fail("请从官网提交。", 403);
  if (pathname === "/bugs/api/reports") {
    if (method === "GET") return list(url, env, false);
    if (method === "POST") return submit(request, env);
    fail("不支持的请求。", 405);
  }
  if (pathname === "/bugs/api/session" && method === "POST") return login(request, env);

  const auth = await session(request, env);
  if (!auth) fail("请先登录管理区。", 401);
  if (pathname === "/bugs/api/session" && method === "DELETE") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(auth).run();
    return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", 0) });
  }
  const adminPath = "/bugs/api/admin/reports";
  if (pathname === adminPath && method === "GET") return list(url, env, true);
  const id = pathname.startsWith(`${adminPath}/`) && pathname.slice(adminPath.length + 1);
  if (idPattern.test(id) && ["GET", "PATCH"].includes(method)) return manage(request, env, id);
  fail("页面不存在。", 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    try {
      if (pathname.startsWith("/bugs/api/")) return await api(request, env, url);
      if (request.method !== "GET" && request.method !== "HEAD") fail("不支持的请求。", 405);
      if (pathname === "/bugs" || pathname === "/bugs/admin") {
        return Response.redirect(new URL(`${pathname}/`, url), 308);
      }

      const admin = /^\/bugs\/admin(?:\/([^/]+))?$/.exec(pathname.replace(/\/$/, ""));
      if (admin && (admin[1] === undefined || idPattern.test(admin[1]))) {
        if (admin[1] && pathname.endsWith("/")) return Response.redirect(new URL(pathname.slice(0, -1), url), 308);
        const authorized = await session(request, env);
        const page = authorized ? "manage.html" : "index.html";
        const asset = await env.ASSETS.fetch(new URL(`/bugs/admin/${page}`, url));
        const headers = new Headers(asset.headers);
        headers.set("Cache-Control", "no-store");
        headers.set("X-Robots-Tag", "noindex, nofollow");
        return new Response(request.method === "HEAD" ? null : asset.body, { status: asset.status, headers });
      }
      if (pathname === "/bugs/" || ["/bugs/feedback.css", "/bugs/feedback.js", "/bugs/admin/admin.js", "/themes.js", "/styles.css", "/assets/icon.ico"].includes(pathname)) {
        const assetUrl = pathname === "/bugs/" ? new URL("/bugs/index.html", url) : url;
        return await env.ASSETS.fetch(new Request(assetUrl, request));
      }
      fail("页面不存在。", 404);
    } catch (error) {
      if (error instanceof Response) return error;
      return json({ error: "反馈服务暂时不可用，请稍后再试。" }, 503);
    }
  },
};
