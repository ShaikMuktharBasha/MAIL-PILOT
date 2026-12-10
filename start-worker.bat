@echo off
setlocal
cd /d "%~dp0backend"
if /i "%~1"=="beat" (
  "..\.venv\Scripts\python.exe" -m celery -A app.worker:celery beat --loglevel=INFO
) else (
  "..\.venv\Scripts\python.exe" -m celery -A app.worker:celery worker --pool=solo --loglevel=INFO
)
exit /b %errorlevel%
