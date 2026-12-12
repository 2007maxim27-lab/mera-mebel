@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ======================================
echo   MERA - Study furniture store
 echo   http://127.0.0.1:8000
 echo ======================================
where python >nul 2>nul
if errorlevel 1 (
  echo ERROR: Python was not found. Please install Python 3.11 or newer.
  pause
  exit /b 1
)
if not exist ".venv\Scripts\python.exe" (
  echo Creating Python virtual environment...
  python -m venv .venv
  if errorlevel 1 goto :error
)
echo Installing/validating dependencies...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 goto :error
echo Website: http://127.0.0.1:8000
 echo Stop the server with Ctrl+C.
".venv\Scripts\python.exe" -m uvicorn server.app:app --host 127.0.0.1 --port 8000
if errorlevel 1 goto :error
pause
exit /b 0
:error
echo An error occurred. Read README.md, and check the log above.
pause
exit /b 1
