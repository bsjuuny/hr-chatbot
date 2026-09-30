import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifySession, sessionTokenFrom } from '@/lib/adminAuth';

export const runtime = 'nodejs';

// DB 상태(문서/청크 수, pgvector 여부)는 관리자 페이지에서만 쓴다 — 관리자 세션 필요.
export async function GET(req) {
  if (!verifySession(sessionTokenFrom(req))) {
    return NextResponse.json({ ok: false, error: '인증 필요' }, { status: 401 });
  }

  try {
    const { rows } = await query('SELECT COUNT(*) AS total FROM documents');
    const { rows: chunks } = await query('SELECT COUNT(*) AS total FROM chunks');
    const { rows: embedded } = await query(
      "SELECT COUNT(*) AS total FROM chunks WHERE embedding IS NOT NULL",
    );

    let pgvector = false;
    try {
      await query("SELECT '[1,2,3]'::vector");
      pgvector = true;
    } catch {}

    return NextResponse.json({
      ok: true,
      documents: Number(rows[0].total),
      chunks: Number(chunks[0].total),
      embedded: Number(embedded[0].total),
      pgvector,
      mode: process.env.AI_MODE || 'search',
    });
  } catch (e) {
    console.error('[setup]', e);
    return NextResponse.json({ ok: false, error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
