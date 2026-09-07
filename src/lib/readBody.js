// Content-Length만 보면 청크 전송 인코딩이나 헤더를 생략한 요청으로 쉽게
// 우회된다 — 실제 스트림을 바이트 단위로 세면서 읽어야 확실히 막힌다.
// 인증 없이 노출된 POST 엔드포인트라면 전부 이걸로 본문을 읽어야 한다.
//
// timeoutMs가 필요한 이유: 이 함수를 부르는 쪽(route.js)은 보통 "본문을 읽는 중"인
// 요청 수 자체에 동시 실행 상한을 걸어둔다. 클라이언트가 본문을 끝내지 않고
// 연결만 계속 열어두면(고의로든 아니든) reader.read()가 영원히 안 끝나서 그
// 상한 슬롯을 영구히 붙잡는다 — 공격자는 데이터를 계속 보낼 필요도 없이 연결만
// 열어두면 되므로, timeout 없이는 상한 슬롯 수만큼만 연결을 열고 침묵하는 것으로
// 서비스 전체를 영구히 막을 수 있다.
export async function readBodyWithLimit(req, maxBytes, timeoutMs) {
  const reader = req.body?.getReader();
  if (!reader) return '';
  const chunks = [];
  let total = 0;
  let timedOut = false;
  const timer = timeoutMs
    ? setTimeout(() => {
        timedOut = true;
        reader.cancel().catch(() => {});
      }, timeoutMs)
    : null;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        // await 하지 않는다 — cancel()의 내부 취소 promise가 영영 안 끝나는
        // 구현이면(스트림 구현에 따라 다름) 여기서 영원히 막혀 timeout 백업조차
        // 못 미친다. 이미 이 요청을 포기하기로 했으니 취소가 실제로 끝나는 걸
        // 기다릴 이유가 없다 — 그냥 시작시키고(백그라운드에서 정리되게 두고)
        // 바로 우리 쪽 에러로 넘어간다.
        reader.cancel().catch(() => {});
        const err = new Error('본문이 너무 커요');
        err.tooLarge = true;
        throw err;
      }
      chunks.push(value);
    }
  } catch (err) {
    // reader.cancel()이 pending read()를 즉시 리졸브시키는지 거부시키는지는
    // 구현에 따라 다를 수 있어서 두 경우 다 다룬다 — 아래 finally 이후의
    // timedOut 체크가 리졸브되는 경우를, 여기 catch가 거부되는 경우를 잡는다.
    if (timedOut) {
      const timeoutErr = new Error('본문을 읽는 데 시간이 너무 오래 걸려요');
      timeoutErr.timedOut = true;
      throw timeoutErr;
    }
    throw err;
  } finally {
    if (timer) clearTimeout(timer);
  }

  if (timedOut) {
    const err = new Error('본문을 읽는 데 시간이 너무 오래 걸려요');
    err.timedOut = true;
    throw err;
  }

  const buffer = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(buffer);
}
