import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { appendFile, cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { cnbReleaseLink, publishCnbRelease } from "./publish-cnb.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const dist = join(root, "dist");
const downloadName = "BoatChrisCraftLauncher-windowsx64.exe";
const sourceRepo = "123ugbu1312u/Boat-Chris-Craft-Launcher";
const website = "https://bccl.dpdns.org";
const tags = /^v?(\d+\.\d+(?:\.\d+){0,2})(?:-(alpha|beta|rc|preview)(?:[.-](\d+))?)?$/i;
const previewTag = /(?:^|[._/-])(?:alpha|beta|rc|preview|dev|nightly|snapshot|canary)(?=$|[._/-]|\d)/i;
const supportedNames = [
  /^BoatChrisCraftLauncher-windowsx64\.exe$/i,
  /^Boat[. _-]?Chris[. _-]?Craft[. _-]?Launcher\.exe$/i,
  /^BCCL-[\w.-]+-windows-x64\.exe$/i,
];

async function fetchReleases(repo) {
  const headers = { Accept: "application/vnd.github+json" };
  if (process.env.GH_TOKEN) {
    headers.Authorization = `Bearer ${process.env.GH_TOKEN}`;
  }
  const releases = [];
  for (let page = 1; ; page++) {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`, {
      headers,
      signal: AbortSignal.timeout(30_000),
    });
    assert(response.ok, `Failed to list releases for ${repo}: ${response.status}`);
    const batch = await response.json();
    releases.push(...batch);
    if (batch.length < 100) break;
  }
  return releases
    .filter(release => !release.draft && release.published_at)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at) || b.id - a.id)
    .map(release => ({
      release,
      asset: supportedNames
        .map(pattern => release.assets.find(file => file.state === "uploaded" && pattern.test(file.name)))
        .find(Boolean),
    }));
}

function readRuntime(exe) {
  assert(exe.toString("ascii", 0, 2) === "MZ", "Release is not a Windows executable");
  const pe = exe.readUInt32LE(0x3c);
  assert(exe.readUInt32LE(pe) === 0x4550 && exe.readUInt16LE(pe + 4) === 0x8664, "Release is not Windows x64");

  // .NET apphost marker follows the manifest offset. The manifest records the
  // uncompressed runtimeconfig.json offset and length after the bundle ID.
  const marker = exe.indexOf(Buffer.from("8b1202b96a612038727b930214d7a03213f5b9e6efae3318ee3b2dce24b36aae", "hex"));
  assert(marker >= 8, "Missing .NET bundle header");
  const manifest = Number(exe.readBigUInt64LE(marker - 8));
  assert(manifest > marker && manifest + 13 < exe.length && exe.readUInt32LE(manifest) >= 2, "Invalid .NET bundle manifest");
  let cursor = manifest + 12;
  let idLength = 0;
  for (let shift = 0; ; shift += 7) {
    assert(shift < 35 && cursor < exe.length, "Invalid .NET bundle ID");
    const byte = exe[cursor++];
    idLength += (byte & 0x7f) * 2 ** shift;
    if (!(byte & 0x80)) break;
  }
  cursor += idLength;
  const start = Number(exe.readBigUInt64LE(cursor + 16));
  const size = Number(exe.readBigUInt64LE(cursor + 24));
  assert(start > 0 && size > 0 && start + size <= manifest, "Missing embedded runtime configuration");
  const options = JSON.parse(exe.toString("utf8", start, start + size)).runtimeOptions;
  const bundled = Array.isArray(options.includedFrameworks);
  const frameworks = options.includedFrameworks ?? options.frameworks ?? [options.framework];
  const core = frameworks.find(item => item?.name === "Microsoft.NETCore.App")?.version;
  const desktop = frameworks.find(item => item?.name === "Microsoft.WindowsDesktop.App")?.version;
  const validVersion = /^\d+\.\d+\.\d+(?:-[\w.-]+)?$/;
  assert(validVersion.test(desktop || "") && (core === undefined || validVersion.test(core)), "Unable to identify .NET Desktop Runtime");
  return { core, desktop, bundled };
}

function readProductVersion(exe) {
  const pe = exe.readUInt32LE(0x3c);
  const table = pe + 24 + exe.readUInt16LE(pe + 20);
  const count = exe.readUInt16LE(pe + 6);
  if (table + count * 40 > exe.length) return null;
  for (let index = 0; index < count; index++) {
    const section = table + index * 40;
    if (exe.toString("ascii", section, section + 8) !== ".rsrc\0\0\0") continue;
    const start = exe.readUInt32LE(section + 20);
    const end = start + exe.readUInt32LE(section + 16);
    if (end > exe.length) return null;
    const key = Buffer.from("ProductVersion\0", "utf16le");
    const offset = exe.subarray(start, end).indexOf(key);
    if (offset < 6) return null;
    const header = start + offset - 6;
    const size = exe.readUInt16LE(header);
    const words = exe.readUInt16LE(header + 2);
    const value = Math.ceil((header + 6 + key.length) / 4) * 4;
    if (exe.readUInt16LE(header + 4) !== 1 || words === 0 || header + size > end || value + words * 2 > header + size) return null;
    return exe.toString("utf16le", value, value + words * 2).replace(/\0$/, "").split("+", 1)[0];
  }
  return null;
}

function releaseVersion(sourceTag, productVersion) {
  const published = tags.exec(sourceTag);
  const embedded = tags.exec(productVersion ?? "");
  const useEmbedded = published && embedded && published[2]?.toLowerCase() === embedded[2]?.toLowerCase();
  const [, number, channel, channelNumber] = (useEmbedded ? embedded : published) ?? [];
  const channelName = { alpha: "Alpha", beta: "Beta", rc: "RC", preview: "Preview" }[channel?.toLowerCase()];
  const tag = useEmbedded && sourceTag.replace(/^v/i, "").toLowerCase() !== productVersion.toLowerCase()
    ? `v${productVersion.toLowerCase().replace(/^v/, "")}`
    : sourceTag;
  const version = channelName ? `${channelName} ${number}${channelNumber ? ` (${channelNumber})` : ""}` : (number ?? sourceTag);
  return { tag, version, ...(tag !== sourceTag ? { sourceTag } : {}) };
}

const escapeHtml = value => String(value)
  .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;").replaceAll("'", "&#39;");

function describeRelease({ release, asset }) {
  const digest = /^sha256:([0-9a-f]{64})$/i.exec(asset.digest || "")?.[1]?.toLowerCase();
  assert(digest && Number.isSafeInteger(asset.size) && asset.size > 0 && asset.size < 1_000_000_000, "Release asset must fit GitHub Pages and have a SHA-256 digest");
  const url = new URL(asset.browser_download_url);
  assert(url.origin === "https://github.com" && url.pathname.startsWith(`/${sourceRepo}/releases/download/`), "Unexpected release download source");
  return {
    release, asset, digest, url,
    syncKey: `${sourceRepo}:${release.id}:${asset.id}:${digest}:${release.updated_at}`,
    cnbLink: cnbReleaseLink(release.tag_name, digest, downloadName),
  };
}

const cnbToken = process.env.CNB_RELEASE_TOKEN;
const requireCnb = process.env.GITHUB_ACTIONS === "true";
async function verifiedDownload(dest, url, size, digest, localFile) {
  let source;
  if (localFile) {
    source = createReadStream(localFile);
  } else {
    const response = await fetch(url, { signal: AbortSignal.timeout(240_000) });
    assert(response.ok && response.body, `Release download failed: ${response.status}`);
    source = Readable.fromWeb(response.body);
  }
  const checksum = createHash("sha256");
  let bytes = 0;
  await pipeline(source, new Transform({
    transform(chunk, encoding, next) {
      bytes += chunk.length;
      if (bytes > size) return next(new Error("Download exceeds expected size"));
      checksum.update(chunk);
      next(null, chunk);
    },
  }), createWriteStream(dest));
  assert(bytes === size && checksum.digest("hex") === digest, "Download failed size or SHA-256 verification");
  return bytes;
}

async function prepareRelease(releaseInfo, directory, localFile) {
  const { release, asset, digest, url, syncKey, cnbLink } = releaseInfo;
  await mkdir(directory, { recursive: true });
  const dest = join(directory, downloadName);
  const bytes = await verifiedDownload(dest, url, asset.size, digest, localFile);
  const executable = await readFile(dest);
  const runtime = readRuntime(executable);
  const identity = releaseVersion(release.tag_name, readProductVersion(executable));
  if (identity.sourceTag) {
    console.warn(`Release tag ${identity.sourceTag} differs from the executable version ${identity.tag}; using the executable version in the website manifest.`);
  }
  let cnbMirror = null;
  if (cnbToken || requireCnb) {
    try {
      await publishCnbRelease({ token: cnbToken, link: cnbLink, version: identity.version, release, dest, bytes, digest, downloadName });
      cnbMirror = cnbLink.url;
      console.log(`Verified public CNB download: ${cnbMirror}`);
    } catch (error) {
      const message = `CNB mirror unavailable for ${release.tag_name}. ${error.message}`;
      if (requireCnb) throw new Error(message);
      console.warn(message);
    }
  }
  console.log(`Verified ${sourceRepo} ${release.tag_name}, ${bytes} bytes, SHA-256 ${digest}. .NET Desktop Runtime ${runtime.desktop}.`);
  return { syncKey, ...identity, bytes, sha256: digest, runtime, cnbMirror };
}

const releases = await fetchReleases(sourceRepo);
const selected = releases.find(entry => entry.asset);
assert(selected, "No published BCCL Windows x64 release found");
const latest = describeRelease(selected);
const latestAvailable = selected === releases[0];
const stableEntry = releases.find(({ release, asset }) =>
  asset && release.prerelease === false && !previewTag.test(release.tag_name),
);
const stable = stableEntry === selected ? latest : (stableEntry && describeRelease(stableEntry));

const current = process.env.GITHUB_EVENT_NAME === "schedule" ? await fetch(`${website}/downloads/release.json`, {
  cache: "no-store",
  signal: AbortSignal.timeout(15_000),
}).then(response => response.ok ? response.json() : null).catch(() => null) : null;
const sameSelection = current?.syncKey === latest.syncKey
  && current.latestAvailable === latestAvailable && current.stable?.syncKey === stable?.syncKey;
async function skipDeployment() {
  await appendFile(process.env.GITHUB_OUTPUT, "deploy=false\n");
  console.log(`Already published: ${latest.release.tag_name} (stable: ${stable?.release.tag_name ?? "none"}).`);
}
if (sameSelection && ((!requireCnb && !cnbToken) || (current.cnbMirror === latest.cnbLink.url
  && current.stable?.cnbMirror === stable?.cnbLink.url))) {
  await skipDeployment();
  process.exit(0);
}

const downloads = join(dist, "downloads");
const [latestFile, distinctStableFile] = await Promise.all([
  prepareRelease(latest, downloads, process.argv[2]),
  stable && stable !== latest ? prepareRelease(stable, join(downloads, "stable")) : null,
]);
const stableFile = stable === latest ? latestFile : distinctStableFile;
if (sameSelection && current.cnbMirror === latestFile.cnbMirror && current.stable?.cnbMirror === stableFile?.cnbMirror) {
  await skipDeployment();
  process.exit(0);
}
const { version, bytes, sha256: digest, runtime, cnbMirror } = latestFile;
const emoji = await prepareEmoji();
const multiplayerName = "BCCL-Multiplayer-bcfa9ff6fa5c92f4.gz";
const multiplayerDigest = "9a99c0b522b83aa798d042e20a2c062a74a404d1dea38d9bd2fa036777043aa8";
const multiplayerFile = join(downloads, multiplayerName);
await cp(join(root, "downloads", multiplayerName), multiplayerFile);
const multiplayerPack = await readFile(multiplayerFile);
assert.equal(createHash("sha256").update(multiplayerPack).digest("hex"), multiplayerDigest);
const multiplayerLink = cnbReleaseLink("multiplayer", multiplayerDigest, multiplayerName);
let multiplayerUrl = `./${multiplayerName}`;
if (cnbToken || requireCnb) {
  try {
    await publishCnbRelease({ token: cnbToken, link: multiplayerLink, version: "联机组件 bcfa9ff6",
      dest: multiplayerFile, bytes: multiplayerPack.length, digest: multiplayerDigest, downloadName: multiplayerName,
      release: { prerelease: false, description: "BCCL Windows x64 联机组件。将 .gz 文件拖入支持按需初始化的启动器即可安装。" } });
    multiplayerUrl = multiplayerLink.url;
  } catch (error) {
    console.warn("CNB multiplayer mirror unavailable, using Pages:", error.message);
  }
}


async function prepareEmoji() {
  const downloadName = "builtin-v3.pack.gz";
  const digest = "2f538e09f787ab7dfac69120be1a7ddf42ff38c4d8521a62aa445a5dd91882f6";
  const bytes = 103010483;
  const directory = join(dist, "emoji");
  const dest = join(directory, downloadName);
  const source = "https://raw.githubusercontent.com/pmh1314520/MCTier/d6af338e793941e15b777ec8abf6c9109d9591b1/shared/builtin-emoji/" + downloadName;
  const link = cnbReleaseLink("emoji-v3", digest, downloadName);
  await mkdir(directory, { recursive: true });
  // Keep a verified Pages fallback even if the upstream repository moves.
  for (const url of [source, link.url, `${website}/emoji/${downloadName}`]) {
    try {
      await verifiedDownload(dest, url, bytes, digest);
      break;
    } catch (error) {
      if (url.startsWith(website)) throw error;
      console.warn("Emoji source unavailable, trying next mirror:", error.message);
    }
  }
  let cnbMirror = null;
  if (cnbToken || requireCnb) {
    try {
      await publishCnbRelease({ token: cnbToken, link, version: "联机动态表情 v3", dest, bytes, digest, downloadName,
        release: { prerelease: false, description: "BCCL 联机动态表情资源包，来源为 pmh1314520/MCTier。" } });
      cnbMirror = link.url;
    } catch (error) {
      console.warn("CNB emoji mirror unavailable, using Pages:", error.message);
    }
  }
  const manifest = { version: 3, count: 566, bytes, sha256: digest, cnbMirror, url: `${website}/emoji/${downloadName}` };
  await writeFile(join(directory, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  return manifest;
}
const fields = {
  version,
  "size-mib": `${(bytes / 1024 ** 2).toFixed(1)} MiB`,
  "size-bytes": bytes.toLocaleString("en-US"),
  sha256: digest,
  "runtime-requirement": runtime.bundled
    ? `Microsoft .NET Desktop Runtime ${runtime.desktop}（Windows x64）已随程序发布，无需另行安装。`
    : `运行前请安装 Microsoft .NET Desktop Runtime ${runtime.desktop.split(".").slice(0, 2).join(".")}（Windows x64，最低版本 ${runtime.desktop}）。`,
  notes: latest.release.body?.trim() || "该版本未提供更新说明。",
};
const pages = ["index.html", "compare.html", "downloads/index.html"];
for (const page of pages) {
  const template = await readFile(join(root, page), "utf8");
  const localDownload = `${page === "downloads/index.html" ? "./" : "./downloads/"}${downloadName}?v=${digest.slice(0, 12)}`;
  let rendered = template.replace('href="./BCCL-Multiplayer-bcfa9ff6fa5c92f4.gz"', `href="${escapeHtml(multiplayerUrl)}"`).replace('href="https://bccl.dpdns.org/emoji/builtin-v3.pack.gz"', `href="${escapeHtml(emoji.cnbMirror ?? emoji.url)}"`).replace(
    /<!-- release:([\w-]+) -->[\s\S]*?<!-- \/release:\1 -->/g,
    (_, key) => {
      assert(Object.hasOwn(fields, key), `Unknown release field: ${key}`);
      return escapeHtml(fields[key]);
    },
  ).replace(/data-hash="[0-9a-f]{64}"/g, `data-hash="${digest}"`)
    .replace(/href="([^"]+BoatChrisCraftLauncher-windowsx64\.exe)"/g, (_, relativePath) => {
      return `href="${escapeHtml(cnbMirror ?? `${relativePath}?v=${digest.slice(0, 12)}`)}"`;
    })
    .replace("<!-- download-backup -->", cnbMirror
      ? `<a class="text-link" href="${localDownload}" download="${downloadName}">备用下载</a>`
      : "");
  const prefix = page === "downloads/index.html" ? "../" : "./";
  if ((page === "index.html" || page === "downloads/index.html") && stableFile) {
    const stablePath = stable === latest ? localDownload
      : `${page === "downloads/index.html" ? "./" : "./downloads/"}stable/${downloadName}?v=${stableFile.sha256.slice(0, 12)}`;
    const stableUrl = escapeHtml(stableFile.cnbMirror ?? stablePath);
    rendered = rendered
      .replace(/<button\s+id="stable-download"[^>]*>([\s\S]*?)<\/button>/,
        (_, content) => `<a id="stable-download" class="button button-primary" href="${stableUrl}" download="${downloadName}">${content}</a>`)
      .replace('<span id="stable-download-status">暂无正式版</span>', "");
  }
  if ((page === "index.html" || page === "downloads/index.html") && !latestAvailable) {
    rendered = rendered.replace(/<a id="latest-download"[^>]*>[^<]*<\/a>/,
      '<span id="latest-download">最新版暂无 Windows x64 EXE</span>');
  }
  for (const asset of ["styles.css", "app.js", "themes.js"]) {
    const assetBytes = await readFile(join(root, asset));
    const assetHash = createHash("sha256").update(assetBytes).digest("hex").slice(0, 16);
    rendered = rendered.replace(`"${prefix}${asset}"`, `"${prefix}${asset}?v=${assetHash}"`);
  }
  await writeFile(join(dist, page), rendered);
}
for (const name of [".nojekyll", "CNAME", "assets", "styles.css", "app.js", "themes.js", "compare.js", "comparison-data.js", "Tools"]) {
  await cp(join(root, name), join(dist, name), { recursive: true });
}
await writeFile(join(downloads, "release.json"), `${JSON.stringify({ ...latestFile, latestAvailable, stable: stableFile }, null, 2)}\n`);
if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, "deploy=true\n");
