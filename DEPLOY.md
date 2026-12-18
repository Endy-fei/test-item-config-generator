# 部署指南

## 架构

```
浏览器
  └─ HTTP(S) → FC3 Web 函数 (Node.js 20, Express)
                ├─ 静态文件: Vue SPA (server/public/)
                ├─ API 路由: /api/* → TableStore 读写
                └─ 初始化: 自动创建默认管理员
```

生产自定义域名为 HTTP（`http://lic.myconjure.com`）；系统分配域名一般为 HTTPS。日常更新步骤与坑见下文「日常更新部署」「更新与部署常见坑」。

- **前端**: Vue 3 + Element Plus，Vite 构建到 `server/public/`
- **后端**: Express，提供 API 路由 + 静态文件服务
- **数据库**: 阿里云 TableStore (OTS)，用户/测试项仍为整份 JSON；签发历史一行一条；公私钥一行一版本（首次可从 OSS 迁移）
- **部署**: ROS 统一编排，创建 OTS + RAM + FC3 + 触发器（可选自定义域名）

---

## 前置条件

`update-prod.ps1` 会检查 `node` 和 `aliyun` 是否在 PATH 中。`deploy.js` 再检查 Node.js 主版本不低于 18、`pnpm` 可用，以及 `aliyun ossutil version` 能执行。打包由脚本用 .NET 完成，不需要安装 `zip`。

| 工具 | 要求 | 用途 |
|------|------|------|
| Windows | Windows 10 及以上，64 位 AMD64 | 阿里云 CLI 不支持 32 位和 ARM64 Windows |
| Windows PowerShell | 系统自带 | 执行 `update-prod.ps1` |
| Node.js | 主版本 ≥ 18 | 运行 `deploy.js` |
| pnpm | 全局安装：`npm install -g pnpm` | 脚本会执行 `pnpm install` 和 `pnpm build-only` |
| 阿里云 CLI | ≥ 3.3.0，使用最新版 | 调用 ROS、OSS。低于 3.3.0 已停止维护 |

阿里云 CLI 的 Windows 安装、更新和卸载以官方文档为准：[安装/更新阿里云 CLI](https://help.aliyun.com/zh/cli/install-update-alibaba-cloud-cli)。图形界面安装的步骤是：

1. 下载 [aliyun-cli-windows-latest-amd64.zip](https://aliyuncli.alicdn.com/aliyun-cli-windows-latest-amd64.zip)，把其中的 `aliyun.exe` 解压到安装目录（文档示例为 `C:\AliyunCLI`）。`aliyun.exe` 只能在 PowerShell 或 CMD 里运行，双击没有作用。
2. 在「编辑账户的环境变量」里，把该安装目录加到用户变量 `Path`，确定后重新打开终端。
3. 执行 `aliyun version`，能打印版本号即安装成功。再执行 `aliyun configure list`，能打印配置列表（可以为空）即说明 CLI 能运行。版本不低于 3.3.5 时，之后可用 `aliyun upgrade` 更新。

同一文档还提供 PowerShell 脚本安装。脚本安装时，可执行文件通常在 `C:\Users\<用户名>\AppData\Local\AliyunCLI`。用 `where aliyun` 确认当前调用的是哪一个。

`deploy.js` 依赖 `aliyun ossutil`。CLI 3.3.0 起，云产品能力按插件安装，插件目录为 `~/.aliyun/plugins`，安装命令见 [快速安装云产品 CLI 插件](https://help.aliyun.com/zh/cli/managing-and-using-cli-plugins)。若 `aliyun ossutil version` 失败，先按该文档补齐插件，再执行部署。

### CLI 凭证

凭证类型、存放位置和校验命令以 [配置与管理身份凭证](https://help.aliyun.com/zh/cli/configure-credentials) 为准。本机有浏览器，官方推荐 OAuth，不在本地保存长期 AccessKey。AccessKey 只在无浏览器的自动化环境使用，且官方标明安全性较低。

不要把 AccessKey、OAuth 令牌写进仓库、`update-prod.ps1` 或项目 `.env`。

#### 存放位置

`aliyun configure` 写入的配置文件在仓库之外：

| 系统 | 路径 |
|------|------|
| Windows | `C:\Users\<用户名>\.aliyun\config.json` |
| Linux / macOS | `~/.aliyun/config.json` |

OAuth 令牌续期后，CLI 会自动改写这个文件。AccessKey 写在该文件中，环境变量文档将其称为明文存储。删除配置用 `aliyun configure delete --profile <配置名>`，这只删除文件中的条目，不会在 RAM 控制台禁用 AccessKey。

#### 本机推荐：OAuth

按 [配置阿里云 CLI OAuth 凭证](https://help.aliyun.com/zh/cli/oauth-credentials)：

- CLI 版本 ≥ 3.3.0，本机能打开浏览器。
- RAM 管理员先在 RAM 控制台安装官方应用 `official-cli`，并把要部署的 RAM 用户或角色加入「允许访问的身份」。
- 必须用交互式命令完成浏览器授权。`aliyun configure set` 只写参数，不会弹出登录。

```powershell
aliyun configure --mode OAuth --profile OAuthProfile
```

站点选中国站（输入 `0` 或 `CN`，直接回车也是中国站）。默认地域填 `cn-hangzhou`。浏览器里点授权，终端出现 `Configure Done` 即成功。成功后这份配置自动成为当前激活配置。

#### 无浏览器时：AccessKey

按 [配置长期访问凭证（AccessKey）](https://help.aliyun.com/zh/cli/ak-credential)。使用 RAM 用户的 AccessKey，不要用主账号。交互式：

```powershell
aliyun configure --profile AkProfile
```

按提示输入 AccessKey ID、AccessKey Secret，默认地域填 `cn-hangzhou`。非交互式：

```powershell
aliyun configure set --profile AkProfile --mode AK --access-key-id <AccessKeyId> --access-key-secret <AccessKeySecret> --region cn-hangzhou
```

已有 AK 配置时，不必先删除。新建 OAuth 配置后执行 `aliyun configure switch --profile OAuthProfile` 即可切换。`switch` 从 CLI v3.0.214 起可用。

环境变量可以不把密钥写入配置文件，见 [可用环境变量](https://help.aliyun.com/zh/cli/environment-variables)：

```powershell
$env:ALIBABA_CLOUD_ACCESS_KEY_ID = "<AccessKeyId>"
$env:ALIBABA_CLOUD_ACCESS_KEY_SECRET = "<AccessKeySecret>"
$env:ALIBABA_CLOUD_REGION_ID = "cn-hangzhou"
```

读取顺序是：命令行参数，然后配置文件，然后环境变量。配置里某个字段为空时，才用环境变量补上。`$env:ALIBABA_CLOUD_PROFILE` 用来指定配置名，等同于 `--profile`。`$env:ALIBABA_CLOUD_IGNORE_PROFILE = "TRUE"`（必须全大写）时，CLI 忽略配置文件，只用环境变量。

#### 部署时用哪一份

`update-prod.ps1` 和 `deploy.js` 调用 `aliyun` 时不带 `--profile`。实际使用的是当前激活配置，也就是 `aliyun configure list` 里带 `*` 的那一行。若设置了 `ALIBABA_CLOUD_PROFILE`，则使用该环境变量指定的配置。

安装是否成功看 `aliyun version` 和 `aliyun configure list`。凭证是否有效看：

```powershell
aliyun sts get-caller-identity
```

输出中的 `Arn` 应为承担部署的 RAM 用户或角色。认证成功只说明身份可用，资源权限仍要在 RAM 里授予。换 Windows 用户后，配置文件不跟着走，需要在新用户下重新配置。

签发用的 `private_v*.key` 与 CLI 凭证不是同一份密钥。只有签发私钥变更时才通过 `-LicenseKeys` 传入；`server/keys/` 已在 `.gitignore` 中。

---

## 方式一：一键部署脚本（推荐）

`deploy.js` 会自动完成：构建前端 → 安装服务端依赖 → 打包 → 上传 OSS → ROS 创建/更新栈 → 等待完成。

### 基础部署（新建栈）

```bash
cd OrchestrationTools/TestItemConfigGenerator

# 设置必填参数（OSS 桶名需全局唯一）
export BUCKET_NAME=config-app-2026   # Linux/macOS
# set BUCKET_NAME=config-app-2026    # Windows CMD
# $env:BUCKET_NAME="config-app-2026" # Windows PowerShell

node deploy.js
```

或通过命令行参数：

```bash
node deploy.js --bucket config-app-2026 --region cn-hangzhou
```

### 更新已有栈

```bash
# 通用示例（请换成实际桶名/栈名）
node deploy.js --bucket config-app-2026 --stack config-app-2026 --update

# 当前生产环境的完整命令见下文「日常更新部署」
```

### 完整参数

| 参数 / 环境变量 | 默认值 | 说明 |
|----------------|--------|------|
| `--bucket` / `BUCKET_NAME` | 必填 | OSS 存储桶名称（全局唯一）|
| `--region` / `OSS_REGION` | `cn-hangzhou` | 部署区域 |
| `--stack` / `STACK_NAME` | `config-app` | ROS 栈名称 |
| `CODE_OBJECT` | `code/app.zip` | 代码包在 OSS 中的路径 |
| `DEFAULT_USER_ID` | `admin` | 默认管理员工号 |
| `DEFAULT_USER_NAME` | `admin` | 默认管理员姓名（须 ASCII；界面可显示为「管理员」）|
| `--custom-domain` / `CUSTOM_DOMAIN` | （空）| 自定义域名 |
| `--dns-zone` / `DNS_ZONE_NAME` | （空）| 阿里云 DNS 托管根域（如 `example.com`）|
| `--dns-rr` / `DNS_RR` | （空）| DNS 主机记录（如 `app`，最终解析为 `app.example.com`）|
| `--ram-role-name` / `RAM_ROLE_NAME` | （空）| ROS 服务角色（若账户有 RAM 权限限制时设置）|
| `--update` / `UPDATE=true` | `false` | 更新已有栈（默认为新建）|

### 带自定义域名部署

```bash
# 前提：CustomDomain 和 DnsZoneName 必须均填写，或均不填
node deploy.js \
  --bucket config-app-2026 \
  --custom-domain app.example.com \
  --dns-zone example.com \
  --dns-rr app
```

---

## 方式二：手动分步部署

### 第一步：构建

```bash
cd OrchestrationTools/TestItemConfigGenerator

# 安装前端依赖并构建
pnpm install
pnpm build
```

### 第二步：安装服务端依赖

```bash
cd server
npm install --ignore-scripts
cd ..
```

`server/` 目录结构：

```
server/
├── index.js          # 服务端入口（Express + FC3 handler）
├── ots.js            # TableStore 封装（本地文件回退）
├── package.json      # 生产依赖（express + tablestore）
├── node_modules/     # ~30MB
└── public/           # 构建后的前端文件
    ├── index.html
    └── assets/
```

### 第三步：打包

**Linux/macOS：**
```bash
cd server
zip -r ../app.zip . -x "data/*"
cd ..
```

**Windows（PowerShell）：**
```powershell
# 不能用 tar，FC3 只认 zip 格式
Compress-Archive -Path server/* -DestinationPath app.zip -Force
```

### 第四步：上传到 OSS

```bash
# aliyun CLI 3.x 内置 ossutil（推荐，无需额外安装）
aliyun ossutil mb oss://config-app-2026 --region cn-hangzhou
aliyun ossutil cp app.zip oss://config-app-2026/code/app.zip --region cn-hangzhou -f

# 或使用独立安装的 ossutil
ossutil mb oss://config-app-2026 --region cn-hangzhou
ossutil cp app.zip oss://config-app-2026/code/app.zip --region cn-hangzhou -f
```

### 第五步：创建 ROS 栈

```bash
# 方式 A（推荐）：直接用 --TemplateBody 传模板内容，无需上传 OSS
# @ 前缀表示 aliyun CLI 从文件读取参数值
aliyun ros CreateStack \
  --StackName config-app \
  --TemplateBody @ros-template/template.json \
  --RegionId cn-hangzhou

# 方式 B：通过 ROS 控制台创建（上传 ros-template/template.json 文件）
#   访问 https://ros.console.aliyun.com/#/stack/cn-hangzhou/list
```

注意：`--TemplateBody @文件名` 中的 `@` 前缀让 aliyun CLI 从文件读取参数值，避免 OSS 权限问题。如 `@` 前缀不生效，请改用方式 B（控制台上传）。

ROS 栈会自动创建以下资源：

| 资源 | 说明 |
|------|------|
| ALIYUN::OTS::Instance | TableStore 实例，名称含 StackId 后缀 |
| ALIYUN::OTS::Table `AppData` | 主键 `dataKey` (STRING)，存储用户和测试项数据 |
| ALIYUN::RAM::Role | FC 函数执行角色（授权访问 OTS + OSS）|
| ALIYUN::FC3::Function `config-app` | Node.js 20，从 OSS 加载代码 |
| ALIYUN::FC3::Trigger `http-trigger` | 匿名 HTTP 触发器，支持 GET/POST/PUT/DELETE/OPTIONS |
| ALIYUN::FC3::CustomDomain（可选） | 自定义域名绑定（需填写 CustomDomain 参数）|
| ALIYUN::DNS::DomainRecord（可选） | DNS CNAME 记录（需同时填写 DnsZoneName + DnsRR）|

### 第六步：获取访问地址

```bash
# 按名称查找栈（GetStack 需要 --StackId，不支持按名称查询）
aliyun ros ListStacks --RegionId cn-hangzhou --Name "config-app"
```

输出中的 `ApiUrl` 为系统分配的公网访问地址。

---

## 方式三：GitHub Actions

公开仓库 [Endy-fei/test-item-config-generator](https://github.com/Endy-fei/test-item-config-generator) 的 `.github/workflows/deploy-register-machine.yml` 在 `ubuntu-latest` 上执行与 `update-prod.ps1` 相同的更新：安装 Node.js 20、pnpm 9、阿里云 CLI、`zip`，再运行 `deploy.js --update`。目标桶和栈仍是 `config-app-202608051546`，区域 `cn-hangzhou`。不传自定义域名，不上传私钥。检测软件仓库里的同一文件在 `OrchestrationTools/TestItemConfigGenerator/.github/workflows/`。

触发方式只有 **手动运行**（`workflow_dispatch`）。不要改成每次 push 都部署。

当前 git 远程是 Codeup（`codeup.aliyun.com`）。Actions 只在这份工作流位于 GitHub 仓库、并且有人在 Actions 页手动运行时才会执行。

### 凭证

运行器没有浏览器，不能走本机 OAuth。使用 RAM 用户 `windwos-cli` 的 AccessKey，通过环境变量注入，不写入仓库：

| GitHub Secret | 对应环境变量 |
|---------------|----------------|
| `ALIBABA_CLOUD_ACCESS_KEY_ID` | `ALIBABA_CLOUD_ACCESS_KEY_ID` |
| `ALIBABA_CLOUD_ACCESS_KEY_SECRET` | `ALIBABA_CLOUD_ACCESS_KEY_SECRET` |

工作流会设置 `ALIBABA_CLOUD_IGNORE_PROFILE=TRUE`，忽略运行器上的配置文件。该 RAM 用户已有 OSS、函数计算、RAM、ROS、TableStore、DNS、证书管理权限，足够更新现有栈。

已有 AccessKey 的 Secret 不能再次查看。本机 `~/.aliyun/config.json` 删除后，要在 RAM 控制台为 `windwos-cli` 再创建一把（每用户最多两把），只在创建成功的页面复制 Secret，填进上面两个 GitHub Secret。不要把 Secret 提交到仓库或写进工作流文件。

证书绑定仍用 `bind-certs.ps1`，不放进这次日常更新。

---

## 手动配置自定义域名（不使用 DNS 自动配置）

1. 在 FC 控制台「添加自定义域名」页查看 **公网 CNAME**（以控制台显示为准，见下方坑说明）
2. 在阿里云 DNS 控制台为子域添加 CNAME，指向该公网 CNAME
3. 等待解析生效后，在 FC3 控制台 → 域名管理 → 添加自定义域名，路由 `/*` 到目标函数，协议可选 HTTP

> 中国大陆地域自定义域名需完成 ICP 备案。当前生产环境使用 HTTP：`http://lic.myconjure.com`。

---

## 当前生产环境（杭州）

| 项 | 值 |
|----|-----|
| 访问地址 | http://lic.myconjure.com |
| OSS 桶 | `config-app-202608051546` |
| ROS 栈名 | `config-app-202608051546` |
| StackId | `c2714943-576a-46b5-9217-eab55b4d8fb6`（以 `ListStacks` 为准） |
| 区域 | `cn-hangzhou` |
| 函数名 | `config-app-eab55b4d8fb6`（含 StackId 后缀） |
| 默认账号 | `admin` / `123456` |
| 私钥文件（示例） | `Application/RegisterMachine/Keys/private_v2.6.77.key` |

> 域名与 DNS 已在控制台手工绑定；**日常更新不要再传** `--custom-domain` / `--dns-zone` / `--dns-rr`，以免与现有解析/绑定冲突。

## HTTPS 证书

`bind-certs.ps1` 调用 `node deploy.js --certs`。它向 Let's Encrypt 申请一张包含 `lic.myconjure.com` 和 `files.lic.myconjure.com` 的免费证书，写到本机 `.certs/`（已忽略，不要提交）。

- 函数计算域名改为同时接受 HTTP 和 HTTPS，路由保持不变。
- `files.lic.myconjure.com` 增加 CNAME 到桶的默认域名，并在桶上绑定同一张证书。
- 函数环境变量 `LICENSEKEYSOSSHOST` 设为 `files.lic.myconjure.com`。签名地址从这次之后走该域名。
- 证书到期前 30 天内再次执行会重新签发并覆盖。未到期则沿用 `.certs/cert.pem`。

执行身份需要云解析 DNS、函数计算自定义域名和数字证书管理服务的权限。生产环境的 `windwos-cli` 已授予 `AliyunDNSFullAccess` 和 `AliyunYundunCertFullAccess`。证书绑定成功后，再跑一次 `update-prod.ps1`，新代码才会按 `files.lic.myconjure.com` 签名。

---

## 日常更新部署（推荐照此执行）

有前端或后端代码变更时，用 `--update` 更新已有栈即可，**不要新建栈**。

### 1. 前置检查

```powershell
# 进入项目目录
cd d:\GitTemp\TestingApp\OrchestrationTools\TestItemConfigGenerator

# 确认 aliyun CLI 凭证有效
aliyun configure list

# 确认栈仍在且状态正常
aliyun ros ListStacks --RegionId cn-hangzhou --StackName.1 config-app-202608051546 --PageNumber 1 --PageSize 5
```

期望看到 `"Status": "CREATE_COMPLETE"` 或 `"UPDATE_COMPLETE"`。若为 `UPDATE_IN_PROGRESS` / `ROLLBACK_*`，等结束后再更新。

### 2. 一键更新

```powershell
cd D:\GitTemp\TestingApp\OrchestrationTools\TestItemConfigGenerator
.\update-prod.ps1
```

私钥有变动时：

```powershell
.\update-prod.ps1 -LicenseKeys "D:\GitTemp\TestingApp\Application\RegisterMachine\Keys\private_v2.6.77.key"
```

脚本会调用 `deploy.js --update`：构建 → 打包 → 上传代码包 →（传入私钥时）上传私钥 JSON 到 OSS → `UpdateStack`（短 env 指针 + `DEPLOYTS`）→ 等待完成。

私钥上传规则：

| 输入 | OSS 行为 |
|------|----------|
| 单把 `private_vX.key` / 裸 RSA XML | **与现有对象合并**（只更新/新增该版本，不删其它版本） |
| 完整 JSON（多版本 map） | **整对象覆盖**（视为权威全量；可删版本） |

多版本一次性写入示例：

```json
{
  "2.6.77": "<RSAKeyValue>...</RSAKeyValue>",
  "2.7.0": "<RSAKeyValue>...</RSAKeyValue>"
}
```

对象默认路径：`secrets/license-private-keys.json`（可用 `--license-keys-object` 覆盖）。

### 3. 更新后验证

1. 打开 http://lic.myconjure.com ，**Ctrl+F5** 硬刷新（避免旧 JS 缓存）
2. 登录 `admin` / `123456`，确认首页与菜单正常
3. 若改了注册机相关逻辑：试签发一版软件许可证 / 测试项授权

### 4. 快捷脚本

上述更新已写在 `update-prod.ps1`。日常在项目目录执行该脚本即可。

### 更新时参数怎么选

| 场景 | 建议 |
|------|------|
| 改前端 / 后端业务代码 | 必须 `--update` + 正确 `--bucket` / `--stack` |
| 注册机私钥有变更或要保留云上签发能力 | 带上 `--license-keys` |
| 仅改文案、不涉及私钥 | 也可不带 `--license-keys`；若上次栈参数里已有私钥，ROS 通常会保留未改参数（以实际 Update 行为为准，稳妥做法是每次都带上） |
| 自定义域名 / DNS | **日常更新不要传**；域名已手工配好 |
| 换桶 / 换栈名 | 属于新建环境，走「基础部署」，不要 `--update` 到错误栈 |

---

## 更新与部署常见坑

### 坑 1：忘了 `--update`，误建新栈

未加 `--update` 时脚本走 `CreateStack`。桶名/栈名若已存在会失败；若换了新名字会再建一套 OTS/FC，与现网 `lic.myconjure.com` 无关。

**处理：** 日常一律带 `--update`，并确认 `--stack` / `--bucket` 与上表一致。

### 坑 2：自定义域名参数再次传入

当前域名是控制台手工创建的；若 Update 时传入 `CustomDomain`/`DnsZoneName`/`DnsRR`，ROS 可能尝试创建 DNS 记录或自定义域名资源，易与现有 CNAME/域名冲突，或写出错误的 CNAME 目标。

**处理：** 日常更新不要加 `--custom-domain` / `--dns-zone` / `--dns-rr`。

### 坑 3：CNAME 目标用错账号 ID

ROS 输出 `CnameTarget` 使用 `ALIYUN::AccountId`，有时与 FC 控制台「公网 CNAME」不一致。FC 侧以控制台显示为准（本账号形如 `1868021082589368.cn-hangzhou.fc.aliyuncs.com`）。用错目标会出现 `DomainNameNotResolved`，自定义域名创建失败。

**处理：** DNS CNAME 以 FC「添加自定义域名」页的公网 CNAME 为准；改完用 `nslookup lic.myconjure.com` 确认。

### 坑 4：登录报 `Cannot read properties of undefined (reading 'digest')`

自定义域名为 **HTTP** 时，浏览器非安全上下文，无 `crypto.subtle`。旧前端用 Web Crypto 算密码哈希会报此错。当前代码已统一用 `crypto-js`。

**处理：** 确认已部署含修复的版本；浏览器 **Ctrl+F5**。仍异常则无痕窗口访问，确认加载的是新 `assets/index-*.js`（文件名哈希会变）。

### 坑 5：更新成功但页面仍是旧版

常见原因：浏览器缓存了旧 `index.html` / 旧 JS。

**处理：** Ctrl+F5；或看 Network 里主脚本是否为最新 hash。服务端已对 HTML 设置 `Cache-Control: no-store`，仍应以硬刷新为准。

### 坑 6：OSS 已上传但函数未拉新包

同路径覆盖 `code/app.zip` 时，若函数配置无变化，FC 可能不重新拉包。

**处理：** 使用 `deploy.js --update`（会刷新 `DeployTimestamp` → 环境变量 `DEPLOYTS`）。不要只手动传 zip 却不更新栈。

### 坑 7：`UpdateStack` 报 StackName 无效

当前 aliyun CLI 的 `UpdateStack` 需要 `--StackId`。`deploy.js` 已先 `ListStacks` 再更新；若手写 CLI，请先查 StackId，勿只传 StackName。

### 坑 8：Windows 打包 zip 导致 CreateFunction / 更新失败

`Compress-Archive` 可能写入反斜杠路径，FC 解压异常。

**处理：** 用 `deploy.js`（内部用 .NET `ZipFile` + 正斜杠）。不要手写 Compress-Archive 当生产包。

### 坑 9：ROS 创建/更新 FC 报 `unexpected EOF`

`ALIYUN::FC3::Function` 的 Description / EnvironmentVariables **不能含中文**。默认管理员显示名用 ASCII（`admin`）。私钥用 `b64:...` 经 Parameters 注入，勿把 XML 明文硬塞进模板。

另：FC3 需设置 `DiskSize`（模板已为 512）和合理 `Cpu`。

### 坑 10：环境变量超 4KB

私钥不要塞进 FC 环境变量。`--license-keys` 仍可上传到 OSS 作为**一次性迁移源**；函数启动后写入 TableStore（`k#{版本}`），之后只读写表。`LICENSEPRIVATEKEYS` 仅作空/`{}` 回退。

### 坑 11：私钥进了代码包

`server/keys/` 仅本地开发。`deploy.js` 打包已排除 `keys/` 与 `data/`。切勿把私钥提交 Git 或手动打进 zip。

### 坑 12：HTTP 触发器空响应 / API 变成前端页

FC3 nodejs HTTP 为**事件模式**，需返回 `{ statusCode, headers, body }`。服务端已用 `serverless-http` + `normalizeFcEvent`；勿改回经典 `(req,res)` 直挂 Express。

### 坑 13：OTS 客户端参数写错

TableStore Node SDK 使用 `instancename`（不是 `instname`）。环境变量优先 `OTSINSTANCE` / `OTSENDPOINT`（旧下划线名仍兼容）。

### 坑 14：栈卡在 UPDATE_FAILED / ROLLBACK

先查失败资源事件：

```powershell
aliyun ros ListStackEvents --RegionId cn-hangzhou --StackId <StackId> --PageSize 50
```

修复原因后再 `--update`。不要并行开多个 Update。

---

## 默认登录

- **用户**: `admin`（由 `DEFAULT_USER_ID` 参数控制）
- **密码**: `123456`

首次登录后建议立即修改密码。用户和测试项数据存储在 TableStore，持久化不丢失。

---

## 费用估算

| 资源 | 计费方式 | 低使用量预估 |
|------|----------|-------------|
| FC3 函数 | 调用次数 + 执行时长 | 免费额度内 |
| TableStore | 读写 CU + 存储 | 免费额度内 |
| OSS | 存储 + 流量 | < 1 元/月 |

> 阿里云 FC 和 TableStore 均有免费额度，内部低频使用场景下基本免费。

---

## 常见问题（补充）

**Q: 部署报错 `OTS读取失败`**

A: 检查 FC3 函数的环境变量 `OTSINSTANCE` / `OTSENDPOINT`（旧名 `OTS_INSTANCE` / `OTS_ENDPOINT` 仍兼容）是否正确，以及 RAM 角色是否有 `AliyunOTSFullAccess` 授权。`OTSENDPOINT` 来自 ROS `Fn::GetAtt PublicEndpoint`；若无 `https://` 前缀，服务端会自动补全。

**Q: 本地开发时不想连 OTS**

A: 不设置 `OTSINSTANCE` / `OTS_INSTANCE` 环境变量，`ots.js` 会自动降级到本地文件存储（`server/data/` 目录）。

**Q: 私钥会不会进 ROS 模板？**

A: 不会。`LicensePrivateKeys` 仅通过 `--Parameters` 注入（NoEcho），模板 Default 固定为 `{}`；部署时编码为 `b64:...`。打包也会排除 `server/keys/`。

**Q: 如何确认本次更新已生效？**

A: 1）部署日志末尾为 `UPDATE_COMPLETE`；2）页面硬刷新后主 JS 文件名 hash 变化；3）登录与关键业务冒烟通过。系统分配域名与自定义域名指向同一函数，两处行为应一致。
