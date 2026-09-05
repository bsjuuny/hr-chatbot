import { Pool } from 'pg';

let pool;

export function getDb() {
  if (!pool) {
    pool = new Pool({
      host:     process.env.DB_HOST     || 'localhost',
      port:     parseInt(process.env.DB_PORT || '5432'),
      database: process.env.DB_NAME     || 'hr_chatbot',
      user:     process.env.DB_USER     || 'postgres',
      password: process.env.DB_PASSWORD || '',
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });

    pool.on('error', (err) => {
      console.error('[db] 예상치 못한 오류:', err.message);
    });
  }
  return pool;
}

export async function query(sql, params) {
  const db = getDb();
  return db.query(sql, params);
}
