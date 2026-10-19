@echo off
echo Starting Atom Life Workbench (Backend & PWA)...
cd /d "%~dp0"
start "Atom API Server" cmd /c "node server.js"

echo Waiting for server to start...
timeout /t 3 >nul

echo Opening Browser...
start http://localhost:3000

echo.
echo ==============================================
echo  阿童木简约黑白 · 集成式生活工作台 已启动！
echo.
echo  手机访问: 请确保手机与电脑在同一局域网，
echo  然后在手机浏览器输入电脑的局域网IP:3000
echo  (可通过 ipconfig 查看您的 IPv4 地址)
echo.
echo  PWA App生成: 在手机浏览器中打开后，点击浏览器底部的
echo  "添加到主屏幕" / "Add to Home Screen"
echo  即可在桌面上生成专属 App！
echo ==============================================
pause
