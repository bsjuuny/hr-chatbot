/**
 * openai 모드 — OpenAI API
 * 임베딩(text-embedding-3-small) + GPT 답변 생성
 */

import { query } from '../db.js';

const API_KEY    = () => process.env.OPENAI_API_KEY    || '';
const MODEL      = () => process.env.OPENAI_MODEL      || 'gpt-4o-mini';
const EMBED_MODEL= () => process.env.OPENAI_EMBED_MODEL|| 'text-embedding-3-small';

export async function embed(text) {
  if (!API_KEY()) return null;
  const res = await fetch('https://api.openai.com/v1/embeddings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY()}` },
    body: JSON.stringify({ model: EMBED_MODEL(), input: text }),
  });
  if (!res.ok) throw new Error(`OpenAI embed 오류: ${res.status}`);
  const data = await res.json();
  return data.data[0].embedding;
}

export async function searchChunks(userQuery, topK = 5) {
  let embedding;
  try { embedding = await embed(userQuery); } catch (e) {
    console.warn('[openai] 임베딩 실패, FTS fallback:', e.message);
  }

  if (embedding) {
    const vectorStr = `[${embedding.join(',')}]`;
    const { rows } = await query(
      `SELECT c.content, d.title AS doc_title, d.category,
              1 - (c.embedding <=> $1::vector) AS rank
       FROM chunks c JOIN documents d ON d.id = c.document_id
       WHERE c.embedding IS NOT NULL
       ORDER BY c.embedding <=> $1::vector LIMIT $2`,
      [vectorStr, topK],
    );
    if (rows.length > 0) return rows;
  }

  const keywords = userQuery.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return [];
  const tsQuery = keywords.map(k => `${k}:*`).join(' | ');
  const { rows } = await query(
    `SELECT c.content, d.title AS doc_title, d.category,
            ts_rank_cd(c.ts_content, to_tsquery('simple', $1)) AS rank
     FROM chunks c JOIN documents d ON d.id = c.document_id
     WHERE c.ts_content @@ to_tsquery('simple', $1)
     ORDER BY rank DESC LIMIT $2`,
    [tsQuery, topK],
  );
  return rows;
}

export async function generateAnswer(userQuery, chunks, onToken, history = []) {
  if (!API_KEY()) throw new Error('OPENAI_API_KEY가 설정되지 않았습니다');

  if (chunks.length === 0) {
    const msg = '죄송합니다. 질문과 관련된 내용을 사규/내규 문서에서 찾지 못했습니다.\n인사팀에 직접 문의해 주세요.';
    onToken?.(msg);
    return { answer: msg, sources: [], mode: 'openai' };
  }

  const context = chunks.map((c, i) => `[문서 ${i + 1}: ${c.doc_title}]\n${c.content}`).join('\n\n');

  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${API_KEY()}` },
    body: JSON.stringify({
      model: MODEL(),
      stream: true,
      messages: [
        {
          role: 'system',
          content: `당신은 회사 인사팀을 돕는 HR 챗봇입니다.\n아래 회사 내규·사규 문서만을 근거로 질문에 답변하세요.\n문서에 없는 내용은 솔직히 알 수 없다고 말하세요.\n\n[참고 문서]\n${context}`,
        },
        ...history.slice(-6).map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.content })),
        { role: 'user', content: userQuery },
      ],
    }),
  });

  if (!res.ok) throw new Error(`OpenAI API 오류: ${res.status}`);

  let fullAnswer = '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder();

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const lines = decoder.decode(value).split('\n');
    for (const line of lines) {
      if (!line.startsWith('data:')) continue;
      const raw = line.slice(5).trim();
      if (raw === '[DONE]' || !raw) continue;
      try {
        const token = JSON.parse(raw).choices?.[0]?.delta?.content || '';
        if (token) { fullAnswer += token; onToken?.(token); }
      } catch {}
    }
  }

  return {
    answer: fullAnswer,
    sources: chunks.map(c => c.doc_title).filter((v, i, a) => a.indexOf(v) === i),
    mode: 'openai',
  };
}
