import { searchChunks, generateAnswer } from '@/lib/ai';
import { query } from '@/lib/db';

export const runtime = 'nodejs';

export async function POST(req) {
  try {
    const { message, sessionId, history = [] } = await req.json();

    if (!message?.trim()) {
      return new Response(JSON.stringify({ error: '질문을 입력해주세요' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // 세션 기록 저장
    if (sessionId) {
      await query(
        `INSERT INTO chat_sessions (session_id, role, content)
         VALUES ($1, 'user', $2)
         ON CONFLICT DO NOTHING`,
        [sessionId, message],
      ).catch(() => {});
    }

    // 관련 청크 검색
    const chunks = await searchChunks(message.trim(), 5);

    // SSE 스트리밍 응답
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data) => {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
        };

        try {
          let fullAnswer = '';
          const result = await generateAnswer(message.trim(), chunks, (token) => {
            fullAnswer += token;
            send({ type: 'token', token });
          }, history);

          send({
            type: 'done',
            sources: result.sources || [],
            mode: result.mode || process.env.AI_MODE || 'search',
          });

          // 어시스턴트 응답 저장
          if (sessionId && fullAnswer) {
            await query(
              `INSERT INTO chat_sessions (session_id, role, content)
               VALUES ($1, 'assistant', $2)`,
              [sessionId, fullAnswer],
            ).catch(() => {});
          }
        } catch (e) {
          send({ type: 'error', error: e.message });
        } finally {
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      },
    });
  } catch (e) {
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
}
