'use client';

import { useState, useEffect, useRef } from 'react';

const CATEGORIES = [
  { value: 'general', label: '일반' },
  { value: 'leave', label: '휴가/휴직' },
  { value: 'salary', label: '급여/복지' },
  { value: 'conduct', label: '복무/행동강령' },
  { value: 'safety', label: '안전/보건' },
  { value: 'recruit', label: '채용/퇴직' },
];

function formatDate(d) {
  return new Date(d).toLocaleDateString('ko-KR', { year: 'numeric', month: '2-digit', day: '2-digit' });
}

/* ── SVG 막대 차트 (일별 질문수) ── */
function DailyBarChart({ data }) {
  if (!data || data.length === 0) {
    return <div style={{ color:'var(--text-2)', fontSize:13, padding:'20px 0' }}>최근 14일간 데이터가 없습니다</div>;
  }
  const W = 600, H = 160, PAD = { t:16, r:16, b:36, l:44 };
  const chartW = W - PAD.l - PAD.r;
  const chartH = H - PAD.t - PAD.b;
  const max = Math.max(...data.map((d) => Number(d.cnt)), 1);
  const barW = Math.min(32, chartW / data.length - 4);

  // 날짜 목록 (최근 14일 빈 날 포함)
  const today = new Date(); today.setHours(0,0,0,0);
  const days = Array.from({ length: 14 }, (_, i) => {
    const d = new Date(today); d.setDate(d.getDate() - 13 + i);
    return d.toISOString().slice(0, 10);
  });

  const lookup = Object.fromEntries(data.map((d) => [String(d.day).slice(0, 10), Number(d.cnt)]));
  const ticks = [0, Math.ceil(max / 2), max];

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width:'100%', maxWidth:W, display:'block', overflow:'visible' }}>
      {/* y축 눈금선 */}
      {ticks.map((v) => {
        const y = PAD.t + chartH - (v / max) * chartH;
        return (
          <g key={v}>
            <line x1={PAD.l} y1={y} x2={PAD.l + chartW} y2={y} stroke="var(--border)" strokeWidth={1} />
            <text x={PAD.l - 6} y={y + 4} textAnchor="end" fontSize={10} fill="var(--text-2)">{v}</text>
          </g>
        );
      })}
      {/* 막대 */}
      {days.map((day, i) => {
        const cnt = lookup[day] || 0;
        const x = PAD.l + (i / days.length) * chartW + (chartW / days.length - barW) / 2;
        const barH = (cnt / max) * chartH;
        const y = PAD.t + chartH - barH;
        const label = day.slice(5); // MM-DD
        return (
          <g key={day}>
            <rect x={x} y={y} width={barW} height={Math.max(barH, 0)} fill="var(--brand)" rx={3} opacity={cnt ? 1 : 0.12} />
            {i % 2 === 0 && (
              <text x={x + barW / 2} y={H - 6} textAnchor="middle" fontSize={9} fill="var(--text-2)">{label}</text>
            )}
            {cnt > 0 && barH > 14 && (
              <text x={x + barW / 2} y={y + 12} textAnchor="middle" fontSize={9} fill="#fff">{cnt}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/* ── 피드백 만족도 미터 ── */
function FeedbackMeter({ good, bad, total }) {
  if (!total || total === 0) return <div style={{ color:'var(--text-2)', fontSize:13 }}>피드백 없음</div>;
  const pct = Math.round((good / total) * 100);
  return (
    <div>
      <div style={{ display:'flex', justifyContent:'space-between', fontSize:12, color:'var(--text-2)', marginBottom:4 }}>
        <span>만족도</span><span>{pct}% ({good}/{total})</span>
      </div>
      <div style={{ height:10, background:'var(--border)', borderRadius:5, overflow:'hidden' }}>
        <div style={{ height:'100%', width:`${pct}%`, background: pct >= 70 ? '#22c55e' : pct >= 40 ? '#f59e0b' : '#ef4444', borderRadius:5, transition:'width .5s' }} />
      </div>
      <div style={{ display:'flex', gap:12, marginTop:6, fontSize:12, color:'var(--text-2)' }}>
        <span>👍 {good}</span><span>👎 {bad}</span>
      </div>
    </div>
  );
}

export default function AdminPage() {
  const [authed, setAuthed] = useState(false);
  const [adminPw, setAdminPw] = useState('');
  const [authError, setAuthError] = useState('');
  const [tab, setTab] = useState('docs');

  const [docs, setDocs] = useState([]);
  const [status, setStatus] = useState(null);
  const [statsData, setStatsData] = useState(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [statsError, setStatsError] = useState('');

  const [uploading, setUploading] = useState(false);
  const [uploadMsg, setUploadMsg] = useState('');
  const [uploadError, setUploadError] = useState('');
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('general');
  const [file, setFile] = useState(null);
  const [dragOver, setDragOver] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const fileInputRef = useRef(null);

  const login = async () => {
    setAuthError('');
    const res = await fetch('/api/admin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: adminPw }),
    });
    const data = await res.json();
    if (data.ok) { setAuthed(true); setAdminPw(''); loadDocs(); }
    else setAuthError(data.error || '인증 실패');
  };

  const logout = async () => {
    await fetch('/api/admin', { method: 'DELETE' }).catch(() => {});
    setAuthed(false);
    setStatsData(null);
    setDocs([]);
  };

  // 세션 쿠키가 아직 유효하면(새로고침 등) 다시 로그인하지 않아도 되게 한다.
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/admin');
        if (res.ok) { setAuthed(true); loadDocs(); }
      } catch {}
    })();
  }, []);

  const loadDocs = async () => {
    const [docsRes, statusRes] = await Promise.all([
      fetch('/api/docs'),
      fetch('/api/setup'),
    ]);
    const docsData = await docsRes.json();
    const statusData = await statusRes.json();
    setDocs(docsData.documents || []);
    setStatus(statusData);
  };

  const loadStats = async () => {
    setStatsLoading(true);
    setStatsError('');
    try {
      const res = await fetch('/api/stats');
      const data = await res.json();
      if (data.ok) setStatsData(data);
      else setStatsError(data.error || '불러오기 실패');
    } catch (e) {
      setStatsError(e.message);
    } finally {
      setStatsLoading(false);
    }
  };

  useEffect(() => {
    if (authed && tab === 'stats' && !statsData) loadStats();
  }, [authed, tab, statsData]);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (!file) { setUploadError('파일을 선택해주세요'); return; }
    setUploading(true); setUploadMsg(''); setUploadError('');
    const fd = new FormData();
    fd.append('file', file);
    fd.append('title', title || file.name.replace(/\.[^.]+$/, ''));
    fd.append('category', category);
    try {
      const res = await fetch('/api/docs', { method: 'POST', body: fd });
      const data = await res.json();
      if (data.ok) {
        setUploadMsg(`등록 완료: ${data.chunks}개 청크, ${data.embedded}개 임베딩`);
        setFile(null); setTitle(''); loadDocs();
      } else { setUploadError(data.error || '업로드 실패'); }
    } catch (e) { setUploadError(e.message); }
    finally { setUploading(false); }
  };

  const handleDelete = async (id, docTitle) => {
    if (!confirm(`"${docTitle}" 문서를 삭제할까요?`)) return;
    setDeletingId(id);
    try { await fetch(`/api/docs?id=${id}`, { method: 'DELETE' }); loadDocs(); }
    finally { setDeletingId(null); }
  };

  const onDrop = (e) => {
    e.preventDefault(); setDragOver(false);
    const f = e.dataTransfer.files[0];
    if (f) setFile(f);
  };

  if (!authed) {
    return (
      <div className="admin-container">
        <div className="login-box">
          <h2>관리자 로그인</h2>
          {authError && <div className="alert alert-error">{authError}</div>}
          <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
            <input type="password" className="form-input" placeholder="관리자 비밀번호"
              value={adminPw} onChange={(e) => setAdminPw(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && login()} autoFocus />
            <button className="btn btn-primary" onClick={login}>로그인</button>
          </div>
          <div style={{ marginTop:16 }}>
            <a href="/" style={{ fontSize:13, color:'var(--text-2)' }}>← 챗봇으로 돌아가기</a>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-container">
      <div className="admin-header">
        <div style={{ display:'flex', justifyContent:'space-between', alignItems:'flex-start' }}>
          <div>
            <h1>HR 챗봇 관리</h1>
            <p>문서를 등록하면 챗봇이 해당 내용을 참고하여 답변합니다</p>
          </div>
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            {status && <span className="mode-badge">MODE: {status.mode?.toUpperCase()}</span>}
            <button className="btn" onClick={logout} style={{ padding:'8px 14px', fontSize:13 }}>로그아웃</button>
            <a href="/" className="btn btn-primary" style={{ textDecoration:'none', padding:'8px 14px' }}>챗봇 열기</a>
          </div>
        </div>
      </div>

      {/* 탭 네비게이션 */}
      <div style={{ display:'flex', gap:4, padding:'0 24px', borderBottom:'1px solid var(--border)', background:'var(--surface)' }}>
        {[
          { key:'docs', label:'문서 관리' },
          { key:'stats', label:'통계 대시보드' },
        ].map((t) => (
          <button key={t.key} onClick={() => setTab(t.key)}
            style={{ padding:'12px 16px', border:'none', background:'none', cursor:'pointer', fontSize:14, fontWeight: tab === t.key ? 600 : 400,
              color: tab === t.key ? 'var(--brand)' : 'var(--text-2)', borderBottom: tab === t.key ? '2px solid var(--brand)' : '2px solid transparent', marginBottom:-1, transition:'all .15s' }}>
            {t.label}
          </button>
        ))}
      </div>

      {/* 탭: 문서 관리 */}
      {tab === 'docs' && (
        <>
          {status && (
            <div className="card">
              <h2>시스템 현황</h2>
              <div className="stats-grid">
                <div className="stat-item"><div className="num">{status.documents ?? '-'}</div><div className="label">등록 문서</div></div>
                <div className="stat-item"><div className="num">{status.chunks ?? '-'}</div><div className="label">청크 수</div></div>
                <div className="stat-item"><div className="num">{status.embedded ?? '-'}</div><div className="label">임베딩</div></div>
                <div className="stat-item"><div className="num">{status.pgvector ? '✓' : '✗'}</div><div className="label">pgvector</div></div>
              </div>
            </div>
          )}

          <div className="card">
            <h2>문서 등록</h2>
            <form className="upload-form" onSubmit={handleUpload}>
              <div className="form-row">
                <input className="form-input" placeholder="문서 제목 (비우면 파일명 사용)"
                  value={title} onChange={(e) => setTitle(e.target.value)} />
                <select className="form-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </div>
              <div className={`file-drop${dragOver ? ' drag-over' : ''}`}
                onClick={() => fileInputRef.current?.click()}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
                <input type="file" ref={fileInputRef} accept=".pdf,.docx,.doc,.txt,.md"
                  onChange={(e) => setFile(e.target.files[0] || null)} />
                {file ? <span style={{ color:'var(--brand)', fontWeight:500 }}>{file.name}</span>
                  : '파일을 드래그하거나 클릭해서 선택하세요 (PDF, DOCX, TXT)'}
              </div>
              {uploadMsg && <div className="alert alert-success">{uploadMsg}</div>}
              {uploadError && <div className="alert alert-error">{uploadError}</div>}
              <div>
                <button className="btn btn-primary" type="submit" disabled={uploading || !file}>
                  {uploading ? '처리 중...' : '문서 등록'}
                </button>
              </div>
            </form>
          </div>

          <div className="card">
            <h2>등록된 문서 ({docs.length})</h2>
            {docs.length === 0 ? (
              <p style={{ color:'var(--text-2)', fontSize:14 }}>등록된 문서가 없습니다</p>
            ) : (
              <div style={{ overflowX:'auto' }}>
                <table className="doc-table">
                  <thead>
                    <tr><th>제목</th><th>카테고리</th><th>청크</th><th>등록일</th><th></th></tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <div style={{ fontWeight:500 }}>{d.title}</div>
                          <div style={{ fontSize:12, color:'var(--text-2)' }}>{d.filename}</div>
                        </td>
                        <td><span className="badge badge-blue">{CATEGORIES.find((c) => c.value === d.category)?.label || d.category}</span></td>
                        <td>
                          <span className="badge badge-gray">{d.chunk_count}개</span>
                          {Number(d.embedded_count) > 0 && <span className="badge badge-green" style={{ marginLeft:4 }}>임베딩</span>}
                        </td>
                        <td style={{ color:'var(--text-2)', fontSize:13 }}>{formatDate(d.created_at)}</td>
                        <td>
                          <button className="btn btn-danger" onClick={() => handleDelete(d.id, d.title)}
                            disabled={deletingId === d.id} style={{ padding:'5px 12px', fontSize:13 }}>
                            {deletingId === d.id ? '삭제 중...' : '삭제'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}

      {/* 탭: 통계 대시보드 */}
      {tab === 'stats' && (
        <>
          <div style={{ padding:'16px 24px 0', display:'flex', justifyContent:'flex-end' }}>
            <button className="btn" onClick={() => { if (statsData) setStatsData(null); else loadStats(); }}
              style={{ fontSize:13, padding:'6px 14px' }}>새로고침</button>
          </div>

          {statsLoading && (
            <div className="card" style={{ textAlign:'center', color:'var(--text-2)' }}>데이터 불러오는 중...</div>
          )}
          {statsError && (
            <div className="card"><div className="alert alert-error">{statsError}</div></div>
          )}

          {statsData && (
            <>
              {/* 요약 수치 */}
              <div className="card">
                <h2>30일 요약</h2>
                <div className="stats-grid">
                  <div className="stat-item">
                    <div className="num">{statsData.totalSessions}</div>
                    <div className="label">총 세션</div>
                  </div>
                  <div className="stat-item">
                    <div className="num">{statsData.daily?.reduce((s, d) => s + Number(d.cnt), 0) ?? 0}</div>
                    <div className="label">최근 14일 질문</div>
                  </div>
                  <div className="stat-item">
                    <div className="num">{statsData.noMatchCount}</div>
                    <div className="label">미응답 수</div>
                  </div>
                  <div className="stat-item">
                    <div className="num">{statsData.feedback?.total ?? 0}</div>
                    <div className="label">피드백 수</div>
                  </div>
                </div>
              </div>

              {/* 일별 질문 차트 */}
              <div className="card">
                <h2>일별 질문 수 (최근 14일)</h2>
                <div style={{ marginTop:12, overflowX:'auto' }}>
                  <DailyBarChart data={statsData.daily} />
                </div>
              </div>

              {/* 피드백 + 인기 질문 */}
              <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16, padding:'0 24px' }}>
                <div className="card" style={{ margin:0 }}>
                  <h2>사용자 만족도</h2>
                  <div style={{ marginTop:12 }}>
                    <FeedbackMeter
                      good={Number(statsData.feedback?.good || 0)}
                      bad={Number(statsData.feedback?.bad || 0)}
                      total={Number(statsData.feedback?.total || 0)}
                    />
                  </div>
                </div>

                <div className="card" style={{ margin:0 }}>
                  <h2>인기 질문 TOP 10</h2>
                  {(!statsData.topQuestions || statsData.topQuestions.length === 0) ? (
                    <p style={{ color:'var(--text-2)', fontSize:13, marginTop:8 }}>데이터 없음</p>
                  ) : (
                    <ol style={{ paddingLeft:18, marginTop:8 }}>
                      {statsData.topQuestions.slice(0, 10).map((q, i) => (
                        <li key={i} style={{ fontSize:13, color:'var(--text)', marginBottom:5, lineHeight:1.4 }}>
                          <span>{q.content.length > 40 ? q.content.slice(0, 40) + '…' : q.content}</span>
                          <span style={{ marginLeft:6, color:'var(--text-2)', fontSize:11 }}>({q.cnt}회)</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
