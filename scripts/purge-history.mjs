/**
 * 보유 기간이 지난 대화 기록·피드백 삭제. 기본은 건수만 보고하고 --apply 를 줄 때만 지운다.
 *   node scripts/purge-history.mjs [--apply]     (--apply 는 HISTORY_RETENTION_DAYS 필수, 미설정 dry-run 은 90일 기준)
 */
import { createRequire } from 'module';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

const { Client } = createRequire(import.meta.url)('pg');
const configured = Number(process.env.HISTORY_RETENTION_DAYS);
const days = Number.isInteger(configured) && configured > 0 ? configured : 90;
const apply = process.argv.includes('--apply');
if (apply && days !== configured) {
  console.error('삭제하려면 HISTORY_RETENTION_DAYS 를 1 이상의 정수로 먼저 정해야 합니다.');
  process.exit(1);
}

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
  for (const table of ['chat_sessions', 'feedback']) {
    const where = `FROM ${table} WHERE created_at < NOW() - make_interval(days => $1)`;
    const { rows } = await client.query(`SELECT COUNT(*) AS cnt ${where}`, [days]);
    if (apply) await client.query(`DELETE ${where}`, [days]);
    console.log(`${table}: ${days}일 지난 행 ${rows[0].cnt}건 ${apply ? '삭제' : '(dry-run)'}`);
  }
} finally {
  await client.end();
}
