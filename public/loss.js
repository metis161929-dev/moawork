// 로스 메뉴: 로스 보고와 기한 연장 기록, 하루 합계, 직급자 확인, 분류 관리, 복사
// data, role, modal, head, esc, ico, save, uid, now 등은 app.js에 있습니다.
const LOSS_TYPES = ['오픈', '업무 중', '마감'];
const LOSS_REASONS = ['로스 폐기', '상미기한 폐기', '전처리 로스', '낙하', '기타'];
const LOSS_UNITS = ['g', 'ea', 'ml'];

let lossDay = today();
let lossTab = 'loss'; // 'loss' 또는 'extend'
let photosLoading = 0;

const lossTitle = r => `${r.type} 로스`;
const shortDate = d => d.split('-').slice(1).map(Number).join('/');
const lossQty = l => `${l.qty}${l.unit}`;
const listOf = id => data.extensions.some(r => r.id === id) ? 'extensions' : 'losses';
const findRecord = id => data[listOf(id)].find(r => r.id === id);
const openRecord = id => listOf(id) === 'losses' ? lossDetail(id) : extendDetail(id);
const checkTag = r => `<span class="tag ${r.checked ? 'green' : 'orange'}">${r.checked ? '확인 완료' : '확인 전'}</span>`;
const options = (list, selected) => list.map(x => `<option ${x === selected ? 'selected' : ''}>${esc(x)}</option>`).join('');

function lossTotals(reports) {
  const totals = new Map();
  for (const r of reports) for (const l of r.lines) {
    const key = JSON.stringify([l.kind, l.item, l.unit]);
    const t = totals.get(key) || { kind: l.kind, item: l.item, unit: l.unit, qty: 0, reasons: new Map() };
    t.qty += l.qty;
    t.reasons.set(l.reason, (t.reasons.get(l.reason) || 0) + l.qty);
    totals.set(key, t);
  }
  const round = n => Math.round(n * 100) / 100;
  return [...totals.values()].map(t => ({
    ...t, qty: round(t.qty), reasons: [...t.reasons].map(([name, qty]) => `${name} ${round(qty)}${t.unit}`).join(', '),
  })).sort((a, b) => a.kind.localeCompare(b.kind, 'ko') || a.item.localeCompare(b.item, 'ko'));
}

function renderLoss(out) {
  const admin = role === '관리자', extending = lossTab === 'extend';
  const reports = data.losses.filter(r => r.date === lossDay), extensions = data.extensions.filter(r => r.date === lossDay);
  const waiting = [...reports, ...extensions].filter(r => !r.checked).length;
  const tab = (key, label, count) => `<button class="${lossTab === key ? 'active' : ''}" aria-pressed="${lossTab === key}" onclick="lossTab='${key}';filter='전체';render()">${label} <b>${count}</b></button>`;
  out.innerHTML = `<div class="heading"><div><div class="eyebrow">LOSS REPORT</div><h1>로스 보고</h1><p>로스와 기한 연장을 기록해요.</p></div><button class="btn" onclick="${extending ? 'extendForm()' : 'lossForm()'}">${extending ? '＋ 연장 기록' : '＋ 로스 등록'}</button></div>
<div class="card"><div class="section-head loss-day"><div><h2>${shortDate(lossDay)} 기록</h2><p class="desc">${reports.length + extensions.length ? (waiting ? `확인 전 ${waiting}건` : '모두 확인했어요') : '아직 기록이 없어요'}</p></div><input type="date" class="role" aria-label="날짜 선택" value="${lossDay}" onchange="lossDay=this.value||today();render()"></div></div>
<div class="tabs">${tab('loss', '로스', reports.length)}${tab('extend', '기한 연장', extensions.length)}</div>
${extending ? extensions.map(extendCard).join('') || '<div class="card empty">이 날 기한을 연장한 품목이 없어요.</div>' : lossList(reports, admin)}`;
}

function lossList(reports, admin) {
  const list = reports.filter(r => filter === '전체' || r.type === filter);
  return `${admin ? lossTotalsCard(reports) : ''}
<div class="toolbar">${['전체', ...LOSS_TYPES].map(t => `<button class="chip ${filter === t ? 'active' : ''}" onclick="filter='${t}';render()">${t}</button>`).join('')}</div>
${list.map(lossCard).join('') || '<div class="card empty">해당하는 로스 보고가 없어요.</div>'}`;
}

function lossCard(r) {
  return `<article class="card list-card" onclick="lossDetail('${r.id}')"><div class="notice-title"><div class="tags"><span class="tag">${esc(r.type)} 로스</span></div>${checkTag(r)}</div>
${r.lines.map(l => `<div class="loss-row">${l.photo ? `<img src="${esc(l.photo)}" alt="">` : `<span class="no-photo">${ico('camera')}</span>`}<div><b>${esc(l.item)}</b><small>${esc(l.reason)}${l.photo ? '' : ' · 사진 없음'}</small></div><strong>${esc(lossQty(l))}</strong></div>`).join('')}
<div class="meta">${esc(r.by)} · ${esc(r.time)}</div></article>`;
}

function lossTotalsCard(reports) {
  const waiting = reports.filter(r => !r.checked).length;
  return `<div class="card"><div class="section-head"><h2>하루 합계</h2><div class="head-actions"><button class="btn secondary small" onclick="kindForm()">분류 관리</button>${reports.length ? '<button class="btn secondary small" onclick="copyText(lossTable(),this)">표 복사</button>' : ''}</div></div>
<p class="desc">같은 품목끼리 자동으로 더해요${waiting ? ` · 확인 전 ${waiting}건 포함` : ''}</p>
${lossTotals(reports).map(t => `<div class="loss-row"><div><b>${esc(t.item)}</b><small>${esc(t.kind)} · ${esc(t.reasons)}</small></div><strong>${t.qty}${esc(t.unit)}</strong></div>`).join('')}</div>`;
}

function lossDetail(id) {
  const r = findRecord(id);
  if (!r) return;
  modal(`${head('로스 상세')}<div class="tags">${checkTag(r)}</div><h1>${esc(lossTitle(r))}</h1><p class="desc">${esc(r.date)} · ${esc(r.by)} · ${esc(r.time)}</p>
${r.lines.map(l => `<div class="loss-detail"><div class="loss-row"><div><b>${esc(l.item)}</b><small>${esc(l.kind)} · ${esc(l.reason)}</small></div><strong>${esc(lossQty(l))}</strong></div>${l.photo ? `<img src="${esc(l.photo)}" alt="${esc(l.item)} 로스 사진">` : '<p class="muted">첨부한 사진이 없어요.</p>'}</div>`).join('')}
${r.net ? '<p class="meta">기물 무게 제외</p>' : ''}${r.memo ? `<div class="info" style="white-space:pre-wrap">${esc(r.memo)}</div>` : ''}
${recordFooter(r, 'lossForm')}`);
}

function lossForm(id) {
  const r = id ? findRecord(id) : null;
  const names = [...new Set(data.losses.flatMap(x => x.lines.map(l => l.item)))];
  photosLoading = 0;
  modal(`${head(r ? '로스 수정' : '로스 등록')}<form id="loss-form" onsubmit="saveLoss(event,'${id || ''}')">
<div class="field"><label>언제 나온 로스인가요?</label><div class="segments">${LOSS_TYPES.map(t => `<label><input type="radio" name="type" value="${t}" required ${r?.type === t ? 'checked' : ''}><span>${t}</span></label>`).join('')}</div></div>
<div class="field"><label for="loss-date">날짜</label><input id="loss-date" type="date" name="date" required value="${r?.date || lossDay}"></div>
<datalist id="loss-items">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
<div id="loss-lines">${(r?.lines || [{}]).map(lossLine).join('')}</div>
<button type="button" class="btn secondary add-line" onclick="addLossLine()">＋ 품목 추가</button>
<div class="field"><label class="inline"><input type="checkbox" name="net" ${!r || r.net ? 'checked' : ''}> 기물 무게를 뺀 양이에요</label></div>
<div class="field"><label for="loss-memo">메모 · 선택</label><textarea id="loss-memo" name="memo">${esc(r?.memo)}</textarea></div>
<div class="field"><label for="loss-by">작성자</label><input id="loss-by" name="by" required maxlength="20" value="${esc(r?.by || data.lossBy)}"></div>
<div class="actions"><button class="btn" id="loss-save">${r ? '수정 저장' : '로스 등록'}</button></div></form>`);
}

function lossLine(l) {
  return `<fieldset class="loss-line"><button type="button" class="close" onclick="removeLossLine(this)" aria-label="품목 삭제">×</button>
<div class="field"><label>품목</label><input data-f="item" aria-label="품목" list="loss-items" required maxlength="40" value="${esc(l.item)}"></div>
<div class="loss-grid"><div class="field"><label>양</label><div class="qty"><input data-f="qty" aria-label="양" type="number" inputmode="decimal" min="0.01" step="0.01" required value="${esc(l.qty)}"><select data-f="unit" aria-label="단위">${options(LOSS_UNITS, l.unit)}</select></div></div><div class="field"><label>사유</label><select data-f="reason" aria-label="사유">${options(LOSS_REASONS, l.reason)}</select></div></div>
<div class="loss-grid"><div class="field"><label>분류</label><select data-f="kind" aria-label="분류">${options([...new Set([...data.lossKinds, ...(l.kind ? [l.kind] : [])])], l.kind)}</select></div>${photoField(l.photo)}</div>
${photoPreview(l.photo)}</fieldset>`;
}

const photoField = photo => `<div class="field"><label>사진</label><label class="photo-pick">${ico('camera')} <span>${photo ? '사진 바꾸기' : '사진 추가'}</span><input type="file" accept="image/*" onchange="pickLossPhoto(this)"></label></div>`;
const photoPreview = photo => `<img class="loss-preview" alt="첨부한 사진" ${photo ? `src="${esc(photo)}"` : 'hidden'}>`;

function addLossLine() {
  const box = document.getElementById('loss-lines');
  box.insertAdjacentHTML('beforeend', lossLine({}));
  box.lastElementChild.querySelector('input').focus();
}

function removeLossLine(button) {
  if (document.querySelectorAll('.loss-line').length === 1) return alert('품목은 한 개 이상 필요해요.');
  button.closest('.loss-line').remove();
}

// 휴대폰 사진은 용량이 커서 저장 전에 줄입니다.
async function shrinkPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, 900 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .7);
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function pickLossPhoto(input) {
  const file = input.files[0], line = input.closest('.loss-line'), form = input.form;
  if (!file) return;
  const button = form.querySelector('#loss-save');
  photosLoading++;
  button.disabled = true;
  try {
    const src = await shrinkPhoto(file), preview = line.querySelector('.loss-preview');
    preview.src = src;
    preview.hidden = false;
    line.querySelector('.photo-pick span').textContent = '사진 바꾸기';
  } catch {
    alert('이 사진은 읽을 수 없어요. 다른 사진을 골라 주세요.');
  } finally {
    input.value = '';
    // 그 사이 폼을 닫고 새로 열었다면 새 폼의 상태는 건드리지 않습니다.
    if (form.isConnected) { photosLoading--; button.disabled = photosLoading > 0; }
  }
}

function saveLoss(e, id) {
  e.preventDefault();
  if (photosLoading) return;
  const f = new FormData(e.target), old = id ? findRecord(id) : null;
  const lines = [...e.target.querySelectorAll('.loss-line')].map(row => {
    const v = name => row.querySelector(`[data-f="${name}"]`).value.trim();
    return { item: v('item'), qty: Number(v('qty')), unit: v('unit'), reason: v('reason'), kind: v('kind'), photo: row.querySelector('.loss-preview').getAttribute('src') || '' };
  });
  const by = f.get('by').trim();
  if (!by || lines.some(l => !l.item)) return alert('품목과 작성자를 입력해 주세요.');
  const report = {
    id: old?.id || uid(), type: f.get('type'), date: f.get('date'), lines, by,
    net: f.has('net'), memo: f.get('memo').trim(), time: old?.time || now(),
    // 내용이 바뀌면 직급자가 다시 확인하도록 되돌립니다.
    checked: '', edited: old ? `${role} · ${now()}` : '',
  };
  saveRecord('losses', report, old);
}

function saveRecord(list, record, old) {
  const ok = commitLoss(() => {
    data[list] = old ? data[list].map(r => r.id === old.id ? record : r) : [record, ...data[list]];
    data.lossBy = record.by;
  });
  if (!ok) return;
  lossDay = record.date;
  lossTab = list === 'losses' ? 'loss' : 'extend';
  filter = '전체';
  render();
  if (old) openRecord(record.id); else closeModal();
}

// 저장 공간이 부족하면 화면과 저장된 내용이 달라지지 않게 되돌립니다.
function commitLoss(change) {
  const before = { ...data };
  change();
  try { save(); return true; } catch {
    Object.assign(data, before);
    alert('이 기기의 저장 공간이 가득 차 저장하지 못했어요. 사진을 빼거나 지난 기록을 삭제한 뒤 다시 시도해 주세요.');
    return false;
  }
}

// 로스와 기한 연장이 함께 쓰는 확인, 수정, 삭제 버튼
function recordFooter(r, form) {
  const admin = role === '관리자';
  return `${r.edited ? `<p class="meta">수정: ${esc(r.edited)}</p>` : ''}${r.checked ? `<p class="meta">확인: ${esc(r.checked)}</p>` : ''}
<div class="actions wrap">${admin || !r.checked ? `<button class="btn white" onclick="removeRecord('${r.id}')">삭제</button><button class="btn secondary" onclick="${form}('${r.id}')">수정</button>` : ''}${admin ? `<button class="btn" onclick="checkRecord('${r.id}')">${r.checked ? '확인 취소' : '확인했어요'}</button>` : ''}</div>`;
}

function checkRecord(id) {
  const list = listOf(id);
  if (commitLoss(() => { data[list] = data[list].map(r => r.id === id ? { ...r, checked: r.checked ? '' : `${role} · ${now()}` } : r); })) { render(); openRecord(id); }
}

function removeRecord(id) {
  const list = listOf(id);
  if (!confirm('이 기록을 삭제할까요? 되돌릴 수 없어요.')) return;
  if (commitLoss(() => { data[list] = data[list].filter(r => r.id !== id); })) { closeModal(); render(); }
}

// 기한 연장 기록
const extendDates = r => `${r.from ? shortDate(r.from) + ' → ' : ''}${shortDate(r.to)}`;

// 홈에 띄울 품목: 새 기한이 오늘이거나 지났는데 아직 처리하지 않은 것
const isDue = r => !r.done && r.to <= today();
const dueItems = () => data.extensions.filter(isDue).sort((a, b) => a.to.localeCompare(b.to));
const dueTag = r => `<span class="tag due">상미기한 ${r.to === today() ? '오늘까지' : `지남 · ${shortDate(r.to)}`}</span>`;
const dueCard = r => `<button class="focus-item due" onclick="extendDetail('${r.id}')"><span class="tags">${dueTag(r)}</span><b>${esc(r.item)}</b><span class="focus-meta">${shortDate(r.date)}에 연장 · ${esc(r.by)}</span></button>`;

function finishExtend(id) {
  if (commitLoss(() => { data.extensions = data.extensions.map(r => r.id === id ? { ...r, done: r.done ? '' : `${role} · ${now()}` } : r); })) { render(); extendDetail(id); }
}

function extendCard(r) {
  return `<article class="card list-card" onclick="extendDetail('${r.id}')"><div class="notice-title"><div class="tags"><span class="tag">기한 연장</span>${isDue(r) ? dueTag(r) : r.done ? '<span class="tag gray">처리 완료</span>' : ''}</div>${checkTag(r)}</div>
<div class="loss-row">${r.photo ? `<img src="${esc(r.photo)}" alt="">` : `<span class="no-photo">${ico('camera')}</span>`}<div><b>${esc(r.item)}</b><small>${r.from ? '원래 기한 → 새 기한' : '새 기한'}${r.photo ? '' : ' · 사진 없음'}</small></div><strong>${extendDates(r)}</strong></div>
<div class="meta">${esc(r.by)} · ${esc(r.time)}</div></article>`;
}

function extendDetail(id) {
  const r = findRecord(id);
  if (!r) return;
  modal(`${head('기한 연장 상세')}<div class="tags">${isDue(r) ? dueTag(r) : ''}${checkTag(r)}</div><h1>${esc(r.item)}</h1><p class="desc">${esc(r.date)} · ${esc(r.by)} · ${esc(r.time)}</p>
<div class="loss-detail"><div class="loss-row"><div><b>원래 기한</b></div><strong>${esc(r.from) || '입력 안 함'}</strong></div><div class="loss-row"><div><b>새 기한</b></div><strong>${esc(r.to)}</strong></div>${r.photo ? `<img src="${esc(r.photo)}" alt="${esc(r.item)} 사진">` : '<p class="muted">첨부한 사진이 없어요.</p>'}</div>
${r.memo ? `<div class="info" style="white-space:pre-wrap">${esc(r.memo)}</div>` : ''}
${r.to <= today() ? (r.done ? `<div class="info success">${ico('done')} ${esc(r.done)} 처리 완료 <button class="link" onclick="finishExtend('${r.id}')">취소</button></div>` : `<div class="info warning">다 쓰거나 폐기했으면 눌러 주세요. 홈 알림에서 사라져요.<br><button class="btn small" onclick="finishExtend('${r.id}')">처리했어요</button></div>`) : ''}
${recordFooter(r, 'extendForm')}`);
}

function extendForm(id) {
  const r = id ? findRecord(id) : null;
  const names = [...new Set([...data.extensions.map(x => x.item), ...data.losses.flatMap(x => x.lines.map(l => l.item))])];
  photosLoading = 0;
  modal(`${head(r ? '기한 연장 수정' : '기한 연장 기록')}<form id="extend-form" onsubmit="saveExtend(event,'${id || ''}')">
<datalist id="extend-items">${names.map(n => `<option value="${esc(n)}">`).join('')}</datalist>
<div class="field"><label for="extend-item">품목</label><input id="extend-item" name="item" list="extend-items" required maxlength="40" value="${esc(r?.item)}"></div>
<div class="loss-grid"><div class="field"><label for="extend-from">원래 기한 · 선택</label><input id="extend-from" type="date" name="from" value="${esc(r?.from)}"></div><div class="field"><label for="extend-to">새 기한</label><input id="extend-to" type="date" name="to" required value="${esc(r?.to)}"></div></div>
<div class="loss-line">${photoField(r?.photo)}${photoPreview(r?.photo)}</div>
<div class="field"><label for="extend-memo">메모 · 선택</label><textarea id="extend-memo" name="memo" placeholder="연장한 이유나 보관 상태">${esc(r?.memo)}</textarea></div>
<div class="loss-grid"><div class="field"><label for="extend-date">연장한 날</label><input id="extend-date" type="date" name="date" required value="${r?.date || lossDay}"></div><div class="field"><label for="extend-by">작성자</label><input id="extend-by" name="by" required maxlength="20" value="${esc(r?.by || data.lossBy)}"></div></div>
<div class="actions"><button class="btn" id="loss-save">${r ? '수정 저장' : '연장 기록'}</button></div></form>`);
}

function saveExtend(e, id) {
  e.preventDefault();
  if (photosLoading) return;
  const f = new FormData(e.target), old = id ? findRecord(id) : null, v = name => f.get(name).trim();
  if (!v('item') || !v('by')) return alert('품목과 작성자를 입력해 주세요.');
  if (v('from') && v('to') <= v('from')) return alert('새 기한은 원래 기한보다 뒤여야 해요.');
  saveRecord('extensions', {
    id: old?.id || uid(), item: v('item'), from: v('from'), to: v('to'), date: v('date'), memo: v('memo'), by: v('by'),
    photo: e.target.querySelector('.loss-preview').getAttribute('src') || '', time: old?.time || now(),
    checked: '', edited: old ? `${role} · ${now()}` : '',
  }, old);
}

// 직급자가 고치는 로스 분류
const kindRow = name => `<div class="kind-row"><input data-old="${esc(name)}" aria-label="분류 이름" required maxlength="20" value="${esc(name)}"><button type="button" class="close" onclick="removeKind(this)" aria-label="분류 삭제">×</button></div>`;

function kindForm() {
  if (role !== '관리자') return;
  modal(`${head('로스 분류 관리')}<p class="desc">이름을 바꾸면 지난 보고에도 함께 적용돼요. 삭제한 분류는 새 보고에서만 빠지고 지난 보고에는 남아요.</p><form onsubmit="saveKinds(event)"><div id="kind-rows">${data.lossKinds.map(kindRow).join('')}</div><button type="button" class="btn secondary add-line" onclick="addKind()">＋ 분류 추가</button><div class="actions"><button class="btn">저장</button></div></form>`);
}

function addKind() {
  const box = document.getElementById('kind-rows');
  box.insertAdjacentHTML('beforeend', kindRow(''));
  box.lastElementChild.querySelector('input').focus();
}

function removeKind(button) {
  if (document.querySelectorAll('.kind-row').length === 1) return alert('분류는 한 개 이상 필요해요.');
  button.closest('.kind-row').remove();
}

function saveKinds(e) {
  e.preventDefault();
  const rows = [...e.target.querySelectorAll('.kind-row input')].map(i => ({ old: i.dataset.old, name: i.value.trim() }));
  const names = rows.map(r => r.name);
  if (names.some(n => !n)) return alert('분류 이름을 입력해 주세요.');
  if (new Set(names).size !== names.length) return alert('같은 이름의 분류가 있어요.');
  const renamed = new Map(rows.filter(r => r.old && r.old !== r.name).map(r => [r.old, r.name]));
  const ok = commitLoss(() => {
    data.lossKinds = names;
    data.losses = data.losses.map(r => ({ ...r, lines: r.lines.map(l => renamed.has(l.kind) ? { ...l, kind: renamed.get(l.kind) } : l) }));
  });
  if (ok) { closeModal(); render(); }
}

// 스프레드시트에 붙여 넣는 표. 품목명이 수식으로 실행되지 않게 막습니다.
function lossTable() {
  const cell = v => String(v).replace(/[\t\r\n]+/g, ' ').replace(/^[=+\-@]/, "'$&");
  const rows = lossTotals(data.losses.filter(r => r.date === lossDay)).map(t => [lossDay, t.kind, t.item, t.qty, t.unit, t.reasons]);
  return [['날짜', '분류', '품목', '합계', '단위', '사유'], ...rows].map(r => r.map(cell).join('\t')).join('\n');
}

async function copyText(text, button) {
  const label = button.textContent;
  try {
    await navigator.clipboard.writeText(text);
    button.textContent = '복사했어요';
    setTimeout(() => { button.textContent = label; }, 1500);
  } catch {
    prompt('아래 내용을 길게 눌러 복사해 주세요.', text);
  }
}

// 홈 화면이 위 함수들을 쓰므로 모두 불러온 뒤에 시작합니다.
layout();
