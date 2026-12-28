import { query } from './db.js';

/**
 * 클라이언트가 보낸 이력 중 bot 발화는 이 세션에 실제로 저장된 것만 남긴다.
 * 확인할 수 없으면 bot 발화를 모두 버린다(위조한 발화가 모델에 들어가지 않게).
 */
export async function verifiedHistory(sessionId, history) {
  const claimed = history.filter((m) => m.role === 'bot').map((m) => m.content);
  if (claimed.length === 0) return history;
  let stored = new Set();
  if (sessionId) {
    try {
      const { rows } = await query(
        `SELECT content FROM chat_sessions
         WHERE session_id = $1 AND role = 'assistant' AND content = ANY($2::text[])`,
        [sessionId, claimed],
      );
      stored = new Set(rows.map((r) => r.content));
    } catch (err) {
      console.error('[history] 이력 확인 실패:', err.message);
    }
  }
  return history.filter((m) => m.role !== 'bot' || stored.has(m.content));
}
