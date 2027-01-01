<#
.SYNOPSIS
    Deploys the latest BorderControl Windows release and enables non-disruptive Windows RDP
    Session Shadowing (so RDP connections do not boot the active local user out of their session).

.DESCRIPTION
    Run as Administrator on any Windows Pro/Enterprise PC, or pass -ComputerNames to deploy
    remotely over PowerShell Remoting (WinRM) to multiple networked Windows PCs.

.PARAMETER ShadowMode
    1 = Full Control with User Consent Prompt (default, recommended)
    2 = Full Control without Consent Prompt (unattended)
    3 = View-Only with User Consent Prompt
    4 = View-Only without Consent Prompt

.PARAMETER SkipBorderControlInstall
    Configure Windows RDP Session Shadowing + Firewall rules only without downloading BorderControl.

.PARAMETER ComputerNames
    Optional list of remote Windows PCs (hostnames or IPs) to configure via WinRM Invoke-Command.

.EXAMPLE
    .\Deploy-BorderControlAndRdpShadow.ps1 -ShadowMode 1
.EXAMPLE
    .\Deploy-BorderControlAndRdpShadow.ps1 -ShadowMode 2 -ComputerNames 192.168.1.86,192.168.1.222
#>
[CmdletBinding()]
param(
    [ValidateRange(1, 4)]
    [int]$ShadowMode = 1,
    [switch]$SkipBorderControlInstall,
    [string[]]$ComputerNames,
    [string]$GitHubRepo = 'albsmith23-eng/BorderControl'
)

$ErrorActionPreference = 'Stop'

$deployBlock = {
    param(
        [int]$Mode,
        [bool]$SkipInstall,
        [string]$Repo
    )

    $ErrorActionPreference = 'Stop'
    Write-Host "[$env:COMPUTERNAME] Configuring Windows RDP Session Shadowing (ShadowMode=$Mode)..." -ForegroundColor Cyan

    # 1. Enable Remote Desktop + AllowRemoteRPC (required for qwinsta session discovery)
    Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' -Name fDenyTSConnections -Type DWord -Value 0
    Set-ItemProperty -Path 'HKLM:\SYSTEM\CurrentControlSet\Control\Terminal Server' -Name AllowRemoteRPC -Type DWord -Value 1

    # 2. Set Terminal Services Session Shadowing Policy (1..4)
    New-Item -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services' -Force | Out-Null
    Set-ItemProperty -Path 'HKLM:\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services' -Name Shadow -Type DWord -Value $Mode

    # 3. Ensure Remote Desktop Services is running
    Set-Service -Name TermService -StartupType Automatic -ErrorAction SilentlyContinue
    Start-Service -Name TermService -ErrorAction SilentlyContinue

    # 4. Enable Windows Firewall rules for RDP + RPC/SMB session query + BorderControl ports
    Enable-NetFirewallRule -DisplayGroup 'Remote Desktop' -ErrorAction SilentlyContinue
    Enable-NetFirewallRule -DisplayGroup 'File and Printer Sharing' -ErrorAction SilentlyContinue

    netsh advfirewall firewall delete rule name="BorderControl KVM (UDP 4242)" 2>$null | Out-Null
    netsh advfirewall firewall delete rule name="BorderControl Discovery (UDP 4243)" 2>$null | Out-Null
    netsh advfirewall firewall delete rule name="BorderControl Clipboard (TCP 4244)" 2>$null | Out-Null
    netsh advfirewall firewall add rule name="BorderControl KVM (UDP 4242)" dir=in action=allow protocol=UDP localport=4242 profile=private,domain | Out-Null
    netsh advfirewall firewall add rule name="BorderControl Discovery (UDP 4243)" dir=in action=allow protocol=UDP localport=4243 profile=private,domain | Out-Null
    netsh advfirewall firewall add rule name="BorderControl Clipboard (TCP 4244)" dir=in action=allow protocol=TCP localport=4244 profile=private,domain | Out-Null

    Write-Host "[$env:COMPUTERNAME] RDP Shadowing (mode $Mode) and firewall rules enabled." -ForegroundColor Green

    if (-not $SkipInstall) {
        Write-Host "[$env:COMPUTERNAME] Checking latest GitHub release for $Repo..." -ForegroundColor Cyan
        $release = Invoke-RestMethod -Uri "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ 'User-Agent' = 'BorderControl-Deploy' }
        $asset = $release.assets | Where-Object { $_.name -like '*x64-setup.exe' } | Select-Object -First 1
        if (-not $asset) {
            throw "No Windows x64 NSIS installer (*x64-setup.exe) found in release $($release.tag_name)."
        }

        $dlPath = Join-Path $env:TEMP $asset.name
        Write-Host "[$env:COMPUTERNAME] Downloading $($asset.name) ($($release.tag_name))..." -ForegroundColor Cyan
        Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dlPath -UseBasicParsing

        Get-Process -Name bordercontrol -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
        Start-Sleep -Seconds 1

        Write-Host "[$env:COMPUTERNAME] Installing $($release.tag_name) silently..." -ForegroundColor Cyan
        $proc = Start-Process -FilePath $dlPath -ArgumentList '/S' -Wait -PassThru
        if ($proc.ExitCode -ne 0) {
            throw "BorderControl installer exited with code $($proc.ExitCode)."
        }
        Write-Host "[$env:COMPUTERNAME] Installed BorderControl $($release.tag_name) successfully." -ForegroundColor Green
    }
}

if ($ComputerNames -and $ComputerNames.Count -gt 0) {
    foreach ($comp in $ComputerNames) {
        Write-Host "=== Deploying to $comp ===" -ForegroundColor Yellow
        Invoke-Command -ComputerName $comp -ScriptBlock $deployBlock -ArgumentList $ShadowMode, [bool]$SkipBorderControlInstall, $GitHubRepo
    }
} else {
    $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if (-not $isAdmin) {
        throw "Please run this script in PowerShell as Administrator."
    }
    & $deployBlock -Mode $ShadowMode -SkipInstall ([bool]$SkipBorderControlInstall) -Repo $GitHubRepo
}
