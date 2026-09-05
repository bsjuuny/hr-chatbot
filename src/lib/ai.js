/**
 * AI 어댑터 팩토리
 * AI_MODE 환경변수 하나로 전략 교체
 */

let _adapter = null;

async function getAdapter() {
  if (_adapter) return _adapter;

  const mode = (process.env.AI_MODE || 'search').toLowerCase();

  switch (mode) {
    case 'ollama':
      _adapter = await import('./adapters/ollama.js');
      break;
    case 'claude':
      _adapter = await import('./adapters/claude.js');
      break;
    case 'openai':
      _adapter = await import('./adapters/openai.js');
      break;
    case 'search':
    default:
      _adapter = await import('./adapters/search.js');
      break;
  }

  console.log(`[ai] 모드: ${mode}`);
  return _adapter;
}

export async function searchChunks(userQuery, topK = 5) {
  const a = await getAdapter();
  return a.searchChunks(userQuery, topK);
}

export async function generateAnswer(userQuery, chunks, onToken, history = []) {
  const a = await getAdapter();
  return a.generateAnswer(userQuery, chunks, onToken, history);
}

export async function embed(text) {
  const a = await getAdapter();
  return a.embed(text);
}
