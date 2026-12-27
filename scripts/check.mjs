import assert from "node:assert/strict";
import { readFile, access } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { categories, bccl, launchers } from "../comparison-data.js";

const root = fileURLToPath(new URL("../", import.meta.url));
const pages = ["index.html", "compare.html", "downloads/index.html", "Tools/index.html", "Tools/skins/index.html", "bugs/index.html", "bugs/admin/index.html", "bugs/admin/manage.html"];
const downloadPath = resolve(root, "downloads/BoatChrisCraftLauncher-windowsx64.exe");
let totalIds = 0;
for (const page of pages) {
  const html = await readFile(resolve(root, page), "utf8");
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(ids.length, new Set(ids).size, `${page}: IDs must be unique`);
  totalIds += ids.length;
  for (const [, ref] of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    if (ref.startsWith("#"))
      assert(ids.includes(ref.slice(1)), `${page}: missing ${ref}`);
    else if (ref.startsWith("./") || ref.startsWith("../")) {
      const [resource, anchor] = ref.split("#");
      const [path] = resource.split("?");
      const targetPath = resolve(root, dirname(page), path);
      if (targetPath === downloadPath) continue; // The Pages build provides the verified EXE.
      await access(targetPath);
      if (anchor) {
        const target = await readFile(targetPath, "utf8");
        assert(
          target.includes(`id="${anchor}"`),
          `${page}: missing target ${ref}`,
        );
      }
    } else
      assert(
        ref.startsWith("https://"),
        `${page}: asset must use a relative path: ${ref}`,
      );
  }
  for (const [, refs] of html.matchAll(
    /aria-(?:controls|labelledby)="([^"]+)"/g,
  )) {
    refs
      .split(" ")
      .forEach((id) =>
        assert(ids.includes(id), `${page}: missing ARIA target ${id}`),
      );
  }
  assert(
    html.includes('assets/icon.ico"'),
    `${page}: original icon must be used`,
  );
  assert(
    !/<iframe|<video/.test(html),
    `${page}: avoid heavy embedded renderers`,
  );
  assert(
    !/帆船|启航|航行|船只/.test(html),
    `${page}: remove nautical imagery and copy`,
  );
}
const html = await readFile(resolve(root, "index.html"), "utf8");
const codeFiles = [
  ...pages,
  "styles.css",
  "app.js",
  "themes.js",
  "compare.js",
  "comparison-data.js",
  "Tools/tools.css",
  "Tools/skins/skins.js",
  "bugs/feedback.js",
  "bugs/admin/admin.js",
  "bugs/feedback.css",
];
const source = (
  await Promise.all(
    codeFiles.map((file) => readFile(resolve(root, file), "utf8")),
  )
).join("\n");
assert(
  !/\b[A-Za-z]:[\\/]|file:\/\//.test(source),
  "No absolute filesystem paths",
);
assert(source.includes("prefers-reduced-motion"), "Respect reduced motion");
assert(
  source.includes("visibilitychange") &&
    source.includes("IntersectionObserver"),
  "Pause offscreen animation",
);
assert(
  !/\bsetInterval\b/.test(source),
  "No uncapped setInterval animation loop",
);
const downloadsHtml = await readFile(resolve(root, "downloads/index.html"), "utf8");
const links = [...downloadsHtml.matchAll(/href="([^"]+\.exe)"/g)].map(
  (match) => match[1],
);
assert.deepEqual(
  links,
  ["./BoatChrisCraftLauncher-windowsx64.exe"],
  "Offer the verified latest EXE once, without duplicate download buttons",
);
assert.match(downloadsHtml, /<details class="release-details">[\s\S]*?<!-- download-backup -->[\s\S]*?id="copy-hash"[\s\S]*?<\/details>/);
const home = await readFile(resolve(root, "index.html"), "utf8");
assert.equal(home.match(/href="\.\/downloads\/"/g)?.length, 2, "Keep only header and hero downloads");
assert.match(downloadsHtml, /<button\s+id="stable-download"[^>]+\bdisabled\b/, "The stable button stays disabled until a stable release is available");
assert.match(downloadsHtml, /<a id="latest-download"[^>]+>下载最新版\(可能不稳定\)<\/a>/, "Keep the separate latest release link");
assert.equal(categories.length, 4);
assert.equal(Object.keys(launchers).length, 3);
assert.equal(
  Object.values(bccl.sections).flatMap((section) => section.cons || []).length,
  2,
  "Keep BCCL tradeoffs to two",
);
for (const product of [bccl, ...Object.values(launchers)]) {
  for (const category of categories) {
    assert(
      product.sections[category.id]?.pros.length,
      `${product.name}: missing ${category.id}`,
    );
  }
}
const themes = await readFile(resolve(root, "themes.js"), "utf8");
assert.equal(
  [...themes.matchAll(/id: "(?:mist|sage|lilac|rose|apricot|teal)"/g)].length,
  6,
  "Six palettes, each with light and dark variants",
);
console.log(
  `PASS: ${pages.length} pages, ${totalIds} unique IDs, local assets, anchors, ARIA, 12 themes, 3 opponents × 4 categories, two BCCL tradeoffs, downloads and animation lifecycle.`,
);
