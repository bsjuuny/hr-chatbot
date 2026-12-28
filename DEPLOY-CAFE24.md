# Cafe24 서버 배포 가이드

## 전제 환경
- Cafe24 **가상서버호스팅** (일반형) — Ubuntu 기준
- Node.js·PostgreSQL·PM2·nginx는 직접 설치 (아래 순서대로)

---

## 0. Cafe24 방화벽 설정 (최초 1회, 필수)

Cafe24 가상서버는 **생성 시 모든 포트가 차단**되어 있습니다. OS 방화벽을 열어도
Cafe24 콘솔에서 인바운드 규칙을 추가하지 않으면 외부 접속이 안 됩니다.

1. Cafe24 **"나의 서비스 관리"** 접속
2. 해당 가상서버 → **방화벽 관리** 메뉴
3. 인바운드(INBOUND) 규칙 추가:

| 포트 | 용도 | 허용 IP |
|------|------|---------|
| 22 | SSH 관리 접속 | 내 PC 공인 IP만 (전체 허용 금지) |
| 80 | HTTPS로 넘기기·인증서 발급 | 전체(0.0.0.0/0) |
| 443 | HTTPS | 전체(0.0.0.0/0) |

> 3001(hr-chatbot 내부 포트)은 nginx가 내부에서만 프록시하므로 외부에 열 필요 없음.

내 PC 공인 IP 확인: `curl ifconfig.me` (로컬에서 실행)

---

## 1. Node.js 설치 (최초 1회)

```bash
# Node.js 20 LTS (Next.js 15 요구사항 충족)
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs

node -v   # v20.x.x 확인
npm -v

# PM2 전역 설치
sudo npm install -g pm2

# nginx 설치
sudo apt update
sudo apt install -y nginx
sudo systemctl enable nginx
```

---

## 2. PostgreSQL 설치 (최초 1회)

서버에 PostgreSQL이 없으면 설치합니다.

### Ubuntu 기준
```bash
sudo apt update
sudo apt install -y postgresql postgresql-contrib

# 서비스 시작
sudo systemctl enable postgresql
sudo systemctl start postgresql

# DB 및 사용자 생성
sudo -u postgres psql <<EOF
CREATE USER hr_user WITH PASSWORD '강력한비밀번호';
CREATE DATABASE hr_chatbot OWNER hr_user;
\q
EOF
```

### pgvector 설치 (AI 임베딩 사용 시, 선택)
```bash
sudo apt install -y postgresql-server-dev-all build-essential git
git clone https://github.com/pgvector/pgvector.git
cd pgvector
make && sudo make install
```

---

## 3. 프로젝트 업로드

### 방법 A: Git clone (권장)
```bash
cd ~
git clone https://github.com/your-org/hr-chatbot.git
cd hr-chatbot
```

### 방법 B: scp 업로드 (로컬에서)
```bash
# 로컬 Windows PowerShell에서 실행
scp -r C:\github\hr-chatbot user@your-server-ip:~/hr-chatbot
```

---

## 4. 환경 설정

```bash
cd ~/hr-chatbot
cp .env.example .env.local
nano .env.local  # 실제 값으로 수정
```

`.env.local` 수정 내용:
```env
AI_MODE=search          # 폐쇄망이면 search, 인터넷 있으면 claude/openai

DB_HOST=localhost
DB_PORT=5432
DB_NAME=hr_chatbot
DB_USER=hr_user
DB_PASSWORD=강력한비밀번호  # 위에서 설정한 값

ADMIN_PASSWORD=관리자비밀번호
COMPANY_NAME=회사명
NEXT_PUBLIC_COMPANY_NAME=회사명

# 채팅 비밀번호 (운영 모드에서 필수. 비우면 채팅이 503)
CHAT_PASSWORD=채팅비밀번호
NEXT_PUBLIC_CHAT_PW_REQUIRED=true   # 빌드에 들어가는 값이라 바꾸면 다시 빌드

# nginx 한 대 뒤(6번). 없으면 전 직원이 호출 상한을 함께 쓴다
TRUSTED_PROXY_HOPS=1
```

---

## 5. DB 초기화 + 빌드 + 시작

```bash
cd ~/hr-chatbot

# 의존성 설치 + 빌드 + DB 초기화 + PM2 시작 (한 번에)
bash scripts/deploy.sh --init-db

# 이후 업데이트 시 (DB 초기화 없이)
bash scripts/deploy.sh
```

---

## 6. nginx 설정

```bash
# 기본 default 사이트 비활성화 (80번 포트 충돌 방지)
sudo rm -f /etc/nginx/sites-enabled/default

# 인증서를 먼저 발급한다(설정 파일이 인증서 경로를 참조한다. 9번 참고)
sudo cp scripts/nginx-hr-chatbot.conf /etc/nginx/conf.d/hr-chatbot.conf

# 파일 열어서 도메인 수정
sudo nano /etc/nginx/conf.d/hr-chatbot.conf
# server_name your-domain.com; 부분을 실제 도메인으로
# alias /home/your-user/hr-chatbot/.next/static/; 경로도 실제 계정명으로

# nginx 재시작
sudo nginx -t && sudo systemctl reload nginx
```

---

## 7. 포트 정리

| 서비스 | 포트 |
|--------|------|
| kis-trader | (Python, 포트 없음) |
| hr-chatbot | **3001** (내부) → nginx 80/443 경유 |

---

## 8. 자주 쓰는 명령어

```bash
pm2 status                        # 전체 프로세스 상태
pm2 logs hr-chatbot               # 실시간 로그
pm2 logs hr-chatbot --lines 100   # 최근 100줄
pm2 restart hr-chatbot            # 재시작
pm2 stop hr-chatbot               # 중지
pm2 delete hr-chatbot             # PM2에서 제거
```

---

## 9. SSL 인증서 (HTTPS, 필수)

HTTPS 없이 열지 않는다. 비밀번호와 대화가 평문으로 오가고, 운영 모드 쿠키는 `Secure`라
HTTP에서는 로그인도 되지 않는다. **6번(nginx 설정) 전에** 인증서를 발급한다.

```bash
sudo apt install -y certbot
sudo systemctl stop nginx
sudo certbot certonly --standalone -d your-domain.com \
  --pre-hook "systemctl stop nginx" --post-hook "systemctl start nginx"
sudo systemctl start nginx
```

standalone 방식은 갱신 때도 80 포트가 비어 있어야 해서 위 두 hook 을 함께 저장한다(갱신하는 동안 잠깐 끊긴다).
**확인 필요:** 이 서버에서 자동 갱신 타이머가 켜져 있는지와 `sudo certbot renew --dry-run` 결과를 직접 확인한다.

`scripts/nginx-hr-chatbot.conf`의 도메인과 인증서 경로를 실제 값으로 바꿔 적용한 뒤
`curl -I http://your-domain.com` 이 301을 돌려주는지 확인한다. 폐쇄망은 사내 CA 인증서를 쓴다.

---

## 10. 접근·보유 설정

| 환경변수 | 기본값 | 설명 |
|---|---|---|
| `CHAT_PASSWORD` | 없음 | 운영 모드에서 비어 있으면 채팅 요청을 모두 거부한다(503) |
| `ALLOW_PUBLIC_CHAT` | 없음 | `true`면 비밀번호 없이 공개한다(망 접근이 이미 통제될 때만) |
| `HOST` | `127.0.0.1`(ecosystem) | nginx 없이 직접 접속을 받아야 할 때만 바꾼다. `.env.local`이 아니라 PM2를 시작하는 셸에서 지정 |
| `TRUSTED_PROXY_HOPS` | 없음 | nginx 한 대 뒤라면 `1`로 설정한다. 없으면 모든 사용자가 IP 제한을 함께 쓴다 |
| `HISTORY_RETENTION_DAYS` | 없음(자동 삭제 안 함) | 대화 기록·피드백 보유 일수. 권장 `90`. 설정하면 지난 행은 되돌릴 수 없이 삭제된다 |
| `MASK_EXTERNAL_PII` | 켬 | `claude`/`openai` 모드에서 전화·이메일 등을 가려 보낸다. `false`로 끔 |

설정은 `.env.local`에 쓴다. 셸에 같은 이름이 있으면 셸 값이 우선한다.
켜기 전에 `node scripts/purge-history.mjs`로 지워질 건수를 확인한다.

`node scripts/purge-history.mjs`는 지울 건수만 보고하고, `--apply`를 붙여야 삭제한다.

`--apply`(삭제·가림)와 보유 기간 설정은 되돌릴 수 없다. 먼저 백업한다.

```bash
umask 077
pg_dump -h localhost -U hr_user -d hr_chatbot -t chat_sessions -t feedback -f history-backup-$(date +%Y%m%d).sql
```

백업 파일에도 대화 내용이 들어 있으므로 같은 보유 기간이 지나면 지운다.
관리자 작업의 성공·실패는 `logs/audit.log`에 남는다(IP는 뒷자리를 지운 값, 1MB마다 회전해 5개 보관).

기존 DB는 앱을 바꾸기 전에 `node scripts/setup-db.mjs`를 한 번 더 실행한다(새 열 추가, 다시 실행해도 안전).
예전에 저장된 발췌 원문은 `node scripts/scrub-history.mjs`로 건수를 확인하고 `--apply`로 가린다.
