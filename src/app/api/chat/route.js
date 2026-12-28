import { searchChunks, generateAnswer } from '@/lib/ai';
import { query } from '@/lib/db';
import { checkRateLimit } from '@/lib/rateLimit';
import { clientIp } from '@/lib/clientIp';
import { createStream, appendChunk, finishStream, failStream, dropStream } from '@/lib/streamStore';
import { sseEvent, sseComment, safeController } from '@/lib/sse';
import { readBodyWithLimit } from '@/lib/readBody';
import { requireChatAuth } from '@/lib/chatAuth';
import { MAX_MESSAGE_LENGTH, MAX_HISTORY_ITEM_LENGTH, MAX_HISTORY_LENGTH, storableAnswer } from '@/lib/limits';
import { maybePurge } from '@/lib/retention';
import { verifiedHistory } from '@/lib/history';
import { ownerHash } from '@/lib/owner';
import { schemaError } from '@/lib/schema';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RATE_LIMIT_MESSAGES = {
  ip: '요청이 너무 많아요. 잠시 후 다시 시도해주세요.',
  daily: '오늘 사용 가능한 대화 횟수를 모두 사용했어요. 관리자에게 문의해주세요.',
};

// 메시지(2000자) + history 40개(각 최대 8000자) 최악의 경우 322,000자다. JSON은
// 제어 문자를 6자리 유니코드 이스케이프로 표현할 수 있어 멀티바이트 UTF-8(최대
// 3바이트)보다 더 커질 수 있다 — 322,000 x 6 = 1,932,000바이트. 여유를 두고 2.2MB.
const MAX_BODY_BYTES = 2_200_000;

// 클라이언트(page.jsx)는 crypto.randomUUID() 계열(uuid v4)로 생성한다 — 형식을
// 강제하면 임의 길이 문자열을 Map 키로 심어 메모리를 잡아먹는 걸 막을 수 있다.
const REQUEST_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// streamStore의 MAX_CONCURRENT_STREAMS는 본문을 다 읽고 파싱한 뒤 createStream()을
// 호출해야 비로소 적용된다 — 즉 "본문을 읽는 중"인 요청은 스트림 슬롯을 전혀
// 소비하지 않는다. 그래서 "본문을 읽는 중"인 요청 수 자체에 별도의 상한을 둔다.
let inFlightBodyReads = 0;
const MAX_CONCURRENT_BODY_READS = 200;
const BODY_READ_TIMEOUT_MS = 30_000;

function isValidHistory(history) {
  if (!Array.isArray(history) || history.length > MAX_HISTORY_LENGTH) return false;
  return history.every(
    (item) =>
      item &&
      (item.role === 'user' || item.role === 'bot') &&
      typeof item.content === 'string' &&
      item.content.length <= MAX_HISTORY_ITEM_LENGTH,
  );
}

export async function POST(req) {
  const unauthorized = requireChatAuth(req);
  if (unauthorized) return unauthorized;

  if (inFlightBodyReads >= MAX_CONCURRENT_BODY_READS) {
    return Response.json({ error: '서버가 바빠요. 잠시 후 다시 시도해주세요.' }, { status: 503 });
  }

  let message, sessionId, history, requestId, deleteToken;
  inFlightBodyReads += 1;
  try {
    try {
      const bodyText = await readBodyWithLimit(req, MAX_BODY_BYTES, BODY_READ_TIMEOUT_MS);
      ({ message, sessionId, history = [], requestId, deleteToken } = JSON.parse(bodyText));
    } catch (err) {
      if (err?.tooLarge) {
        return Response.json({ error: '요청이 너무 커요' }, { status: 413 });
      }
      if (err?.timedOut) {
        return Response.json({ error: '요청이 너무 오래 걸려서 취소됐어요' }, { status: 408 });
      }
      return Response.json({ error: '잘못된 요청이에요' }, { status: 400 });
    }
  } finally {
    inFlightBodyReads -= 1;
  }

  if (typeof message !== 'string' || !message.trim()) {
    return Response.json({ error: '질문을 입력해주세요' }, { status: 400 });
  }
  if (message.length > MAX_MESSAGE_LENGTH) {
    return Response.json({ error: '질문이 너무 길어요' }, { status: 400 });
  }
  if (!isValidHistory(history)) {
    return Response.json({ error: '잘못된 요청이에요' }, { status: 400 });
  }
  if (typeof requestId !== 'string' || !REQUEST_ID_PATTERN.test(requestId)) {
    return Response.json({ error: 'requestId가 필요해요' }, { status: 400 });
  }

  const outdated = await schemaError();
  if (outdated) return outdated;

  // 중복 요청인지 먼저 확인 — 순서를 바꾸면(할당량 체크를 먼저 하면) 같은
  // requestId로 반복 요청하는 것만으로 실제 생성 없이 할당량이 소진된다.
  const streamEntry = createStream(requestId);
  if (!streamEntry) {
    return Response.json({ error: '이미 처리 중인 요청이거나 서버가 바빠요' }, { status: 409 });
  }

  const limit = checkRateLimit(clientIp(req));
  if (!limit.allowed) {
    // SSE를 시작한 적이 없어서 재개(resume)할 것도 없으므로 즉시 완전히 지운다.
    dropStream(requestId);
    return Response.json({ error: RATE_LIMIT_MESSAGES[limit.reason] }, { status: 429 });
  }

  const trimmedMessage = message.trim();
  maybePurge();
  // 화면이 보낸 봇 발화는 서버에 저장된 것만 인정한다(이번 질문을 저장하기 전에 확인).
  const safeHistory = await verifiedHistory(sessionId, history);

  const owner = ownerHash(deleteToken);
  if (sessionId) {
    await query(
      `INSERT INTO chat_sessions (session_id, role, content, owner_hash)
       VALUES ($1, 'user', $2, $3)
       ON CONFLICT DO NOTHING`,
      [sessionId, trimmedMessage, owner],
    ).catch((e) => console.error('[chat] 기록 저장 실패:', e.code || e.name));
  }

  const encoder = new TextEncoder();
  let heartbeat = null;

  const stream = new ReadableStream({
    start(controller) {
      const safe = safeController(controller);

      // AI_MODE에 따라 답변이 여러 라운드에 걸쳐 늦게 나올 수 있어서, 리버스 프록시가
      // idle timeout으로 연결을 끊지 않도록 내용과 무관하게 주기적으로 흘려보낸다.
      heartbeat = setInterval(() => {
        safe.enqueue(encoder.encode(sseComment()));
      }, 15_000);

      const onToken = (token) => {
        // entry가 이미 다른 사유(stale 타임아웃 등)로 끝났으면 이후 토큰은 버린다.
        if (!appendChunk(streamEntry, token)) return;
        safe.enqueue(encoder.encode(sseEvent('token', { token })));
      };

      (async () => {
        try {
          const chunks = await searchChunks(trimmedMessage, 5);
          const result = await generateAnswer(trimmedMessage, chunks, onToken, safeHistory);

          // AI_MODE=search처럼 토큰 스트리밍 없이 answer를 한 번에 반환하는
          // 어댑터를 위한 보정 — 지금까지 흘려보낸 토큰이 하나도 없으면 전체
          // 답변을 토큰 하나로 흘려보낸다(안 그러면 화면에 아무 내용도 안 뜬다).
          if (streamEntry.chunks.length === 0 && result.answer) {
            onToken(result.answer);
          }

          clearInterval(heartbeat);
          const donePayload = { sources: result.sources || [], mode: result.mode || process.env.AI_MODE || 'search' };
          if (finishStream(streamEntry, donePayload)) {
            safe.enqueue(encoder.encode(sseEvent('done', donePayload)));
          } else {
            safe.enqueue(
              encoder.encode(sseEvent('error', { error: streamEntry.error || '요청이 이미 종료됐어요' })),
            );
          }
          safe.close();

          const fullAnswer = streamEntry.chunks.join('');
          if (sessionId && fullAnswer) {
            await query(
              `INSERT INTO chat_sessions (session_id, role, content, source_document_ids, owner_hash)
               VALUES ($1, 'assistant', $2, $3::uuid[], $4)`,
              // 문서를 삭제할 때 이 답변도 지울 수 있게 근거 문서를 남긴다.
              [sessionId, storableAnswer(fullAnswer), [...new Set(chunks.map((c) => c.document_id).filter(Boolean))], owner],
            ).catch((e) => console.error('[chat] 기록 저장 실패:', e.code || e.name));
          }
        } catch (err) {
          clearInterval(heartbeat);
          // 어댑터 오류 원문(외부 API 응답 본문 등)은 서버 로그에만 남기고 클라이언트엔 일반 문구만.
          console.error('[chat] 답변 생성 실패:', err);
          const genericMsg = '답변 생성 중 오류가 발생했어요. 잠시 후 다시 시도해주세요.';
          const msg = failStream(streamEntry, genericMsg) ? genericMsg : streamEntry.error || genericMsg;
          safe.enqueue(encoder.encode(sseEvent('error', { error: msg })));
          safe.close();
        }
      })();
    },
    cancel() {
      clearInterval(heartbeat);
      // 클라이언트가 연결을 끊음 - 위 생성 작업은 계속 실행 중이므로 조용히 둔다.
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    },
  });
}
