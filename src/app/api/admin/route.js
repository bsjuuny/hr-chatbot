import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import {
  isAdminConfigured,
  verifyPassword,
  createSession,
  verifySession,
  destroySession,
  sessionTokenFrom,
  SESSION_COOKIE,
} from '@/lib/adminAuth';
import { clientIp } from '@/lib/clientIp';
import { readBodyWithLimit } from '@/lib/readBody';
import { audit, auditBlocked } from '@/lib/audit';

export const runtime = 'nodejs';

// 로그인 폼은 비밀번호 하나뿐이라 실제 필요량은 수십 바이트지만, 여유를 두고
// 4KB로 잡는다 — 인증 없이 노출된 엔드포인트라 본문 크기 상한이 꼭 필요하다.
const MAX_LOGIN_BODY_BYTES = 4_096;
const LOGIN_BODY_READ_TIMEOUT_MS = 10_000;

// 무차별 대입 방지용 IP별 시도 횟수 제한.
const attempts = new Map(); // ip -> { count, resetAt }
const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 10;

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

// clientIp()는 신뢰할 수 있는 리버스 프록시가 X-Forwarded-For를 덮어쓴다는 전제가
// 있어야 믿을 수 있다 — 그 전제가 없으면 공격자가 헤더값을 바꿔가며 위 IP별 제한을
// 우회할 수 있으므로, IP와 무관한 전역 상한도 별도로 둔다. 관리자 비밀번호는 이 앱
// 에서 가장 민감한 자격증명이라 이중 방어가 필요하다.
const GLOBAL_WINDOW_MS = 15 * 60 * 1000;
const MAX_GLOBAL_ATTEMPTS = 50; // 정상적인 관리자 한 명이 15분 안에 50번 틀릴 일은 없다
let globalAttempts = { count: 0, resetAt: Date.now() + GLOBAL_WINDOW_MS };

function tooManyGlobalAttempts() {
  const now = Date.now();
  if (now > globalAttempts.resetAt) {
    globalAttempts = { count: 1, resetAt: now + GLOBAL_WINDOW_MS };
    return false;
  }
  globalAttempts.count += 1;
  return globalAttempts.count > MAX_GLOBAL_ATTEMPTS;
}

setInterval(() => {
  const now = Date.now();
  for (const [ip, rec] of attempts) {
    if (now > rec.resetAt) attempts.delete(ip);
  }
}, WINDOW_MS).unref();

function sessionCookieHeader(token, maxAgeSeconds) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Strict${secure}`;
}

// 관리자 로그인 — 성공하면 httpOnly 세션 쿠키를 내려준다(비밀번호를 매 요청마다
// 클라이언트가 들고 다니며 재전송하지 않게 하기 위함).
export async function POST(req) {
  if (!isAdminConfigured()) {
    return NextResponse.json(
      { ok: false, error: 'ADMIN_PASSWORD가 설정되지 않았습니다. .env.local을 확인하세요.' },
      { status: 503 },
    );
  }

  const ip = clientIp(req);
  // 둘 다 항상 평가해서 카운터가 항상 같이 전진하게 한다(||로 단락시키면 IP별
  // 제한에 걸린 요청은 전역 카운터가 안 늘어남).
  const perIpBlocked = tooManyAttempts(ip);
  const globalBlocked = tooManyGlobalAttempts();
  if (perIpBlocked || globalBlocked) {
    await auditBlocked('admin_login_blocked', { ip, reason: globalBlocked ? 'global' : 'per_ip' });
    return NextResponse.json(
      { ok: false, error: '로그인 시도가 너무 많아요. 잠시 후 다시 시도해주세요.' },
      { status: 429 },
    );
  }

  let password;
  try {
    const bodyText = await readBodyWithLimit(req, MAX_LOGIN_BODY_BYTES, LOGIN_BODY_READ_TIMEOUT_MS);
    ({ password } = JSON.parse(bodyText));
  } catch {
    password = undefined;
  }

  if (!verifyPassword(password)) {
    await audit('admin_login_failed', { ip });
    return NextResponse.json({ ok: false, error: '비밀번호가 틀립니다' }, { status: 401 });
  }

  await audit('admin_login', { ip });
  const token = createSession();
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', sessionCookieHeader(token, 43200));
  return res;
}

// 로그아웃
export async function DELETE(req) {
  if (verifySession(sessionTokenFrom(req))) await audit('admin_logout', { ip: clientIp(req) });
  destroySession(sessionTokenFrom(req));
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', sessionCookieHeader('', 0));
  return res;
}

// 세션 확인 + 전체 요약 통계 (관리자 페이지 새로고침 시 자동 로그인 유지용)
export async function GET(req) {
  if (!verifySession(sessionTokenFrom(req))) {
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
    console.error('[admin]', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
