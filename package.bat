@echo off
chcp 936 >nul 2>nul
title 剧本工作台 · 发布打包
setlocal
cd /d "%~dp0"

set "NOPAUSE="
if /i "%~1"=="/yes" set "NOPAUSE=1"

echo.
echo  ============================================================
echo    剧本工作台 · 发布打包
echo    React 前端 + 零依赖 Node 服务，输出到 release\
echo  ============================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo  [错误] 未找到 Node.js，请安装 Node 20 或更高版本后重试。
  goto :fail
)
for /f "delims=" %%v in ('node -v') do set "NODE_VER=%%v"
echo  运行环境：Node %NODE_VER%

where npm >nul 2>nul
if errorlevel 1 (
  echo  [错误] 未找到 npm，请检查 Node.js 安装。
  goto :fail
)

echo.
echo  [1/4] 检查依赖
if exist "node_modules\.bin\vite.cmd" (
  echo        依赖已就绪
) else (
  echo        未安装依赖，正在执行 npm install ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo  [错误] 依赖安装失败，请检查网络或 npm 配置。
    goto :fail
  )
)

echo.
echo  [2/4] 构建前端
chcp 65001 >nul 2>nul
call npm run build
set "BUILD_CODE=%errorlevel%"
chcp 936 >nul 2>nul
if not "%BUILD_CODE%"=="0" (
  echo  [错误] 前端构建失败，请查看上方 Vite 输出。
  goto :fail
)
if not exist "dist\index.html" (
  echo  [错误] 构建产物缺失：dist\index.html
  goto :fail
)

echo.
echo  [3/4] 组装发布目录
set "APP_VER="
for /f "delims=" %%v in ('node -p "require('./package.json').version"') do set "APP_VER=%%v"
if not defined APP_VER set "APP_VER=0.0.0"

set "STAMP="
for /f "delims=" %%t in ('powershell -NoProfile -Command "Get-Date -Format yyyyMMdd-HHmm"') do set "STAMP=%%t"
if not defined STAMP set "STAMP=release"

set "NAME=scenario-studio-v%APP_VER%-%STAMP%"
set "RELEASE_ROOT=%CD%\release"
set "OUT=%RELEASE_ROOT%\%NAME%"
set "ZIP=%RELEASE_ROOT%\%NAME%.zip"

if not exist "%RELEASE_ROOT%" mkdir "%RELEASE_ROOT%"
if exist "%OUT%" rd /s /q "%OUT%"
if exist "%ZIP%" del /q "%ZIP%"

mkdir "%OUT%"
mkdir "%OUT%\dist"
mkdir "%OUT%\shared"
mkdir "%OUT%\scripts"
mkdir "%OUT%\mcp"

xcopy "dist\*" "%OUT%\dist\" /E /I /Q /Y >nul
if errorlevel 1 goto :copyfail
copy /y "server.js" "%OUT%\" >nul
if errorlevel 1 goto :copyfail
copy /y "wiki.mjs" "%OUT%\" >nul
if errorlevel 1 goto :copyfail
copy /y "shared\parser.js" "%OUT%\shared\" >nul
if errorlevel 1 goto :copyfail
copy /y "shared\scene-merge.js" "%OUT%\shared\" >nul
if errorlevel 1 goto :copyfail
copy /y "shared\gameplay.js" "%OUT%\shared\" >nul
if errorlevel 1 goto :copyfail
copy /y "shared\cast-roles.js" "%OUT%\shared\" >nul
if errorlevel 1 goto :copyfail
copy /y "shared\characters.js" "%OUT%\shared\" >nul
if errorlevel 1 goto :copyfail
copy /y "scripts\seed.mjs" "%OUT%\scripts\" >nul
if errorlevel 1 goto :copyfail
copy /y "scripts\sample-script.txt" "%OUT%\scripts\" >nul
if errorlevel 1 goto :copyfail
copy /y "mcp\server.mjs" "%OUT%\mcp\" >nul
if errorlevel 1 goto :copyfail
copy /y "mcp\config.example.json" "%OUT%\mcp\" >nul
if errorlevel 1 goto :copyfail
copy /y "README.md" "%OUT%\" >nul

(
  echo {
  echo   "name": "scenario-studio",
  echo   "version": "%APP_VER%",
  echo   "private": true,
  echo   "type": "module",
  echo   "description": "Game script studio - scenes, shots, actions and dialogue",
  echo   "engines": {
  echo     "node": ">=20"
  echo   },
  echo   "scripts": {
  echo     "start": "node server.js",
  echo     "mcp": "node mcp/server.mjs",
  echo     "mcp:check": "node mcp/server.mjs --check"
  echo   }
  echo }
) > "%OUT%\package.json"

(
  echo @echo off
  echo cd /d "%%~dp0"
  echo echo Scenario Studio - http://127.0.0.1:5175
  echo node server.js
  echo pause
) > "%OUT%\start.bat"

echo        已生成：release\%NAME%

echo.
echo  [4/4] 生成 ZIP
set "TAR=%SystemRoot%\System32\tar.exe"
if not exist "%TAR%" set "TAR=tar"
"%TAR%" -a -c -f "%ZIP%" -C "%RELEASE_ROOT%" "%NAME%" >nul 2>nul
if not exist "%ZIP%" (
  echo        tar 打包失败，改用 PowerShell 压缩 ...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "Compress-Archive -Path '%OUT%' -DestinationPath '%ZIP%' -Force"
)

echo.
echo  ============================================================
echo   打包完成
echo  ============================================================
echo   目录：release\%NAME%
if exist "%ZIP%" (
  for %%A in ("%ZIP%") do echo   ZIP ：release\%NAME%.zip（%%~zA 字节）
) else (
  echo   ZIP ：未生成，请直接使用上面的目录
)
echo.
echo   发布目录包含：
echo     server.js  /  shared\parser.js  /  scripts\  /  mcp\  /  dist\
echo     package.json  /  start.bat  /  README.md
echo.
echo   运行方式：进入发布目录，双击 start.bat，或执行 node server.js
echo   默认地址：http://127.0.0.1:5175
echo.
echo   说明：
echo     - 未包含 data\ 与 node_modules\，首次启动会自动生成示例剧本与新的访问密钥
echo     - 访问密钥会打印在启动窗口，并写入 data\.access-key
echo     - 如需携带当前剧本，请把 data\script.json 复制到发布目录的 data\ 下
echo     - 不要复制 data\.access-key 与 data\.auth-secret
echo.
if not defined NOPAUSE pause
exit /b 0

:copyfail
echo.
echo  [错误] 复制文件失败，请检查 release 目录是否被占用。
goto :fail

:fail
echo.
echo  打包未完成。
if not defined NOPAUSE pause
exit /b 1
