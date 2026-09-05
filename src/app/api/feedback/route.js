import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export async function POST(req) {
  try {
    const { sessionId, question, answer, rating } = await req.json();
    if (!question || !answer || ![1, -1].includes(rating)) {
      return NextResponse.json({ error: '잘못된 요청' }, { status: 400 });
    }
    await query(
      `INSERT INTO feedback (session_id, question, answer, rating)
       VALUES ($1, $2, $3, $4)`,
      [sessionId || null, question, answer, rating],
    );
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
