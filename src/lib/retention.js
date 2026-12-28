import { query } from './db.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/** HISTORY_RETENTION_DAYS 가 1 이상의 정수일 때만 자동 삭제한다. 0 이면 끔. */
export function retentionDays() {
  const days = Number(process.env.HISTORY_RETENTION_DAYS);
  return Number.isInteger(days) && days > 0 ? days : 0;
}

export async function purgeExpired(days) {
  for (const table of ['chat_sessions', 'feedback']) {
    await query(`DELETE FROM ${table} WHERE created_at < NOW() - make_interval(days => $1)`, [days]);
  }
}

let lastPurgeAt = 0;

/** 하루에 한 번만 정리한다. 실패해도 채팅은 계속되고 다음 요청에서 다시 시도한다. */
export async function maybePurge(now = Date.now()) {
  const days = retentionDays();
  if (!days || now - lastPurgeAt < DAY_MS) return;
  lastPurgeAt = now;
  try {
    await purgeExpired(days);
  } catch (err) {
    lastPurgeAt = 0;
    console.error('[retention] 정리 실패:', err.message);
  }
}
