import fs from 'node:fs';
import path from 'node:path';

/**
 * 사용량 제한. 별도 DB 없이 파일 기반으로 상태를 유지한다 — 순수 메모리였다면
 * 서버 재시작만으로 하루 카운트가 0으로 리셋되어 "하루 한도를 절대 넘지
 * 않는다"는 보장이 깨지므로, 재시작에도 살아남게 디스크에 저장한다.
 *
 * 두 제한의 성격이 다르다:
 * - dailyLimit(서버 전체 하루 메시지 수): IP 위조로 우회할 수 없는 절대 상한선.
 *   AI_MODE=claude/openai에서는 API 비용을, AI_MODE=ollama에서는 사내 GPU
 *   자원을 실제로 보호하는 건 이 값이다.
 * - perIpLimit(IP당 시간당 메시지 수): 신뢰할 수 있는 리버스 프록시가
 *   X-Forwarded-For를 덮어쓴다는 전제하에만 유효한 남용 완화 장치일 뿐,
 *   그 자체로는 스푸핑에 취약할 수 있다(clientIp.js 참고).
 *
 * 여러 인스턴스를 띄우면 인스턴스별로 따로 세므로, 트래픽이 커지면 공유
 * 저장소(Redis 등)로 옮겨야 한다.
 */

const STATE_PATH = path.join(process.cwd(), 'data', 'rate-limit-state.json');
const TMP_PATH = `${STATE_PATH}.tmp`;
const WINDOW_MS = 60 * 60 * 1000;

const DEFAULT_PER_IP_LIMIT = 30;
const DEFAULT_DAILY_LIMIT = 1000;

// 환경변수 오타로 NaN이 들어오면 "한도 도달"이 항상 false가 되어 절대 상한선이
// 조용히 사라지므로, 유효하지 않으면 안전한 기본값으로 대체한다.
function positiveIntOrDefault(value, fallback, name) {
  const parsed = Math.floor(Number(value));
  if (Number.isFinite(parsed) && parsed >= 1) return parsed;
  if (value !== undefined) {
    console.warn(`[rateLimit] ${name} 값이 잘못됐어요(${value}) — 기본값 ${fallback}을 사용합니다.`);
  }
  return fallback;
}

function defaultConfig() {
  return {
    perIpLimit: positiveIntOrDefault(
      process.env.CHAT_RATE_LIMIT_PER_IP,
      DEFAULT_PER_IP_LIMIT,
      'CHAT_RATE_LIMIT_PER_IP',
    ),
    dailyLimit: positiveIntOrDefault(process.env.CHAT_DAILY_LIMIT, DEFAULT_DAILY_LIMIT, 'CHAT_DAILY_LIMIT'),
  };
}

function startOfTomorrow() {
  const d = new Date();
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}

// IP는 신뢰할 수 없는 X-Forwarded-For에서 오므로 "__proto__"/"constructor" 같은
// 값을 보내는 요청이 있을 수 있다. 일반 {}는 그런 키에 상속 프로퍼티(함수 등)를
// 돌려줘서 뒤에서 .filter()를 호출하다 예외가 나므로, 프로토타입이 없는 객체를 쓴다.
function toNullProtoIpHits(source) {
  const out = Object.create(null);
  if (source && typeof source === 'object') {
    for (const key of Object.keys(source)) {
      if (Array.isArray(source[key])) out[key] = source[key];
    }
  }
  return out;
}

function loadState() {
  try {
    const parsed = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8'));
    const base = defaultConfig();
    return {
      config: {
        perIpLimit: positiveIntOrDefault(parsed.config?.perIpLimit, base.perIpLimit, 'perIpLimit(저장된 값)'),
        dailyLimit: positiveIntOrDefault(parsed.config?.dailyLimit, base.dailyLimit, 'dailyLimit(저장된 값)'),
      },
      dailyCount: Number(parsed.dailyCount) || 0,
      dailyResetAt: Number(parsed.dailyResetAt) || startOfTomorrow(),
      ipHits: toNullProtoIpHits(parsed.ipHits),
    };
  } catch {
    return {
      config: defaultConfig(),
      dailyCount: 0,
      dailyResetAt: startOfTomorrow(),
      ipHits: Object.create(null),
    };
  }
}

const state = loadState();

// writeFileSync 하나로도 대부분 안전하지만, 그 사이 프로세스가 죽으면 파일이 비거나
// 일부만 쓰여 다음 시작 시 loadState가 파싱 실패로 처리해 dailyCount가 0으로
// 리셋된다 — "재시작에도 하루 한도 유지"라는 보장이 깨지므로 임시 파일에 쓰고
// rename하는 원자적 교체로 바꾼다.
function saveState() {
  try {
    fs.mkdirSync(path.dirname(STATE_PATH), { recursive: true });
    fs.writeFileSync(TMP_PATH, JSON.stringify(state), 'utf-8');
    fs.renameSync(TMP_PATH, STATE_PATH);
  } catch (err) {
    console.error('[rateLimit] 상태 저장 실패:', err.message);
  }
}

function pruneOld(timestamps, now) {
  return timestamps.filter((t) => now - t < WINDOW_MS);
}

function rolloverIfNewDay() {
  if (Date.now() >= state.dailyResetAt) {
    state.dailyCount = 0;
    state.dailyResetAt = startOfTomorrow();
    state.ipHits = Object.create(null);
  }
}

/**
 * @returns {{ allowed: true } | { allowed: false, reason: 'ip' | 'daily' }}
 */
export function checkRateLimit(ip) {
  rolloverIfNewDay();

  // 절대 상한선을 항상 먼저 확인 — IP 위조로는 이 검사를 우회할 수 없다.
  if (state.dailyCount >= state.config.dailyLimit) {
    return { allowed: false, reason: 'daily' };
  }

  const key = ip || 'unknown';
  const now = Date.now();
  const hits = pruneOld(state.ipHits[key] || [], now);
  if (hits.length >= state.config.perIpLimit) {
    state.ipHits[key] = hits;
    return { allowed: false, reason: 'ip' };
  }

  hits.push(now);
  state.ipHits[key] = hits;
  state.dailyCount += 1;
  saveState();
  return { allowed: true };
}

export function getUsageStatus() {
  rolloverIfNewDay();
  const now = Date.now();
  let activeIpCount = 0;
  for (const key of Object.keys(state.ipHits)) {
    const pruned = pruneOld(state.ipHits[key], now);
    if (pruned.length > 0) activeIpCount += 1;
  }
  return {
    dailyCount: state.dailyCount,
    dailyLimit: state.config.dailyLimit,
    perIpLimit: state.config.perIpLimit,
    dailyResetAt: state.dailyResetAt,
    activeIpCount,
  };
}

export function updateConfig({ perIpLimit, dailyLimit } = {}) {
  // 소수를 먼저 걸러내면(> 0 체크 후 floor) 0.5 같은 값이 통과해 floor로 0이 저장된다
  // — 그러면 이후 비교(hits.length >= 0, dailyCount >= 0)가 항상 참이 되어 모든
  // 요청이 막힌다. floor를 먼저 하고 나서 1 이상인지 검사해야 한다.
  const nextPerIp = Math.floor(Number(perIpLimit));
  const nextDaily = Math.floor(Number(dailyLimit));
  if (Number.isFinite(nextPerIp) && nextPerIp >= 1) {
    state.config.perIpLimit = nextPerIp;
  }
  if (Number.isFinite(nextDaily) && nextDaily >= 1) {
    state.config.dailyLimit = nextDaily;
  }
  saveState();
  return { ...state.config };
}
