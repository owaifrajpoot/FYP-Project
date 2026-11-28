@echo off
REM One-time setup on Windows: checks the tools, installs every dependency, creates .env.
setlocal
cd /d "%~dp0"
echo.
echo === Fairmark setup ===
echo.

where node >nul 2>nul || (
  echo [x] Node.js is not installed. Install Node 22 LTS from https://nodejs.org and run setup.bat again.
  goto :fail
)
for /f "tokens=1 delims=." %%v in ('node -p "process.versions.node"') do set NODE_MAJOR=%%v
if %NODE_MAJOR% LSS 22 (
  echo [x] Node %NODE_MAJOR% found, but Node 22 or newer is needed. Install it from https://nodejs.org
  goto :fail
)
echo [ok] Node.js %NODE_MAJOR%

where uv >nul 2>nul || (
  echo [..] uv ^(the Python project tool^) is not installed. Installing it now...
  powershell -ExecutionPolicy ByPass -NoProfile -Command "irm https://astral.sh/uv/install.ps1 | iex" || goto :fail
  set "PATH=%USERPROFILE%\.local\bin;%PATH%"
)
where uv >nul 2>nul || (
  echo [x] uv is still not on PATH. Close this window, open a new one and run setup.bat again.
  goto :fail
)
echo [ok] uv

echo.
echo [..] Creating .env (keeps an existing one)
node scripts\setup-env.mjs || goto :fail

echo.
echo [..] Installing the web app and API packages (npm install). This takes a few minutes.
call npm install || goto :fail

echo.
echo [..] Installing the AI service (Python 3.12 is downloaded automatically if missing)
pushd services\ai
uv sync --extra providers || (popd & goto :fail)
popd

echo.
echo === Setup complete ===
echo Start everything with start.bat (or: npm run dev), then open http://localhost:5173
echo The first start downloads a local MongoDB (about 70 MB) once.
echo To use a real AI model, open .env, set AI_PROVIDER=gemini and paste your GEMINI_API_KEY.
echo.
pause
exit /b 0

:fail
echo.
echo Setup stopped. Fix the problem above and run setup.bat again.
pause
exit /b 1
