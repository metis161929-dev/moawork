// 화면이 부르는 주소(/api/...)를 처리합니다.
// 모든 요청에서 로그인, 접근 막힘 여부, 권한을 서버가 다시 확인합니다.
const { createHash, randomBytes, randomUUID } = require('crypto');
const { db, savePhoto, loadPhoto } = require('./db');
const { hashPassword, checkPassword, temporaryPassword } = require('./password');

const COOKIE = 'ourside', SESSION_DAYS = 30, RECENT_DAYS = 14, MAX_ATTEMPTS = 10;
const POSITIONS = ['셀러', '포장', '픽업', '웨이팅', '홀 체크', '바'];
const NOTICE_TYPES = ['일반 공지', '업무 변경', '임시 안내'], GROUPS = ['오픈', '중간', '마감'];
const LOSS_TYPES = ['오픈', '업무 중', '마감'], LOSS_UNITS = ['g', 'ea', 'ml'];
const LOSS_REASONS = ['로스 폐기', '상미기한 폐기', '전처리 로스', '낙하', '기타'];

class Refuse extends Error { constructor(status, message, extra) { super(message); this.status = status; this.extra = extra; } }
const bad = message => { throw new Refuse(400, message); };
const gone = () => { throw new Refuse(404, '이미 삭제되었거나 바뀐 기록이에요.'); };

// 입력값 확인
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const text = (v, label, max, required = true) => {
  const s = typeof v === 'string' ? v.trim() : '';
  if (required && !s) bad(`${label}을(를) 입력해 주세요.`);
  if (s.length > max) bad(`${label}은(는) ${max}자까지 쓸 수 있어요.`);
  return s;
};
const oneOf = (v, list, label) => list.includes(v) ? v : bad(`${label}을(를) 다시 골라 주세요.`);
const date = (v, label = '날짜') => typeof v === 'string' && /^20\d\d-\d\d-\d\d$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v) ? v : bad(`${label}를 확인해 주세요.`);
const photo = v => {
  if (!v) return '';
  const id = String(v).replace('/api/photos/', '');
  return UUID.test(id) ? id : bad('사진을 다시 골라 주세요.');
};
const photoList = v => Array.isArray(v) && v.length <= 3 ? v.map(photo).filter(Boolean) : bad('사진은 최대 3장까지 올릴 수 있어요.');
const array = (v, max, message) => Array.isArray(v) && v.length && v.length <= max ? v : bad(message);

// 저장된 값을 화면에서 쓰는 모양으로 바꿉니다.
const today = (add = 0) => new Date(Date.now() + add * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
const time = t => new Date(t).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });
const stamp = (name, at) => at ? `${name} · ${time(at)}` : '';
const photoUrl = id => id ? `/api/photos/${id}` : '';
const stampNow = (me, field, on = true) => ({ [`${field}_by`]: on ? me.name : null, [`${field}_at`]: on ? new Date().toISOString() : null });
const author = me => ({ member_id: me.id, by_name: me.name });

const boss = me => me.role !== 'staff';
const hash = token => createHash('sha256').update(token).digest('hex');
const cookieOf = req => (req.headers.cookie || '').split(/;\s*/).find(c => c.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1) || '';
const setCookie = (req, res, token, days) => res.setHeader('set-cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${days * 86400}${(req.headers['x-forwarded-proto'] || '').startsWith('https') ? '; Secure' : ''}`);
const profile = m => ({ id: m.id, name: m.name, login: m.login_id, role: m.role, mustChange: m.must_change });

async function whoIs(req) {
  const token = cookieOf(req);
  if (!token) return null;
  const [s] = await db(`sessions?token_hash=eq.${hash(token)}&expires_at=gt.${new Date().toISOString()}&select=members(id,name,login_id,role,active,must_change)`);
  return s?.members.active ? s.members : null;
}

async function login({ req, res, body }) {
  const id = text(body.id, '아이디', 40).toLowerCase(), password = typeof body.password === 'string' ? body.password.slice(0, 200) : '';
  const [m] = await db('rpc/begin_login', 'POST', { p_login: id });
  if (m && m.attempts > MAX_ATTEMPTS) throw new Refuse(429, '로그인을 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.');
  if (!await checkPassword(password, m?.password_hash)) throw new Refuse(401, '아이디 또는 비밀번호가 맞지 않아요.');
  if (!m.active) throw new Refuse(403, '접근이 막힌 계정이에요. 직급자에게 문의해 주세요.');
  const token = randomBytes(32).toString('base64url');
  await Promise.all([
    db('sessions', 'POST', { token_hash: hash(token), member_id: m.id, expires_at: new Date(Date.now() + SESSION_DAYS * 86400000).toISOString() }),
    db(`members?id=eq.${m.id}`, 'PATCH', { attempts: 0 }),
    db(`sessions?expires_at=lt.${new Date().toISOString()}`, 'DELETE'),
  ]);
  setCookie(req, res, token, SESSION_DAYS);
  return profile(m);
}

async function logout({ req, res }) {
  await db(`sessions?token_hash=eq.${hash(cookieOf(req))}`, 'DELETE');
  setCookie(req, res, '', 0);
}

async function changePassword({ req, me, body }) {
  const next = typeof body.next === 'string' ? body.next : '';
  if (next.length < 8 || next.length > 200) bad('새 비밀번호는 8자 이상으로 정해 주세요.');
  if (next === body.current) bad('지금과 다른 비밀번호로 정해 주세요.');
  // 로그인과 같은 횟수 제한을 적용합니다.
  const [m] = await db('rpc/begin_login', 'POST', { p_login: me.login_id });
  if (m.attempts > MAX_ATTEMPTS) throw new Refuse(429, '비밀번호를 여러 번 틀렸어요. 10분 뒤에 다시 시도해 주세요.');
  if (!await checkPassword(String(body.current ?? '').slice(0, 200), m.password_hash)) bad('지금 비밀번호가 맞지 않아요.');
  await db(`members?id=eq.${me.id}`, 'PATCH', { password_hash: await hashPassword(next), must_change: false, attempts: 0 });
  await db(`sessions?member_id=eq.${me.id}&token_hash=neq.${hash(cookieOf(req))}`, 'DELETE');
}

// 화면에 필요한 내용을 한 번에 보냅니다.
async function state({ me, query }) {
  if (me.must_change) return { me: profile(me) };
  const now = today(), day = query.day ? date(query.day) : now, lossDay = query.lossDay ? date(query.lossDay) : now, days = [...new Set([now, day])].join(','), recent = today(-RECENT_DAYS);
  const [notices, guides, tasks, done, comments, losses, extensions, kinds] = await Promise.all([
    db('notices?hidden_at=is.null&select=*,notice_reads(member_id,members(name)),comments(by_name,body,created_at)&order=created_at.desc&comments.order=created_at&notice_reads.order=created_at&limit=300'),
    db('guide_versions?order=id.desc&limit=500'),
    db('tasks?hidden_at=is.null&order=created_at'),
    db(`task_done?day=in.(${days})`),
    db(`comments?day=in.(${days})&order=created_at`),
    db(`losses?or=(date.gte.${recent},date.eq.${lossDay})&order=created_at.desc`),
    db(`extensions?or=(date.gte.${recent},date.eq.${lossDay},done_at.is.null)&order=created_at.desc`),
    db('loss_kinds?select=names'),
  ]);
  const comment = c => ({ by: c.by_name, time: time(c.created_at), text: c.body });
  const record = r => ({ id: r.id, date: r.date, memo: r.memo, by: r.by_name, mine: r.member_id === me.id, time: time(r.created_at), checked: stamp(r.checked_by, r.checked_at), edited: stamp(r.edited_by, r.edited_at) });
  const byDay = {};
  for (const c of comments) (byDay[`${c.day}:${c.task_id}`] ??= []).push(comment(c));
  return {
    me: profile(me),
    data: {
      notices: notices.map(n => {
        const followup = notices.find(x => x.related === n.id)?.id;
        return {
          id: n.id, title: n.title, type: n.type, body: n.body, positions: n.positions, photos: n.photos.map(photoUrl), related: n.related, followup,
          status: n.type !== '임시 안내' ? '게시 중' : followup ? '조치 완료' : '적용 중',
          by: n.by_name, date: new Date(n.created_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }),
          read: n.notice_reads.map(r => r.members.name), seen: n.notice_reads.some(r => r.member_id === me.id), comments: n.comments.map(comment),
        };
      }),
      guides: POSITIONS.map(name => {
        const versions = guides.filter(g => g.name === name);
        return { name, body: versions[0]?.body || '', history: versions.map((v, i) => ({ time: time(v.created_at), by: v.by_name, old: versions[i + 1]?.body || '', next: v.body })) };
      }),
      tasks: tasks.map(t => ({ id: t.id, title: t.title, group: t.time_group, area: t.area, photo: t.photo })),
      done: Object.fromEntries(done.map(d => [`${d.day}:${d.task_id}`, { by: d.by_name, time: time(d.created_at), photos: d.photos.map(photoUrl) }])),
      comments: byDay,
      losses: losses.map(r => ({ ...record(r), type: r.type, net: r.net, lines: r.lines.map(l => ({ ...l, photo: photoUrl(l.photo) })) })),
      extensions: extensions.map(r => ({ ...record(r), item: r.item, from: r.from_date || '', to: r.to_date, photo: photoUrl(r.photo), done: stamp(r.done_by, r.done_at) })),
      lossKinds: kinds[0].names,
    },
  };
}

async function upload({ body }) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(typeof body.image === 'string' ? body.image : '');
  const bytes = match ? Buffer.from(match[1], 'base64') : Buffer.alloc(0);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.length > 3000000) bad('이 사진은 올릴 수 없어요. 다른 사진을 골라 주세요.');
  const id = randomUUID();
  await savePhoto(id, bytes);
  return { url: photoUrl(id) };
}

async function showPhoto({ res, id }) {
  const bytes = await loadPhoto(id).catch(e => { if (e.status === 400 || e.status === 404) gone(); throw e; });
  res.setHeader('content-type', 'image/jpeg');
  res.setHeader('cache-control', 'private, max-age=3600');
  res.end(bytes);
}

// 직원 계정. 직급자는 직원만, 최고권한자는 직원과 직급자를 관리합니다. 최고권한자 계정은 여기서 바꿀 수 없습니다.
const canManage = (me, id) => `members?id=eq.${id}&role=in.(${me.role === 'owner' ? 'staff,manager' : 'staff'})`;
const members = async () => (await db('members?select=id,name,login_id,role,active,must_change,created_at&order=active.desc,created_at')).map(m => ({ ...profile(m), active: m.active }));

async function addMember({ me, body }) {
  const name = text(body.name, '이름', 20), login = text(body.login, '아이디', 40).toLowerCase(), role = body.role === 'manager' ? 'manager' : 'staff';
  if (!/^[a-z0-9._-]{3,20}$/.test(login)) bad('아이디는 영문과 숫자로 3~20자까지 정해 주세요.');
  if (role === 'manager' && me.role !== 'owner') throw new Refuse(403, '직급자 권한은 최고권한자만 줄 수 있어요.');
  const password = temporaryPassword();
  try {
    await db('members', 'POST', { name, login_id: login, role, password_hash: await hashPassword(password) });
  } catch (e) { if (e.code === '23505') bad('이미 쓰고 있는 아이디예요. 다른 아이디로 정해 주세요.'); throw e; }
  return { login, name, password };
}

async function changeMember(me, id, change) {
  const [m] = await db(canManage(me, id), 'PATCH', change);
  if (!m) throw new Refuse(403, '이 계정을 바꿀 권한이 없어요.');
  return m;
}
async function setActive({ me, id, body }) {
  await changeMember(me, id, { active: body.active === true });
  if (body.active !== true) await db(`sessions?member_id=eq.${id}`, 'DELETE');
}
async function setRole({ me, id, body }) { await changeMember(me, id, { role: oneOf(body.role, ['staff', 'manager'], '권한') }); }
async function resetPassword({ me, id }) {
  const password = temporaryPassword(), m = await changeMember(me, id, { password_hash: await hashPassword(password), must_change: true, attempts: 0 });
  await db(`sessions?member_id=eq.${id}`, 'DELETE');
  return { login: m.login_id, name: m.name, password };
}

// 공지
async function addNotice({ me, body }) {
  const row = {
    title: text(body.title, '제목', 80), body: text(body.body, '내용', 5000), type: oneOf(body.type, NOTICE_TYPES, '공지 유형'),
    positions: Array.isArray(body.positions) ? POSITIONS.filter(p => body.positions.includes(p)) : [], photos: photoList(body.photos || []), ...author(me),
  };
  if (body.related) {
    const [old] = UUID.test(body.related) ? await db(`notices?id=eq.${body.related}&hidden_at=is.null&type=eq.${encodeURIComponent('임시 안내')}`) : [];
    if (!old) gone();
    Object.assign(row, { related: old.id, positions: old.positions, type: '일반 공지' });
  }
  try { return { id: (await db('notices', 'POST', row))[0].id }; } catch (e) { if (e.code === '23505') bad('이미 조치 완료로 알린 안내예요.'); throw e; }
}
const hide = table => async ({ id }) => { if (!(await db(`${table}?id=eq.${id}&hidden_at=is.null`, 'PATCH', { hidden_at: new Date().toISOString() })).length) gone(); };
const missing = e => { if (e.code === '23503') gone(); throw e; };
const readNotice = ({ me, id }) => db('notice_reads', 'POST', { notice_id: id, member_id: me.id }, 'resolution=ignore-duplicates,return=minimal').catch(missing);
const commentNotice = ({ me, id, body }) => db('comments', 'POST', { notice_id: id, body: text(body.text, '댓글', 1000), ...author(me) }).catch(missing);

const saveGuide = ({ me, body }) => db('guide_versions', 'POST', { name: oneOf(body.name, POSITIONS, '포지션'), body: text(body.body, '업무 기준', 5000), ...author(me) });

// 체크리스트
const addTask = ({ body }) => db('tasks', 'POST', { title: text(body.title, '업무 이름', 80), time_group: oneOf(body.group, GROUPS, '시간대'), area: text(body.area, '카테고리', 20), photo: body.photo === true });
async function finishTask({ me, id, body }) {
  const [task] = await db(`tasks?id=eq.${id}&hidden_at=is.null`), photos = photoList(body.photos || []);
  if (!task) gone();
  if (task.photo && !photos.length) bad('완료 사진을 선택해 주세요.');
  try { await db('task_done', 'POST', { task_id: id, day: date(body.day), photos, ...author(me) }); } catch (e) { if (e.code === '23505') bad('다른 직원이 먼저 완료했어요.'); throw e; }
}
const undoTask = ({ id, query }) => db(`task_done?task_id=eq.${id}&day=eq.${date(query.day)}`, 'DELETE');
const commentTask = ({ me, id, body }) => db('comments', 'POST', { task_id: id, day: date(body.day), body: text(body.text, '댓글', 1000), ...author(me) }).catch(missing);

// 로스와 기한 연장
function lossRow(b) {
  return {
    type: oneOf(b.type, LOSS_TYPES, '로스 시점'), date: date(b.date), net: b.net === true, memo: text(b.memo, '메모', 1000, false),
    lines: array(b.lines, 50, '품목은 1개에서 50개까지 넣을 수 있어요.').map(l => {
      const qty = Math.round(Number(l?.qty) * 100) / 100;
      if (!(qty > 0 && qty <= 1000000)) bad('양을 확인해 주세요.');
      return { item: text(l.item, '품목', 40), qty, unit: oneOf(l.unit, LOSS_UNITS, '단위'), reason: oneOf(l.reason, LOSS_REASONS, '사유'), kind: text(l.kind, '분류', 20), photo: photo(l.photo) };
    }),
  };
}
function extensionRow(b) {
  const from = b.from ? date(b.from, '원래 기한') : null, to = date(b.to, '새 기한');
  if (from && to <= from) bad('새 기한은 원래 기한보다 뒤여야 해요.');
  return { item: text(b.item, '품목', 40), from_date: from, to_date: to, date: date(b.date), memo: text(b.memo, '메모', 1000, false), photo: photo(b.photo) };
}
// 직원은 본인이 쓴 기록을 직급자가 확인하기 전까지만 고치거나 지울 수 있습니다.
const canEdit = (me, table, id) => `${table}?id=eq.${id}${boss(me) ? '' : `&member_id=eq.${me.id}&checked_at=is.null`}`;
const mustChange = async rows => { if (!(await rows).length) throw new Refuse(409, '이미 확인되었거나 삭제된 기록이라 바꿀 수 없어요.'); };
const records = (table, toRow) => ({
  add: async ({ me, body }) => { await db(table, 'POST', { ...toRow(body), ...author(me) }); },
  // 내용이 바뀌면 직급자가 다시 확인하도록 되돌립니다.
  edit: ({ me, id, body }) => mustChange(db(canEdit(me, table, id), 'PATCH', { ...toRow(body), ...stampNow(me, 'edited'), ...stampNow(me, 'checked', false) })),
  remove: ({ me, id }) => mustChange(db(canEdit(me, table, id), 'DELETE')),
  check: ({ me, id, body }) => mustChange(db(`${table}?id=eq.${id}`, 'PATCH', stampNow(me, 'checked', body.on === true))),
});
const losses = records('losses', lossRow), extensions = records('extensions', extensionRow);
const finishExtension = ({ me, id, body }) => mustChange(db(`extensions?id=eq.${id}`, 'PATCH', stampNow(me, 'done', body.on === true)));
async function saveKinds({ body }) {
  const rows = array(body.kinds, 30, '분류는 한 개 이상 필요해요.').map(k => ({ old: k?.old, name: text(k?.name, '분류 이름', 20) })), names = rows.map(r => r.name);
  if (new Set(names).size !== names.length) bad('같은 이름의 분류가 있어요.');
  await db('rpc/save_loss_kinds', 'POST', { p_names: names, p_renames: Object.fromEntries(rows.filter(r => typeof r.old === 'string' && r.old && r.old !== r.name).map(r => [r.old, r.name])) });
}

// [누가, 처리 함수]  open: 로그인 전, first: 비밀번호를 새로 정하기 전, staff: 모든 직원, boss: 직급자 이상, owner: 최고권한자
const routes = {
  'POST login': ['open', login], 'POST logout': ['first', logout], 'POST password': ['first', changePassword], 'GET state': ['first', state],
  'POST photos': ['staff', upload], 'GET photos/:id': ['staff', showPhoto],
  'GET members': ['boss', members], 'POST members': ['boss', addMember], 'POST members/:id/active': ['boss', setActive],
  'POST members/:id/reset': ['boss', resetPassword], 'POST members/:id/role': ['owner', setRole],
  'POST notices': ['boss', addNotice], 'DELETE notices/:id': ['boss', hide('notices')], 'POST notices/:id/read': ['staff', readNotice], 'POST notices/:id/comments': ['staff', commentNotice],
  'POST guides': ['boss', saveGuide],
  'POST tasks': ['boss', addTask], 'DELETE tasks/:id': ['boss', hide('tasks')], 'POST tasks/:id/done': ['staff', finishTask], 'DELETE tasks/:id/done': ['staff', undoTask], 'POST tasks/:id/comments': ['staff', commentTask],
  'POST losses': ['staff', losses.add], 'PUT losses/:id': ['staff', losses.edit], 'DELETE losses/:id': ['staff', losses.remove], 'POST losses/:id/check': ['boss', losses.check],
  'POST extensions': ['staff', extensions.add], 'PUT extensions/:id': ['staff', extensions.edit], 'DELETE extensions/:id': ['staff', extensions.remove], 'POST extensions/:id/check': ['boss', extensions.check], 'POST extensions/:id/done': ['staff', finishExtension],
  'PUT kinds': ['boss', saveKinds],
};

async function api(req, res, next) {
  const [name, id, action] = req.path.split('/').filter(Boolean);
  if (name === 'health') return next();
  res.setHeader('cache-control', 'no-store');
  const route = routes[`${req.method} ${[name, id && ':id', action].filter(Boolean).join('/')}`];
  try {
    if (!route || (id && !UUID.test(id))) throw new Refuse(404, '없는 주소예요.');
    const [who, handler] = route, me = who === 'open' ? null : await whoIs(req);
    if (who !== 'open' && !me) throw new Refuse(401, '다시 로그인해 주세요.', { login: true });
    if (me?.must_change && who !== 'first') throw new Refuse(403, '비밀번호를 먼저 새로 정해 주세요.');
    if ((who === 'boss' && !boss(me)) || (who === 'owner' && me.role !== 'owner')) throw new Refuse(403, '권한이 없어요.');
    const result = await handler({ req, res, me, id, body: req.body && typeof req.body === 'object' ? req.body : {}, query: req.query });
    if (!res.writableEnded) res.json(result ?? {});
  } catch (e) {
    if (!(e instanceof Refuse)) console.error(e.message);
    const status = e instanceof Refuse ? e.status : 503;
    res.status(status).json({ message: e instanceof Refuse ? e.message : e.setup ? '아직 데이터 저장 공간이 연결되지 않았어요.' : '서버에 잠시 문제가 생겼어요. 잠시 뒤 다시 시도해 주세요.', ...e.extra });
  }
}
module.exports = { api };
