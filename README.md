# MUMU DeepSeek Balance Inquiry Plugin

在 [DeepSeek Harness](https://github.com/deepseek-ai/DeepSeek-Harness) 的对话输入框下方显示当前 DeepSeek 账号的充值余额。它是一个轻量的 DSH Client 插件：不登录额外网页、不保存 API Key，数据复用 Harness 自己的账号余额查询。

> 社区插件，非 DeepSeek 官方产品。

## 功能

- 在 `conversation.composer.dock` 插槽显示 `余额 ¥12.34`（示意），位于 `tok/s`、缓存命中等统计读数左侧。
- 数据来自 Harness 的 `ctx.remote.account.getBalance(...)`，与「设置 → 账号与余额 → 充值余额」同源。
- 每 30 秒自动刷新；回到 Harness 窗口时按需刷新；打开账号设置触发刷新时同步更新；点击余额立即刷新。
- 金额格式与 Harness 设置页一致：正数按平台 `roundDown` 规则截断到两位小数；支持 CNY / USD、负数、千分位、小于 ¥0.01 等边界。
- 悬停或键盘聚焦时显示主题化提示框：充值余额、正数赠送余额、来源与刷新提示。
- 未登录、账号状态异常或读取失败时显示 `--`，不会把旧金额当作当前余额；读取失败且可重试时可点击重试。
- 提供中英文界面文案和 MUMU 标志图标，适配 Harness 浅色/深色主题变量；控件随插件卸载干净释放。
- 不读取浏览器 Cookie / token，不直接访问 DeepSeek 平台，不发送账号凭据，不写入账号数据。每 30 秒的轮询只调用 Harness 内部余额接口，不经过大模型，不消耗 token。

## 环境要求

- DeepSeek Harness `0.4.0-rc.1`，兼容范围 `^0.4.0-rc.1`。
- 仍在使用 DSH 0.3.x 的用户请安装索引中的 1.0.1 版本；1.0.2 起改用 0.4 的 Cordis 关联服务键。
- 已在 Harness 中登录 DeepSeek 账号；未登录时余额条显示 `--`。

## 安装

### 方式一：在 Discover 中搜索安装（插件索引）

DSH 默认不带插件索引源；需要先在插件页开启实验性 bundle **Custom plugin indexes**（自定义插件索引），然后：

1. 打开 **Plugins → Discover**（插件 → 发现）。
2. 选择 **Add index source**，填入：

   ```text
   https://mumu20030802.github.io/MUMU-DeepSeek-Balance-Inquiry-Plugin/index.json
   ```

3. 在 Discover 搜索框搜索 `MUMU`、`余额` 或 `Balance`，找到 **MUMU DeepSeek Balance Inquiry Plugin**，点击 **Install**。

索引由本仓库根目录的 [index.json](index.json) 提供，使用 GitHub Pages 发布；插件版本固定到完整的 Git commit，便于复现。如果 Pages 暂时不可用，也可以使用备用地址：

```text
https://raw.githubusercontent.com/mumu20030802/MUMU-DeepSeek-Balance-Inquiry-Plugin/main/index.json
```

### 方式二：Add plugin 直接输入 Git 地址

打开 **Plugins → Add plugin**，输入仓库地址：

```text
https://github.com/mumu20030802/MUMU-DeepSeek-Balance-Inquiry-Plugin
```

按提示确认安装即可。此方式不需要先配置插件索引。

### 方式三：GitHub Pages 压缩包直链（GitHub 超时时推荐）

如果 Add plugin 提示「连接 GitHub 超时」，请不要继续重试 GitHub 地址，改填下面这个 GitHub Pages 提供的 `.tgz` 直链：

```text
https://mumu20030802.github.io/MUMU-DeepSeek-Balance-Inquiry-Plugin/downloads/mumu-deepseek-balance-inquiry-plugin-1.0.2.tgz
```

这个地址由本仓库的 GitHub Pages 站点提供，不需要访问 github.com；已在 DSH `0.4.0-rc.1` 实际安装验证。如果你已经把本仓库下载到本机，也可以在 Add plugin 里填本地目录路径（包含 `package.json` 的那层目录）。

> 说明：Discover 索引里的安装来源目前是 GitHub Git 仓库；当网络无法访问 github.com 时，Discover 的安装也会超时。此时请使用本节的压缩包直链或本地目录安装。

### 方式四：下载 Release 压缩包

在 [Releases](https://github.com/mumu20030802/MUMU-DeepSeek-Balance-Inquiry-Plugin/releases) 下载 `mumu-deepseek-balance-inquiry-plugin-1.0.2.tgz`，使用 Add plugin 的本地包 / tarball 安装方式，或在 profiles 的 `package.json` 中以本地路径安装。仓库源码也可以直接通过 DSH 的 Git 方式安装。

### 更新与卸载

- 使用 Discover / Git 安装的版本，在新版本发布后通过插件管理器的 **Update available** 或重新安装更新。
- 在 **Plugins → Installed** 找到 **MUMU DeepSeek 余额**，关闭或移除即可卸载；只移除余额条，不影响账号、凭据、会话或其他 DSH 设置。
- 插件不写入任何持久化配置。

## 使用

安装并启用后不需要重启：打开任意有会话的对话页面，输入框下方状态栏左侧就会出现余额条。余额条可点击刷新；悬停或聚焦会显示详细提示。未登录、账号状态读取失败或余额读取失败时显示 `--`。

## 数据与隐私

- 数据读写都在本机 DSH 进程/页面与 DSH 已登录的账号会话内完成；插件本身不发起额外的登录流程。
- 使用 Harness 提供的账号 Remote `account.getBalance`，请求元数据由 Harness 账号设置插件通过 `accountUi.clientMetadata` 生成。
- 每 30 秒最多一次余额查询（页面可见时）；页面隐藏时不轮询；窗口焦点恢复时只做按需刷新。
- 账号状态流失败时不会反复尝试无效请求，而是显示 `--` 并提示到「设置 → 账号与余额」重试。
- 余额查询不经过对话模型，因此不消耗 token；只有你的模型对话 / API 调用本身会计费。
- **仓库与发布包不包含任何真实 API Key、登录凭据、账号余额快照、邮箱或本地用户目录路径**；测试和文档中的金额都是固定占位数据。
- 插件没有 `fetch`、`XMLHttpRequest`、`WebSocket`、统计或埋点代码，不会把余额、账号 ID、token 或日志发送到作者或第三方服务器。其他用户安装后看到的是他们自己 Harness 账号的余额，而不是作者的账号数据。
- 凭据始终由 DeepSeek Harness 自己管理；插件不读取、不打印、不保存 API Key，只调用宿主提供的本地 `ctx.remote.account.getBalance(...)` 并显示返回值。

## 开发与验证

仓库没有构建步骤，入口为 [index.js](index.js)（Host 空壳）和 [client.js](client.js)（动态 Client 模块）。

```powershell
node --check client.js
node tests/plugin.test.cjs
node tests/store.test.cjs
node tests/market-index.test.cjs
```

测试覆盖：

- 金额格式（`roundDown`、<0.01、负数、进位、千分位、多币种）；
- 余额条状态（加载中、已登录、未登录、读取失败、账号状态流失败、可重试）；
- 点击刷新、30 秒轮询、窗口可见性刷新、设置页刷新事件；
- 错误处理后不显示旧金额、账号状态恢复、资源释放。
- 插件市场索引的包名、版本、来源 commit 与图标路径。

运行环境：DSH `0.4.0-rc.1`。如果你使用其他 DSH 版本，请在 `package.json` 的 `engines.dsh` 中确认兼容范围后再安装。

## 许可证

[MIT](LICENSE) © 2026 MUMU
