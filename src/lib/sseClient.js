/**
 * fetch()로 받은 text/event-stream 응답을 읽어 event/data 쌍으로 파싱한다.
 * EventSource는 POST 바디를 못 보내서 못 쓰고, 직접 읽는다.
 */
export async function consumeSSE(response, { onToken, onDone, onError }) {
  if (!response.body) throw new Error('스트리밍을 지원하지 않는 응답이에요');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let reachedTerminal = false;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split('\n\n');
    buffer = events.pop();
    for (const raw of events) {
      if (!raw.trim()) continue;
      const lines = raw.split('\n');
      const eventLine = lines.find((l) => l.startsWith('event:'));
      const dataLine = lines.find((l) => l.startsWith('data:'));
      if (!eventLine || !dataLine) continue;

      const type = eventLine.slice(6).trim();
      const data = JSON.parse(dataLine.slice(5).trim());
      if (type === 'token') {
        onToken?.(data.token);
      } else if (type === 'done') {
        reachedTerminal = true;
        onDone?.(data);
      } else if (type === 'error') {
        reachedTerminal = true;
        onError?.(data.error);
      }
    }
  }

  // 프록시 타임아웃 등으로 done/error 없이 연결만 끊기면(정상적인 EOF로 보임) 호출부가
  // 영원히 로딩 상태로 남는다 — 이 경우를 실패로 취급해서 재개를 트리거해야 한다.
  if (!reachedTerminal) {
    throw new Error('스트림이 완료 신호 없이 끊겼어요');
  }
}
