# 部署说明

源码在检测软件仓库的 `OrchestrationTools/TestItemConfigGenerator`。

独立仓库 `https://cnb.cool/myconjure/OnlineRegisterMachine` 已停用。不要再向该仓库推送 Tag，CNB 流水线不再负责发布。

生产更新在本机执行：

```powershell
cd D:\GitTemp\TestingApp\OrchestrationTools\TestItemConfigGenerator
.\update-prod.ps1
```

私钥有变动时：

```powershell
.\update-prod.ps1 -LicenseKeys "D:\path\private_v2.6.77.key"
```

## 本机环境

Windows 10 及以上、64 位 AMD64。安装 Node.js 18 或更高版本、全局 pnpm，以及阿里云 CLI 3.3.0 或更高版本。安装后执行 `aliyun version`，再执行 `aliyun configure list`。安装步骤见 [安装/更新阿里云 CLI](https://help.aliyun.com/zh/cli/install-update-alibaba-cloud-cli)。`deploy.js` 需要 `aliyun ossutil version` 成功；插件安装见 [快速安装云产品 CLI 插件](https://help.aliyun.com/zh/cli/managing-and-using-cli-plugins)。

## CLI 凭证

本机推荐 OAuth，不把 AccessKey 写入仓库：

```powershell
aliyun configure --mode OAuth --profile OAuthProfile
```

默认地域填 `cn-hangzhou`。凭证文件在 Windows 的 `C:\Users\<用户名>\.aliyun\config.json`（Linux / macOS 为 `~/.aliyun/config.json`）。部署使用 `aliyun configure list` 中带 `*` 的激活配置。用 `aliyun sts get-caller-identity` 确认身份。完整说明见 [DEPLOY.md](./DEPLOY.md)。

桶、栈和区域写在 `update-prod.ps1` 里，对应杭州生产环境 `config-app-202608051546`。
