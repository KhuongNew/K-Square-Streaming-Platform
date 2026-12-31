@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ============================================================
echo   DONG BO AUDIO VA ANH TU THU MUC INBOX VAO DU AN (LOCAL)
echo   Khong can Cloudflare R2 - luu truc tiep trong du an!
echo ============================================================
C:\Users\Chau\AppData\Local\Programs\Python\Python312\python.exe scripts\sync_inbox_to_local.py %*
echo.
pause
