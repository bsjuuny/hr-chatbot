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
| 80 | HTTP | 전체(0.0.0.0/0) |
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

# 채팅 비밀번호 게이트 (선택)
CHAT_PASSWORD=
NEXT_PUBLIC_CHAT_PW_REQUIRED=false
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

## 9. SSL 인증서 (HTTPS, 선택)

```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d your-domain.com
```

certbot이 nginx 설정을 자동으로 HTTPS로 수정합니다.
