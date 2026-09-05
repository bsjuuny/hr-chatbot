/**
 * 오프라인 패키징 전 자산 다운로드 스크립트
 * 인터넷 있는 환경에서 한 번만 실행 → 결과물을 폐쇄망에 통째로 복사
 *
 * npm run download-assets
 */

import https from 'https';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function download(url, dest) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const get = url.startsWith('https') ? https : http;
    get.get(url, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const file = fs.createWriteStream(dest);
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
      file.on('error', err => { fs.unlinkSync(dest); reject(err); });
    }).on('error', reject);
  });
}

// orioncactus/pretendard 의 GitHub jsdelivr 경로는 저장소 용량 제한(50MB)으로
// 막혀있어, 같은 내용을 배포하는 npm 패키지 경로(cdn.jsdelivr.net/npm/pretendard)를 사용한다.
// woff2-subset 디렉터리는 존재하지 않음 — 정적 오프라인 배포이므로 전체 글리프가 포함된
// woff2(비-subset)를 사용한다 (가중치당 ~700KB, 4종 합계 ~3MB).
const PRETENDARD_VERSION = '1.3.9';
const PRETENDARD_BASE = `https://cdn.jsdelivr.net/npm/pretendard@${PRETENDARD_VERSION}/dist/web/static/woff2`;

const ASSETS = [
  { url: `${PRETENDARD_BASE}/Pretendard-Regular.woff2`, dest: 'public/fonts/Pretendard-Regular.woff2' },
  { url: `${PRETENDARD_BASE}/Pretendard-Medium.woff2`, dest: 'public/fonts/Pretendard-Medium.woff2' },
  { url: `${PRETENDARD_BASE}/Pretendard-SemiBold.woff2`, dest: 'public/fonts/Pretendard-SemiBold.woff2' },
  { url: `${PRETENDARD_BASE}/Pretendard-Bold.woff2`, dest: 'public/fonts/Pretendard-Bold.woff2' },
];

console.log('📦 오프라인 자산 다운로드 시작...\n');

for (const asset of ASSETS) {
  const dest = path.join(ROOT, asset.dest);
  process.stdout.write(`  ↓ ${asset.dest} ... `);
  try {
    await download(asset.url, dest);
    console.log('완료');
  } catch (e) {
    console.log(`실패 (${e.message})`);
  }
}

console.log('\n✅ 완료! 이제 npm run build 후 전체 폴더를 폐쇄망으로 복사하세요.');
console.log('   복사 대상: .next/ node_modules/ public/ src/ package.json .env.local');
