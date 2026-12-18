# 为生产环境申请 Let's Encrypt 证书，并绑定函数计算与 OSS 的 HTTPS 域名。
# 不更新 ROS 栈，不改函数代码。
#
# 用法:
#   .\bind-certs.ps1

$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

if (-not (Get-Command node -ErrorAction SilentlyContinue))
{
    throw "未找到 node。需要 Node.js 18 或更高版本。"
}

if (-not (Get-Command aliyun -ErrorAction SilentlyContinue))
{
    throw "未找到 aliyun CLI。请按 DEPLOY.md 配置凭证后再执行。"
}

Write-Host "绑定 lic.myconjure.com 与 files.lic.myconjure.com 的 HTTPS 证书"
& node deploy.js --certs --bucket config-app-202608051546 --region cn-hangzhou
if ($LASTEXITCODE -ne 0)
{
    throw "证书绑定失败，退出码 $LASTEXITCODE"
}
