# 上架清单：@kl998/dsh-privacy-guard

- npm 包名：`@kl998/dsh-privacy-guard`（已确认未被占用）
- GitHub 仓库：`https://github.com/kl998/dsh-privacy-guard`（尚未创建，需 public）
- 市场：dsh-market（目录来自 awesome-dsh-plugin）
- 许可证：MIT

本目录是**发布副本**。已安装的 `@local/dsh-privacy-guard`（`D:\DeepSeek Harness\office\privacy-guard`）保持不动，运行时文件由同步脚本复制进来。

## 0. 一次性前置

- **GitHub**：新建 public 仓库 `kl998/dsh-privacy-guard`。不要勾选自动生成 README / License / .gitignore，直接用本目录内容。
- **npm**：`npm login`，并确认 `npm whoami` 输出 `kl998`（scope `@kl998` 必须是你的用户名）。`npm view @kl998/dsh-privacy-guard` 目前 404，名字可用。
- **许可证**：MIT，已放入 `LICENSE`。

## 1. 同步运行时文件并校验

```powershell
pwsh -File .\sync-from-local.ps1
node --check index.js
npm pack --dry-run
```

`npm pack --dry-run` 应列出：`package.json`、`index.js`、`cordis.patch.yml`、`locale/en.json`、`locale/zh.json`、`icon.svg`、`README.md`、`LICENSE`、`CHANGELOG.md`。

> 同步脚本只复制 `index.js`、`icon.svg`、`locale/*.json`；其余文件以本目录为准。脚本顶部的 `$source` 指向本机已安装的插件目录。

## 2. 建仓并推送

```sh
git init
git add .
git commit -m "dsh-privacy-guard 1.0.0"
git branch -M main
git remote add origin https://github.com/kl998/dsh-privacy-guard.git
git push -u origin main
```

## 3. 发布 npm

```sh
npm publish --access public
npm view @kl998/dsh-privacy-guard version
```

可选（推荐）：首次发布后到 npm 包设置 → **Trusted publishing**，绑定 `kl998/dsh-privacy-guard` + `publish.yml`。之后发版只需：

```sh
git tag v1.0.0
git push origin v1.0.0
```

## 4. 安装自测

> ⚠️ **先卸载本地版本**：两个包都插入 row id `privacy-guard`，同时存在会冲突。测试 npm 版前，在插件页停用/移除 `@local/dsh-privacy-guard`（或 `plugin_manager remove_bundle`）。

安装：插件页 **Add plugin** → 输入 `@kl998/dsh-privacy-guard` → 安装 → 启用。

验收：
1. 插件行显示「隐私守护 / Privacy guard」、图标与描述，无元数据告警。
2. 读一个含伪造敏感值的 `.txt`：工具结果出现 `[已隐藏:…]` 与说明。
3. 新会话读一个**不含**敏感值的 `.txt`：出现「本次结果涉及文档类内容，已停止上传会话日志」。
4. 发一条含手机号的消息：模型看到占位符，你的气泡保持原样。

## 5. 提交目录条目（awesome-dsh-plugin）

已按该仓库**已合并 PR 的实际 diff** 反推出格式，不需要再猜。

### 规则（来自维护者合并时的检查清单）

- 只在 `data/plugins/` 下**新增一个文件**，不要动 README 等其他文件（README 由机器人生成）。
- 文件名：`<github-owner>__<repo>.yml` → `kl998__dsh-privacy-guard.yml`。
- 插件 `package.json` 必须声明 `dsh.bundle`（已声明）。
- **仓库至少创建满 1 天**（本仓库创建于 2026-11-26T19:26Z，即北京时间 11-27 03:26；请在 **11-28 03:30 之后**提交）。
- 仓库必须带 **`dsh-plugin`** topic。
- `description` 只陈述功能、不用夸张词，提到的名称必须在源码里真实存在。

### 提交步骤

1. 给 `kl998/dsh-privacy-guard` 加 topic：仓库页右侧 **About** 的齿轮 → Topics 填 `dsh-plugin` → Save changes。
2. Fork `awesome-dsh-plugin/awesome-dsh-plugin`（仓库很大，fork 由 GitHub 服务端完成，等它建好）。
3. 在你的 fork 里进入 `data/plugins/` → **Add file → Create new file** → 文件名 `kl998__dsh-privacy-guard.yml`。
4. 粘贴 [`market/kl998__dsh-privacy-guard.yml`](market/kl998__dsh-privacy-guard.yml) 的内容（即 `url / name / category / description.en / description.zh` 五个字段）。
5. **Propose changes** → 提交到新分支 → **Create pull request**，标题：`Add kl998/dsh-privacy-guard`，正文用下面的模板。
6. 合入后，站点与 dsh-market 通常一天内更新。

### PR 正文模板

```markdown
## Add kl998/dsh-privacy-guard

- [x] I added **one file** under `data/plugins/` — `kl998__dsh-privacy-guard.yml`; nothing else is touched.
- [x] The package declares **`dsh.bundle`** in `package.json` (`{"bundle": {"patch": "./cordis.patch.yml"}}`), with the patch file next to it.
- [x] My repo is at least **1 day old** — created 2026-11-26T19:26:34Z.
- [x] `category: security` — it masks PII before the model reads it and stops the Session-log/telemetry upload for Sessions that touched documents or images.
- [x] Description states what the plugin does, without superlatives; the names it uses (`dsh_session_log`, `session-telemetry/record`, `documentExtensions`) exist in the source.
- [x] My repo has the `dsh-plugin` topic.

**What it is:** a Host-only bundle that masks ID card numbers, phone numbers, emails, bank cards, passports, secrets and Chinese labeled fields in tool results and user messages before they reach the model. Any Session that reads a document-type file, receives an image, or matches a rule stops uploading its Session log and withholds telemetry ledger records; a resumed Session is re-marked and announces it once. npm: https://www.npmjs.com/package/@kl998/dsh-privacy-guard
```

## 6. 发布后

- 把本目录（GitHub 仓库）作为唯一源码：后续改代码先改这里，再 `npm version` + tag。
- 本地仍保留 `@local/dsh-privacy-guard` 会让两边漂移；建议选定一个后清理另一个（清理前先确认保护仍生效）。
- README 的「安装」一节已写 `@kl998/dsh-privacy-guard`，随 npm 包首页展示。

## 7. 已知风险与未验证项

- 本会话 shell 被 Windows ACL 阻断，**上述命令全部需要你在自己的终端执行**。
- 目录条目格式已按该仓库**已合并 PR 的 diff** 核对（`data/plugins/<owner>__<repo>.yml`，字段 `url / name / category / description.en / description.zh`）；`contributing.md` 原文仍取不到，提交前可在浏览器里再扫一眼有无遗漏的硬性要求。
- 仓库「满 1 天」与 `dsh-plugin` topic 是该仓库 PR 检查清单里的硬性项，提交前务必满足，否则可能被直接关闭。
- `engines.dsh` 定为 `>=0.2.2-rc.5 <0.3.0-0`（本机实测版本）。若要支持 0.2.1 及更早，需要放宽后回归测试。
- 图标在插件页浅色/深色主题下的实际渲染未目视验证。
- 两个包共用 row id `privacy-guard`，安装 npm 版前必须移除本地版。
- `market/` 目录不会进入 npm 包（不在 `files` 中），它只是提交 PR 的素材。
