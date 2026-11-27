#!/usr/bin/env bash
set -euo pipefail

cd /var/www/atom_workbench

rm -f atom_workbench_update.tar.gz

if [ -f .env ]; then
  chmod 600 .env
fi

PORT=3002 pm2 restart atom_workbench --update-env || PORT=3002 pm2 start server.js --name atom_workbench
pm2 save
pm2 status

sleep 2
echo "--- [线上安全验收] ---"
printf "1. 健康检查 /api/ (期望 200): "
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3002/api/

printf "2. 未登录拍照识热量 (期望 401): "
curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST http://127.0.0.1:3002/api/fitness/ai-calorie-scan \
  -H "Content-Type: application/json" \
  -d '{"hint":"chicken"}'

printf "3. 未登录读健身记录 (期望 401): "
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:3002/api/fitness_logs

printf "4. 旧弱口令快捷指令 (期望 401/503): "
curl -s -o /dev/null -w "%{http_code}\n" \
  -X POST http://127.0.0.1:3002/api/shortcut/health \
  -H "Authorization: Bearer my_secret_token_888" \
  -H "Content-Type: application/json" \
  -d '{"steps":100}'

echo "--- [最新日志] ---"
pm2 logs atom_workbench --lines 15 --nostream
