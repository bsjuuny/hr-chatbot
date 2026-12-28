/**
 * 일회성 정리: 예전 코드가 대화 기록·피드백에 복사해 둔 search 모드 발췌 원문을 자리표시 문구로 바꾼다.
 * 삭제한 문서의 사본도 여기에 포함된다. 기본은 건수만 보고하고 --apply 를 줄 때만 바꾼다.
 * AI 가 풀어 쓴 옛 답변은 어느 문서를 썼는지 알 수 없어 기간 기준(purge-history.mjs)으로만 정리할 수 있다.
 *   node scripts/scrub-history.mjs [--apply]
 */
import { createRequire } from 'module';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

// src/lib/limits.js 와 같은 값(시험에서 확인한다).
const PREFIX = '📄 관련 규정에서';
const PLACEHOLDER = '📄 관련 규정 발췌 답변(원문은 저장하지 않음)';

const { Client } = createRequire(import.meta.url)('pg');
const apply = process.argv.includes('--apply');
const client = new Client({
  host: process.env.DB_HOST || 'localhost',
  port: parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME || 'hr_chatbot',
  user: process.env.DB_USER || 'postgres',
  password: process.env.DB_PASSWORD || '',
});

console.log('주의: --apply 는 되돌릴 수 없습니다. 먼저 백업하세요(백업 파일에도 같은 보유 기간 적용):');
console.log('  pg_dump -h <host> -U <user> -d <db> -t chat_sessions -t feedback -f history-backup.sql');

await client.connect();
try {
  for (const [table, column, extra] of [['chat_sessions', 'content', "role = 'assistant' AND "], ['feedback', 'answer', '']]) {
    const where = `${extra}${column} LIKE $1 AND ${column} <> $2`;
    const params = [`${PREFIX}%`, PLACEHOLDER];
    const { rows } = await client.query(`SELECT COUNT(*) AS cnt FROM ${table} WHERE ${where}`, params);
    if (apply) await client.query(`UPDATE ${table} SET ${column} = $2 WHERE ${where}`, params);
    console.log(`${table}: 발췌 원문이 든 행 ${rows[0].cnt}건 ${apply ? '가림' : '(dry-run)'}`);
  }
} finally {
  await client.end();
}
