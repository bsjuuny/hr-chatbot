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
    const file = fs.createWriteStream(dest);
    const get = url.startsWith('https') ? https : http;
    get.get(url, res => {
      if (res.statusCode === 301 || res.statusCode === 302) {
        file.close();
        fs.unlinkSync(dest);
        return download(res.headers.location, dest).then(resolve).catch(reject);
      }
      res.pipe(file);
      file.on('finish', () => { file.close(); resolve(); });
    }).on('error', err => {
      fs.unlinkSync(dest);
      reject(err);
    });
  });
}

const ASSETS = [
  // Pretendard 한국어 폰트 (woff2 — 서브셋, 가장 가벼움)
  {
    url: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard-subset.css',
    dest: 'public/fonts/pretendard.css',
  },
  {
    url: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/woff2-subset/Pretendard-Regular.woff2',
    dest: 'public/fonts/Pretendard-Regular.woff2',
  },
  {
    url: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/woff2-subset/Pretendard-Medium.woff2',
    dest: 'public/fonts/Pretendard-Medium.woff2',
  },
  {
    url: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/woff2-subset/Pretendard-SemiBold.woff2',
    dest: 'public/fonts/Pretendard-SemiBold.woff2',
  },
  {
    url: 'https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/woff2-subset/Pretendard-Bold.woff2',
    dest: 'public/fonts/Pretendard-Bold.woff2',
  },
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
