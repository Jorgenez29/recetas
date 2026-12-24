@echo off
rem Abre la app en el navegador del PC (http://localhost:8080).
rem Para verla en el iPhone, en la misma wifi: http://IP-DEL-PC:8080 (la IP sale abajo).
cd /d "%~dp0"
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do echo En el iPhone (misma wifi): http:%%a:8080
start "" http://localhost:8080
python -m http.server 8080 --bind 0.0.0.0
