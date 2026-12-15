import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { openAsBlob } from "node:fs";

const repository = "bccl.dpdns.org/bccl-downloads";
const apiOrigin = "https://api.cnb.cool";
const releasePath = `/${repository}/-/releases`;

export function cnbReleaseLink(sourceTag, digest, downloadName) {
  // If a GitHub asset is replaced under the same tag, keep the old URL immutable.
  const prefix = /^[a-z0-9][a-z0-9._-]{0,79}$/i.test(sourceTag)
    ? sourceTag
    : `release-${createHash("sha256").update(sourceTag).digest("hex").slice(0, 16)}`;
  const tag = `${prefix}-${digest.slice(0, 16)}`;
  const url = `https://cnb.cool${releasePath}/download/${tag}/${downloadName}`;
  return { tag, url };
}

async function publicDownloadMatches(url, bytes, digest) {
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000) });
  if (response.status === 404) {
    await response.body?.cancel();
    return false;
  }
  assert(response.ok && response.body, `CNB anonymous download returned HTTP ${response.status}`);
  const host = new URL(response.url).hostname;
  assert(host === "cnb.cool" || host.endsWith(".cnb.cool"), "CNB download redirected to another service");
  const checksum = createHash("sha256");
  let length = 0;
  for await (const chunk of response.body) {
    length += chunk.length;
    assert(length <= bytes, "CNB download exceeds the expected size");
    checksum.update(chunk);
  }
  assert(length === bytes && checksum.digest("hex") === digest, "CNB download failed size or SHA-256 verification");
  return true;
}

export async function publishCnbRelease({ token, link, version, release, dest, bytes, digest, downloadName }) {
  if (await publicDownloadMatches(link.url, bytes, digest)) return;
  assert(token, "CNB_RELEASE_TOKEN is required to upload a missing CNB mirror");

  const api = async (url, method, body) => fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
  });
  let result = await api(`${apiOrigin}${releasePath}/tags/${link.tag}`, "GET");
  if (result.status === 404) {
    result = await api(`${apiOrigin}${releasePath}`, "POST", {
      tag_name: link.tag,
      target_commitish: "main",
      name: `BCCL ${version}`,
      body: `${release.description ?? "Windows x64 国内下载镜像。"}\n\nSHA-256: ${digest}`,
      prerelease: release.prerelease,
    });
  }
  assert(result.ok, `CNB release API returned HTTP ${result.status}`);
  const { id } = await result.json();
  assert(typeof id === "string" && id, "CNB did not return a release ID");

  const assetPath = `${releasePath}/${encodeURIComponent(id)}`;
  const request = await api(`${apiOrigin}${assetPath}/asset-upload-url`, "POST", {
    asset_name: downloadName,
    size: bytes,
    ttl: 0,
  });
  assert(request.ok, `CNB upload URL API returned HTTP ${request.status}`);
  const { upload_url, verify_url } = await request.json();
  const upload = URL.parse(upload_url);
  const verify = URL.parse(verify_url, apiOrigin);
  assert(upload?.protocol === "https:", "CNB did not return an HTTPS upload URL");
  assert(verify?.origin === apiOrigin && verify.pathname.startsWith(`${assetPath}/asset-upload-confirmation/`), "CNB returned an unexpected upload confirmation URL");

  console.log(`Uploading ${downloadName} to CNB (${bytes} bytes)`);
  const uploaded = await fetch(upload, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: await openAsBlob(dest),
    redirect: "error",
    signal: AbortSignal.timeout(downloadName === "builtin-v3.pack.gz" ? 420_000 : 180_000),
  });
  assert(uploaded.ok, `CNB file upload returned HTTP ${uploaded.status}`);
  if (!verify.searchParams.has("ttl")) verify.searchParams.set("ttl", "0");
  const confirmed = await api(verify, "POST");
  assert(confirmed.ok, `CNB upload confirmation returned HTTP ${confirmed.status}`);
  console.log(`Checking anonymous download of ${downloadName} from CNB`);
  assert(await publicDownloadMatches(link.url, bytes, digest), "CNB did not make the release attachment public");
}
