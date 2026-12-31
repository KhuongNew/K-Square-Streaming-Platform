@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ============================================================
echo   NAP TOAN BO CO SO DU LIEU K-SQUARE (LOCAL - KHONG CAN R2)
echo ============================================================
if not exist "Data\database_dump\ksquare_full_dump.sql" (
  echo [LOI] Khong tim thay file Data\database_dump\ksquare_full_dump.sql
  pause
  exit /b 1
)
echo Dang nap Data\database_dump\ksquare_full_dump.sql vao MySQL Docker...
docker compose exec -T mysql sh -c "mysql --default-character-set=utf8mb4 -uroot -p\"$MYSQL_ROOT_PASSWORD\"" < Data\database_dump\ksquare_full_dump.sql
if %errorlevel% neq 0 (
  echo [LOI] Nap DB that bai. Hay dam bao Docker Desktop va container mysql dang chay (docker compose up -d).
  pause
  exit /b 1
)
echo.
echo [THANH CONG] Da nap day du 4 database (auth_db, media_core_db, payment_db, search_db)!
echo Hay khoi dong lai media-core-service de cap nhat cache neu can:
echo   docker compose restart media-core-service search-service
echo.
pause
