/**
 * X-Forwarded-For는 클라이언트가 임의로 보낼 수 있는 값이라, 앞단에 그 값을
 * 덮어써주는 신뢰할 수 있는 리버스 프록시가 없으면 IP별 제한은 헤더 조작으로
 * 우회될 수 있다. Cafe24/PM2/nginx 배포 시 프록시 설정을 확인할 것 — 그 전까지
 * IP별 제한은 "최선 노력" 수준이고, 실제 상한선은 rateLimit.js의 일일 전체
 * 한도(스푸핑으로 우회 불가)가 담당한다.
 */
export function clientIp(req) {
  const forwarded = req.headers.get('x-forwarded-for');
  return forwarded ? forwarded.split(',')[0].trim() : 'unknown';
}
