/**
 * X-Forwarded-For는 클라이언트가 임의로 보낼 수 있는 값이다. 맨 앞(왼쪽) 값을
 * 믿으면 요청마다 헤더를 바꿔 IP별 제한을 우회할 수 있다.
 *
 * TRUSTED_PROXY_HOPS(앞단의 신뢰할 수 있는 리버스 프록시 수)가 설정됐을 때만
 * 헤더를 쓰고, 그때도 오른쪽에서 N번째 값을 쓴다. 설정이 없으면(기본 0) 모든
 * 요청을 한 묶음으로 센다. nginx 한 대 뒤라면 TRUSTED_PROXY_HOPS=1.
 */
const SHARED_BUCKET = 'untrusted';

export function clientIp(req) {
  const hops = Math.floor(Number(process.env.TRUSTED_PROXY_HOPS ?? 0));
  if (!Number.isFinite(hops) || hops < 1) return SHARED_BUCKET;

  const list = (req.headers.get('x-forwarded-for') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.length < hops) return SHARED_BUCKET;
  const ip = list[list.length - hops];
  if (!/^[0-9a-fA-F:.]{2,45}$/.test(ip)) return SHARED_BUCKET;
  return ip;
}
