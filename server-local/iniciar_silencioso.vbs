Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\riveras-delta-local"
WshShell.Run """C:\riveras-delta-local\start_server.bat""", 0, False