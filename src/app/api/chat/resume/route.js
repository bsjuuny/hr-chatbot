import { getStream } from '@/lib/streamStore';
import { sseEvent, sseComment, safeController } from '@/lib/sse';
import { requireChatAuth } from '@/lib/chatAuth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// 같은 requestId를 아는 클라이언트가 resume을 무한정 열어 리스너를 계속 쌓는 걸
// 막는다 — 정상적인 재연결·다중 탭 정도는 넉넉히 감당하고, 그 이상은 거부한다.
const MAX_SUBSCRIBERS_PER_STREAM = 5;

export async function GET(req) {
  const unauthorized = requireChatAuth(req);
  if (unauthorized) return unauthorized;

  const requestId = new URL(req.url).searchParams.get('requestId');
  if (!requestId) {
    return Response.json({ error: 'requestId가 필요해요' }, { status: 400 });
  }

  const entry = getStream(requestId);
  if (!entry) {
    return Response.json(
      { error: '이어받을 응답이 없어요. 시간이 지났거나 존재하지 않는 요청이에요.' },
      { status: 404 },
    );
  }

  if (!entry.done) {
    entry.subscriberCount = entry.subscriberCount || 0;
    if (entry.subscriberCount >= MAX_SUBSCRIBERS_PER_STREAM) {
      return Response.json({ error: '이 응답에 대한 재개 연결이 너무 많아요' }, { status: 429 });
    }
    entry.subscriberCount += 1;
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const safe = safeController(controller);

      // 지금까지 쌓인 조각부터 먼저 흘려보내 "따라잡기"
      for (const chunk of entry.chunks) {
        safe.enqueue(encoder.encode(sseEvent('token', { token: chunk })));
      }

      if (entry.done) {
        safe.enqueue(
          entry.error
            ? encoder.encode(sseEvent('error', { error: entry.error }))
            : encoder.encode(sseEvent('done', entry.result)),
        );
        safe.close();
        return;
      }

      // 아직 진행 중이면 새로 도착하는 조각을 계속 이어받는다.
      const heartbeat = setInterval(() => {
        safe.enqueue(encoder.encode(sseComment()));
      }, 15_000);

      let cleaned = false;
      const onChunk = (token) => safe.enqueue(encoder.encode(sseEvent('token', { token })));
      const onDone = (result) => {
        safe.enqueue(encoder.encode(sseEvent('done', result)));
        safe.close();
        cleanup();
      };
      const onFail = (message) => {
        safe.enqueue(encoder.encode(sseEvent('error', { error: message })));
        safe.close();
        cleanup();
      };
      cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        clearInterval(heartbeat);
        entry.emitter.off('chunk', onChunk);
        entry.emitter.off('done', onDone);
        entry.emitter.off('fail', onFail);
        entry.subscriberCount = Math.max(0, (entry.subscriberCount || 1) - 1);
      };
      entry.emitter.on('chunk', onChunk);
      entry.emitter.on('done', onDone);
      entry.emitter.on('fail', onFail);
    },
    cancel() {
      // 이 재개 연결이 끊기면 리스너를 정리한다 — 원본 스토어(entry)는 그대로 유지되어
      // 창 안에서 또 재개할 수 있다.
      cleanup();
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
