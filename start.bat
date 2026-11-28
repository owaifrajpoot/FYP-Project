@echo off
REM Starts the AI service, the API and the web app together. Close the window or press Ctrl+C to stop.
cd /d "%~dp0"
if not exist node_modules (
  echo Dependencies are missing. Running setup first...
  call setup.bat || exit /b 1
)
start "" /min cmd /c "timeout /t 12 /nobreak >nul & start http://localhost:5173"
node scripts\dev.mjs
