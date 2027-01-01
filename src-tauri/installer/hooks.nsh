; BorderControl NSIS Installer Hooks
; Requests Administrator privileges via perMachine installMode to cleanly stop running instances
; during in-place upgrades and automatically configure Windows Defender Firewall rules.

!macro NSIS_HOOK_PREINSTALL
  ; Cleanly close any running BorderControl instances before replacing binaries during upgrade
  nsExec::ExecToLog 'taskkill /F /IM bordercontrol.exe'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  ; Remove any older BorderControl firewall rules to prevent duplicates on upgrade
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl KVM (UDP 4242)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Discovery (UDP 4243)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Clipboard (TCP 4244)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl App"'

  ; Allow BorderControl UDP 4242 (LanMouse DTLS KVM), UDP 4243 (LAN Discovery/Ping), TCP 4244 (Clipboard Sync)
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl KVM (UDP 4242)" dir=in action=allow protocol=UDP localport=4242 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl Discovery (UDP 4243)" dir=in action=allow protocol=UDP localport=4243 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl Clipboard (TCP 4244)" dir=in action=allow protocol=TCP localport=4244 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl App" dir=in action=allow program="$INSTDIR\bordercontrol.exe" profile=private,domain'

  ; Permit Windows RDP Session Shadowing (mode 1 = full control with user consent) + remote session query
  ; so connecting via RDP Shadow does not boot the active local user out of their desktop session.
  nsExec::ExecToLog 'reg add "HKLM\SOFTWARE\Policies\Microsoft\Windows NT\Terminal Services" /v Shadow /t REG_DWORD /d 1 /f'
  nsExec::ExecToLog 'reg add "HKLM\SYSTEM\CurrentControlSet\Control\Terminal Server" /v AllowRemoteRPC /t REG_DWORD /d 1 /f'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::ExecToLog 'taskkill /F /IM bordercontrol.exe'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl KVM (UDP 4242)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Discovery (UDP 4243)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Clipboard (TCP 4244)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl App"'
!macroend
