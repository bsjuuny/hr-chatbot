import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { readBodyWithLimit } from '@/lib/readBody';
import { truncateToLimit } from '@/lib/limits';
import { requireChatAuth } from '@/lib/chatAuth';

export const runtime = 'nodejs';

// 인증 없이 노출된 엔드포인트라 본문 크기 상한이 필요하다 — question/answer는
// 원래 채팅에서 이미 길이 제한을 거친 값이지만, 이 엔드포인트를 직접 호출하는
// 요청까지 그 제한을 강제하진 않으므로 여기서도 한 번 더 막는다.
const MAX_BODY_BYTES = 100_000;
const BODY_READ_TIMEOUT_MS = 10_000;

export async function POST(req) {
  const unauthorized = requireChatAuth(req);
  if (unauthorized) return unauthorized;

  let sessionId, question, answer, rating;
  try {
    const bodyText = await readBodyWithLimit(req, MAX_BODY_BYTES, BODY_READ_TIMEOUT_MS);
    ({ sessionId, question, answer, rating } = JSON.parse(bodyText));
  } catch (err) {
    if (err?.tooLarge) return NextResponse.json({ error: '요청이 너무 커요' }, { status: 413 });
    if (err?.timedOut) return NextResponse.json({ error: '요청이 너무 오래 걸려서 취소됐어요' }, { status: 408 });
    return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  }

  if (typeof question !== 'string' || typeof answer !== 'string' || !question || !answer || ![1, -1].includes(rating)) {
    return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  }

  try {
    await query(
      `INSERT INTO feedback (session_id, question, answer, rating)
       VALUES ($1, $2, $3, $4)`,
      [sessionId || null, truncateToLimit(question), truncateToLimit(answer), rating],
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[feedback] 저장 실패:', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
