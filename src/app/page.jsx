'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { v4 as uuidv4 } from 'uuid';
import { consumeSSE } from '@/lib/sseClient';

const SUGGESTIONS = [
  '연차휴가는 몇 일 받을 수 있나요?',
  '육아휴직 신청 방법을 알려주세요',
  '경조사 휴가 규정이 어떻게 되나요?',
  '복지포인트 사용처를 알려주세요',
  '재택근무 신청 방법이 궁금합니다',
];

const getSessionId = () => {
  if (typeof window === 'undefined') return '';
  let id = sessionStorage.getItem('hr_session');
  if (!id) { id = uuidv4(); sessionStorage.setItem('hr_session', id); }
  return id;
};

// 내 기록 삭제에 필요한 토큰. 이 창에만 남고 서버에는 해시만 저장된다.
const getDeleteToken = () => {
  if (typeof window === 'undefined') return '';
  let token = sessionStorage.getItem('hr_delete_token');
  if (!token) { token = uuidv4(); sessionStorage.setItem('hr_delete_token', token); }
  return token;
};

/* ── 비밀번호 게이트 ─────────────────────────── */
function PasswordGate({ onAuth }) {
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');

  const submit = async () => {
    setErr('');
    const res = await fetch('/api/auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: pw }),
    });
    if (res.ok) { onAuth(); }
    else setErr('비밀번호가 틀립니다');
  };

  return (
    <div style={{ display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', minHeight:'100dvh', background:'var(--surface-2)' }}>
      <div style={{ background:'var(--surface)', border:'1px solid var(--border)', borderRadius:14, padding:'36px 32px', width:'100%', maxWidth:360, boxShadow:'var(--shadow-md)', textAlign:'center' }}>
        <div style={{ fontSize:32, marginBottom:12 }}>🔒</div>
        <h2 style={{ fontSize:17, fontWeight:600, color:'var(--text)', marginBottom:6 }}>
          {process.env.NEXT_PUBLIC_COMPANY_NAME || '회사'} HR 챗봇
        </h2>
        <p style={{ fontSize:13, color:'var(--text-2)', marginBottom:24 }}>접근 비밀번호를 입력하세요</p>
        {err && <div style={{ background:'#fef2f2', color:'#dc2626', border:'1px solid #fecaca', borderRadius:7, padding:'8px 12px', fontSize:13, marginBottom:12 }}>{err}</div>}
        <input
          type="password"
          value={pw}
          onChange={(e) => setPw(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && submit()}
          placeholder="비밀번호"
          autoFocus
          style={{ width:'100%', padding:'9px 12px', border:'1.5px solid var(--border)', borderRadius:8, fontSize:14, marginBottom:12, fontFamily:'inherit', background:'var(--surface)', color:'var(--text)', outline:'none', boxSizing:'border-box' }}
        />
        <button
          onClick={submit}
          style={{ width:'100%', background:'var(--brand)', color:'#fff', border:'none', padding:'10px', borderRadius:8, fontSize:14, fontWeight:600, cursor:'pointer' }}
        >
          입장
        </button>
      </div>
    </div>
  );
}

/* ── 피드백 버튼 ─────────────────────────────── */
function FeedbackBar({ msgId, question, answer, sessionId }) {
  const [voted, setVoted] = useState(null);
  const [failed, setFailed] = useState(false);

  const vote = async (rating) => {
    if (voted) return;
    setVoted(rating);
    setFailed(false);
    const res = await fetch('/api/feedback', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionId, question, answer, rating, deleteToken: getDeleteToken() }),
    }).catch(() => null);
    // 저장하지 못했으면 성공처럼 보이지 않게 되돌리고 다시 누를 수 있게 한다.
    if (!res?.ok) { setVoted(null); setFailed(true); }
  };

  return (
    <div style={{ display:'flex', alignItems:'center', gap:6, marginTop:5, paddingLeft:2 }}>
      <span style={{ fontSize:11, color:'var(--text-2)' }}>도움이 됐나요?</span>
      <button
        onClick={() => vote(1)}
        title="도움됨"
        style={{ border:'none', background:'none', cursor: voted ? 'default' : 'pointer', fontSize:14, opacity: voted === 1 ? 1 : voted ? 0.3 : 0.65, transition:'opacity .15s' }}
      >👍</button>
      <button
        onClick={() => vote(-1)}
        title="아쉬움"
        style={{ border:'none', background:'none', cursor: voted ? 'default' : 'pointer', fontSize:14, opacity: voted === -1 ? 1 : voted ? 0.3 : 0.65, transition:'opacity .15s' }}
      >👎</button>
      {failed && <span style={{ fontSize:11, color:'var(--text-2)' }}>저장하지 못했어요</span>}
      {voted && <span style={{ fontSize:11, color:'var(--text-2)' }}>{voted === 1 ? '감사합니다!' : '개선하겠습니다'}</span>}
    </div>
  );
}

/* ── 메인 채팅 ───────────────────────────────── */
export default function ChatPage() {
  const [authed, setAuthed] = useState(null);  // null=체크중, true=인증됨, false=필요
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState(null);
  const messagesEndRef = useRef(null);
  const textareaRef = useRef(null);
  const companyName = process.env.NEXT_PUBLIC_COMPANY_NAME || '회사';
  const chatPwRequired = process.env.NEXT_PUBLIC_CHAT_PW_REQUIRED === 'true';

  // 인증 여부 확인
  useEffect(() => {
    if (!chatPwRequired) { setAuthed(true); return; }
    const ok = sessionStorage.getItem('hr_authed');
    setAuthed(ok === '1');
  }, [chatPwRequired]);

  useEffect(() => {
    fetch('/api/history').then((r) => (r.ok ? r.json() : null)).then(setNotice).catch(() => {});
  }, []);

  const deleteHistory = async () => {
    if (!confirm('이 창에서 남긴 대화 기록과 피드백을 서버에서 삭제할까요?')) return;
    const res = await fetch(`/api/history?sessionId=${getSessionId()}`, {
      method: 'DELETE',
      headers: { 'x-delete-token': getDeleteToken() },
    }).catch(() => null);
    if (!res?.ok) { alert('삭제하지 못했습니다. 잠시 후 다시 시도해주세요.'); return; }
    sessionStorage.removeItem('hr_session');
    sessionStorage.removeItem('hr_delete_token');
    setMessages([]);
  };

  const handleAuth = () => {
    sessionStorage.setItem('hr_authed', '1');
    setAuthed(true);
  };

  const scrollBottom = useCallback(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, []);

  useEffect(scrollBottom, [messages, scrollBottom]);

  const autoResize = () => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  };

  const send = useCallback(async (text) => {
    const q = (text || input).trim();
    if (!q || loading) return;

    setInput('');
    if (textareaRef.current) textareaRef.current.style.height = '44px';

    const userMsg = { id: uuidv4(), role: 'user', content: q };
    const botId = uuidv4();
    const botMsg = { id: botId, role: 'bot', content: '', sources: [], loading: true };

    setMessages((prev) => [...prev, userMsg, botMsg]);
    setLoading(true);

    // 맥락 전달: 마지막 12개 메시지(6턴)
    const history = messages.slice(-12).map((m) => ({ role: m.role, content: m.content }));
    const requestId = uuidv4();

    const applyToken = (token) => {
      setMessages((prev) => prev.map((m) =>
        m.id === botId ? { ...m, content: m.content + token } : m,
      ));
    };
    const applyDone = (data) => {
      setMessages((prev) => prev.map((m) =>
        m.id === botId ? { ...m, sources: data.sources || [], loading: false } : m,
      ));
    };
    const throwOnError = (err) => { throw new Error(err); };

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: q, sessionId: getSessionId(), deleteToken: getDeleteToken(), history, requestId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // 채팅 비밀번호 쿠키가 없거나 만료됨 — 재개 시도 없이 비밀번호 화면으로 되돌린다.
        if (res.status === 401 && data.code === 'CHAT_AUTH_REQUIRED') {
          sessionStorage.removeItem('hr_authed');
          setMessages((prev) => prev.filter((m) => m.id !== botId && m.id !== userMsg.id));
          setInput(q);
          setAuthed(false);
          return;
        }
        throw new Error(data.error || '서버 오류');
      }

      await consumeSSE(res, { onToken: applyToken, onDone: applyDone, onError: throwOnError });
    } catch (e) {
      // 네트워크 문제 등으로 연결이 중간에 끊겼을 수 있다 — 같은 requestId로 재개를
      // 한 번 시도한다(서버는 답변 생성을 계속 진행 중이었을 수 있음).
      try {
        const resumeRes = await fetch(`/api/chat/resume?requestId=${requestId}`);
        if (!resumeRes.ok) throw e;
        // 재개 스트림은 지금까지 쌓인 내용을 처음부터 다시 흘려보내므로, 화면에
        // 이미 반영된 내용을 지우고 다시 채운다.
        setMessages((prev) => prev.map((m) => m.id === botId ? { ...m, content: '' } : m));
        await consumeSSE(resumeRes, { onToken: applyToken, onDone: applyDone, onError: throwOnError });
      } catch (e2) {
        setMessages((prev) => prev.map((m) =>
          m.id === botId ? { ...m, content: `오류가 발생했습니다: ${e2.message}`, loading: false } : m,
        ));
      }
    } finally {
      setLoading(false);
    }
  }, [input, loading, messages]);

  const onKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  if (authed === null) return null;
  if (authed === false) return <PasswordGate onAuth={handleAuth} />;

  const sessionId = getSessionId();
  // 최근 user 질문 찾기 (피드백에 사용)
  const lastUserQ = (idx) => {
    for (let i = idx - 1; i >= 0; i--) {
      if (messages[i]?.role === 'user') return messages[i].content;
    }
    return '';
  };

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="header-left">
          <span className="logo">{companyName} HR 챗봇</span>
          <span className="subtitle">인사 규정 · 내규 안내</span>
        </div>
        <div className="header-actions">
          <button className="btn-icon" onClick={() => setMessages([])} title="새 대화">
            새 대화
          </button>
          <button className="btn-icon" onClick={deleteHistory} disabled={loading} title="이 창의 서버 기록 삭제">
            내 기록 삭제
          </button>
          <a className="btn-icon" href="/admin" style={{ textDecoration:'none' }}>관리</a>
        </div>
      </header>

      <div className="messages">
        {messages.length === 0 ? (
          <div className="empty-state">
            <div className="icon">💬</div>
            <h3>인사 규정에 대해 무엇이든 물어보세요</h3>
            <p>등록된 사규·내규 문서를 바탕으로 답변드립니다</p>
            <div className="suggestions">
              {SUGGESTIONS.map((s) => (
                <button key={s} className="suggestion-chip" onClick={() => send(s)}>{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((msg, idx) => (
              <div key={msg.id} className={`message ${msg.role}`}>
                <div className="bubble">
                  {msg.content || (msg.loading ? (
                    <span className="typing-dots"><span /><span /><span /></span>
                  ) : '')}
                </div>
                {!msg.loading && msg.sources?.length > 0 && (
                  <div className="sources">
                    출처: {msg.sources.map((s) => <span key={s}>{s}</span>)}
                  </div>
                )}
                {msg.role === 'bot' && !msg.loading && msg.content && (
                  <FeedbackBar
                    msgId={msg.id}
                    question={lastUserQ(idx)}
                    answer={msg.content}
                    sessionId={sessionId}
                  />
                )}
              </div>
            ))}
            {messages.length > 1 && (
              <div style={{ textAlign:'center', margin:'4px 0' }}>
                <button
                  style={{ fontSize:12, color:'var(--text-2)', background:'none', border:'none', cursor:'pointer', padding:'4px 10px', borderRadius:6 }}
                  onClick={() => setMessages([])}
                >
                  ↺ 새 대화 시작
                </button>
              </div>
            )}
          </>
        )}
        <div ref={messagesEndRef} />
      </div>

      <div className="input-area">
        <div className="input-row">
          <textarea
            ref={textareaRef}
            className="chat-input"
            rows={1}
            placeholder="인사 규정에 대해 질문하세요... (Shift+Enter로 줄바꿈)"
            value={input}
            onChange={(e) => { setInput(e.target.value); autoResize(); }}
            onKeyDown={onKeyDown}
            disabled={loading}
          />
          <button className="btn-send" onClick={() => send()} disabled={loading || !input.trim()}>↑</button>
        </div>
        <div className="input-hint">등록된 문서 기반으로 답변 · 민감 정보는 입력하지 마세요</div>
        <div className="input-hint">
          질문·답변·피드백은 서버에 저장되며 관리자가 통계(질문 내용 포함)로 볼 수 있습니다
          {notice?.retentionDays ? ` · ${notice.retentionDays}일 뒤 삭제` : ''}
          {notice?.externalProvider ? ` · 질문과 관련 문서 발췌가 국외 AI 서비스(${notice.externalProvider})로 전송됩니다` : ''}
        </div>
      </div>
    </div>
  );
}
