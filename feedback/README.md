# BCCL BUG反馈部署

公开页面位于 `/bugs/`，后台位于 `/bugs/admin`。Cloudflare Worker 接管这两个路径，首页和下载继续由 GitHub Pages 提供。

1. 从仓库根目录运行 `node feedback/prepare.mjs` 构建 Worker 页面。
2. 在 Cloudflare Workers Free 下创建 D1 数据库 `bccl-feedback`。把实际数据库 UUID 填入 `feedback/wrangler.toml`，然后运行 `npx wrangler d1 migrations apply DB --remote -c feedback/wrangler.toml`。
3. 用 `npx wrangler deploy -c feedback/wrangler.toml` 部署服务。把 `node feedback/create-secrets.mjs` 的标准输入接到安全读取的管理员密码，将标准输出直接传给 `npx wrangler secret bulk -c feedback/wrangler.toml`。`BUGS_DATA_KEY` 用于读取既有反馈，首次配置后需安全备份。更换密码时使用 `create-secrets.mjs --password-only`，保留现有数据密钥。
4. 在 Cloudflare 中为该 Worker 添加 `bccl.dpdns.org/bugs` 和 `bccl.dpdns.org/bugs/*` 路由。路由要求官网域名的 DNS 记录启用 Cloudflare 代理。验证官网首页和下载入口正常，以及反馈页面可提交、后台可登录，再把首页入口合并到发布分支。

本地验证使用单独的数据库与测试密码 `bccL-local-only-verify`。在本地应用迁移，再用 `wrangler dev` 启动服务。运行 `node feedback/verify.mjs` 检查提交、匿名读取、后台访问权限、处理状态和退出登录。
