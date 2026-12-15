# BCCL BUG反馈部署

公开页面位于 `/bugs/`，后台位于 `/bugs/admin`。Cloudflare Worker 接管这两个路径，首页和下载继续由 GitHub Pages 提供。

1. 从仓库根目录运行 `node feedback/prepare.mjs` 构建 Worker 页面。
2. 在 Cloudflare Workers Free 下创建 D1 数据库 `bccl-feedback`。把实际数据库 UUID 填入 `feedback/wrangler.toml`，然后运行 `npx wrangler d1 migrations apply DB --remote -c feedback/wrangler.toml`。
3. 将两个账号的 JSON 对象通过标准输入传给 `node feedback/create-secrets.mjs`，键为 Boat 和 Chris，值包含 password 与 extra。仅在空数据库首次初始化时添加 `--initialize`。将输出直接传给 `npx wrangler secret bulk -c feedback/wrangler.toml`，轮换账号时保留原有 BUGS_DATA_KEY。禁止提交凭据或生成的密钥。
4. 部署配置已包含 `bccl.dpdns.org/bugs` 和 `bccl.dpdns.org/bugs/*` 两条路由。官网域名的 DNS 记录需启用 Cloudflare 代理。验证官网首页和下载入口正常，以及反馈页面可提交、后台可登录，再把首页入口合并到发布分支。

本地验证使用单独的数据库与测试凭据（见 `feedback/verify.mjs` 中的 boat 和 chris）。在本地应用迁移，再用 `wrangler dev` 启动服务。运行 `node feedback/verify.mjs` 检查提交、匿名读取、后台访问权限、处理状态和退出登录。
