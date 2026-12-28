/**
 * DB 초기화 스크립트
 * npm run setup-db
 *
 * 실행하면:
 *  1. hr_chatbot 데이터베이스 테이블 생성
 *  2. pgvector 확장 시도 (없으면 search 모드만 사용 가능 안내)
 */

import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';
import path from 'path';
import dotenv from 'dotenv';

dotenv.config({ path: '.env.local' });
dotenv.config({ path: '.env' });

const require = createRequire(import.meta.url);
const { Client } = require('pg');

const client = new Client({
  host:     process.env.DB_HOST     || 'localhost',
  port:     parseInt(process.env.DB_PORT || '5432'),
  database: process.env.DB_NAME     || 'hr_chatbot',
  user:     process.env.DB_USER     || 'postgres',
  password: process.env.DB_PASSWORD || '',
});

async function setup() {
  console.log('[setup-db] PostgreSQL 연결 중...');
  await client.connect();
  console.log('[setup-db] 연결 완료');

  // pgvector 확장 시도 (없어도 search 모드는 동작)
  let hasVector = false;
  try {
    await client.query('CREATE EXTENSION IF NOT EXISTS vector');
    hasVector = true;
    console.log('[setup-db] pgvector 확장 활성화됨');
  } catch {
    console.warn('[setup-db] pgvector 없음 → AI_MODE=search 만 사용 가능 (정상)');
  }

  // 문서 테이블
  await client.query(`
    CREATE TABLE IF NOT EXISTS documents (
      id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      title       TEXT NOT NULL,
      filename    TEXT NOT NULL,
      mime_type   TEXT NOT NULL,
      category    TEXT NOT NULL DEFAULT 'general',
      created_at  TIMESTAMPTZ DEFAULT NOW(),
      updated_at  TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  // 청크 테이블 (문서를 분할한 조각들)
  const chunkTable = hasVector
    ? `CREATE TABLE IF NOT EXISTS chunks (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        content     TEXT NOT NULL,
        embedding   vector(768),
        ts_content  TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
        created_at  TIMESTAMPTZ DEFAULT NOW()
      )`
    : `CREATE TABLE IF NOT EXISTS chunks (
        id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
        document_id UUID REFERENCES documents(id) ON DELETE CASCADE,
        chunk_index INTEGER NOT NULL,
        content     TEXT NOT NULL,
        ts_content  TSVECTOR GENERATED ALWAYS AS (to_tsvector('simple', content)) STORED,
        created_at  TIMESTAMPTZ DEFAULT NOW()
      )`;

  await client.query(chunkTable);

  // 전문검색 인덱스
  await client.query(`
    CREATE INDEX IF NOT EXISTS chunks_ts_idx ON chunks USING GIN(ts_content)
  `);

  // 벡터 인덱스 (pgvector 있을 때)
  if (hasVector) {
    await client.query(`
      CREATE INDEX IF NOT EXISTS chunks_embedding_idx
      ON chunks USING ivfflat (embedding vector_cosine_ops)
      WITH (lists = 100)
    `).catch(() => {
      // ivfflat은 데이터가 어느 정도 있어야 생성됨, 무시
    });
  }

  // 채팅 이력 테이블
  await client.query(`
    CREATE TABLE IF NOT EXISTS chat_sessions (
      id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id TEXT NOT NULL,
      role       TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
      content    TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS chat_sessions_sid_idx ON chat_sessions(session_id, created_at)
  `);

  // 피드백 테이블
  await client.query(`
    CREATE TABLE IF NOT EXISTS feedback (
      id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      session_id TEXT,
      question   TEXT NOT NULL,
      answer     TEXT NOT NULL,
      rating     SMALLINT NOT NULL CHECK (rating IN (1, -1)),
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await client.query(`
    CREATE INDEX IF NOT EXISTS feedback_created_idx ON feedback(created_at)
  `);

  // 기존 DB 보완(여러 번 실행해도 같다). 근거 문서 연결과 삭제 소유 확인에 쓴다.
  for (const table of ['chat_sessions', 'feedback']) {
    await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS source_document_ids UUID[]`);
    await client.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS owner_hash TEXT`);
  }

  console.log('[setup-db] 테이블 생성 완료');
  console.log('');
  console.log('✅ 설정 완료!');
  console.log(`   pgvector: ${hasVector ? '사용 가능 (ollama/claude/openai 모드 지원)' : '없음 (search 모드만)'}`);
  console.log('   다음 단계: .env.local 에서 AI_MODE 설정 후 npm run build && npm start');

  await client.end();
}

setup().catch(err => {
  console.error('[setup-db] 오류:', err.message);
  console.error('  → DB 접속 정보(.env.local)를 확인하세요');
  process.exit(1);
});
