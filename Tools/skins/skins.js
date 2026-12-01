const littleSkin = "https://littleskin.cn";
const list = document.querySelector("#skins");
const template = document.querySelector("#skin-card");
const status = document.querySelector("#skin-status");
const downloadStatus = document.querySelector("#skin-download-status");
const more = document.querySelector("#skin-more");
const sentinel = document.querySelector("#skin-sentinel");
const seen = new Set();
let page = 1;
let loading = false;
let hasMore = true;
const observer = "IntersectionObserver" in window
  ? new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void loadSkins();
    }, { rootMargin: "260px 0px" })
  : null;

async function downloadSkin(skin, button) {
  button.disabled = true;
  downloadStatus.hidden = true;
  try {
    const response = await fetch(`${littleSkin}/raw/${skin.tid}`, {
      credentials: "omit",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`LittleSkin HTTP ${response.status}`);
    const png = await response.blob();
    if (png.type !== "image/png" || !png.size) throw new Error("LittleSkin did not return a PNG");

    const filename = (skin.name || "").replace(/[<>:"/\\|?*]/g, "_")
      .replace(/\.png$/i, "").trim().slice(0, 100) || `LittleSkin-${skin.tid}`;
    const url = URL.createObjectURL(png);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${filename}.png`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    downloadStatus.textContent = "皮肤下载失败，请稍后重试。";
    downloadStatus.hidden = false;
  } finally {
    button.disabled = false;
  }
}

function renderSkins(items) {
  const cards = document.createDocumentFragment();
  for (const skin of items) {
    if (!Number.isSafeInteger(skin.tid) || skin.tid < 1 || !skin.public
        || !["steve", "alex"].includes(skin.type) || seen.has(skin.tid)) continue;
    const card = template.content.cloneNode(true);
    const name = skin.name || "未命名皮肤";
    const button = card.querySelector("button");
    button.setAttribute("aria-label", `下载 ${name} 皮肤`);
    button.addEventListener("click", () => void downloadSkin(skin, button));
    card.querySelector("img").src = `${littleSkin}/preview/${skin.tid}`;
    card.querySelector(".skin-hd").hidden = !skin.hd;
    const title = card.querySelector(".skin-name");
    title.textContent = name;
    title.title = name;
    card.querySelector(".skin-model").textContent = skin.type === "steve" ? "Steve" : "Alex";
    const author = card.querySelector(".skin-author");
    author.textContent = skin.nickname || "LittleSkin";
    author.title = author.textContent;
    const likes = Number.isSafeInteger(skin.likes) && skin.likes >= 0 ? skin.likes : 0;
    card.querySelector(".skin-count").textContent = likes;
    card.querySelector(".skin-likes").setAttribute("aria-label", `${likes} 个赞`);
    cards.append(card);
    seen.add(skin.tid);
  }
  list.append(cards);
}

async function loadSkins() {
  if (loading || !hasMore) return;
  loading = true;
  observer?.unobserve(sentinel);
  status.textContent = "正在加载皮肤…";
  more.hidden = true;
  try {
    const url = new URL("/skinlib/list", littleSkin);
    url.search = new URLSearchParams({ filter: "skin", page: String(page) });
    const response = await fetch(url, {
      credentials: "omit",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`LittleSkin HTTP ${response.status}`);
    const result = await response.json();
    if (!Array.isArray(result.data)) throw new Error("LittleSkin 皮肤数据格式无效");
    renderSkins(result.data);
    page += 1;
    hasMore = Boolean(result.next_page_url);
    status.textContent = hasMore ? "" : (seen.size ? "已显示全部公开皮肤" : "暂无公开皮肤");
    if (hasMore) {
      observer?.observe(sentinel);
      more.textContent = "加载更多";
      more.hidden = Boolean(observer);
    }
  } catch {
    status.textContent = "暂时无法加载 LittleSkin 皮肤。";
    more.textContent = "重试";
    more.hidden = false;
  } finally {
    loading = false;
  }
}

more.addEventListener("click", loadSkins);
void loadSkins();
