@echo off
title YOR Miner Studio (:9483)
echo ==========================================================
echo  YOR DePIN AI Miner Studio - Spoustim tezebni uzel (:9483)
echo ==========================================================
where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [CHYBA] Node.js neni nainstalovan! Stahni Node 20+ z https://nodejs.org/
  pause
  exit /b 1
)
start "" "http://127.0.0.1:9483"
node "%~dp0yor-miner.js"
pause
