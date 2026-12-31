param(
    [Parameter(Mandatory = $true)]
    [ValidatePattern('^[a-p]{32}$')]
    [string]$ExtensionId,

    [string]$HostPath = (Join-Path $PSScriptRoot 'target\release\aibs-native-host.exe')
)

$resolvedHost = (Resolve-Path $HostPath).Path
$manifestDirectory = Join-Path $env:LOCALAPPDATA 'AIBS\native-messaging'
$manifestPath = Join-Path $manifestDirectory 'com.aibs.desktop.json'
New-Item -ItemType Directory -Path $manifestDirectory -Force | Out-Null

$manifestJson = @{
    name = 'com.aibs.desktop'
    description = 'AI头脑风暴桌面宿主连接'
    path = $resolvedHost
    type = 'stdio'
    allowed_origins = @("chrome-extension://$ExtensionId/")
} | ConvertTo-Json
$utf8WithoutBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($manifestPath, $manifestJson, $utf8WithoutBom)

$browserKeys = @(
    'HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.aibs.desktop',
    'HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.aibs.desktop'
)
foreach ($key in $browserKeys) {
    New-Item -Path $key -Force | Out-Null
    Set-Item -Path $key -Value $manifestPath
}

Write-Host "Native Messaging 主机已注册：$manifestPath"
