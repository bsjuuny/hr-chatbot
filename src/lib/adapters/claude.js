/**
 * claude 모드 — Anthropic Claude API
 * 외부 인터넷 허용 환경에서 사용
 */

import { query } from '../db.js';

const API_KEY = () => process.env.CLAUDE_API_KEY || '';
const MODEL   = () => process.env.CLAUDE_MODEL || 'claude-3-5-haiku-20241022';

/**
 * Claude는 전용 임베딩 API가 없으므로 Ollama embed 또는 FTS fallback 사용
 * AI_MODE=claude 이면 임베딩은 null → FTS로만 검색
 */
export async function embed() {
  return null;
}

export async function searchChunks(userQuery, topK = 5) {
  const keywords = userQuery.trim().split(/\s+/).filter(Boolean);
  if (keywords.length === 0) return [];
  const tsQuery = keywords.map(k => `${k}:*`).join(' | ');
  const { rows } = await query(
    `SELECT c.content, d.title AS doc_title, d.category,
            ts_rank_cd(c.ts_content, to_tsquery('simple', $1)) AS rank
     FROM chunks c
     JOIN documents d ON d.id = c.document_id
     WHERE c.ts_content @@ to_tsquery('simple', $1)
     ORDER BY rank DESC LIMIT $2`,
    [tsQuery, topK],
  );
  return rows;
}

export async function generateAnswer(userQuery, chunks, onToken, history = []) {
  if (!API_KEY()) throw new Error('CLAUDE_API_KEY가 설정되지 않았습니다');

  if (chunks.length === 0) {
    const msg = '죄송합니다. 질문과 관련된 내용을 사규/내규 문서에서 찾지 못했습니다.\n인사팀에 직접 문의해 주세요.';
    onToken?.(msg);
    return { answer: msg, sources: [], mode: 'claude' };
  }

  const context = chunks.map((c, i) => `[문서 ${i + 1}: ${c.doc_title}]\n${c.content}`).join('\n\n');

  const systemPrompt = `당신은 회사 인사팀을 돕는 HR 챗봇입니다.
아래 회사 내규·사규 문서만을 근거로 질문에 답변하세요.
문서에 없는 내용은 "해당 내용은 등록된 문서에 없습니다"라고 솔직히 말하세요.
답변은 핵심만 간결하게, 항목이 있으면 목록으로 정리하세요.

[참고 문서]
${context}`;

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': API_KEY(),
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: MODEL(),
      max_tokens: 1024,
      stream: true,
      system: systemPrompt,
      messages: [
        ...history.slice(-6).map((m) => ({ role: m.role === 'bot' ? 'assistant' : 'user', content: m.content })),
        { role: 'user', content: userQuery },
      ],
    }),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Claude API 오류 ${res.status}: ${err}`);
  }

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
        const obj = JSON.parse(raw);
        const token = obj.delta?.text || '';
        if (token) { fullAnswer += token; onToken?.(token); }
      } catch {}
    }
  }

  return {
    answer: fullAnswer,
    sources: chunks.map(c => c.doc_title).filter((v, i, a) => a.indexOf(v) === i),
    mode: 'claude',
  };
}
