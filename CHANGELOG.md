# Changelog

## 1.1.1

- 与 1.1.0 功能相同；因 npm 上 1.1.0 的暂存版本（staged）无法覆盖发布，升一个版本号重新发布。

## 1.1.0

- 兼容 DSH 0.3.0-rc.2：`engines.dsh` 放宽为 `>=0.2.2-rc.5 <0.4.0-0`（原声明排除了 0.3.x，导致升级后被拒绝加载）。
- 已核对 0.3.0-rc.2 仍提供插件用到的 `tools/post-execute`、`agent/pre-step`、`session-telemetry/record`、`sessionLogDeepSeek.registerExclusion`、`ctx.sessions.get`、`Session.deriveMessages`、`ctx.systemPrompt.section`，运行逻辑无需改动。

## 1.0.0

首个公开发布版本。

- 工具结果与用户消息在进入模型前脱敏：身份证号（加权校验 + 生日校验）、手机号、邮箱、银行卡号（Luhn）、护照号、密钥/令牌/私钥，以及中文标签字段（`：`/`:`/`=`、制表符、两个以上空格分隔；单个空格不算）。
- 按内容类别标记会话：读取文档类文件（`documentExtensions`）、收到图片、或命中规则，任一发生即标记。
- 被标记的会话停止 `dsh_session_log` 上传，并扣留 `session-telemetry` 的 ledger 记录。
- 重启恢复会话时从模型可见历史恢复标记，并在首条消息提示一次；恢复失败写入 host 日志。
- 恢复保护、图片拦截、`report` 审计模式、超长结果 fail-closed 拦截。
- 已知限制：图片内文字与无标签文本不做脱敏；模型推理请求仍携带脱敏后内容；启用前历史不追溯。
