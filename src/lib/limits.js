// 채팅 메시지/history 길이 상한을 한 곳에 모아둔다. route.js(요청 검증)와
// DB 저장 양쪽이 서로 다른 값을 따로 들고 있으면 어긋나기 쉬우므로 하나만 둔다.
export const MAX_MESSAGE_LENGTH = 2000; // 사용자가 지금 입력하는 메시지
// LLM 응답은 max_tokens 예산이 있어도 토큰당 문자 수가 고정이 아니라서(공백·반복
// 패턴은 토큰당 더 많은 문자를 담을 수 있음) "이 정도면 안 넘겠지"로는 못 보장한다.
// 그래서 DB에 저장하기 직전에 실제로 이 길이를 넘는지 확인해서 직접 잘라
// 이 상한을 추정이 아니라 보장으로 만든다.
export const MAX_HISTORY_ITEM_LENGTH = 8000;
export const MAX_HISTORY_LENGTH = 40;

// search 모드 답변은 문서 발췌 원문이라 대화 기록·피드백에 복사하지 않는다
// (문서를 지워도 사본이 남는 것을 막는다).
export const EXCERPT_ANSWER_PREFIX = '📄 관련 규정에서';
export const EXCERPT_PLACEHOLDER = '📄 관련 규정 발췌 답변(원문은 저장하지 않음)';

export function storableAnswer(answer) {
  return answer.startsWith(EXCERPT_ANSWER_PREFIX) ? EXCERPT_PLACEHOLDER : truncateToLimit(answer);
}

/**
 * text.slice(0, maxLength)는 JS 문자열이 UTF-16이라 서로게이트 쌍(이모지 등)의
 * 정확히 가운데를 자를 수 있다 — 그 결과(짝 잃은 상위 서로게이트)는 JSON/SSE로
 * 직렬화되거나 화면에 표시될 때 깨진 문자(U+FFFD 등)로 나타난다. 자르는 경계의
 * 마지막 코드 유닛이 상위 서로게이트면 한 유닛 덜 자른다.
 */
export function truncateToLimit(text, maxLength = MAX_HISTORY_ITEM_LENGTH) {
  if (text.length <= maxLength) return text;
  let end = maxLength;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end -= 1;
  return text.slice(0, end);
}
