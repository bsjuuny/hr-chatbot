/**
 * search 모드 — AI 없음
 * PostgreSQL 전문검색(FTS)으로 관련 문단 발췌 반환
 * 완전 폐쇄망·외부 의존성 0
 */

import { query } from '../db.js';

/**
 * 임베딩 없음 — null 반환 (pgvector 불필요)
 */
export async function embed() {
  return null;
}

/**
 * BM25 기반 전문검색으로 관련 청크 조회
 */
export async function searchChunks(userQuery, topK = 5) {
  // 한국어 키워드 분리 (공백 기준)
  const keywords = userQuery.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return [];

  // tsquery 구성: 키워드 OR 연결
  const tsQuery = keywords.map(k => `${k}:*`).join(' | ');

  const { rows } = await query(
    `SELECT
       c.content,
       c.document_id,
       d.title AS doc_title,
       d.category,
       ts_rank_cd(c.ts_content, query) AS rank
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     CROSS JOIN to_tsquery('simple', $1) query
     WHERE c.ts_content @@ query
     ORDER BY rank DESC
     LIMIT $2`,
    [tsQuery, topK],
  );

  return rows;
}

/**
 * 검색 결과를 구조화된 응답으로 포맷
 * AI 생성 없이 관련 문단을 발췌하여 반환
 */
export async function generateAnswer(userQuery, chunks) {
  if (chunks.length === 0) {
    return {
      answer: '죄송합니다. 질문과 관련된 내용을 사규/내규 문서에서 찾지 못했습니다.\n\n인사팀에 직접 문의하시거나, 관리자에게 관련 문서 등록을 요청해 주세요.',
      sources: [],
      mode: 'search',
    };
  }

  const excerpts = chunks.map((c, i) => `[${i + 1}] ${c.doc_title}\n${c.content.trim()}`).join('\n\n---\n\n');

  return {
    answer: `📄 관련 규정에서 다음 내용을 찾았습니다.\n\n${excerpts}`,
    sources: chunks.map(c => c.doc_title).filter((v, i, a) => a.indexOf(v) === i),
    mode: 'search',
  };
}
