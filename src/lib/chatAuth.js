import crypto from 'node:crypto';

/**
 * 채팅 접근 비밀번호(CHAT_PASSWORD) 서버 측 강제.
 *
 * /api/auth가 비밀번호 확인에 성공하면 httpOnly 쿠키를 내려주고, 채팅 API
 * (/api/chat, /api/chat/resume, /api/feedback)는 그 쿠키를 검증한다. UI의
 * sessionStorage 플래그만으로는 API가 보호되지 않기 때문이다.
 *
 * 쿠키는 "만료시각.HMAC" 형태의 무상태 토큰이다 — 관리자 세션(adminAuth.js)과 달리
 * 메모리에 보관하지 않으므로 서버 재시작 후에도 유효하고, HMAC 키를 CHAT_PASSWORD
 * 에서 유도하므로 비밀번호를 바꾸면 기존 쿠키는 전부 무효가 된다.
 *
 * CHAT_PASSWORD가 비어 있으면 어떤 검사도 하지 않는다(기존과 동일하게 공개).
 */

export const CHAT_COOKIE = 'hr_chat_auth';
const CHAT_TTL_SECONDS = 12 * 60 * 60; // 12시간

export function chatPassword() {
  return process.env.CHAT_PASSWORD || '';
}

export function isChatPasswordEnabled() {
  return Boolean(chatPassword());
}

function sign(expiresAt, password) {
  return crypto
    .createHmac('sha256', `hr-chat-auth:${password}`)
    .update(String(expiresAt))
    .digest('hex');
}

export function createChatToken() {
  const expiresAt = Math.floor(Date.now() / 1000) + CHAT_TTL_SECONDS;
  return `${expiresAt}.${sign(expiresAt, chatPassword())}`;
}

function verifyChatToken(token) {
  const password = chatPassword();
  if (!password || !token) return false;
  const [expStr, mac] = String(token).split('.');
  const expiresAt = Number(expStr);
  if (!Number.isInteger(expiresAt) || !mac) return false;
  if (Math.floor(Date.now() / 1000) > expiresAt) return false;
  const expected = Buffer.from(sign(expiresAt, password));
  const actual = Buffer.from(mac);
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export function chatCookieHeader(token, maxAgeSeconds = CHAT_TTL_SECONDS) {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${CHAT_COOKIE}=${token}; HttpOnly; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Strict${secure}`;
}

function chatTokenFrom(req) {
  const cookie = req.headers.get('cookie') || '';
  const match = cookie.match(new RegExp(`(?:^|;\\s*)${CHAT_COOKIE}=([^;]+)`));
  return match?.[1];
}

/**
 * CHAT_PASSWORD가 설정돼 있는데 유효한 쿠키가 없으면 401 Response를, 통과면 null을
 * 반환한다. code: 'CHAT_AUTH_REQUIRED'로 UI가 비밀번호 화면으로 되돌아가게 한다.
 */
export function requireChatAuth(req) {
  if (!isChatPasswordEnabled()) return null;
  if (verifyChatToken(chatTokenFrom(req))) return null;
  return Response.json(
    { error: '접근 비밀번호 인증이 필요해요', code: 'CHAT_AUTH_REQUIRED' },
    { status: 401 },
  );
}
