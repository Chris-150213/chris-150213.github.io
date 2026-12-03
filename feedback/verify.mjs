import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:8793").origin;
assert.match(origin, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/, "Use an isolated local Worker and database.");
let cookie;
async function request(path, { method = "GET", data, auth = false, source = origin, code = 200 } = {}) {
  const headers = { Origin: source };
  if (auth) headers.Cookie = cookie;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${origin}/bugs${path}`, { method, headers, body: JSON.stringify(data) });
  assert.equal(response.status, code, `${method} /bugs${path}`);
  return response;
}

const report = { title: `测试 ${randomUUID()}`, description: "测试正文\n<script>文字应保留</script>" };
assert.doesNotMatch(await (await request("/")).text(), /\/admin/);
assert.match(await (await request("/admin")).text(), /login-form/);
await request("/admin/manage.html", { code: 404 });
await request("/api/admin/reports", { code: 401 });
await request("/api/reports", { method: "POST", data: report, source: "https://other.example", code: 403 });
await request("/api/reports", { method: "POST", data: { ...report, title: " " }, code: 400 });
await request("/api/reports", { method: "POST", data: report, code: 201 });
const publicReport = (await (await request("/api/reports")).json()).reports.find((item) => item.title === report.title);
assert.equal(publicReport.description, report.description);
assert.equal(publicReport.status, "pending");
assert(!("id" in publicReport));

await request("/api/session", { method: "POST", data: { password: "incorrect" }, code: 401 });
const login = await request("/api/session", { method: "POST", data: { password: "bccL-local-only-verify" } });
const setCookie = login.headers.get("Set-Cookie");
assert.match(setCookie, /Secure; HttpOnly; SameSite=Strict/);
cookie = setCookie.split(";")[0];

const list = await (await request("/api/admin/reports", { auth: true })).json();
const { id } = list.reports.find((item) => item.title === report.title);
const page = `/admin/${id}`;
const api = `/api/admin/reports/${id}`;
assert.match(await (await request(page)).text(), /login-form/);
await request(api, { code: 401 });
const detail = await request(page, { auth: true });
assert.equal(detail.headers.get("Cache-Control"), "no-store");
assert.match(await detail.text(), /manage-form/);
assert.equal((await (await request(api, { auth: true })).json()).description, report.description);
await request(api, { method: "PATCH", auth: true, data: { status: "resolved", visible: false } });
assert(!(await (await request("/api/reports")).json()).reports.some((item) => item.title === report.title));
const hidden = await (await request(api, { auth: true })).json();
assert.equal(hidden.status, "resolved");
assert.equal(hidden.visible, false);
await request("/api/session", { method: "DELETE", auth: true });
await request(api, { auth: true, code: 401 });
console.log("PASS: submission, public read, private routes, password, status, visibility and logout.");
