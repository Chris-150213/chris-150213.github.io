import { callApi, renderReport, reportList } from "../feedback.js";

const login = document.querySelector("#login-form");
if (login) {
  const status = document.querySelector("#login-status");
  login.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = event.submitter;
    submit.disabled = true;
    status.textContent = "正在登录…";
    try {
      await callApi("session", "POST", Object.fromEntries(new FormData(login)));
      login.reset();
      location.reload();
    } catch (error) {
      status.textContent = error.message;
      submit.disabled = false;
    }
  });
} else {
  const status = document.querySelector("#page-status");
  const logout = document.querySelector("#logout");
  logout.addEventListener("click", async () => {
    logout.disabled = true;
    try {
      await callApi("session", "DELETE");
      location.reload();
    } catch (error) {
      if (error.status === 401) return location.reload();
      status.textContent = error.message;
      logout.disabled = false;
    }
  });

  const id = location.pathname.split("/").at(-1);
  if (!id) {
    void reportList("admin/reports", true)();
  } else {
    const itemPath = `admin/reports/${id}`;
    const list = document.querySelector("#report-list");
    const manage = document.querySelector("#manage-form");
    const formStatus = document.querySelector("#manage-status");
    async function loadReport() {
      const report = await callApi(itemPath);
      list.replaceChildren(renderReport(report));
      manage.elements.status.value = report.status;
      manage.elements.visible.checked = report.visible;
      manage.hidden = false;
      status.textContent = "";
    }
    manage.addEventListener("submit", async (event) => {
      event.preventDefault();
      const submit = event.submitter;
      submit.disabled = true;
      formStatus.textContent = "正在保存…";
      try {
        await callApi(itemPath, "PATCH", { status: manage.elements.status.value, visible: manage.elements.visible.checked });
        await loadReport();
        formStatus.textContent = "已保存。";
      } catch (error) {
        if (error.status === 401) return location.reload();
        formStatus.textContent = error.message;
      } finally {
        submit.disabled = false;
      }
    });
    loadReport().catch((error) => {
      if (error.status === 401) return location.reload();
      status.textContent = error.message;
    });
  }
}
