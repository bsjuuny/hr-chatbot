import { EventEmitter } from 'node:events';

/**
 * 진행 중이거나 막 끝난 스트리밍 응답을 requestId로 찾아 이어받을 수 있게 메모리에
 * 잠깐 보관한다. 클라이언트 연결이 끊겨도 답변 생성 자체는 계속 진행되고(라우트
 * 핸들러가 req.signal에 안 묶여 있음), 여기 계속 쌓인다 — 재연결하면 지금까지
 * 쌓인 것부터 흘려보내고 이어서 실시간으로 따라잡는다.
 *
 * 이벤트 이름은 'chunk'/'done'/'fail'을 쓴다 — Node EventEmitter는 리스너가 하나도
 * 없는 상태에서 'error'를 emit하면 그 자리에서 예외를 던지는 특별 취급을 하는데,
 * 재개 구독자가 아직 없는 실패(가장 흔한 경우 — 클라이언트가 재연결하기도 전에
 * 답변 생성 자체가 실패)에서 이게 그대로 터져 route의 catch를 끊어버린다.
 *
 * 여러 인스턴스를 띄우면 인스턴스별로 따로 관리되므로(재개 요청이 다른 인스턴스로
 * 가면 못 찾음), 트래픽이 커지면 공유 저장소로 옮겨야 한다.
 */

export const RESUME_WINDOW_MS = 3 * 60 * 1000; // 응답 완료/중단 후 재개 가능한 시간(3분)
// 업스트림 호출(Ollama/Claude/OpenAI)이 응답 없이 멈추면 finishStream/failStream이
// 아예 호출되지 않아 entry.done이 계속 false로 남는다. 진행 중 entry를 TTL 대상에서
// 뺀 것과 맞물리면 이런 entry가 activeStreamCount() 슬롯을 영구히 붙잡아 결국 새
// 요청을 전부 막고, chunks 배열도 무한히 쌓일 수 있다. 정상 요청이 절대 도달하지
// 않을 만큼 넉넉한 여유를 두고, 이보다 오래 진행 중인 entry만 별도로 강제 정리한다.
const STALE_ACTIVE_TIMEOUT_MS = 10 * 60 * 1000;

const streams = new Map(); // requestId -> entry
// 캡을 하나만 두면 항상 우회 경로가 생긴다 — 그래서 서로 다른 두 가지를 각각 막는다.
// 1) MAX_CONCURRENT_STREAMS: 진행 중(!done)인 것만 세서, 실제 생성 호출이 동시에
//    몇 개나 도는지 제한한다(비용/GPU 자원 통제 목적).
// 2) MAX_TOTAL_ENTRIES: done 항목도 재개 창(3분) 동안은 Map에 남아있으므로, 이것까지
//    같이 안 세면 한 공격자가 매번 새 requestId로 즉시 거부되는 요청을 계속 보내는
//    것만으로 Map이 무제한 커질 수 있다(메모리 DoS) — 이건 활성 스트림 상한과는
//    별개 문제라 별도 카운터로 막는다.
const MAX_CONCURRENT_STREAMS = 2000;
const MAX_TOTAL_ENTRIES = 10_000;

function activeStreamCount() {
  let count = 0;
  for (const entry of streams.values()) {
    if (!entry.done) count += 1;
  }
  return count;
}

/** @returns 같은 id로 진행 중인 스트림이 있거나 상한을 넘으면 null(거부) */
export function createStream(requestId) {
  const existing = streams.get(requestId);
  if (existing && !existing.done) return null;
  // 전체 상한(O(1))을 활성 개수 스캔(O(n))보다 먼저 본다 — Map이 가득 찬 상태에서
  // 새 requestId가 반복 유입되면 어차피 이 체크에서 거부되므로, 매 요청마다
  // 최대 만 개 항목을 순회하는 비용을 지불할 필요가 없다.
  if (!existing && streams.size >= MAX_TOTAL_ENTRIES) return null;
  if (activeStreamCount() >= MAX_CONCURRENT_STREAMS) return null;

  const emitter = new EventEmitter();
  emitter.setMaxListeners(20);
  const now = Date.now();
  const entry = {
    emitter,
    controller: new AbortController(),
    chunks: [],
    done: false,
    error: null,
    result: null,
    startedAt: now,
    lastActivityAt: now,
    finishedAt: null,
  };
  streams.set(requestId, entry);
  return entry;
}

// rate limit 거부처럼 SSE를 시작조차 안 한(재개할 게 없는) 요청에 쓴다. failStream처럼
// 재개 창(3분) 동안 남겨두면, 매번 새 requestId로 거부되는 요청을 대량으로 보내는
// 것만으로 전체 항목 상한(MAX_TOTAL_ENTRIES)이 차서 다른 사용자가 막히는 DoS가
// 재발한다 — 이런 요청은 애초에 보관할 이유가 없으므로 즉시 완전히 지운다.
export function dropStream(requestId) {
  streams.delete(requestId);
}

// appendChunk/finishStream/failStream은 requestId 문자열이 아니라 createStream()이
// 돌려준 entry 객체 자체를 받는다 — stale 정리(아래 reap)가 오래 진행 중인 entry를
// 지운 뒤, 호출자가 같은 requestId를 재사용해 새 entry를 만들 수 있다. 그 상태에서
// 예전 producer의 콜백이 나중에 뒤늦게 도착하면, requestId로 다시 찾을 경우 자기
// 것이 아닌 새 entry를 건드려 두 응답이 섞이거나 새 요청이 조기 종료되는 문제가
// 생긴다. 객체 참조를 직접 쓰면 이미 맵에서 빠진 자신의(고아가 된) entry만 건드리게
// 되어 이 문제가 구조적으로 불가능해진다.
export function appendChunk(entry, text) {
  if (!entry || entry.done) return false;
  entry.chunks.push(text);
  entry.lastActivityAt = Date.now();
  entry.emitter.emit('chunk', text);
  return true;
}

export function finishStream(entry, result) {
  if (!entry || entry.done) return false;
  entry.done = true;
  entry.result = result;
  entry.finishedAt = Date.now();
  entry.emitter.emit('done', result);
  return true;
}

export function failStream(entry, message) {
  if (!entry || entry.done) return false;
  entry.done = true;
  entry.error = message;
  entry.finishedAt = Date.now();
  entry.emitter.emit('fail', message);
  return true;
}

export function touchStream(entry) {
  if (!entry || entry.done) return;
  entry.lastActivityAt = Date.now();
}

// 진행 중인데 STALE_ACTIVE_TIMEOUT_MS를 넘긴 entry는 업스트림이 멈춘 것으로 보고
// 강제로 실패 처리한다.
function expireStale(id, entry) {
  entry.done = true;
  entry.error = '응답이 너무 오래 걸려서 중단됐어요. 다시 시도해주세요.';
  entry.finishedAt = Date.now();
  entry.controller?.abort();
  entry.emitter.emit('fail', entry.error);
}

/** @returns Map에서 실제로 지워졌으면 true */
function reap(id, entry, now) {
  if (entry.done) {
    if (now - entry.finishedAt > RESUME_WINDOW_MS) {
      streams.delete(id);
      return true;
    }
    return false;
  }
  if (now - entry.lastActivityAt > STALE_ACTIVE_TIMEOUT_MS) {
    expireStale(id, entry);
  }
  return false;
}

/** @returns 만료됐거나 없으면 null */
export function getStream(requestId) {
  const entry = streams.get(requestId);
  if (!entry) return null;
  if (reap(requestId, entry, Date.now())) return null;
  return entry;
}

setInterval(() => {
  const now = Date.now();
  for (const [id, entry] of streams) {
    reap(id, entry, now);
  }
}, 60 * 1000).unref();
