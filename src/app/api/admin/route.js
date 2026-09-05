import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

// 관리자 인증 확인
export async function POST(req) {
  try {
    const { password } = await req.json();
    const adminPw = process.env.ADMIN_PASSWORD || 'admin1234';

    if (password !== adminPw) {
      return NextResponse.json({ ok: false, error: '비밀번호가 틀립니다' }, { status: 401 });
    }

    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

// 전체 통계
export async function GET(req) {
  const authHeader = req.headers.get('x-admin-password') || '';
  const adminPw = process.env.ADMIN_PASSWORD || 'admin1234';
  if (authHeader !== adminPw) {
    return NextResponse.json({ error: '인증 필요' }, { status: 401 });
  }

  try {
    const { rows: stats } = await query(`
      SELECT
        (SELECT COUNT(*) FROM documents) AS documents,
        (SELECT COUNT(*) FROM chunks) AS chunks,
        (SELECT COUNT(*) FROM chunks WHERE embedding IS NOT NULL) AS embedded,
        (SELECT COUNT(DISTINCT session_id) FROM chat_sessions) AS sessions,
        (SELECT COUNT(*) FROM chat_sessions WHERE role = 'user') AS questions
    `);
    return NextResponse.json({ ok: true, stats: stats[0] });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
