import { NextResponse } from 'next/server';
import { query } from '@/lib/db';
import { extractText, ingestDocument, deleteDocument } from '@/lib/ingest';
import { verifySession, sessionTokenFrom } from '@/lib/adminAuth';

export const runtime = 'nodejs';

function requireAdmin(req) {
  if (!verifySession(sessionTokenFrom(req))) {
    return NextResponse.json({ error: '인증 필요' }, { status: 401 });
  }
  return null;
}

// 문서 목록 조회
export async function GET(req) {
  const unauthorized = requireAdmin(req);
  if (unauthorized) return unauthorized;
  try {
    const { rows } = await query(
      `SELECT d.id, d.title, d.filename, d.category, d.created_at,
              COUNT(c.id) AS chunk_count,
              COUNT(c.embedding) AS embedded_count
       FROM documents d
       LEFT JOIN chunks c ON c.document_id = d.id
       GROUP BY d.id
       ORDER BY d.created_at DESC`,
    );
    return NextResponse.json({ documents: rows });
  } catch (e) {
    console.error('[docs]', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}

// 문서 업로드
export async function POST(req) {
  const unauthorized = requireAdmin(req);
  if (unauthorized) return unauthorized;
  try {
    const formData = await req.formData();
    const file = formData.get('file');
    const title = formData.get('title') || '';
    const category = formData.get('category') || 'general';

    if (!file) {
      return NextResponse.json({ error: '파일이 없습니다' }, { status: 400 });
    }

    const maxMB = Number(process.env.MAX_FILE_SIZE_MB || 10);
    if (file.size > maxMB * 1024 * 1024) {
      return NextResponse.json(
        { error: `파일 크기는 ${maxMB}MB 이하여야 합니다` },
        { status: 400 },
      );
    }

    const allowed = [
      'application/pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/msword',
      'text/plain',
      'text/markdown',
    ];
    if (!allowed.includes(file.type) && !file.name.match(/\.(txt|md|pdf|docx|doc)$/i)) {
      return NextResponse.json(
        { error: 'PDF, Word(.docx), 텍스트 파일만 업로드 가능합니다' },
        { status: 400 },
      );
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const text = await extractText(buffer, file.type);

    if (!text || text.trim().length < 10) {
      return NextResponse.json({ error: '파일에서 텍스트를 추출하지 못했습니다' }, { status: 400 });
    }

    const result = await ingestDocument({
      title: title || file.name.replace(/\.[^.]+$/, ''),
      filename: file.name,
      mimeType: file.type,
      category,
      text,
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error('[docs]', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}

// 문서 삭제
export async function DELETE(req) {
  const unauthorized = requireAdmin(req);
  if (unauthorized) return unauthorized;
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id 필요' }, { status: 400 });

    await deleteDocument(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error('[docs]', e);
    return NextResponse.json({ error: '서버 오류가 발생했어요' }, { status: 500 });
  }
}
