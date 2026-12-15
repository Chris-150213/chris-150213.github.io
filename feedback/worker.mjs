const idPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const sessionSeconds = 5 * 60;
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

function randomToken() {
  return toBase64(crypto.getRandomValues(new Uint8Array(32))).replaceAll("+", "-").replaceAll("/", "_").slice(0, 43);
}

function ownerToken(request) {
  return request.headers.get("Cookie")?.match(/(?:^|;\s*)__Host-bccl_owner=([A-Za-z0-9_-]{43})(?:;|$)/)?.[1];
}

async function authenticate({ username, password, extra }, env) {
  if (![username, password, extra].every(value => typeof value === "string" && value.length && value.length <= 256)) return false;
  const valid = ["Chris", "Boat"].includes(username);
  const { salt, verifier } = JSON.parse(env.BUGS_ACCOUNTS)[valid ? username : "Chris"];
  const material = JSON.stringify([username, await digest(password), await digest(extra)]);
  const key = await crypto.subtle.importKey("raw", encoder.encode(material), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromBase64(salt), iterations: 100000 }, key, 256);
  const mac = await crypto.subtle.importKey("raw", bits, { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  return await crypto.subtle.verify("HMAC", mac, fromBase64(verifier), encoder.encode("BCCL admin")) && valid;
}

function dataKey(env) {
  return crypto.subtle.importKey("raw", fromBase64(env.BUGS_DATA_KEY), "AES-GCM", false, ["encrypt", "decrypt"]);
}

async function decodeReport(key, row, admin, owner) {
  const { id, nonce, ciphertext, created_at, status, visible } = row;
  const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(nonce), additionalData: encoder.encode(id) }, key, fromBase64(ciphertext));
  const { title, version, description } = JSON.parse(decoder.decode(plaintext));
  return {
    ...(admin ? { id, visible: Boolean(visible) } : owner && row.owner_hash === owner ? { ownId: id } : {}),
    title, version, description, createdAt: created_at, status: row.intentional ? "intentional" : status,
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
  const token = request.headers.get("Authorization")?.match(/^Bearer ([A-Za-z0-9_-]{43})$/)?.[1];
  if (!token) return null;
  const hash = await digest("admin-v2:" + token);
  const row = await env.DB.prepare("SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?").bind(hash, now()).first();
  return row?.token_hash ?? null;
}

async function login(request, env) {
  await limit(request, env, "login", 10, 600);
  if (!await authenticate(await body(request), env)) fail("用户名、密码或额外密钥错误。", 401);
  const token = randomToken();
  const time = now();
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at <= ?").bind(time),
    env.DB.prepare("INSERT INTO sessions (token_hash, expires_at) VALUES (?, ?)").bind(await digest("admin-v2:" + token), time + sessionSeconds),
  ]);
  return json({ token, seconds: sessionSeconds });
}

const keyboardRows = [
  "qwertyuiop", "asdfghjkl", "zxcvbnm", "azertyuiop", "qsdfghjklm", "qwertzuiop",
  "йцукенгшщзхъ", "фывапролджэ", "ячсмитьбю", "ασδφγηξκλ", "ζχψωβνμ",
  "ضصثقفغعهخحجد", "شسيبلاتنمكط", "קראטוןםפ", "שדגכעיחלךף",
  "たていすかんなにらせ", "ちとしはきくまのりれけむ", "つさそひこみもねるめろ",
  "ㅂㅈㄷㄱㅅㅛㅕㅑㅐㅔ", "ㅁㄴㅇㄹㅎㅗㅓㅏㅣ", "ㅋㅌㅊㅍㅠㅜㅡ",
].map(row => row.normalize("NFKC"));

function obviousNoise(value) {
  const text = value.normalize("NFKC").toLowerCase().replace(/[\s\p{Cf}]/gu, "");
  if (!/[\p{L}\p{N}]/u.test(text)) return true;
  if (/^[ㄱ-ㅎᄀ-ᄒ]{4,}$/u.test(text)) return true;
  if (/^([\p{L}\p{M}]{1,6})\1{3,}$/u.test(text)) return true;
  if (/^[\p{Script=Cyrillic}]{9,}$/u.test(text) && !/[аеиоуыэюяёіїєў]/u.test(text)) return true;
  // Frequent alphabet switches inside one word are unlikely in normal multilingual reports.
  if (/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]{8,}$/u.test(text)) {
    const runs = text.match(/\p{Script=Latin}+|\p{Script=Greek}+|\p{Script=Cyrillic}+/gu);
    if (runs.length >= 6) return true;
  }
  if (/^(?:asdf|qwer|zxcv|qwerty|asdfgh|zxcvbn){2,}$/.test(text)) return true;
  // Check individual words so spaces in genuine English descriptions stay meaningful.
  const letters = value.normalize("NFKC").trim().toLowerCase();
  if (/^[a-z]{9,}$/.test(letters)) {
    const vowels = letters.match(/[aeiouy]/g)?.length ?? 0;
    if (vowels * 6 < letters.length || /[bcdfghjklmnpqrstvwxz]{8}/.test(letters)) return true;
  }
  if (text.length < 4 || text.length > 12) return false;
  const reversed = [...text].reverse().join("");
  return keyboardRows.some(row => row.includes(text) || row.includes(reversed));
}

function lacksReportContext(title, description) {
  const text = [title, description].join("\n").normalize("NFKC").replace(/[\p{Cf}\t ]/gu, "");
  if (!/\p{Script=Han}/u.test(text)) return false;
  // Japanese and Korean can also contain Han characters.
  if (/[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text)) return false;
  if (/啟動|起動|異常|錯誤|無法|失敗|崩潰|遊戲|連線|登入|帳號|載入|下載|安裝|畫面|設定|按鈕|視窗|檔案|顯示|沒反應|無回應/.test(text)) return false;

  // Either field can explain the symptom, the affected feature or a reproduction step.
  const symptom = /闪退|崩|卡|报错|错误|异常|失败|无响应|反应|黑屏|白屏|蓝屏|花屏|乱码|缺失|丢失|错位|重叠|延迟|超时|断开|掉线|死机|重复|消失|损坏|模糊|提示|占用|无法|不能|不了|不[到动行对见出可]|不显示|不正常|没[有用变]|没显示|没声音|进不去|打不开|太[慢大小高低]|很慢|一直|自动退出/;
  const feature = /启动|游戏|联机|房间|服务器|登录|登陆|账号|账户|密码|验证|更新|版本|安装|下载|模组|整合包|光影|材质|资源包|存档|皮肤|披风|头像|窗口|界面|页面|按钮|设置|主题|字体|语言|缩放|全屏|分辨率|快捷键|录制|录屏|截图|远控|远程|内存|帧率|显卡|网络|文件|路径|目录|日志|反馈|官网/;
  const action = /点击|点[了开完击]|按[下了键]|打开|关闭|进入|退出|重启|加载|切换|选择|修改|保存|删除|添加|导入|导出|拖动|滚动|输入|运行|连接|获取|同步|刷新|每次|之后|的时候|就会|还是原来|一.+就|只要.+就|[完后]就|总是|突然|变成|不[了起上下去来]|[进出开关打连用看找]不/;
  const technical = /minecraft|java|fabric|forge|modrinth|webview|exception|error|crash|failed|0x[\da-f]{4,}|退出码|错误码|(?:^|[^a-z])(?:http|dns|mod|fps|cpu|gpu|jvm|jdk)(?![a-z])/i;
  return ![symptom, feature, action, technical].some(pattern => pattern.test(text));
}

async function submit(request, env, existingId) {
  const token = ownerToken(request);
  if (existingId && !token) fail("无法操作这条反馈。", 403);
  const owner = token ?? randomToken();
  const hash = await digest(owner);
  if (request.method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM reports WHERE id = ? AND owner_hash = ? AND visible = 1").bind(existingId, hash).run();
    if (!result.meta.changes) fail("无法操作这条反馈。", 403);
    return json({ ok: true });
  }
  const input = await body(request);
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const version = typeof input.version === "string" ? input.version.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (!title || title.length > 100 || !description || description.length > 4000) {
    fail("请输入标题（1–100 字）和正文（1–4000 字）。", 400);
  }
  if (!version) fail("请填写 BCCL 版本。", 400);
  const filler = /^(?:(\d)\1{3,}|1234567890?|123456|12345|1234)$/;
  if ([title, version, description].some(obviousNoise) || filler.test(title) || filler.test(description)
      || lacksReportContext(title, description)) {
    fail("不符合Bug反馈标准，请你修改正文（版本或标题）后再尝试提交。", 400);
  }
  await limit(request, env, existingId ? "edit" : "submit", existingId ? 20 : 5, 600);
  const id = existingId ?? crypto.randomUUID();
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = encoder.encode(JSON.stringify({ title, version, description }));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: encoder.encode(id) }, await dataKey(env), plaintext);
  const encrypted = toBase64(new Uint8Array(ciphertext));
  if (existingId) {
    const result = await env.DB.prepare("UPDATE reports SET nonce = ?, ciphertext = ? WHERE id = ? AND owner_hash = ? AND visible = 1")
      .bind(toBase64(nonce), encrypted, id, hash).run();
    if (!result.meta.changes) fail("无法操作这条反馈。", 403);
    return json({ ok: true });
  }
  await env.DB.prepare("INSERT INTO reports (id, nonce, ciphertext, created_at, owner_hash) VALUES (?, ?, ?, ?, ?)")
    .bind(id, toBase64(nonce), encrypted, now(), hash).run();
  return json({ ok: true }, 201, { "Set-Cookie": "__Host-bccl_owner=" + owner + "; Max-Age=31536000; Path=/; Secure; HttpOnly; SameSite=Strict" });
}

async function list(url, env, admin, token) {
  const owner = token ? await digest(token) : null;
  const before = Number(url.searchParams.get("before") ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(before) || before < 1) fail("无效的分页参数。", 400);
  const filter = admin ? "position < ?" : "visible = 1 AND position < ?";
  const { results } = await env.DB.prepare(`SELECT * FROM reports WHERE ${filter} ORDER BY position DESC LIMIT 21`).bind(before).all();
  if (!results.length) return json({ reports: [], next: null });
  const page = results.slice(0, 20);
  const key = await dataKey(env);
  return json({ reports: await Promise.all(page.map((row) => decodeReport(key, row, admin, owner))), next: results.length > 20 ? page.at(-1).position : null });
}

async function manage(request, env, id) {
  const row = await env.DB.prepare("SELECT * FROM reports WHERE id = ?").bind(id).first();
  if (!row) fail("没有这条反馈。", 404);
  if (request.method === "GET") return json(await decodeReport(await dataKey(env), row, true));
  if (request.method === "DELETE") {
    await env.DB.prepare("DELETE FROM reports WHERE id = ?").bind(id).run();
    return json({ ok: true });
  }
  const { status, visible } = await body(request);
  if (!["pending", "working", "resolved", "intentional"].includes(status) || typeof visible !== "boolean") {
    fail("无效的处理状态。", 400);
  }
  const intentional = status === "intentional";
  const closed = intentional || status === "resolved";
  const result = await env.DB.prepare("UPDATE reports SET status = ?, intentional = ?, visible = ? WHERE id = ?")
    .bind(closed ? "resolved" : status, Number(intentional), Number(!closed && visible), id).run();
  if (!result.meta.changes) fail("没有这条反馈。", 404);
  return json({ ok: true });
}

async function api(request, env, url) {
  const { pathname } = url;
  const { method } = request;
  if (method !== "GET" && request.headers.get("Origin") !== url.origin) fail("请从官网提交。", 403);
  if (pathname === "/bugs/api/reports") {
    if (method === "GET") return list(url, env, false, ownerToken(request));
    if (method === "POST") return submit(request, env);
    fail("不支持的请求。", 405);
  }
  if (pathname === "/bugs/api/session" && method === "POST") return login(request, env);

  const ownId = pathname.startsWith("/bugs/api/reports/") && pathname.slice("/bugs/api/reports/".length);
  if (idPattern.test(ownId) && ["PATCH", "DELETE"].includes(method)) return submit(request, env, ownId);
  const auth = await session(request, env);
  if (!auth) fail("请先登录管理区。", 401);
  if (pathname === "/bugs/api/session" && method === "DELETE") {
    await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(auth).run();
    return json({ ok: true });
  }
  const adminPath = "/bugs/api/admin/reports";
  if (pathname === adminPath && method === "GET") return list(url, env, true);
  const id = pathname.startsWith(`${adminPath}/`) && pathname.slice(adminPath.length + 1);
  if (idPattern.test(id) && ["GET", "PATCH", "DELETE"].includes(method)) return manage(request, env, id);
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
        const page = "index.html";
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
