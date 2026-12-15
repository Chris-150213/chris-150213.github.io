const apiRoot = new URL("./api/", import.meta.url);
const statuses = { pending: "待处理", working: "处理中", resolved: "已修复", intentional: "有意为之" };
const dates = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium", timeStyle: "short" });

let adminToken;
export function setToken(token) {
  adminToken = token;
}

export async function callApi(path, method = "GET", data) {
  let response;
  try {
    response = await fetch(new URL(path, apiRoot), {
      method,
      keepalive: method === "DELETE" && path === "session",
      headers: {
        ...(adminToken && { Authorization: "Bearer " + adminToken }),
        ...(data !== undefined && { "Content-Type": "application/json" }),
      },
      body: JSON.stringify(data),
    });
  } catch {
    throw new Error("无法连接，检查网络后请重试。");
  }
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) {
    throw Object.assign(new Error(result?.error ?? "反馈服务暂时不可用，请稍后再试。"), { status: response.status });
  }
  return result;
}

export function renderReport(report, detailLink = false) {
  const card = document.createElement("article");
  card.className = "feedback-card";
  const title = document.createElement("h2");
  if (detailLink) {
    const link = document.createElement("a");
    link.href = `./${report.id}`;
    link.textContent = report.title;
    link.addEventListener("click", event => {
      event.preventDefault();
      document.dispatchEvent(new CustomEvent("open-report", { detail: report.id }));
    });
    title.append(link);
  } else {
    title.textContent = report.title;
  }
  const meta = document.createElement("div");
  meta.className = "feedback-meta";
  const date = document.createElement("time");
  const created = new Date(report.createdAt * 1000);
  date.dateTime = created.toISOString();
  date.textContent = dates.format(created);
  const badge = document.createElement("span");
  badge.className = "feedback-badge";
  badge.textContent = statuses[report.status];
  meta.append(date, badge);
  if (report.version) {
    const version = document.createElement("span");
    version.textContent = "BCCL 版本：" + report.version;
    meta.append(version);
  }
  if (report.visible === false) {
    const hidden = document.createElement("span");
    hidden.textContent = "已隐藏";
    meta.append(hidden);
  }
  if (report.ownId) {
    for (const action of ["修改", "撤回"]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "feedback-edit";
      button.textContent = action;
      button.onclick = () => form.dispatchEvent(new CustomEvent("edit-report", { detail: { action, report } }));
      meta.append(button);
    }
  }
  card.append(title, meta);
  if (!detailLink) {
    const description = document.createElement("p");
    description.className = "feedback-description";
    description.textContent = report.description;
    card.append(description);
  }
  return card;
}

export function reportList(path, admin = false) {
  const list = document.querySelector("#report-list");
  const status = document.querySelector("#page-status");
  const more = document.querySelector("#load-more");
  let next;
  let loading = false;
  let resetting = false;
  let retryReset = false;

  async function load(reset = false) {
    if (loading) {
      resetting ||= reset;
      return;
    }
    loading = true;
    more.disabled = true;
    status.textContent = "正在加载反馈…";
    try {
      const data = await callApi(reset || !next ? path : `${path}?before=${next}`);
      if (reset) list.replaceChildren();
      list.append(...data.reports.map((report) => renderReport(report, admin)));
      next = data.next;
      more.hidden = !next;
      more.textContent = "加载更多";
      status.textContent = list.childElementCount ? "" : "还没有反馈。";
      retryReset = false;
    } catch (error) {
      if (admin && error.status === 401) return document.dispatchEvent(new Event("lock-admin"));
      status.textContent = error.message;
      more.hidden = false;
      more.textContent = "重试";
      retryReset = reset;
    } finally {
      loading = false;
      more.disabled = false;
      if (resetting) {
        resetting = false;
        void load(true);
      }
    }
  }

  more.addEventListener("click", () => void load(retryReset));
  return load;
}

const form = document.querySelector("#report-form");
if (form) {
  const reload = reportList("reports");
  const dialog = document.querySelector("#report-dialog");
  const trigger = document.querySelector("#new-report");
  const cancel = document.querySelector("#cancel-report");
  const status = document.querySelector("#submit-status");
  let editing;
  function open(report) {
    editing = report;
    form.reset();
    document.querySelector("#report-title").textContent = report ? "修改反馈" : "新建反馈";
    form.querySelector('[type="submit"]').textContent = report ? "保存修改" : "发送";
    form.elements.title.value = report?.title ?? "";
    form.elements.version.value = report?.version ?? "";
    form.elements.description.value = report?.description ?? "";
    status.textContent = "";
    dialog.showModal();
  }
  trigger.onclick = () => open();
  form.addEventListener("edit-report", async ({ detail: { action, report } }) => {
    if (action === "修改") return open(report);
    if (!confirm("确定撤回这条反馈？撤回后无法恢复。")) return;
    try {
      await callApi("reports/" + report.ownId, "DELETE");
      await reload(true);
    } catch (error) {
      document.querySelector("#page-status").textContent = error.message;
    }
  });
  cancel.addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = event.submitter;
    if (submit.disabled) return;
    submit.disabled = true;
    status.textContent = "正在发送…";
    try {
      await callApi(editing ? "reports/" + editing.ownId : "reports", editing ? "PATCH" : "POST", Object.fromEntries(new FormData(form)));
      form.reset();
      dialog.close();
      await reload(true);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      submit.disabled = false;
    }
  });
  void reload(true);
}
