; BorderControl NSIS Installer Hooks
; Automatically configures Windows Defender Firewall rules when installer runs with privileges.

!macro NSIS_HOOK_POSTINSTALL
  ; Allow BorderControl UDP 4242 (LanMouse DTLS KVM), UDP 4243 (LAN Discovery/Ping), TCP 4244 (Clipboard Sync)
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl KVM (UDP 4242)" dir=in action=allow protocol=UDP localport=4242 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl Discovery (UDP 4243)" dir=in action=allow protocol=UDP localport=4243 profile=private,domain'
  nsExec::ExecToLog 'netsh advfirewall firewall add rule name="BorderControl Clipboard (TCP 4244)" dir=in action=allow protocol=TCP localport=4244 profile=private,domain'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl KVM (UDP 4242)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Discovery (UDP 4243)"'
  nsExec::ExecToLog 'netsh advfirewall firewall delete rule name="BorderControl Clipboard (TCP 4244)"'
!macroend
