# Ibase Community Ecosystem

**Ibase Spec v2.2+** 官方开源插件开发工具链（`@ibase/plugin-sdk`）、契约 Schema 与社区插件发现索引仓库。

> 开发者无需拉取 Ibase 客户端源码或配置 Electron 环境，仅需 **Node.js >= 24.0.0** 与预编译的 Ibase 客户端安装包，即可完成业务插件的开发、离线单测、校验、热重载联调与打包发布。

## 仓库内容

| 目录 / 文件 | 说明 |
| --- | --- |
| `packages/plugin-sdk/` | 零外部依赖的 `@ibase/plugin-sdk`（Node 24 CLI：`init-workspace` / `create` / `validate` / `pack` / `build-feed` / `dev`、运行期辅助、离线测试底座 `testing`、TypeScript 类型声明与 `plugin.schema.json`） |
| `registry/community-index.json` | 面向 Ibase 客户端「发现 / 社区扩展」的公开只读发现索引（覆盖业务插件、专家助手、Skill 与 MCP 工具） |

## 快速开始（零客户端源码）

```bash
# 1. 初始化一个新的插件研发工作区（自动生成 package.json、首个插件脚手架与热重载脚本）
node packages/plugin-sdk/bin/ibase-plugin.mjs init-workspace my-ibase-plugins \
  --name "My Ibase Plugins" \
  --first-plugin demo-suite \
  --first-name "Demo Suite" \
  --domain general

# 2. 校验 Spec v2.2 插件目录（结构、清单、白名单、LF 行尾与密钥扫描）
node packages/plugin-sdk/bin/ibase-plugin.mjs validate my-ibase-plugins/plugins/demo-suite

# 3. 打包确定性 ZIP 插件制品
node packages/plugin-sdk/bin/ibase-plugin.mjs pack my-ibase-plugins/plugins/demo-suite

# 4. 生成私有插件源 catalog.json 与带 SHA-256 的 ZIP 制品目录
node packages/plugin-sdk/bin/ibase-plugin.mjs build-feed \
  --dir my-ibase-plugins/plugins \
  --base-url https://your-platform.example.com/v1/plugins/artifacts \
  --out dist-feed/catalog.json \
  --artifacts-dir dist-feed/artifacts
```

## 本地客户端热重载调试

安装任意 Ibase 桌面客户端后，通过独立数据目录原地挂载开发中的插件包（保存编译产物后约 350ms 自动热刷新）：

```powershell
$env:IBASE_USER_DATA = ".\.dev-data"
Ibase.exe --dev-plugin "C:\path\to\plugins\demo-suite"
```

## 第三方插件接入社区发现

第三方作者可完全独立维护自己的 GitHub 仓库，无需 Fork 本仓库：
1. 按 `@ibase/plugin-sdk` 契约构建并通过 `ibase-plugin validate` 校验；
2. 在 GitHub Release 发布确定性 ZIP 制品（不含 `node_modules`、锁文件与秘密文件）；
3. 为仓库添加 GitHub Topic `ibase-plugin` 即可被社区发现索引收录。

## License

MIT
