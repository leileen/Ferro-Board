!macro NSIS_HOOK_POSTINSTALL
  ExecWait 'netsh advfirewall firewall delete rule name="Ferro Board LAN Sync Hub"'
  ExecWait 'netsh advfirewall firewall add rule name="Ferro Board LAN Sync Hub" dir=in action=allow program="$INSTDIR\ferro-board.exe" enable=yes profile=private'
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ExecWait 'netsh advfirewall firewall delete rule name="Ferro Board LAN Sync Hub"'
!macroend
