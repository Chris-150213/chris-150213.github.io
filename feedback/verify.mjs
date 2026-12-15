import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = new URL(process.argv[2] ?? "http://127.0.0.1:8793").origin;
assert.match(origin, /^http:\/\/(?:127\.0\.0\.1|localhost):\d+$/, "Use an isolated local Worker and database.");
let bearer;
async function request(path, { method = "GET", data, auth = false, cookie, source = origin, code = 200 } = {}) {
  const headers = { Origin: source };
  if (auth) headers.Authorization = "Bearer " + bearer;
  if (cookie) headers.Cookie = cookie;
  if (data !== undefined) headers["Content-Type"] = "application/json";
  const response = await fetch(`${origin}/bugs${path}`, { method, headers, body: JSON.stringify(data) });
  assert.equal(response.status, code, `${method} /bugs${path}`);
  return response;
}

const report = { version: "自己编译的测试版", title: `测试 ${randomUUID()}`, description: "测试正文\n<script>文字应保留</script>" };
assert.doesNotMatch(await (await request("/")).text(), /\/admin/);
assert.match(await (await request("/admin")).text(), /login-form/);
await request("/admin/manage.html", { code: 404 });
await request("/api/admin/reports", { code: 401 });
await request("/api/reports", { method: "POST", data: report, source: "https://other.example", code: 403 });
await request("/api/reports", { method: "POST", data: { ...report, title: " " }, code: 400 });
for (const version of [undefined, "  "]) {
  await request("/api/reports", { method: "POST", data: { ...report, version }, code: 400 });
}
for (const noise of [
  { title: "hzxzcuijzcxnhnjzhjn", version: "a", description: "jnz" },
  { title: "asdfgh" },
  { description: "啊啊啊啊" },
  { version: "？？？？" },
]) {
  const response = await request("/api/reports", { method: "POST", data: { ...report, ...noise }, code: 400 });
  assert.equal((await response.json()).error, "不符合Bug反馈标准，请你修改正文（版本或标题）后再尝试提交。");
}
const submission = await request("/api/reports", { method: "POST", data: report, code: 201 });
const cookie = submission.headers.get("Set-Cookie").split(";")[0];
assert.match(submission.headers.get("Set-Cookie"), /Secure; HttpOnly; SameSite=Strict/);
const publicReport = (await (await request("/api/reports")).json()).reports.find((item) => item.title === report.title);
assert.equal(publicReport.version, report.version);
assert.equal(publicReport.description, report.description);
assert.equal(publicReport.status, "pending");
assert(!("id" in publicReport));

await request("/api/session", { method: "POST", data: { password: "incorrect" }, code: 401 });
assert(!publicReport.ownId);
const owned = (await (await request("/api/reports", { cookie })).json()).reports.find(item => item.title === report.title);
assert(owned.ownId);
const ownPath = "/api/reports/" + owned.ownId;
const stranger = "__Host-bccl_owner=" + "x".repeat(43);
for (const method of ["PATCH", "DELETE"]) {
  await request(ownPath, { method, data: report, cookie: stranger, code: 403 });
  await request(ownPath, { method, data: report, code: 403 });
}
await request(ownPath, { method: "PATCH", data: { ...report, version: "" }, cookie, code: 400 });
report.title = "Minecraft crashes on launch";
report.version = "a";
report.description = "启动报错 0xc0000005";
await request(ownPath, { method: "PATCH", data: report, cookie });
const boat = { username: "Boat", password: "test-boat", extra: "test-boat-extra" };
await request("/api/session", { method: "POST", data: { ...boat, extra: "wrong" }, code: 401 });
const login = await (await request("/api/session", { method: "POST", data: boat })).json();
assert.equal(login.seconds, 300);
bearer = login.token;

const list = await (await request("/api/admin/reports", { auth: true })).json();
const { id } = list.reports.find((item) => item.title === report.title);
const page = `/admin/${id}`;
const api = `/api/admin/reports/${id}`;
assert.match(await (await request(page)).text(), /login-form/);
await request(api, { code: 401 });
const detail = await request(page, { auth: true });
assert.equal(detail.headers.get("Cache-Control"), "no-store");
assert.match(await detail.text(), /manage-form/);
const updated = await (await request(api, { auth: true })).json();
assert.equal(updated.version, report.version);
assert.equal(updated.description, report.description);
await request(api, { method: "PATCH", auth: true, data: { status: "resolved", visible: true } });
assert(!(await (await request("/api/reports")).json()).reports.some((item) => item.title === report.title));
const hidden = await (await request(api, { auth: true })).json();
assert.equal(hidden.status, "resolved");
assert.equal(hidden.visible, false);
await request("/api/session", { method: "DELETE", auth: true });
await request(api, { auth: true, code: 401 });
const chris = { username: "Chris", password: "test-chris", extra: "test-chris-extra" };
bearer = (await (await request("/api/session", { method: "POST", data: chris })).json()).token;
await request(api, { method: "PATCH", auth: true, data: { status: "intentional", visible: true } });
const intentional = await (await request(api, { auth: true })).json();
assert.equal(intentional.status, "intentional");
assert.equal(intentional.visible, false);
await request(ownPath, { method: "PATCH", data: report, cookie, code: 403 });
await request(api, { method: "DELETE", auth: true });
await request(api, { auth: true, code: 404 });
await request("/api/reports", { method: "POST", data: report, cookie, code: 201 });
const second = (await (await request("/api/reports", { cookie })).json()).reports[0];
await request("/api/reports/" + second.ownId, { method: "DELETE", cookie });
await request("/api/admin/reports/" + second.ownId, { auth: true, code: 404 });
console.log("PASS: submission, public read, private routes, password, status, visibility and logout.");
