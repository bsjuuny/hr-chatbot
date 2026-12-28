import fs from 'node:fs/promises';
import path from 'node:path';

const AUDIT_PATH = () => path.join(process.cwd(), 'logs', 'audit.log');
// 크기를 넘으면 audit.log.1 ~ .5 로 밀어낸다(가장 오래된 것은 덮어쓴다).
export const AUDIT_MAX_BYTES = 1_000_000;
export const AUDIT_KEEP = 5;

/** 개인을 특정하지 못하게 IPv4 는 마지막 자리, IPv6 는 뒤 80비트를 지운다. */
export function maskIp(ip) {
  const text = String(ip ?? '');
  const v4 = text.match(/(?:^|:)((?:\d{1,3}\.){3})\d{1,3}$/);
  if (v4) return `${v4[1]}0`;
  if (!/^[0-9a-fA-F:]+$/.test(text) || !text.includes(':')) return 'untrusted';
  const [head, tail] = text.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const gap = tail === undefined ? 0 : Math.max(0, 8 - left.length - right.length);
  const groups = [...left, ...Array(gap).fill('0'), ...right];
  return `${groups.slice(0, 3).join(':')}::`;
}

async function rotate(file, incoming) {
  const size = await fs.stat(file).then((s) => s.size, () => 0);
  if (size + incoming <= AUDIT_MAX_BYTES) return;
  for (let i = AUDIT_KEEP - 1; i >= 1; i -= 1) {
    await fs.rename(`${file}.${i}`, `${file}.${i + 1}`).catch(() => {});
  }
  await fs.rename(file, `${file}.1`);
}

let queue = Promise.resolve();

/** 관리자 작업 기록. 파일명·본문·비밀번호·오류 원문은 넣지 않는다. 실패해도 작업은 계속한다. */
export function audit(event, detail = {}) {
  const safe = 'ip' in detail ? { ...detail, ip: maskIp(detail.ip) } : detail;
  return write({ event, ...safe });
}

function write(entry) {
  const line = `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`;
  // 회전과 쓰기가 겹치지 않게 한 줄씩 처리한다.
  queue = queue.then(async () => {
    const file = AUDIT_PATH();
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await rotate(file, Buffer.byteLength(line));
      await fs.appendFile(file, line, { mode: 0o600 });
    } catch (err) {
      console.error('[audit] 기록 실패:', err.code || err.name);
    }
  });
  return queue;
}

export const BLOCK_WINDOW_MS = 15 * 60 * 1000;
const MAX_BLOCK_KEYS = 100;
const blocked = new Map(); // "사건|IP|사유" -> 합친 건수

/** 인증 없이 반복시킬 수 있는 차단 사건은 IP·사유별 시간 창당 한 줄(과 합계 한 줄)만 남긴다. */
export function auditBlocked(event, { ip, reason }) {
  let key = `${event}|${maskIp(ip)}|${reason}`;
  if (!blocked.has(key) && blocked.size >= MAX_BLOCK_KEYS) key = `${event}|many|${reason}`;
  const entry = blocked.get(key);
  if (entry) {
    entry.count += 1;
    return Promise.resolve();
  }
  const [, maskedIp] = key.split('|');
  const fresh = { count: 1 };
  blocked.set(key, fresh);
  setTimeout(() => {
    blocked.delete(key);
    if (fresh.count > 1) write({ event: `${event}_summary`, ip: maskedIp, reason, count: fresh.count });
  }, BLOCK_WINDOW_MS).unref();
  return write({ event, ip: maskedIp, reason });
}

