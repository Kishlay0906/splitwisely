@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Start Docker Desktop, wait for the engine to be ready, then run this file again.
  pause
  exit /b 1
)
if not exist ".env" copy ".env.example" ".env" >nul
docker compose up -d --build --wait
if errorlevel 1 (
  docker compose ps -a
  docker compose logs --tail 30 migrate api worker web
  pause
  exit /b 1
)
start "" http://localhost:3000
