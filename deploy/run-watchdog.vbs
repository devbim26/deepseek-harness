Option Explicit
' Hidden launcher for deploy/watchdog.ps1: wscript is a GUI process, so no
' console window appears on the desktop when Task Scheduler fires the task.
Dim fso, shell, dir, scriptPath, command
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
scriptPath = fso.BuildPath(dir, "watchdog.ps1")
command = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & scriptPath & """"
shell.Run command, 0, True
