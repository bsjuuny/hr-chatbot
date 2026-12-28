/**
 * 오프라인 배포 패키지 생성
 * 인터넷이 되는 환경에서 한 번 실행 → 폐쇄망 서버에 전체 폴더 복사
 *
 * 사전 조건:
 *   1. npm install 완료
 *   2. node scripts/download-assets.mjs 완료 (폰트 등 외부 리소스)
 *   3. npm run build 완료
 *
 * 실행:
 *   node scripts/package-offline.mjs [출력경로]
 *   기본 출력: ../hr-chatbot-offline-<날짜>/
 */

import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DATE = new Date().toISOString().slice(0, 10).replace(/-/g, '');
const OUT = process.argv[2] || path.resolve(ROOT, '..', `hr-chatbot-offline-${DATE}`);

console.log(`\n[package] 오프라인 패키지 생성 시작`);
console.log(`출력 경로: ${OUT}\n`);

// 빌드 확인
if (!fs.existsSync(path.join(ROOT, '.next'))) {
  console.error('ERROR: .next 폴더가 없습니다. npm run build를 먼저 실행하세요.');
  process.exit(1);
}

// 폰트 확인
const fontsDir = path.join(ROOT, 'public', 'fonts');
if (!fs.existsSync(fontsDir) || fs.readdirSync(fontsDir).length === 0) {
  console.warn('WARN: public/fonts 가 비어 있습니다. node scripts/download-assets.mjs 를 먼저 실행하세요.');
}

// 출력 디렉토리 생성
fs.mkdirSync(OUT, { recursive: true });

const COPY_ITEMS = [
  '.next',
  'public',
  'src',
  'scripts',
  'package.json',
  'next.config.mjs',
  '.env.example',
];

for (const item of COPY_ITEMS) {
  const src = path.join(ROOT, item);
  const dst = path.join(OUT, item);
  if (!fs.existsSync(src)) { console.log(`  SKIP ${item} (없음)`); continue; }
  copyRecursive(src, dst);
  console.log(`  COPY ${item}`);
}

// node_modules 복사 (프로덕션 의존성만)
console.log('\n[package] node_modules 복사 (프로덕션 전용)...');
const nmSrc = path.join(ROOT, 'node_modules');
const nmDst = path.join(OUT, 'node_modules');
if (fs.existsSync(nmSrc)) {
  copyRecursive(nmSrc, nmDst);
  console.log('  COPY node_modules (완료)');
} else {
  console.warn('  WARN: node_modules 없음. 대상 서버에서 npm install --production 실행 필요');
}

// 시작 스크립트 생성
const startScript = `@echo off
echo HR 챗봇 시작 중...
if not defined HOST set HOST=127.0.0.1
node node_modules/.bin/next start -p 3000 -H %HOST%
pause
`;
const startScriptLinux = `#!/bin/bash
echo "HR 챗봇 시작 중..."
node node_modules/.bin/next start -p 3000 -H "\${HOST:-127.0.0.1}"
`;
fs.writeFileSync(path.join(OUT, 'start.bat'), startScript);
fs.writeFileSync(path.join(OUT, 'start.sh'), startScriptLinux);
fs.chmodSync(path.join(OUT, 'start.sh'), 0o755);

// README 생성
const readme = `# HR 챗봇 오프라인 패키지 (빌드: ${DATE})

## 배포 방법

1. 이 폴더 전체를 서버로 복사합니다
2. .env.example 을 .env 로 복사하고 설정을 채웁니다
3. PostgreSQL 데이터베이스를 준비합니다
4. 아래 명령을 실행합니다:

\`\`\`
node scripts/setup-db.mjs      # DB 테이블 생성 (기존 DB 도 업데이트 때 다시 실행)
\`\`\`

5. start.sh (Linux) 또는 start.bat (Windows) 로 서버를 시작합니다

## 필수 환경변수 (.env)

| 변수           | 설명                                    |
|-----------------|----------------------------------------|
| AI_MODE         | search / ollama / claude / openai      |
| DB_HOST         | PostgreSQL 호스트                       |
| DB_PORT         | PostgreSQL 포트 (기본 5432)             |
| DB_NAME         | 데이터베이스 이름                        |
| DB_USER         | 사용자                                  |
| DB_PASSWORD     | 비밀번호                                |
| ADMIN_PASSWORD  | 관리자 비밀번호                          |
| COMPANY_NAME    | 회사명                                  |
| CHAT_PASSWORD   | 채팅 비밀번호(없으면 채팅이 503)          |
| HISTORY_RETENTION_DAYS | 기록 보유 일수(없으면 자동 삭제 안 함, 권장 90) |
| TRUSTED_PROXY_HOPS | nginx 한 대 뒤라면 1                  |

## AI 모드별 추가 설정

- **search**: 추가 설정 없음 (키워드 검색만)
- **ollama**: OLLAMA_BASE_URL, OLLAMA_MODEL (내부 Ollama 서버 필요)
- **claude**: CLAUDE_API_KEY (인터넷 필요)
- **openai**: OPENAI_API_KEY (인터넷 필요)

## 포트

기본 포트: **3000**. 서버는 이 PC(127.0.0.1)에서만 접속을 받습니다.
직원 접속은 같은 서버의 nginx 로 HTTPS 를 붙여 넘기세요(로그인 쿠키는 HTTPS 에서만 저장됩니다).
`;
fs.writeFileSync(path.join(OUT, 'README-DEPLOY.md'), readme);

console.log(`\n[package] 완료!`);
console.log(`패키지 위치: ${OUT}`);
console.log(`\n다음 단계:`);
console.log(`  1. ${OUT} 폴더를 대상 서버로 복사`);
console.log(`  2. .env 설정`);
console.log(`  3. node scripts/setup-db.mjs`);
console.log(`  4. start.sh / start.bat 실행\n`);

function copyRecursive(src, dst) {
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    fs.mkdirSync(dst, { recursive: true });
    for (const child of fs.readdirSync(src)) {
      // .git 제외
      if (child === '.git') continue;
      copyRecursive(path.join(src, child), path.join(dst, child));
    }
  } else {
    fs.copyFileSync(src, dst);
  }
}
