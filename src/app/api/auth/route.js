import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/clientIp';
import { readBodyWithLimit } from '@/lib/readBody';
import { chatPassword, createChatToken, chatCookieHeader } from '@/lib/chatAuth';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 4_096;
const BODY_READ_TIMEOUT_MS = 10_000;

// 무차별 대입 방지 — 관리자 로그인과 별개의, 채팅 접근 비밀번호용 시도 제한.
const attempts = new Map(); // ip -> { count, resetAt }
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;

function tooManyAttempts(ip) {
  const now = Date.now();
  const rec = attempts.get(ip);
  if (!rec || now > rec.resetAt) {
    attempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  rec.count += 1;
  return rec.count > MAX_ATTEMPTS;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of attempts) {
    if (now > rec.resetAt) attempts.delete(ip);
  }
}, WINDOW_MS).unref();

function timingSafeEquals(input, expected) {
  const a = Buffer.from(String(input ?? ''));
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function POST(req) {
  const expected = chatPassword();
  if (!expected) return NextResponse.json({ ok: true });

  if (tooManyAttempts(clientIp(req))) {
    return NextResponse.json({ error: '시도가 너무 많아요. 잠시 후 다시 시도해주세요.' }, { status: 429 });
  }

  let password;
  try {
    const bodyText = await readBodyWithLimit(req, MAX_BODY_BYTES, BODY_READ_TIMEOUT_MS);
    ({ password } = JSON.parse(bodyText));
  } catch {
    password = undefined;
  }

  if (!timingSafeEquals(password, expected)) {
    return NextResponse.json({ error: '비밀번호가 틀립니다' }, { status: 401 });
  }
  // 채팅 API가 서버 측에서 검증할 httpOnly 쿠키를 내려준다(src/lib/chatAuth.js).
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', chatCookieHeader(createChatToken()));
  return res;
}
