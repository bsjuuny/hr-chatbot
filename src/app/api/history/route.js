import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { requireChatAuth } from '@/lib/chatAuth';
import { retentionDays } from '@/lib/retention';
import { externalProvider } from '@/lib/prompt';
import { ownerHash } from '@/lib/owner';
import { schemaError } from '@/lib/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SESSION_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// 화면 안내에 쓰는 처리 정보
export async function GET() {
  return NextResponse.json({ retentionDays: retentionDays(), externalProvider: externalProvider() });
}

// 내 세션의 대화 기록·피드백 삭제
export async function DELETE(req) {
  const unauthorized = requireChatAuth(req);
  if (unauthorized) return unauthorized;

  const sessionId = new URL(req.url).searchParams.get('sessionId') || '';
  if (!SESSION_ID_PATTERN.test(sessionId)) {
    return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
  }
  const outdated = await schemaError();
  if (outdated) return outdated;
  try {
    // 세션 id 만으로는 지울 수 없다(토큰 없이 저장된 옛 행은 예외). 한 문장이라 둘 다 지우거나 둘 다 남는다.
    const owned = 'session_id = $1 AND (owner_hash IS NULL OR owner_hash = $2)';
    await query(
      `WITH removed AS (DELETE FROM chat_sessions WHERE ${owned})
       DELETE FROM feedback WHERE ${owned}`,
      [sessionId, ownerHash(req.headers.get('x-delete-token'))],
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[history] 삭제 실패:', e.message);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
