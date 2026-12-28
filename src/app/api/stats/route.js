import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { verifySession, sessionTokenFrom } from '@/lib/adminAuth';
import { maskText } from '@/lib/pii-guard.mjs';

export async function GET(req) {
  if (!verifySession(sessionTokenFrom(req))) {
    return NextResponse.json({ error: '인증 필요' }, { status: 401 });
  }

  try {
    // 일별 질문수 (최근 14일)
    const { rows: daily } = await query(`
      SELECT
        date_trunc('day', created_at AT TIME ZONE 'Asia/Seoul')::date AS day,
        COUNT(*) AS cnt
      FROM chat_sessions
      WHERE role = 'user'
        AND created_at >= NOW() - INTERVAL '14 days'
      GROUP BY 1 ORDER BY 1
    `);

    // 인기 질문 TOP 10
    const { rows: topQ } = await query(`
      SELECT content, COUNT(*) AS cnt
      FROM chat_sessions
      WHERE role = 'user'
        AND created_at >= NOW() - INTERVAL '30 days'
      GROUP BY content
      ORDER BY cnt DESC
      LIMIT 10
    `);

    // 피드백 통계
    const { rows: fbStats } = await query(`
      SELECT
        COUNT(*) FILTER (WHERE rating = 1)  AS good,
        COUNT(*) FILTER (WHERE rating = -1) AS bad,
        COUNT(*) AS total
      FROM feedback
      WHERE created_at >= NOW() - INTERVAL '30 days'
    `);

    // 미응답 비율 (답변에 "찾지 못했습니다" 포함)
    const { rows: noMatch } = await query(`
      SELECT COUNT(*) AS cnt
      FROM chat_sessions
      WHERE role = 'assistant'
        AND content LIKE '%찾지 못했습니다%'
        AND created_at >= NOW() - INTERVAL '30 days'
    `);

    // 총 세션 수
    const { rows: sessions } = await query(`
      SELECT COUNT(DISTINCT session_id) AS cnt FROM chat_sessions
    `);

    return NextResponse.json({
      ok: true,
      daily,
      // 질문 원문에 적힌 연락처·번호는 가려서 보여준다.
      topQuestions: topQ.map((q) => ({ ...q, content: maskText(q.content) })),
      feedback: fbStats[0] || { good: 0, bad: 0, total: 0 },
      noMatchCount: Number(noMatch[0]?.cnt || 0),
      totalSessions: Number(sessions[0]?.cnt || 0),
    });
  } catch (e) {
    console.error('[stats]', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
