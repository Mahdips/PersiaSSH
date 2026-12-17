@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing PersiaSSH dependencies...
  call npm install
)
npm start
