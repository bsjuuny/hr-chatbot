import { NextResponse } from 'next/server';
import { query } from '@/lib/db';

export async function GET() {
  try {
    const { rows } = await query('SELECT COUNT(*) AS total FROM documents');
    const { rows: chunks } = await query('SELECT COUNT(*) AS total FROM chunks');
    const { rows: embedded } = await query(
      "SELECT COUNT(*) AS total FROM chunks WHERE embedding IS NOT NULL",
    );

    let pgvector = false;
    try {
      await query("SELECT '[1,2,3]'::vector");
      pgvector = true;
    } catch {}

    return NextResponse.json({
      ok: true,
      documents: Number(rows[0].total),
      chunks: Number(chunks[0].total),
      embedded: Number(embedded[0].total),
      pgvector,
      mode: process.env.AI_MODE || 'search',
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e.message }, { status: 500 });
  }
}
