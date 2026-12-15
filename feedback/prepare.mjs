import { cp, mkdir, readFile, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const dist = new URL("./dist/", import.meta.url);
await mkdir(dist, { recursive: true });
for (const name of ["bugs", "themes.js", "styles.css", "assets/icon.ico"]) {
  await cp(new URL(name, root), new URL(name, dist), { recursive: true });
}
const login = new URL("bugs/admin/index.html", dist);
const manage = await readFile(new URL("bugs/admin/manage.html", dist), "utf8");
await writeFile(login, (await readFile(login, "utf8")).replace("</body>", manage.match(/<main[\s\S]*?<\/main>/)[0] + "</body>"));
