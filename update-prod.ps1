# 本机手动更新在线注册机生产环境（http://lic.myconjure.com）。
# 不新建栈，不改自定义域名。
#
# 用法:
#   .\update-prod.ps1
#   .\update-prod.ps1 -LicenseKeys "D:\path\private_v2.6.77.key"

param(
    [string]$LicenseKeys = ""
)

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue))
{
    throw "未找到 node。需要 Node.js 18 或更高版本。"
}

if (-not (Get-Command aliyun -ErrorAction SilentlyContinue))
{
    throw "未找到 aliyun CLI。请按 DEPLOY.md 安装 3.3.0 或更高版本，并配置凭证。"
}

Write-Host "检查阿里云 CLI 凭证..."
& aliyun configure list
if ($LASTEXITCODE -ne 0)
{
    throw "aliyun configure list 失败。请按 DEPLOY.md 配置凭证后再部署。"
}

$deployArgs = @(
    "deploy.js",
    "--update",
    "--bucket", "config-app-202608051546",
    "--stack", "config-app-202608051546",
    "--region", "cn-hangzhou"
)

if ($LicenseKeys)
{
    if (-not (Test-Path -LiteralPath $LicenseKeys))
    {
        throw "私钥文件不存在: $LicenseKeys"
    }

    $deployArgs += @("--license-keys", (Resolve-Path -LiteralPath $LicenseKeys).Path)
}

Write-Host "更新生产栈 config-app-202608051546"
& node @deployArgs
if ($LASTEXITCODE -ne 0)
{
    throw "部署失败，退出码 $LASTEXITCODE"
}

Write-Host "部署命令已结束。请打开 http://lic.myconjure.com 并按 Ctrl+F5 验证。"
