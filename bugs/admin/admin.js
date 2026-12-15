import { callApi, renderReport, reportList, setToken } from "../feedback.js";

const lock = document.querySelector("#lock");
const login = document.querySelector("#login-form");
const main = document.querySelector("main");
const list = document.querySelector("#report-list");
const more = document.querySelector("#load-more");
const manage = document.querySelector("#manage-form");
const status = document.querySelector("#page-status");
const reload = reportList("admin/reports", true);
let id = location.pathname.split("/").at(-1);
let expires = 0;
let timer;
let account;

function lockPage() {
  clearTimeout(timer);
  setToken(null);
  login.reset();
  login.elements.username.value = account ?? "";
  login.elements.username.readOnly = Boolean(account);
  document.querySelector("#login-status").textContent = account ? "已满 5 分钟，请重新验证。" : "";
  if (!lock.open) lock.showModal();
}

lock.addEventListener("cancel", event => event.preventDefault());
document.addEventListener("lock-admin", lockPage);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden && !lock.open && Date.now() >= expires) lockPage();
});
window.addEventListener("pagehide", () => {
  if (!lock.open) {
    void callApi("session", "DELETE").catch(() => {});
    lockPage();
  }
});
window.addEventListener("pageshow", event => {
  if (event.persisted) location.reload();
});
lockPage();

login.onsubmit = async event => {
  event.preventDefault();
  const submit = event.submitter;
  submit.disabled = true;
  const started = Date.now();
  try {
    const credentials = Object.fromEntries(new FormData(login));
    const result = await callApi("session", "POST", credentials);
    setToken(result.token);
    expires = started + result.seconds * 1000;
    timer = setTimeout(lockPage, expires - Date.now());
    login.reset();
    lock.close();
    if (!account) {
      account = credentials.username;
      main.hidden = false;
      if (id) await openReport(id);
      else await reload(true);
    }
  } catch (error) {
    if (account && error.status === 401) return location.replace("../../");
    document.querySelector("#login-status").textContent = error.message;
  } finally {
    submit.disabled = false;
  }
};

document.querySelector("#logout").onclick = async () => {
  location.replace("./");
};

function updateVisibility() {
  const closed = ["resolved", "intentional"].includes(manage.elements.status.value);
  manage.elements.visible.disabled = closed;
  if (closed) manage.elements.visible.checked = false;
}
manage.elements.status.onchange = updateVisibility;

async function openReport(reportId) {
  try {
    const report = await callApi("admin/reports/" + reportId);
    id = reportId;
    history.replaceState(null, "", "./" + id);
    list.replaceChildren(renderReport(report));
    more.hidden = true;
    manage.elements.status.value = report.status;
    manage.elements.visible.checked = report.visible;
    updateVisibility();
    manage.hidden = false;
    status.textContent = "";
  } catch (error) {
    if (error.status === 401) return lockPage();
    status.textContent = error.message;
    if (!list.childElementCount) await showList();
  }
}

async function showList() {
  history.replaceState(null, "", "./");
  manage.hidden = true;
  id = "";
  await reload(true);
}

document.addEventListener("open-report", event => openReport(event.detail));
document.querySelector("#back").onclick = showList;
manage.onsubmit = event => {
  event.preventDefault();
  void changeReport("PATCH", event.submitter);
};
document.querySelector("#delete").onclick = event => {
  if (confirm("确定永久删除这条反馈？")) void changeReport("DELETE", event.currentTarget);
};

async function changeReport(method, button) {
  const message = document.querySelector("#manage-status");
  message.textContent = "";
  button.disabled = true;
  try {
    const data = method === "PATCH" ? { status: manage.elements.status.value, visible: manage.elements.visible.checked } : undefined;
    await callApi("admin/reports/" + id, method, data);
    await showList();
  } catch (error) {
    if (error.status === 401) return lockPage();
    message.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}
