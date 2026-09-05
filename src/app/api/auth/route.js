import { NextResponse } from 'next/server';

export async function POST(req) {
  const { password } = await req.json().catch(() => ({}));
  const expected = process.env.CHAT_PASSWORD || '';
  if (!expected) return NextResponse.json({ ok: true });
  if (password === expected) return NextResponse.json({ ok: true });
  return NextResponse.json({ error: '비밀번호가 틀립니다' }, { status: 401 });
}
