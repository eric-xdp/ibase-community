# Ibase 插件开发规范索引

本目录维护 Ibase Spec v2.2+ 业务插件与扩展开发的统一规范。

| 规范文件 | 单一职责 |
| --- | --- |
| [business-suite-development.md](business-suite-development.md) | Spec v2.2+ 业务套件目录边界、UI/CSP/Token 红线、两阶段开发、版本管理与发布 DoD |
| [plugin-runtime-contract.md](plugin-runtime-contract.md) | 业务插件运行期统一契约（轻信号/事件分层、`inputSchema`、10 类错误码、四态台账与结构化日志追踪） |

## 配套 Agent Skill

- `ibase-plugin-dev`：[.agents/skills/ibase-plugin-dev/SKILL.md](../.agents/skills/ibase-plugin-dev/SKILL.md)
