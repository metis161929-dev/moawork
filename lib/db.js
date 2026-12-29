// Supabase 연결. 비밀 키는 서버 환경 변수에만 있고 브라우저로 보내지 않습니다.
const PHOTO_BUCKET = 'photos';

async function call(path, { method = 'GET', body, headers = {} } = {}) {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, ''), key = (process.env.SUPABASE_SECRET_KEY || '').trim();
  if (!url || !key) throw Object.assign(new Error('SUPABASE_URL 또는 SUPABASE_SECRET_KEY가 없습니다.'), { setup: true });
  const res = await fetch(url + path, {
    method, body, signal: AbortSignal.timeout(15000),
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { authorization: `Bearer ${key}` } : {}), ...headers },
  });
  if (res.ok) return res;
  const detail = await res.json().catch(() => ({}));
  throw Object.assign(new Error(`Supabase ${method} ${path.split('?')[0]} ${res.status} ${detail.message || ''}`), { status: res.status, code: detail.code });
}

// 바뀐 줄을 돌려받습니다. 조건에 맞는 줄이 없으면 빈 배열입니다.
async function db(path, method = 'GET', body, prefer = 'return=representation') {
  const res = await call(`/rest/v1/${path}`, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(method === 'GET' ? {} : { prefer }) },
  });
  const text = await res.text();
  return text ? JSON.parse(text) : [];
}

const savePhoto = (id, bytes) => call(`/storage/v1/object/${PHOTO_BUCKET}/${id}`, { method: 'POST', body: bytes, headers: { 'content-type': 'image/jpeg' } });
const loadPhoto = async id => Buffer.from(await (await call(`/storage/v1/object/${PHOTO_BUCKET}/${id}`)).arrayBuffer());

// 공개되지 않는 사진 보관함을 준비합니다. 이미 있으면 그대로 둡니다.
async function ensureBucket() {
  const buckets = await (await call('/storage/v1/bucket')).json();
  const found = buckets.find(b => b.id === PHOTO_BUCKET);
  if (found?.public) throw new Error('사진 보관함이 공개로 되어 있습니다. Supabase에서 비공개로 바꿔 주세요.');
  if (!found) await call('/storage/v1/bucket', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: PHOTO_BUCKET, name: PHOTO_BUCKET, public: false, file_size_limit: 3000000, allowed_mime_types: ['image/jpeg'] }) });
}

module.exports = { db, savePhoto, loadPhoto, ensureBucket };
