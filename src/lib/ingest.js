/**
 * 문서 업로드 → 청크 분할 → 임베딩 저장 파이프라인
 */

import { query } from './db.js';
import { embed } from './ai.js';

const CHUNK_SIZE  = 600;  // 청크당 최대 글자 수
const CHUNK_OVERLAP = 100; // 청크 간 중첩 글자 수

/**
 * 텍스트를 겹침이 있는 청크로 분할
 */
function splitChunks(text) {
  const chunks = [];
  let start = 0;
  const clean = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  while (start < clean.length) {
    let end = start + CHUNK_SIZE;

    // 문장 경계에서 자르기 (마침표·줄바꿈 우선)
    if (end < clean.length) {
      const boundary = clean.lastIndexOf('\n', end);
      if (boundary > start + CHUNK_SIZE * 0.5) end = boundary;
    }

    chunks.push(clean.slice(start, Math.min(end, clean.length)).trim());
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }

  return chunks.filter(c => c.length > 20);
}

/**
 * 파일 버퍼에서 텍스트 추출 (PDF / DOCX / TXT)
 */
export async function extractText(buffer, mimeType) {
  if (mimeType === 'application/pdf') {
    const pdfParse = (await import('pdf-parse/lib/pdf-parse.js')).default;
    const data = await pdfParse(buffer);
    return data.text;
  }

  if (
    mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
    mimeType === 'application/msword'
  ) {
    const mammoth = (await import('mammoth')).default;
    const result = await mammoth.extractRawText({ buffer });
    return result.value;
  }

  // TXT / Markdown 등
  return buffer.toString('utf-8');
}

/**
 * 문서 저장 + 청크 분할 + 임베딩 (가능하면)
 */
export async function ingestDocument({ title, filename, mimeType, category, text }) {
  // 1. 문서 레코드 저장
  const { rows: [doc] } = await query(
    `INSERT INTO documents (title, filename, mime_type, category)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [title, filename, mimeType, category || 'general'],
  );

  // 2. 청크 분할
  const chunks = splitChunks(text);
  if (chunks.length === 0) {
    throw new Error('문서에서 텍스트를 추출할 수 없습니다');
  }

  // 3. 청크 저장 (임베딩 포함 시도)
  let embeddedCount = 0;
  let embeddingFailed = 0;
  for (let i = 0; i < chunks.length; i++) {
    let embedding = null;
    try {
      embedding = await embed(chunks[i]);
      if (embedding) embeddedCount++;
    } catch (e) {
      // 임베딩 실패해도 FTS로 검색 가능하므로 계속
      embeddingFailed++;
    }

    if (embedding) {
      const vectorStr = `[${embedding.join(',')}]`;
      await query(
        `INSERT INTO chunks (document_id, chunk_index, content, embedding)
         VALUES ($1, $2, $3, $4::vector)`,
        [doc.id, i, chunks[i], vectorStr],
      );
    } else {
      await query(
        `INSERT INTO chunks (document_id, chunk_index, content)
         VALUES ($1, $2, $3)`,
        [doc.id, i, chunks[i]],
      );
    }
  }

  return {
    documentId: doc.id,
    chunks: chunks.length,
    embedded: embeddedCount,
    embeddingFailed,
  };
}

/**
 * 문서 삭제 (cascades to chunks). 이 문서를 근거로 한 답변·피드백과, 발췌가 복사된 옛 행도 지운다.
 */
export async function deleteDocument(documentId) {
  // 청크가 남아 있는 동안 비교해야 하므로 문서보다 먼저 지운다.
  const containsChunk = (column) =>
    `EXISTS (SELECT 1 FROM chunks c WHERE c.document_id = $1 AND strpos(${column}, btrim(c.content)) > 0)`;
  await query(
    `DELETE FROM chat_sessions WHERE role = 'assistant'
       AND ($1::uuid = ANY(source_document_ids) OR ${containsChunk('chat_sessions.content')})`,
    [documentId],
  );
  await query(`DELETE FROM feedback WHERE $1::uuid = ANY(source_document_ids) OR ${containsChunk('feedback.answer')}`, [documentId]);
  await query('DELETE FROM documents WHERE id = $1', [documentId]);
}
