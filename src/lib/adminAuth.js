import crypto from 'node:crypto';

/**
 * 관리자 페이지 인증. 세션 토큰은 메모리에만 보관한다 — 서버 재시작 시
 * 로그아웃되는 정도는 감수할 만한 트레이드오프다(사용자 데이터가 아니라
 * 관리자 세션일 뿐이고, 재시작마다 이 정도 재로그인은 문제되지 않는다).
 */

export const SESSION_COOKIE = 'hr_admin_session';
const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12시간

const sessions = new Map(); // token -> expiresAt

export function isAdminConfigured() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

export function verifyPassword(password) {
  const expected = process.env.ADMIN_PASSWORD || '';
  // ADMIN_PASSWORD가 설정되지 않았으면 절대 통과시키지 않는다(기본 비밀번호 없음).
  if (!expected) return false;
  const input = Buffer.from(String(password ?? ''));
  const target = Buffer.from(expected);
  if (input.length !== target.length) return false;
  return crypto.timingSafeEqual(input, target);
}

export function createSession() {
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, Date.now() + SESSION_TTL_MS);
  return token;
}

export function verifySession(token) {
  if (!token) return false;
  const expiresAt = sessions.get(token);
  if (!expiresAt || Date.now() > expiresAt) {
    sessions.delete(token);
    return false;
  }
  return true;
}

export function destroySession(token) {
  if (token) sessions.delete(token);
}

// verifySession()은 그 토큰이 다시 조회될 때만 만료를 지운다 — 로그아웃 없이 쿠키가
// 자연 만료되면(브라우저 종료 등) 그 토큰은 다시 조회되지 않아 Map에 영구히 남는다.
// 재로그인이 반복되면 서버 수명 동안 계속 쌓이므로 주기적으로 쓸어낸다.
setInterval(() => {
  const now = Date.now();
  for (const [token, expiresAt] of sessions) {
    if (now > expiresAt) sessions.delete(token);
  }
}, 60 * 60 * 1000).unref();

export function sessionTokenFrom(req) {
  const cookie = req.headers.get('cookie') || '';
  // 앞에 경계(문자열 시작 또는 "; ")를 요구한다 — 안 그러면 "xxx_hr_admin_session=..."처럼
  // 이름이 우연히 SESSION_COOKIE로 끝나는 다른 쿠키까지 매칭될 수 있다.
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return match?.[1];
}
