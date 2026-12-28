import { query } from './db.js';

export const SCHEMA_MESSAGE = 'DB 업데이트가 필요해요. 관리자에게 알려주세요.';
let ready = false;

/** 새 열이 없는 DB 면 일부만 저장·삭제되므로 요청을 멈춘다. 확인은 통과할 때까지 매번 한다. */
export async function schemaError() {
  if (ready) return null;
  try {
    const { rows } = await query(
      `SELECT COUNT(*) AS cnt FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name IN ('chat_sessions', 'feedback')
         AND column_name IN ('source_document_ids', 'owner_hash')`,
    );
    if (rows[0] && Number(rows[0].cnt) < 4) {
      console.error('[schema] DB 에 필요한 표·열이 없습니다. `node scripts/setup-db.mjs` 를 먼저 실행하세요.');
      return Response.json({ error: SCHEMA_MESSAGE }, { status: 503 });
    }
    ready = Boolean(rows[0]);
  } catch (err) {
    // 확인 자체가 실패하면(DB 연결 등) 원래 요청의 오류 처리에 맡긴다.
    console.error('[schema] 확인 실패:', err.code || err.name);
  }
  return null;
}
