@echo off
cd /d "%~dp0"
title Shop
where node >nul 2>nul || goto nonode
node -e "const [a,b]=process.versions.node.split('.').map(Number);process.exit(a>22||(a===22&&b>=13)?0:1)" || goto nonode
if /i "%~1"=="demo" (set "URL=http://localhost:4100") else (set "URL=http://localhost:4000")
start "" /min powershell -NoProfile -Command "for($i=0;$i -lt 60;$i++){try{Invoke-WebRequest -UseBasicParsing %URL%/api/health|Out-Null;Start-Process %URL%;break}catch{Start-Sleep 1}}"
echo Keep this window open while you use the app. Close it to stop.
if /i "%~1"=="demo" (node --disable-warning=ExperimentalWarning server.js --demo) else (node --disable-warning=ExperimentalWarning server.js)
pause
exit /b
:nonode
echo This app needs Node.js 22.13 or newer, which is free.
choice /m "Install it now"
if errorlevel 2 exit /b
winget install -e --id OpenJS.NodeJS.LTS
echo When the install has finished, close this window and open start.bat again.
pause
