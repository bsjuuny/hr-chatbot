import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { clientIp } from '@/lib/clientIp';
import { readBodyWithLimit } from '@/lib/readBody';
import { chatPassword, createChatToken, chatCookieHeader, publicChatBlocked } from '@/lib/chatAuth';

export const runtime = 'nodejs';

const MAX_BODY_BYTES = 4_096;
const BODY_READ_TIMEOUT_MS = 10_000;

// 무차별 대입 방지 — 관리자 로그인과 별개의, 채팅 접근 비밀번호용 시도 제한.
const attempts = new Map(); // ip -> { count, resetAt }
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 20;
// IP와 무관한 전역 상한. 주소를 바꿔 가며 시도해도 이 이상은 확인하지 않는다.
const MAX_GLOBAL_ATTEMPTS = 100;
const GLOBAL_KEY = Symbol('global');

function bucket(key) {
  const now = Date.now();
  let rec = attempts.get(key);
  if (!rec || now > rec.resetAt) {
    rec = { count: 0, resetAt: now + WINDOW_MS };
    attempts.set(key, rec);
  }
  return rec;
}

// 실패한 시도만 남긴다. 먼저 세고 성공하면 되돌려 동시 요청이 상한을 넘지 못하게 한다.
function takeAttempt(ip) {
  const records = [bucket(ip), bucket(GLOBAL_KEY)];
  if (records[0].count >= MAX_ATTEMPTS || records[1].count >= MAX_GLOBAL_ATTEMPTS) return null;
  records.forEach((rec) => { rec.count += 1; });
  return () => records.forEach((rec) => { rec.count -= 1; });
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
  const blocked = publicChatBlocked();
  if (blocked) return blocked;
  if (!expected) return NextResponse.json({ ok: true });

  const release = takeAttempt(clientIp(req));
  if (!release) {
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
  release();
  // 채팅 API가 서버 측에서 검증할 httpOnly 쿠키를 내려준다(src/lib/chatAuth.js).
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', chatCookieHeader(createChatToken()));
  return res;
}
