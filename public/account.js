// 서버와 주고받기, 로그인, 내 계정, 직원 관리
// data, me, page, day, layout, render, modal 등은 app.js에, lossDay는 loss.js에 있습니다.
const ROLES = { staff: '직원', manager: '직급자', owner: '최고권한자' };
const app = document.getElementById('app');
let staff = [], busy = false, refreshCount = 0, lastState = '', lastToday = today();

async function api(method, path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch { throw Error('인터넷 연결을 확인한 뒤 다시 시도해 주세요.'); }
  const result = await res.json().catch(() => ({}));
  if (res.ok) return result;
  if (result.login && me) { signedOut(); throw Error('로그인이 풀렸거나 접근이 막혔어요.'); }
  throw Object.assign(Error(result.message || '저장하지 못했어요. 잠시 뒤 다시 시도해 주세요.'), { login: result.login });
}

// 저장하고 최신 내용을 다시 받습니다. 두 번 눌러도 한 번만 저장합니다.
async function act(work) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  try {
    const result = await work();
    // 저장은 끝났으므로, 새로 받기에 실패해도 저장 실패로 알리지 않습니다.
    await refresh().catch(() => {});
    return result || true;
  } catch (e) {
    alert(e.message);
    return false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}

const sendPhoto = async image => (await api('POST', 'photos', { image })).url;

// 모두가 저장한 최신 내용을 받아 화면에 보여 줍니다.
async function refresh(quiet) {
  if (today() !== lastToday) { if (day === lastToday) day = today(); if (lossDay === lastToday) lossDay = today(); lastToday = today(); }
  const count = ++refreshCount;
  const [state, people] = await Promise.all([api('GET', `state?day=${day}&lossDay=${lossDay}`), page === 'staff' ? api('GET', 'members').catch(() => []) : staff]);
  if (count !== refreshCount) return; // 더 나중에 요청한 내용이 있으면 그것을 씁니다.
  const first = !data, text = JSON.stringify([state, people]);
  me = state.me;
  if (me.mustChange) return passwordScreen();
  data = state.data;
  staff = people;
  if (page === 'staff' && !boss()) page = 'home';
  // 입력하는 중에는 자동 새로고침이 화면을 바꾸지 않습니다.
  if (quiet && (lastState === text || document.querySelector('#content input:focus'))) return;
  if (first || lastState !== text) layout(); else render();
  lastState = text;
}

// 날짜를 바꾸면 그날 기록을 받아 옵니다.
const pickDate = (set, value) => { set(value || today()); refresh().catch(e => alert(e.message)); };

const autoRefresh = () => { if (data && !busy && !document.hidden) refresh(true).catch(() => {}); };
setInterval(autoRefresh, 60000);
document.addEventListener('visibilitychange', autoRefresh);

// 로그인하지 않은 화면
const gate = html => { app.innerHTML = `<main class="gate"><div class="gate-brand"><span class="logo">${LOGO}</span><b class="name"><i>Our</i>side</b></div><section class="card">${html}</section></main>`; };
const passwordField = (name, label, auto) => `<div class="field"><label for="${name}">${label}</label><input id="${name}" name="${name}" type="password" required ${auto === 'new-password' ? 'minlength="8"' : ''} maxlength="200" autocomplete="${auto}"></div>`;

function signedOut() {
  me = data = undefined;
  staff = [];
  page = 'home';
  day = lossDay = today();
  lastState = '';
  refreshCount++;
  closeModal();
  loginScreen();
}

function loginScreen(message = '') {
  gate(`<h1>로그인</h1><p class="desc">직급자에게 받은 아이디로 들어와 주세요.</p><form onsubmit="signIn(event)"><div class="field"><label for="login">아이디</label><input id="login" name="login" required maxlength="40" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="username"></div>${passwordField('password', '비밀번호', 'current-password')}<p class="form-error" role="alert">${esc(message)}</p><button class="btn wide">로그인</button></form>`);
}

// 화면 안에 오류를 보여 주는 폼
async function submitGate(e, work) {
  e.preventDefault();
  const button = e.target.querySelector('.btn'), error = e.target.querySelector('.form-error');
  button.disabled = true;
  error.textContent = '';
  try { await work(new FormData(e.target)); } catch (err) { error.textContent = err.message; } finally { button.disabled = false; }
}

const signIn = e => submitGate(e, async f => {
  await api('POST', 'login', { id: f.get('login'), password: f.get('password') });
  await refresh();
});

const passwordFields = current => `${passwordField('current', current, 'current-password')}${passwordField('next', '새 비밀번호 · 8자 이상', 'new-password')}${passwordField('again', '새 비밀번호 한 번 더', 'new-password')}<p class="form-error" role="alert"></p>`;

function passwordScreen() {
  gate(`<h1>새 비밀번호 정하기</h1><p class="desc">${esc(me.name)}님, 앞으로 쓸 본인만의 비밀번호를 정해 주세요.</p><form onsubmit="savePassword(event)">${passwordFields('받은 임시 비밀번호')}<button class="btn wide">저장하고 시작하기</button></form><button class="link quiet" onclick="signOut()">다른 계정으로 로그인</button>`);
}

const savePassword = e => submitGate(e, async f => {
  if (f.get('next') !== f.get('again')) throw Error('새 비밀번호 두 개가 서로 달라요.');
  await api('POST', 'password', { current: f.get('current'), next: f.get('next') });
  if (data) modal(`${head('비밀번호 바꾸기')}<div class="info success">${ico('done')} 비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.</div>`);
  else await refresh();
});

async function signOut() {
  try { await api('POST', 'logout'); signedOut(); } catch (e) { if (me) alert(e.message); }
}

function accountMenu() {
  modal(`${head('내 계정')}<h1>${esc(me.name)}</h1><p class="desc">${ROLES[me.role]} · 아이디 ${esc(me.login)}</p><div class="menu">${boss() ? `<button class="btn white" onclick="closeModal();go('staff')">직원 관리</button>` : ''}<button class="btn white" onclick="passwordForm()">비밀번호 바꾸기</button><button class="btn white" onclick="signOut()">로그아웃</button></div>`);
}

function passwordForm() {
  modal(`${head('비밀번호 바꾸기')}<form onsubmit="savePassword(event)">${passwordFields('지금 비밀번호')}<div class="actions"><button class="btn">저장</button></div></form>`);
}

// 직원 관리: 직급자는 직원만, 최고권한자는 직원과 직급자를 관리합니다. 서버도 같은 규칙으로 다시 확인합니다.
const canManage = m => m.role === 'staff' || (me.role === 'owner' && m.role === 'manager');

function renderStaff(out) {
  const row = m => `<${canManage(m) ? `button onclick="staffDetail('${m.id}')"` : 'div'} class="person ${m.active ? '' : 'blocked'}"><i class="avatar">${esc([...m.name][0])}</i><span><b>${esc(m.name)}${m.id === me.id ? ' (나)' : ''}</b><small>${esc(m.login)}${m.active && m.mustChange ? ' · 아직 첫 로그인 전' : ''}</small></span><span class="tag ${!m.active ? 'red' : m.role === 'staff' ? 'gray' : ''}">${m.active ? ROLES[m.role] : '접근 막힘'}</span></${canManage(m) ? 'button' : 'div'}>`;
  const working = staff.filter(m => m.active), blocked = staff.filter(m => !m.active);
  out.innerHTML = `<div class="heading"><div><div class="eyebrow">STAFF</div><h1>직원 관리</h1><p>계정을 만들고 접근을 관리해요.</p></div><button class="btn" onclick="staffForm()">＋ 직원 추가</button></div>
<section class="card"><h2>사용 중 ${working.length}명</h2>${working.map(row).join('')}</section>
${blocked.length ? `<section class="card"><h2>접근 막힘 ${blocked.length}명</h2>${blocked.map(row).join('')}</section>` : ''}`;
}

function staffDetail(id) {
  const m = staff.find(x => x.id === id);
  if (!m) return;
  modal(`${head('직원 계정')}<h1>${esc(m.name)}</h1><p class="desc">${ROLES[m.role]} · 아이디 ${esc(m.login)}</p>
${m.active ? '' : '<div class="info warning">접근이 막혀 있어요. 이 직원은 로그인할 수 없어요.</div>'}
<div class="menu">${me.role === 'owner' && m.active ? `<button class="btn white" onclick="changeRole('${id}')">${m.role === 'staff' ? '직급자 권한 주기' : '직급자 권한 빼기'}</button>` : ''}${m.active ? `<button class="btn white" onclick="resetPassword('${id}')">비밀번호 재설정</button>` : ''}<button class="btn ${m.active ? 'danger' : ''}" onclick="changeAccess('${id}')">${m.active ? '접근 막기' : '접근 다시 허용'}</button></div>
<p class="meta">접근을 막으면 로그인해 둔 휴대폰에서도 바로 쓸 수 없어요. 그동안 쓴 기록은 이름과 함께 남아요.</p>`);
}

async function changeAccess(id) {
  const m = staff.find(x => x.id === id);
  if (m.active && !confirm(`${m.name}님의 접근을 막을까요?`)) return;
  if (await act(() => api('POST', `members/${id}/active`, { active: !m.active }))) staffDetail(id);
}

async function changeRole(id) {
  const m = staff.find(x => x.id === id), role = m.role === 'staff' ? 'manager' : 'staff';
  if (!confirm(role === 'manager' ? `${m.name}님에게 직급자 권한을 줄까요? 공지 작성, 로스 확인, 직원 관리를 할 수 있게 돼요.` : `${m.name}님의 직급자 권한을 뺄까요?`)) return;
  if (await act(() => api('POST', `members/${id}/role`, { role }))) staffDetail(id);
}

async function resetPassword(id) {
  const m = staff.find(x => x.id === id);
  if (!confirm(`${m.name}님의 비밀번호를 새로 만들까요? 지금 비밀번호는 쓸 수 없게 돼요.`)) return;
  const made = await act(() => api('POST', `members/${id}/reset`));
  if (made) showPassword(made, '비밀번호를 새로 만들었어요');
}

function staffForm() {
  modal(`${head('직원 추가')}<form onsubmit="addStaff(event)"><div class="field"><label for="staff-name">이름</label><input id="staff-name" name="name" required maxlength="20" autocomplete="off"></div><div class="field"><label for="staff-login">아이디 · 영문과 숫자 3~20자</label><input id="staff-login" name="login" required minlength="3" maxlength="20" autocapitalize="none" autocorrect="off" spellcheck="false" autocomplete="off"></div>${me.role === 'owner' ? '<div class="field"><label class="inline"><input type="checkbox" name="manager"> 직급자 권한 주기</label></div>' : ''}<p class="desc">임시 비밀번호는 자동으로 만들어 드려요.</p><div class="actions"><button class="btn">계정 만들기</button></div></form>`);
}

async function addStaff(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const made = await act(() => api('POST', 'members', { name: f.get('name'), login: f.get('login'), role: f.has('manager') ? 'manager' : 'staff' }));
  if (made) showPassword(made, '계정을 만들었어요');
}

function showPassword(made, title) {
  modal(`${head(title)}<p class="desc">${esc(made.name)}님에게 직접 알려 주세요. 처음 로그인할 때 본인 비밀번호로 바꾸게 돼요.</p><dl class="ticket"><dt>아이디</dt><dd>${esc(made.login)}</dd><dt>임시 비밀번호</dt><dd>${esc(made.password)}</dd></dl><div class="info warning">임시 비밀번호는 지금 한 번만 보여요.</div><div class="actions"><button class="btn" onclick="closeModal()">알려 줬어요</button></div>`);
}

// 시작: 로그인되어 있으면 바로 매장 화면을, 아니면 로그인 화면을 보여 줍니다.
async function start() {
  gate('<p class="desc">불러오는 중이에요…</p>');
  try { await refresh(); } catch (e) {
    if (e.login) loginScreen();
    else gate(`<h1>연결하지 못했어요</h1><p class="desc">${esc(e.message)}</p><button class="btn wide" onclick="start()">다시 시도</button>`);
  }
}
start();
