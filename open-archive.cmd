@echo off
rem Rebuilds from the latest notes and opens the offline app.
cd /d "%~dp0"
node build.mjs || (pause & exit /b 1)
start "" "dist\krj-blog-archive.html"
