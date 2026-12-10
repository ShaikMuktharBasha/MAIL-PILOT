@echo off
setlocal
cd /d "%~dp0frontend"
if exist "..\.env" for /f "tokens=1,* delims==" %%A in ('findstr /b "BACKEND_URL=" ..\.env') do set "BACKEND_URL=%%B"
call npm run dev
exit /b %errorlevel%
