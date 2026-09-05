'use client';

import { useState, useRef, useEffect, useCallback } from 'react';

/* 키워드 → 미리 준비된 답변 (DB 없이 동작하는 데모용) */
const SCRIPTED = [
  {
    keys: ['연차', '휴가', '연가', '며칠', '몇 일', '몇일'],
    a: '입사 1년 미만: 월 1일 × 최대 11일\n입사 1년 이상: 기본 15일\n3년 이상 근속: 2년마다 +1일 (최대 25일)\n\n📄 취업규칙 제24조',
    src: '취업규칙',
  },
  {
    keys: ['육아', '육아휴직', '출산', '자녀'],
    a: '① 시작 30일 전까지 신청서 제출\n② 인사팀 검토 및 승인\n③ 고용보험 육아휴직 급여 신청\n\n대상: 만 8세 이하 자녀 양육\n기간: 부·모 각 최대 1년\n\n📄 인사규정 제18조',
    src: '인사규정',
  },
  {
    keys: ['경조사', '결혼', '사망', '부모', '조부모', '형제'],
    a: '• 본인 결혼      ·  5일 (유급)\n• 자녀 결혼      ·  1일 (유급)\n• 부모·배우자 사망 · 5일 (유급)\n• 형제자매 사망  ·  3일 (유급)\n• 조부모 사망    ·  2일 (유급)\n\n📄 취업규칙 제26조',
    src: '취업규칙',
  },
  {
    keys: ['복지', '포인트', '복지포인트', '복리후생'],
    a: '복지포인트는 연간 50만 원이 지급되며 매년 1월 1일 일괄 지급됩니다.\n\n사용 가능처:\n• 의료비 (병원, 약국)\n• 도서, 교육비\n• 여행, 숙박\n• 스포츠·문화시설\n\n📄 복리후생 규정 제8조',
    src: '복리후생 규정',
  },
  {
    keys: ['급여', '월급', '임금', '연봉', '인상'],
    a: '급여는 매월 25일 지급됩니다 (공휴일 시 전날 지급).\n\n구성:\n• 기본급: 연봉의 1/12\n• 식대: 월 20만 원 (비과세)\n• 교통비: 월 10만 원 (비과세)\n\n연봉 인상은 매년 1월 인사평가 결과 반영.\n\n📄 급여 규정 제3조',
    src: '급여 규정',
  },
  {
    keys: ['재택', '원격', '재택근무', '원격근무'],
    a: '재택근무는 주 최대 2일까지 허용됩니다.\n\n신청 방법:\n① 전날 오후 6시 이전에 팀장 승인\n② 그룹웨어 시스템에 신청 등록\n\n대상: 입사 6개월 이상, 평가등급 B 이상\n\n📄 근무 규정 제15조',
    src: '근무 규정',
  },
];

const FALLBACK = '죄송합니다. 해당 내용은 현재 등록된 문서에서 찾지 못했습니다.\n인사팀(hr@company.com)에 직접 문의해 주시면 안내드리겠습니다.\n\n💡 실제 운영 시 사규·내규 문서를 등록하면 정확한 답변이 가능합니다.';

function getAnswer(q) {
  const lower = q.toLowerCase();
  for (const item of SCRIPTED) {
    if (item.keys.some((k) => lower.includes(k))) return item;
  }
  return { a: FALLBACK, src: null };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export default function DemoPage() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const msgsRef = useRef(null);
  const textareaRef = useRef(null);
  const autoRef = useRef(true);   // 자동 데모 모드
  const stopRef = useRef(false);

  const scroll = useCallback(() => {
    if (msgsRef.current) msgsRef.current.scrollTop = msgsRef.current.scrollHeight;
  }, []);

  useEffect(() => { scroll(); }, [messages, scroll]);

  /* 자동 데모 루프 (사용자 입력 전까지) */
  useEffect(() => {
    const AUTO = [SCRIPTED[0], SCRIPTED[1], SCRIPTED[2]];
    let idx = 0;
    stopRef.current = false;

    async function loop() {
      while (!stopRef.current && autoRef.current) {
        const demo = AUTO[idx % AUTO.length];
        idx++;

        // 사용자 메시지 추가
        const q = demo.keys[0] + '에 대해 알려주세요';
        setMessages((p) => [...p, { role: 'user', content: q }]);
        await sleep(700);
        if (stopRef.current) return;

        // 타이핑 인디케이터
        setMessages((p) => [...p, { role: 'bot', content: '', loading: true, id: 'typing' }]);
        await sleep(1100 + Math.random() * 500);
        if (stopRef.current) return;

        // 답변 스트리밍 시뮬레이션
        const answer = demo.a;
        let built = '';
        setMessages((p) => p.map((m) => m.id === 'typing' ? { ...m, content: '', loading: false, id: undefined } : m));
        for (const ch of answer) {
          if (stopRef.current || !autoRef.current) return;
          built += ch;
          const snap = built;
          setMessages((p) => p.map((m, i) => i === p.length - 1 ? { ...m, content: snap } : m));
          await sleep(14);
        }
        setMessages((p) => p.map((m, i) => i === p.length - 1 ? { ...m, src: demo.src } : m));
        await sleep(3200);

        // 초기화 후 다음 데모
        if (!stopRef.current && autoRef.current) {
          setMessages([]);
          await sleep(400);
        }
      }
    }
    loop();
    return () => { stopRef.current = true; };
  }, []);

  /* 사용자가 직접 입력하면 자동 루프 중단 후 실제 응답 */
  const send = useCallback(async (text) => {
    const q = (text || input).trim();
    if (!q || loading) return;

    // 첫 입력 시 자동 루프 종료
    autoRef.current = false;
    stopRef.current = true;
    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = '44px';
    setLoading(true);

    setMessages((p) => [
      ...p.filter((m) => !m.loading),
      { role: 'user', content: q },
      { role: 'bot', content: '', loading: true },
    ]);

    await sleep(900 + Math.random() * 400);

    const { a, src } = getAnswer(q);
    let built = '';
    setMessages((p) => p.map((m, i) => i === p.length - 1 ? { ...m, loading: false } : m));
    for (const ch of a) {
      built += ch;
      const snap = built;
      setMessages((p) => p.map((m, i) => i === p.length - 1 ? { ...m, content: snap } : m));
      await sleep(14);
    }
    setMessages((p) => p.map((m, i) => i === p.length - 1 ? { ...m, src } : m));
    setLoading(false);
  }, [input, loading]);

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };
  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  };

  const company = process.env.NEXT_PUBLIC_COMPANY_NAME || '회사';

  return (
    <>
      <style>{`
        .demo-root { font-family: 'Pretendard', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: #EEF2F8; min-height: 100dvh; color: #1A2332; }
        .demo-nav { position: sticky; top: 0; z-index: 100; background: #fff; border-bottom: 1px solid #D8E0EC; padding: 0 40px; display: flex; align-items: center; justify-content: space-between; height: 58px; box-shadow: 0 1px 3px rgba(26,46,68,.07); }
        .demo-logo { font-size: 18px; font-weight: 700; color: #1A2E44; letter-spacing: -.3px; }
        .demo-logo span { color: #2A8B8E; }
        .demo-nav-right { display: flex; gap: 12px; align-items: center; }
        .demo-navlink { font-size: 13.5px; font-weight: 500; color: #4A5B6E; text-decoration: none; padding: 6px 12px; border-radius: 6px; }
        .demo-navlink:hover { color: #2A8B8E; background: #E6F4F4; }
        .demo-btn { background: #2A8B8E; color: #fff; border: none; padding: 8px 20px; border-radius: 8px; font-size: 13.5px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-block; }
        .demo-btn:hover { opacity: .88; }

        /* HERO */
        .demo-hero { max-width: 1120px; margin: 0 auto; padding: 76px 40px 64px; display: grid; grid-template-columns: 1fr 1fr; gap: 60px; align-items: center; }
        .demo-eyebrow { display: inline-flex; align-items: center; gap: 6px; background: #E6F4F4; color: #1F7578; border: 1px solid rgba(42,139,142,.3); border-radius: 20px; padding: 4px 14px; font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; margin-bottom: 22px; }
        .demo-eyebrow .dot { width: 6px; height: 6px; border-radius: 50%; background: #2A8B8E; display: inline-block; }
        .demo-h1 { font-size: 40px; font-weight: 700; line-height: 1.28; letter-spacing: -.4px; color: #1A2E44; margin-bottom: 20px; }
        .demo-h1 em { font-style: normal; color: #2A8B8E; }
        .demo-sub { font-size: 15.5px; font-weight: 300; color: #4A5B6E; line-height: 1.85; margin-bottom: 32px; max-width: 400px; }
        .demo-actions { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 36px; }
        .demo-btn-primary { background: #2A8B8E; color: #fff; border: none; padding: 12px 26px; border-radius: 10px; font-size: 14.5px; font-weight: 600; cursor: pointer; box-shadow: 0 4px 14px rgba(42,139,142,.28); display: inline-flex; align-items: center; gap: 7px; text-decoration: none; }
        .demo-btn-outline { background: transparent; color: #1A2332; border: 1.5px solid #D8E0EC; padding: 11px 22px; border-radius: 10px; font-size: 14.5px; font-weight: 500; cursor: pointer; text-decoration: none; display: inline-block; }
        .demo-btn-outline:hover { border-color: #2A8B8E; color: #2A8B8E; }
        .demo-trust { display: flex; gap: 20px; flex-wrap: wrap; }
        .demo-trust-item { display: flex; align-items: center; gap: 7px; font-size: 12.5px; color: #8496A8; }

        /* CHAT WINDOW */
        .dchat { background: #fff; border: 1px solid #D8E0EC; border-radius: 18px; box-shadow: 0 14px 44px rgba(26,46,68,.15); overflow: hidden; }
        .dchat-bar { background: #F4F7FC; border-bottom: 1px solid #D8E0EC; padding: 11px 16px; display: flex; align-items: center; gap: 12px; }
        .dchat-dots { display: flex; gap: 5px; }
        .dchat-dots span { width: 10px; height: 10px; border-radius: 50%; }
        .dchat-dots span:nth-child(1) { background: #FF5F57; }
        .dchat-dots span:nth-child(2) { background: #FEBC2E; }
        .dchat-dots span:nth-child(3) { background: #28C840; }
        .dchat-title { flex: 1; text-align: center; font-size: 12.5px; font-weight: 500; color: #4A5B6E; }
        .dchat-mode { font-size: 11px; font-weight: 600; color: #1F7578; background: #E6F4F4; padding: 2px 8px; border-radius: 5px; }
        .dmsgs { padding: 18px 14px; min-height: 330px; max-height: 370px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
        .dmsgs::-webkit-scrollbar { width: 3px; }
        .dmsgs::-webkit-scrollbar-thumb { background: #D8E0EC; border-radius: 2px; }
        .dmsg { display: flex; flex-direction: column; gap: 3px; }
        .dmsg.user { align-items: flex-end; }
        .dmsg.bot  { align-items: flex-start; }
        .dbubble { padding: 10px 14px; border-radius: 14px; font-size: 13px; line-height: 1.65; max-width: 84%; white-space: pre-wrap; word-break: break-word; }
        .dmsg.user .dbubble { background: #2A8B8E; color: #fff; border-bottom-right-radius: 4px; }
        .dmsg.bot  .dbubble { background: #EEF3FA; color: #1A2332; border-bottom-left-radius: 4px; }
        .dtyping-dots { display: inline-flex; gap: 4px; align-items: center; height: 18px; }
        .dtyping-dots span { width: 6px; height: 6px; border-radius: 50%; background: #8496A8; display: block; animation: dtdot 1.1s infinite; }
        .dtyping-dots span:nth-child(2) { animation-delay: .18s; }
        .dtyping-dots span:nth-child(3) { animation-delay: .36s; }
        @keyframes dtdot { 0%,60%,100%{transform:translateY(0)} 30%{transform:translateY(-5px)} }
        .dchat-input { border-top: 1px solid #D8E0EC; padding: 11px 14px; display: flex; gap: 8px; align-items: flex-end; }
        .dtextarea { flex: 1; background: #F4F7FC; border: 1.5px solid #D8E0EC; border-radius: 9px; padding: 8px 12px; font-size: 13px; color: #1A2332; min-height: 36px; max-height: 120px; font-family: inherit; resize: none; outline: none; transition: border-color .15s; }
        .dtextarea:focus { border-color: #2A8B8E; }
        .dtextarea::placeholder { color: #8496A8; }
        .dsend { width: 34px; height: 34px; border-radius: 9px; background: #2A8B8E; border: none; color: #fff; font-size: 14px; display: flex; align-items: center; justify-content: center; flex-shrink: 0; cursor: pointer; }
        .dsend:disabled { background: #D8E0EC; cursor: default; }
        .dsrc { font-size: 11px; color: #8496A8; padding: 0 4px; }
        .dsrc span { background: #F4F7FC; border: 1px solid #D8E0EC; border-radius: 4px; padding: 1px 6px; }

        /* FEATURES */
        .demo-section { max-width: 1120px; margin: 0 auto; padding: 72px 40px; }
        .demo-eye { font-size: 11.5px; font-weight: 600; letter-spacing: .12em; text-transform: uppercase; color: #1F7578; margin-bottom: 10px; }
        .demo-section-h2 { font-size: 29px; font-weight: 700; letter-spacing: -.3px; color: #1A2E44; margin-bottom: 10px; }
        .demo-section-sub { font-size: 15px; color: #4A5B6E; font-weight: 300; line-height: 1.85; max-width: 500px; margin-bottom: 44px; }
        .demo-sep { height: 1px; background: #D8E0EC; max-width: 1120px; margin: 0 auto; }
        .feat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 18px; }
        .feat-c { background: #fff; border: 1px solid #D8E0EC; border-radius: 14px; padding: 26px; }
        .feat-ic { width: 42px; height: 42px; border-radius: 11px; background: #E6F4F4; display: flex; align-items: center; justify-content: center; font-size: 19px; margin-bottom: 16px; }
        .feat-c h3 { font-size: 15.5px; font-weight: 600; color: #1A2E44; margin-bottom: 8px; }
        .feat-c p { font-size: 13px; color: #4A5B6E; line-height: 1.75; font-weight: 300; }

        /* MODES */
        .mode-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 14px; }
        .mode-c { background: #fff; border: 1.5px solid #D8E0EC; border-radius: 13px; padding: 20px 18px; position: relative; }
        .mode-c.rec { border-color: #2A8B8E; }
        .mode-c.rec::before { content: '폐쇄망 추천'; position: absolute; top: -11px; left: 50%; transform: translateX(-50%); background: #2A8B8E; color: #fff; font-size: 10px; font-weight: 700; letter-spacing: .06em; padding: 3px 11px; border-radius: 20px; white-space: nowrap; }
        .mode-chip { display: inline-block; background: #DDE8F5; color: #2D4A6B; font-size: 10.5px; font-weight: 700; letter-spacing: .08em; padding: 3px 10px; border-radius: 6px; margin-bottom: 10px; text-transform: uppercase; }
        .mode-c h3 { font-size: 14.5px; font-weight: 600; color: #1A2E44; margin-bottom: 7px; }
        .mode-c p { font-size: 12.5px; color: #4A5B6E; line-height: 1.65; font-weight: 300; }
        .mode-specs { margin-top: 12px; padding-top: 12px; border-top: 1px solid #D8E0EC; display: flex; flex-direction: column; gap: 5px; }
        .mode-specs span { font-size: 11.5px; color: #8496A8; display: flex; align-items: center; gap: 6px; }
        .mode-specs span::before { content: '·'; color: #2A8B8E; font-weight: 900; font-size: 14px; line-height: 1; }

        /* STEPS */
        .steps-wrap { display: grid; grid-template-columns: repeat(3, 1fr); gap: 0; position: relative; }
        .steps-wrap::before { content: ''; position: absolute; top: 29px; left: calc(100% / 6); right: calc(100% / 6); height: 1px; background: #D8E0EC; }
        .step { padding: 0 28px; text-align: center; }
        .step-num { width: 58px; height: 58px; border-radius: 50%; background: #fff; border: 2px solid #2A8B8E; color: #2A8B8E; font-size: 20px; font-weight: 700; display: flex; align-items: center; justify-content: center; margin: 0 auto 20px; position: relative; z-index: 1; }
        .step h3 { font-size: 15px; font-weight: 600; color: #1A2E44; margin-bottom: 8px; }
        .step p { font-size: 13px; color: #4A5B6E; font-weight: 300; line-height: 1.75; }

        /* CTA */
        .demo-cta { background: linear-gradient(140deg, #0E2236 0%, #123A3C 100%); position: relative; overflow: hidden; padding: 76px 40px; text-align: center; }
        .demo-cta::before { content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px; background: linear-gradient(90deg, #2A8B8E, #44C5C8, #2A8B8E); }
        .demo-cta::after { content: ''; position: absolute; top: -120px; right: -80px; width: 400px; height: 400px; border-radius: 50%; background: radial-gradient(circle, rgba(42,139,142,.18) 0%, transparent 70%); pointer-events: none; }
        .demo-cta h2 { font-size: 31px; font-weight: 700; color: #fff; margin-bottom: 13px; position: relative; z-index: 1; }
        .demo-cta p { font-size: 15.5px; color: rgba(255,255,255,.60); font-weight: 300; margin-bottom: 32px; position: relative; z-index: 1; }
        .demo-cta-actions { display: flex; gap: 14px; justify-content: center; flex-wrap: wrap; position: relative; z-index: 1; }
        .demo-cta-btn { background: #2A8B8E; color: #fff; border: none; padding: 14px 32px; border-radius: 10px; font-size: 15.5px; font-weight: 600; cursor: pointer; box-shadow: 0 4px 16px rgba(42,139,142,.35); }
        .demo-cta-ghost { background: rgba(255,255,255,.07); color: rgba(255,255,255,.88); border: 1.5px solid rgba(255,255,255,.25); padding: 13px 28px; border-radius: 10px; font-size: 15.5px; font-weight: 500; cursor: pointer; }
        .demo-footer { background: #F4F7FC; border-top: 1px solid #D8E0EC; padding: 22px 40px; text-align: center; font-size: 12.5px; color: #8496A8; }

        @media (max-width: 860px) {
          .demo-hero { grid-template-columns: 1fr; padding: 48px 24px 40px; gap: 40px; }
          .demo-h1 { font-size: 28px; }
          .feat-grid { grid-template-columns: 1fr; }
          .mode-grid { grid-template-columns: 1fr 1fr; }
          .steps-wrap { grid-template-columns: 1fr; gap: 32px; }
          .steps-wrap::before { display: none; }
          .demo-section { padding: 52px 24px; }
          .demo-cta { padding: 52px 24px; }
          .demo-nav { padding: 0 20px; }
        }
        @media (max-width: 540px) {
          .mode-grid { grid-template-columns: 1fr; }
          .demo-h1 { font-size: 24px; }
        }
      `}</style>

      <div className="demo-root">
        <nav className="demo-nav">
          <span className="demo-logo">HR<span>.</span>bot</span>
          <div className="demo-nav-right">
            <a href="#features" className="demo-navlink">기능</a>
            <a href="#modes" className="demo-navlink">AI 모드</a>
            <a href="#deploy" className="demo-navlink">도입</a>
            <a href="/" className="demo-btn">챗봇 열기</a>
          </div>
        </nav>

        {/* HERO */}
        <div className="demo-hero">
          <div>
            <div className="demo-eyebrow"><span className="dot" />기업 인사 특화 AI 솔루션</div>
            <h1 className="demo-h1">사규·내규를<br /><em>5초 안에</em> 찾는<br />인사 도우미</h1>
            <p className="demo-sub">수백 페이지 내규를 직원들이 직접 검색하는 시대는 끝났습니다. HR 챗봇은 질문 하나로 정확한 조항을 즉시 안내합니다. 폐쇄망에서도 완벽하게 동작합니다.</p>
            <div className="demo-actions">
              <a href="/" className="demo-btn-primary">▶ 챗봇 직접 사용</a>
              <a href="/admin" className="demo-btn-outline">관리자 페이지</a>
            </div>
            <div className="demo-trust">
              <span className="demo-trust-item">🔒 완전 폐쇄망 운영</span>
              <span className="demo-trust-item">📄 PDF · Word · TXT</span>
              <span className="demo-trust-item">⚡ 즉시 문서 반영</span>
            </div>
          </div>

          <div>
            <div className="dchat">
              <div className="dchat-bar">
                <div className="dchat-dots"><span /><span /><span /></div>
                <span className="dchat-title">HR 챗봇 — 시연 모드</span>
                <span className="dchat-mode">DEMO</span>
              </div>
              <div className="dmsgs" ref={msgsRef}>
                {messages.map((m, i) => (
                  <div key={i} className={`dmsg ${m.role}`}>
                    <div className="dbubble">
                      {m.loading
                        ? <span className="dtyping-dots"><span /><span /><span /></span>
                        : m.content}
                    </div>
                    {m.src && (
                      <div className="dsrc">출처: <span>{m.src}</span></div>
                    )}
                  </div>
                ))}
              </div>
              <div className="dchat-input">
                <textarea
                  ref={textareaRef}
                  className="dtextarea"
                  rows={1}
                  placeholder="인사 규정에 대해 질문해보세요... (Enter로 전송)"
                  value={input}
                  onChange={(e) => { setInput(e.target.value); autoResize(); }}
                  onKeyDown={onKeyDown}
                  disabled={loading}
                />
                <button
                  className="dsend"
                  onClick={() => send()}
                  disabled={loading || !input.trim()}
                >↑</button>
              </div>
            </div>
          </div>
        </div>

        <div className="demo-sep" />

        {/* FEATURES */}
        <div className="demo-section" id="features">
          <div className="demo-eye">핵심 기능</div>
          <h2 className="demo-section-h2">인사팀 업무를 바꾸는 세 가지</h2>
          <p className="demo-section-sub">문서를 등록하면 즉시 검색 가능. 별도 학습 기간, 외부 전송 없음.</p>
          <div className="feat-grid">
            {[
              { icon: '🔍', title: '문서 기반 정확 응답', desc: '등록된 사규·내규 문서만 참조합니다. 불확실한 내용은 "문서에 없습니다"라고 명확히 안내해 오답을 방지합니다.' },
              { icon: '🏢', title: '폐쇄망 완전 지원', desc: '인터넷 없이 사내 서버에서만 동작합니다. 데이터가 외부로 나가지 않아 정보보안 정책을 그대로 유지합니다.' },
              { icon: '📂', title: '즉시 문서 반영', desc: 'PDF, Word, 텍스트 파일을 업로드하면 수 초 안에 검색 가능 상태가 됩니다. IT 개입 없이 인사팀이 직접 관리합니다.' },
            ].map((f) => (
              <div key={f.title} className="feat-c">
                <div className="feat-ic">{f.icon}</div>
                <h3>{f.title}</h3>
                <p>{f.desc}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="demo-sep" />

        {/* MODES */}
        <div className="demo-section" id="modes">
          <div className="demo-eye">AI 모드</div>
          <h2 className="demo-section-h2">환경에 맞는 AI를 선택하세요</h2>
          <p className="demo-section-sub">설정 파일 한 줄로 AI 모드를 교체합니다. 언제든 업그레이드 가능합니다.</p>
          <div className="mode-grid">
            {[
              { key: 'Search', rec: true, title: '키워드 검색', desc: 'AI 없이 PostgreSQL 전문검색만 사용. 완전 오프라인.', specs: ['외부 인터넷 불필요', '추가 서버 없음', '즉시 운영 가능'] },
              { key: 'Ollama', title: '로컬 LLM', desc: '내부망 Ollama 서버로 AI 답변 생성. 외부 API 불필요.', specs: ['사내 GPU 서버 필요', 'Gemma2, LLaMA 3 등', '자연어 답변 생성'] },
              { key: 'Claude', title: 'Claude API', desc: 'Anthropic Claude로 고품질 한국어 답변. 인터넷 환경 전용.', specs: ['외부 인터넷 필요', 'API 키 비용 발생', '최고 수준 품질'] },
              { key: 'OpenAI', title: 'GPT-4o mini', desc: 'OpenAI 임베딩 + GPT 답변. 벡터 검색으로 정확도 향상.', specs: ['외부 인터넷 필요', 'pgvector 권장', '의미 기반 검색'] },
            ].map((m) => (
              <div key={m.key} className={`mode-c${m.rec ? ' rec' : ''}`}>
                <span className="mode-chip">{m.key}</span>
                <h3>{m.title}</h3>
                <p>{m.desc}</p>
                <div className="mode-specs">{m.specs.map((s) => <span key={s}>{s}</span>)}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="demo-sep" />

        {/* STEPS */}
        <div className="demo-section" id="deploy">
          <div className="demo-eye">도입 절차</div>
          <h2 className="demo-section-h2">반나절이면 충분합니다</h2>
          <p className="demo-section-sub">Node.js와 PostgreSQL이 설치된 서버라면 추가 인프라 없이 바로 운영 가능합니다.</p>
          <div className="steps-wrap">
            {[
              { n: '1', title: '서버 설치', desc: '패키지를 서버에 복사하고 환경변수(.env)를 설정합니다. Node.js 18 이상 필요.' },
              { n: '2', title: '문서 등록', desc: '관리자 페이지에서 취업규칙, 인사규정 등 PDF·Word를 업로드합니다.' },
              { n: '3', title: '직원 안내', desc: '사내 URL을 공유하면 별도 앱 설치 없이 브라우저에서 바로 사용합니다.' },
            ].map((s) => (
              <div key={s.n} className="step">
                <div className="step-num">{s.n}</div>
                <h3>{s.title}</h3>
                <p>{s.desc}</p>
              </div>
            ))}
          </div>
        </div>

        {/* CTA */}
        <div className="demo-cta">
          <h2>지금 바로 도입을 시작하세요</h2>
          <p>데모 환경 제공 · 도입 지원 포함 · 커스터마이징 가능</p>
          <div className="demo-cta-actions">
            <a href="/" className="demo-cta-btn">챗봇 직접 사용해보기</a>
            <a href="/admin" className="demo-cta-ghost">문서 등록하기</a>
          </div>
        </div>

        <div className="demo-footer">
          HR 챗봇 — 기업 인사 특화 AI 솔루션 &nbsp;·&nbsp; 폐쇄망 지원 &nbsp;·&nbsp; PostgreSQL + Next.js 14
        </div>
      </div>
    </>
  );
}
