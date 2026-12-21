@echo off
cd /d "%~dp0"
title Ji Yi - Travel Footprint Wall

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -TimeoutSec 2 'http://127.0.0.1:3001/api/health'; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if not errorlevel 1 (
  echo.
  echo Ji Yi is already running at http://localhost:3001
  echo Open that address in your browser. This window can be closed.
  pause
  exit /b 0
)

if not exist "node_modules" (
  echo Installing dependencies for the first run...
  call npm install
  if errorlevel 1 (
    echo.
    echo Install failed. Make sure Node.js 20 or newer is installed.
    pause
    exit /b 1
  )
)

if not exist "client\dist\index.html" (
  echo Building the web page...
  call npm run build
  if errorlevel 1 (
    echo.
    echo Build failed. Check the messages above.
    pause
    exit /b 1
  )
)

echo.
echo Starting Ji Yi...
echo Open this address in your browser: http://localhost:3001
echo Keep this window open while you use the site.
echo Press Ctrl+C to stop the server.
echo.

call npm start

echo.
echo Server stopped. Press any key to close this window.
pause >nul
