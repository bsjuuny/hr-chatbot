export function sseEvent(type, data) {
  return `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
}

// SSE 스펙에서 ':'로 시작하는 줄은 주석으로 취급돼 파서가 무시한다(sseClient.js도
// event:/data: 둘 다 없으면 그냥 건너뜀) — 실제 내용이 없을 때도 최소한의 바이트를
// 흘려보내, 리버스 프록시(nginx 등)의 idle timeout이 "이 연결은 죽었다"고 오판해
// 끊는 걸 막는다.
export function sseComment(text = 'heartbeat') {
  return `: ${text}\n\n`;
}

/**
 * ReadableStream 컨트롤러에 안전하게 쓰기 위한 래퍼. 클라이언트가 연결을 끊으면
 * enqueue가 실패할 수 있는데, 그렇다고 생성 자체를 멈추면 안 된다(재개 기능의 핵심) —
 * 실패하면 그 이후 쓰기는 조용히 무시하고 계속 진행한다.
 */
export function safeController(controller) {
  let closed = false;
  return {
    enqueue(chunk) {
      if (closed) return;
      try {
        controller.enqueue(chunk);
      } catch {
        closed = true;
      }
    },
    close() {
      if (closed) return;
      try {
        controller.close();
      } catch {
        // already closed - ignore
      }
      closed = true;
    },
  };
}
