import { cp, mkdir } from "node:fs/promises";

const root = new URL("../", import.meta.url);
const dist = new URL("./dist/", import.meta.url);
await mkdir(dist, { recursive: true });
for (const name of ["bugs", "themes.js", "styles.css", "assets/icon.ico"]) {
  await cp(new URL(name, root), new URL(name, dist), { recursive: true });
}
