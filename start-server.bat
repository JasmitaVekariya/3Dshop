@echo off
cd /d "%~dp0"

echo Starting Forma 3D Studio in Docker...
docker info >nul 2>&1
if errorlevel 1 (
    echo Docker Desktop is not running. Please start Docker Desktop and try again.
    pause
    exit /b 1
)

docker compose up -d --build
if errorlevel 1 (
    echo Failed to start Forma Docker container.
    pause
    exit /b 1
)

echo.
echo Forma 3D Studio is running at http://localhost:3001
start "" http://localhost:3001
