@echo off
setlocal
cd /d "%~dp0backend"
"..\.venv\Scripts\python.exe" -m alembic upgrade head || exit /b 1
"..\.venv\Scripts\python.exe" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
exit /b %errorlevel%
