@echo off
setlocal
cd /d "%~dp0"
powershell -NoProfile -File infrastructure\scripts\init-env.ps1 || exit /b 1
docker compose up --build
exit /b %errorlevel%
