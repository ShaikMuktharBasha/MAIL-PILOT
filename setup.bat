@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -File infrastructure\scripts\init-env.ps1 || exit /b 1
if not exist ".venv\Scripts\python.exe" python -m venv .venv || exit /b 1
".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt || exit /b 1
pushd frontend
call npm ci
set "status=%errorlevel%"
popd
exit /b %status%
