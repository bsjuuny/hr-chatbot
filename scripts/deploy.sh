#!/bin/bash
# Cafe24 서버 배포 스크립트
# 사용법: bash scripts/deploy.sh
# 전제: 서버에 Node.js 18+, PM2, PostgreSQL 설치 완료

set -e

echo "=== HR Chatbot 배포 시작 ==="

# 1. 의존성 설치
echo "[1/4] 의존성 설치..."
npm ci --omit=dev

# 2. 빌드
echo "[2/4] 프로덕션 빌드..."
npm run build

# 3. DB 스키마 (여러 번 실행해도 안전. 새 열이 없으면 앱이 기록을 저장하지 못한다)
echo "[3/4] DB 스키마 확인..."
node scripts/setup-db.mjs

# 4. PM2 시작/재시작
echo "[4/4] PM2 실행..."
mkdir -p logs
if pm2 describe hr-chatbot > /dev/null 2>&1; then
  # reload 는 ecosystem 의 새 인자·환경변수를 반영하지 않으므로 다시 등록한다.
  pm2 delete hr-chatbot
  pm2 start ecosystem.config.cjs
  pm2 save
  echo "✅ PM2 재시작 완료"
else
  pm2 start ecosystem.config.cjs
  pm2 save
  echo "✅ PM2 최초 시작 완료"
fi

echo ""
echo "=== 배포 완료 ==="
echo "   포트 3001에서 실행 중"
echo "   로그: pm2 logs hr-chatbot"
echo "   상태: pm2 status"
