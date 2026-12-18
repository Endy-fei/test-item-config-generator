# 在线注册机

基于 Vue 3 + Express 的在线许可证签发工具。一份许可证同时包含使用期限和测试项授权，可按机器码与软件版本续签，并保留签发历史。管理员维护版本私钥与可授权测试项列表。可部署到阿里云 FC3（函数计算）并通过 ROS 模板一键编排。

源码位于检测软件仓库 `OrchestrationTools/TestItemConfigGenerator`。生产环境可用本机脚本 `update-prod.ps1` 手动部署，也可以在 GitHub 上手动运行 `.github/workflows/deploy-register-machine.yml`。独立仓库 `OnlineRegisterMachine` 与 CNB Tag 流水线已停用。

## 功能概览

| 角色 | 功能 |
|------|------|
| 普通用户 | 签发许可证、查看本人签发历史、下载软件和检测方案 |
| 管理员 | 全部签发历史、版本私钥维护、可授权测试项维护、用户管理、检测方案上传 |

### 管理员：版本私钥维护

- 按软件版本生成 RSA 密钥对，或粘贴 / 上传 `private_v{版本}.key` 导入私钥
- 导出私钥、下载公钥、删除指定版本密钥
- 部署时私钥写入 OSS，详见下方「部署时注入私钥」

### 管理员：可授权测试项维护

- 维护 `Code`、`Name`、`JCtype`、`OrderIndex` 字段
- 支持搜索、增删改、JSON 导入导出、保存到服务器
- 数据文件：`Profiles/DefaultTestItems.json`。本地启动和打包时复制到 `server/DefaultTestItems.json`

## 本地开发环境要求

| 工具 | 最低版本 | 说明 |
|------|----------|------|
| Node.js | >= 18 | https://nodejs.org/ |
| pnpm | 最新稳定版 | https://pnpm.io/installation（`npm install -g pnpm`） |

## 本地开发

```bash
# 安装依赖
pnpm install

# 启动开发服务器（前端 :8090 + 后端 :19000）
pnpm dev
```

- 前端：http://localhost:8090
- 后端：http://localhost:19000（Vite 自动代理 `/api` 请求）
- 默认登录账号：`admin` / `123456`

本地模式无需任何云服务——数据自动保存为 `server/data/` 下的 JSON 文件，该目录已加入 `.gitignore`。

### 其他命令

```bash
pnpm build         # 生产构建（类型检查 + vite build，输出到 server/public/）
pnpm build-only    # 仅构建前端
pnpm type-check    # TypeScript 类型检查
```

## 部署到阿里云

生产更新在项目目录执行 `.\update-prod.ps1`，或在 GitHub Actions 里手动运行「部署在线注册机」。两者都调用 `deploy.js --update`，目标桶和栈为 `config-app-202608051546`，区域 `cn-hangzhou`。私钥有变动时，本机脚本追加 `-LicenseKeys <文件路径>`。不要传自定义域名参数。GitHub 运行器使用 RAM 用户 AccessKey，细节见 [DEPLOY.md](./DEPLOY.md)。

### 部署环境要求

在 Windows 10 及以上的 64 位 AMD64 机器上安装 Node.js 18 或更高版本、全局 pnpm，以及阿里云 CLI 3.3.0 或更高版本。CLI 安装、PATH 和 `aliyun version` 校验见 [安装/更新阿里云 CLI](https://help.aliyun.com/zh/cli/install-update-alibaba-cloud-cli)。`deploy.js` 还会执行 `aliyun ossutil version`；CLI 3.3.0 起云产品插件按 [插件文档](https://help.aliyun.com/zh/cli/managing-and-using-cli-plugins) 安装到 `~/.aliyun/plugins`。不需要安装 `zip`。步骤和版本说明见 [DEPLOY.md](./DEPLOY.md)。

### 配置阿里云凭证

本机有浏览器时，按官方推荐使用 OAuth，不把长期 AccessKey 写入仓库或脚本：

```powershell
aliyun configure --mode OAuth --profile OAuthProfile
```

站点选中国站，默认地域填 `cn-hangzhou`。RAM 管理员需事先安装官方应用 `official-cli` 并授权该用户。配置写入：

- Windows：`C:\Users\<用户名>\.aliyun\config.json`
- Linux / macOS：`~/.aliyun/config.json`

脚本不带 `--profile`，使用 `aliyun configure list` 里带 `*` 的当前激活配置。用 `aliyun sts get-caller-identity` 确认身份。无浏览器时的 AccessKey 写法、环境变量优先级见 [DEPLOY.md](./DEPLOY.md)。

### 所需权限

部署脚本需要以下权限（建议为 RAM 用户授予最小权限策略）：

**部署者（执行 deploy.js 的 RAM 用户）所需权限：**

| 服务 | 权限 | 用途 |
|------|------|------|
| OSS | `oss:PutBucket` | 创建存储桶 |
| OSS | `oss:PutObject` | 上传代码包和模板 |
| OSS | `oss:GetObject` | ROS 创建 FC3 函数时需读取代码包 |
| ROS | `ros:CreateStack` | 创建资源栈 |
| ROS | `ros:UpdateStack` | 更新资源栈 |
| ROS | `ros:DescribeStackDetail` | 查询栈状态 |
| RAM | `ram:CreateRole` | ROS 编排时创建 FC 执行角色 |
| RAM | `ram:AttachPolicyToRole` | 为 FC 执行角色绑定权限策略 |
| RAM | `ram:GetRole` | 查询已创建的角色 |
| DNS | `alidns:AddDomainRecord` | 创建 CNAME 解析记录（仅配置自定义域名时需要） |
| FC3 | `fc:CreateCustomDomain` | 创建自定义域名（仅配置自定义域名时需要） |

> 以上 RAM 权限是因为 ROS 模板中定义了 `ALIYUN::RAM::Role`（FC 函数执行角色）。如果使用了 ROS 服务角色（见下方），RAM、DNS、FC3 权限可转移到服务角色上，部署者自身无需持有。

**ROS 服务角色**（可选）：如果部署者 RAM 用户权限已足够，ROS 可直接使用部署者身份创建资源，无需额外配置。如需最小权限分离，可在 RAM 控制台创建服务角色并授权，部署时通过 `--ram-role-name` 传入：

```bash
aliyun ros CreateStack --StackName config-app ... --RamRoleName <角色名>
```

该角色需包含以下权限：

| 服务 | 权限 | 用途 |
|------|------|------|
| RAM | `ram:CreateRole`, `ram:AttachPolicyToRole`, `ram:GetRole` | 创建 FC 函数角色 |
| FC3 | `fc:CreateFunction`, `fc:CreateTrigger`, `fc:CreateService`, `fc:GetFunction`, `fc:CreateCustomDomain` | 创建函数计算资源 |
| OTS | `ots:CreateInstance`, `ots:CreateTable`, `ots:ListInstance` | 创建 TableStore 实例和表 |
| DNS | `alidns:AddDomainRecord` | 创建 CNAME 解析记录（仅配置自定义域名时需要） |

> ROS 模板已内置 `FcRole` 定义——这是 FC 函数本身的执行角色（访问 OTS），由 ROS 自动创建，无需手动处理。

### 一键部署

```bash
# 首次部署（通过环境变量配置）
$env:BUCKET_NAME = "<你的桶名>"
$env:OSS_REGION = "cn-hangzhou"
node deploy.js

# 或使用命令行参数
node deploy.js --bucket <桶名> --region cn-hangzhou

# 更新已有栈
node deploy.js --update --bucket <桶名>

# 配置自定义域名并自动创建 DNS 解析
node deploy.js --bucket <桶名> --custom-domain config.example.com --dns-zone example.com --dns-rr config
```

**生产环境日常更新**（桶/栈/域名、命令与踩坑说明）见 [DEPLOY.md](./DEPLOY.md) 中「当前生产环境」「日常更新部署」「更新与部署常见坑」。

### 自定义域名

ROS 模板支持通过 `ALIYUN::FC3::CustomDomain` 绑定自定义域名，并可自动创建阿里云 DNS CNAME 解析记录。

**前提条件：** 域名已在阿里云 DNS 托管（需提前在阿里云 DNS 控制台添加域名）。

**参数说明：**
- `CUSTOM_DOMAIN` / `--custom-domain`：完整域名，如 `config.example.com`
- `DNS_ZONE_NAME` / `--dns-zone`：DNS 托管域名，如 `example.com`
- `DNS_RR` / `--dns-rr`：主机记录，如 `config`；根域名（如直接用 `example.com`）填 `@`

**仅配置自定义域名、不自动创建 DNS（手动配 CNAME）：**

```bash
node deploy.js --bucket <桶名> --custom-domain config.example.com
```

部署后手动将域名 CNAME 解析到 ROS 栈输出的 `CnameTarget`。

### 部署流程

脚本自动执行以下步骤：

1. **环境检查** — Node.js / pnpm / 阿里云 CLI 可用性
2. **安装依赖** — `pnpm install`
3. **构建前端** — `pnpm build-only`
4. **安装服务端依赖** — 仅生产依赖
5. **打包** — 将 `server/` 打包为 `app.zip`
6. **上传** — 上传代码包到 OSS
7. **ROS 部署** — 创建/更新 ROS 栈（FC3 Web 函数 + TableStore 实例）

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `BUCKET_NAME` | — | OSS 存储桶名称（必填） |
| `OSS_REGION` | `cn-hangzhou` | OSS 区域 |
| `STACK_NAME` | `config-app` | ROS 栈名称 |
| `RAM_ROLE_NAME` | — | ROS 服务角色名称（可选，见下方"所需权限"） |
| `CUSTOM_DOMAIN` | — | 自定义域名，如 `config.example.com`（可选） |
| `DNS_ZONE_NAME` | — | DNS 托管域名，如 `example.com`（可选，需 CUSTOM_DOMAIN） |
| `DNS_RR` | — | DNS 主机记录，如 `config`，根域名填 `@`（可选，需 CUSTOM_DOMAIN） |
| `CODE_OBJECT` | `code/app.zip` | 代码包在 OSS 中的路径 |
| `DEFAULT_USER_ID` | `admin` | 默认管理员工号 |
| `DEFAULT_USER_NAME` | `管理员` | 默认管理员姓名 |

### 部署后

查看栈输出获取访问 URL：

```bash
aliyun ros DescribeStackDetail --StackName config-app --RegionId cn-hangzhou
```

## 许可证签发

登录后可签发与桌面 `RegisterMachine` 验签兼容的许可证（`.lic`）。续签按机器码和软件版本回显签发日期最新的一次授权，已过期的也带出，可以取消或增加测试项。管理员可查看签发历史。

管理员可在「发布软件」中上传安装包（.zip、.exe、.msi、.7z，不超过 1GB）、版本和更新说明。登录用户在「软件下载」中下载。以前只登记了外链、没有安装包的发布，仍按原链接打开。

管理员可在「方案库」中上传已有检测方案（Excel，不超过 8MB），并填写分类。登录用户可按一个分类检索，单个下载，或勾选多个后打包下载。压缩包按分类分子目录。服务端不解析方案内容。软件安装包和方案文件都由浏览器直接写入 OSS，下载使用登录后签发的临时链接。

方案 Excel 和软件安装包都由浏览器直接写入部署所用的 OSS 桶，前缀分别是 `library/schemes/` 和 `library/software/`。下载使用登录后签发的临时链接。多份方案打包时，浏览器按这些链接取回文件再组成压缩包。云函数不转发文件字节，也不把文件写到本地目录。未配置 OSS 桶或访问凭证时，上传和下载失败。名称、分类、说明等名单仍在表格存储。

### 本地私钥

将 `private_v{版本}.key` 放到 `server/keys/`（已 gitignore，且 `deploy.js` 打包会排除该目录），或设置环境变量：

```bash
# JSON：版本 → RSA XML（本地开发可用带下划线名；云上函数环境变量为 LICENSEPRIVATEKEYS）
set LICENSE_PRIVATE_KEYS={"2.6.77":"<RSAKeyValue>...</RSAKeyValue>"}
```

测试项列表以 `Profiles/DefaultTestItems.json` 为准。`deploy.js` 打包前会把它复制到 `server/DefaultTestItems.json`。

### 部署时注入私钥

私钥运行时存在 **TableStore**（一行一个版本）。首次启动若表中还没有密钥，会从 OSS 对象（或环境变量 / 本地 `server/keys/`）**迁移一次**，之后读写都以 TableStore 为准。

```bash
node deploy.js --bucket <桶> --license-keys path/to/keys.json
# 或单文件：
node deploy.js --bucket <桶> --license-keys path/to/private_v2.6.77.key
# 更新已有栈
node deploy.js --update --bucket <桶> --license-keys path/to/keys.json
```

注意：

- `--license-keys` 仍会把 JSON 传到 OSS，仅作为**存量迁移源**；函数环境变量里的 OSS 指针用于这次迁移。
- 迁移完成后，管理端生成 / 导入 / 删除私钥只写 TableStore，不再回写 OSS。
- 签发历史从旧的整包 `license-history.json` 拆成一行一条，启动时自动迁移，可重复执行。
- `server/keys/` 仅本地开发，切勿依赖其进入代码包。

## 目录结构

```
TestItemConfigGenerator/
├── src/                    # Vue 3 前端源码
├── server/                 # Express 后端（FC3 函数入口）
│   ├── index.js            # 后端入口 & FC3 handler
│   ├── ots.js              # 存储层（OTS / 本地文件自动切换）
│   └── public/             # 前端构建产物（gitignore）
├── ros-template/           # ROS 模板
├── deploy.js               # 一键部署脚本
├── update-prod.ps1         # 本机手动更新生产环境
├── package.json            # 前端依赖与脚本
└── vite.config.ts          # Vite 配置
```
