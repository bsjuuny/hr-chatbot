/**
 * ollama 모드 — 완전 로컬 LLM
 * Ollama 서버가 같은 네트워크 내에 있어야 함 (기본: localhost:11434)
 */

import { query } from '../db.js';
import { SYSTEM_PROMPT, buildMessages } from '../prompt.js';

const BASE_URL = () => process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
const MODEL    = () => process.env.OLLAMA_MODEL     || 'gemma2:9b';
const EMBED_MODEL = () => process.env.OLLAMA_EMBED_MODEL || 'nomic-embed-text';

/**
 * 텍스트 → 벡터 임베딩 (768차원 기준, 모델마다 다를 수 있음)
 */
export async function embed(text) {
  const res = await fetch(`${BASE_URL()}/api/embeddings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: EMBED_MODEL(), prompt: text }),
  });
  if (!res.ok) throw new Error(`Ollama embed 오류: ${res.status}`);
  const data = await res.json();
  return data.embedding;
}

/**
 * pgvector 코사인 유사도 검색 + FTS fallback
 */
export async function searchChunks(userQuery, topK = 5) {
  let embedding;
  try {
    embedding = await embed(userQuery);
  } catch (e) {
    console.warn('[ollama] 임베딩 실패, FTS fallback:', e.message);
  }

  if (embedding) {
    const vectorStr = `[${embedding.join(',')}]`;
    const { rows } = await query(
      `SELECT c.content, c.document_id, d.title AS doc_title, d.category,
              1 - (c.embedding <=> $1::vector) AS rank
       FROM chunks c
       JOIN documents d ON d.id = c.document_id
       WHERE c.embedding IS NOT NULL
       ORDER BY c.embedding <=> $1::vector
       LIMIT $2`,
      [vectorStr, topK],
    );
    if (rows.length > 0) return rows;
  }

  // fallback: FTS
  const keywords = userQuery.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return [];
  const tsQuery = keywords.map(k => `${k}:*`).join(' | ');
  const { rows } = await query(
    `SELECT c.content, c.document_id, d.title AS doc_title, d.category,
            ts_rank_cd(c.ts_content, to_tsquery('simple', $1)) AS rank
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     WHERE c.ts_content @@ to_tsquery('simple', $1)
     ORDER BY rank DESC LIMIT $2`,
    [tsQuery, topK],
  );
  return rows;
}

/**
 * LLM으로 답변 생성 (스트리밍)
 */
export async function generateAnswer(userQuery, chunks, onToken, history = []) {
  if (chunks.length === 0) {
    const msg = '죄송합니다. 질문과 관련된 내용을 사규/내규 문서에서 찾지 못했습니다.\n인사팀에 직접 문의해 주세요.';
    onToken?.(msg);
    return { answer: msg, sources: [], mode: 'ollama' };
  }

  const res = await fetch(`${BASE_URL()}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL(),
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, ...buildMessages(userQuery, chunks, history)],
      stream: true,
    }),
  });

  if (!res.ok) throw new Error(`Ollama chat 오류: ${res.status}`);

  let fullAnswer = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = decoder.decode(value).split('\n').filter(Boolean);
    for (const line of lines) {
      try {
        const obj = JSON.parse(line);
        const token = obj.message?.content || '';
        if (token) { fullAnswer += token; onToken?.(token); }
      } catch {}
    }
  }

  return {
    answer: fullAnswer,
    sources: chunks.map(c => c.doc_title).filter((v, i, a) => a.indexOf(v) === i),
    mode: 'ollama',
  };
}
