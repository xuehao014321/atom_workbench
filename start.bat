@echo off
chcp 65001 >nul
echo 正在启动日常集 (Atom Workbench)...
cd /d "%~dp0"

:: 默认端口优先读取 .env，未设置则默认 3002
set PORT=3002
if exist .env (
    for /f "tokens=1,2 delims==" %%a in (.env) do (
        if "%%a"=="PORT" set PORT=%%b
    )
)

start "Atom API Server" cmd /k "node server.js"

echo 等待服务启动...
timeout /t 2 >nul

echo 正在打开浏览器: http://localhost:%PORT%
start http://localhost:%PORT%

echo.
echo ==============================================
echo  日常集 (Atom Workbench) 已成功启动！
echo.
echo  本地访问: http://localhost:%PORT%
echo  手机访问: 请确保手机与电脑在同一局域网，
echo  然后在手机浏览器输入 电脑局域网IP:%PORT%
echo  (可通过 ipconfig 查看您的 IPv4 地址)
echo.
echo  PWA App 生成: 在手机浏览器中打开后，点击浏览器底部的
echo  "添加到主屏幕" / "Add to Home Screen"
echo  即可在桌面上生成专属 App！
echo ==============================================
pause
