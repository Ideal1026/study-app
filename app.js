{
const $ = s => document.querySelector(s);
let view = $('#view'), gen = 0;
const sheet = $('#sheet');
const L = 'ABCDEF';
let REG = null;
const cache = {};

// ---------- storage ----------
let S = { ans: {}, open: {}, pos: {} };
try { const raw = localStorage.getItem('study-v1'); if (raw) S = Object.assign(S, JSON.parse(raw)); } catch (e) {}
const save = () => { try { localStorage.setItem('study-v1', JSON.stringify(S)); } catch (e) {} };

// ---------- helpers ----------
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const math = el => {
  const go = () => { try { renderMathInElement(el, { delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false }], throwOnError: false }); } catch (e) { console.log(e); } };
  if (window.renderMathInElement) go();
  else { let n = 0; const t = setInterval(() => { if (window.renderMathInElement) { clearInterval(t); go(); } else if (++n > 150) clearInterval(t); }, 100); }
};
const course = id => REG.courses.find(c => c.id === id);
const lecture = (c, l) => course(c)?.lectures.find(x => x.id === l);
async function loadLec(c, l) {
  const lec = lecture(c, l);
  if (!lec || !lec.notes) return null;
  if (!cache[lec.notes]) cache[lec.notes] = fetch(lec.notes).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); });
  return cache[lec.notes];
}
function allQ(data) {
  const out = [];
  data.sections.forEach(s => s.pages.forEach(p => p.quiz.forEach((q, i) => out.push(Object.assign({ id: `p${p.n}-${i}`, page: p.label || `第 ${p.n} 页` }, q)))));
  (data.extraQuiz || []).forEach((q, i) => out.push(Object.assign({ id: `x${i}`, page: null }, q)));
  return out;
}
const akey = (c, l, id) => `${c}/${l}/${id}`;
function stats(c, l, qs) {
  let d = 0, r = 0;
  qs.forEach(q => { const k = akey(c, l, q.id); if (k in S.ans) { d++; if (S.ans[k] === q.a) r++; } });
  return { d, r, n: qs.length };
}

// ---------- chrome ----------
function setBar(title, sub, backTo) {
  $('#title').textContent = title;
  $('#sub').textContent = sub || '';
  const b = $('#back');
  b.hidden = !backTo;
  b.onclick = () => { location.hash = backTo; };
  document.title = title;
}
function setTabs(active) {
  const tabs = REG.courses.map(c => ({ id: c.id, name: c.name })).concat([{ id: 'practice', name: '习题' }]);
  $('#tabs').innerHTML = tabs.map(t => `<a href="#${t.id}" class="${t.id === active ? 'on' : ''}"><i></i>${esc(t.name)}</a>`).join('');
}

// ---------- sheet ----------
let onNext = null;
function openSheet(ok, q, nextLabel, next) {
  const v = sheet.querySelector('.v');
  v.className = 'v ' + (ok ? 'r' : 'w');
  v.textContent = ok ? '答对了' : `答错了，正确答案是 ${L[q.a]}`;
  sheet.querySelector('.e').innerHTML = q.e;
  math(sheet);
  $('#shn').textContent = nextLabel;
  onNext = next;
  sheet.classList.add('on');
  $('#shn').focus({ preventScroll: true });
}
const closeSheet = () => sheet.classList.remove('on');
$('#shc').addEventListener('click', closeSheet);
$('#shn').addEventListener('click', () => { closeSheet(); if (onNext) onNext(); });

// ---------- question block (inline) ----------
function qHTML(q, idx, label) {
  return `<div class="qi" data-id="${esc(q.id)}"><div class="qn">${label || `第 ${idx + 1} 题`}</div><div class="qq">${q.q}</div>${q.o.map((o, j) => `<button class="op" data-j="${j}">${L[j]}. ${o}</button>`).join('')}<div class="ex"></div></div>`;
}
function showAnswer(qi, q, j) {
  qi.querySelectorAll('.op').forEach((b, k) => { b.disabled = true; b.classList.toggle('ok', k === q.a); b.classList.toggle('bad', k === j && k !== q.a); });
  const ex = qi.querySelector('.ex');
  ex.innerHTML = (j === q.a ? '<b class="r">答对了。</b> ' : `<b class="w">答案是 ${L[q.a]}。</b> `) + q.e;
  qi.classList.add('done');
  math(ex);
}
function resetQ(qi) {
  qi.classList.remove('done');
  qi.querySelectorAll('.op').forEach(b => { b.disabled = false; b.classList.remove('ok', 'bad'); });
}
// wires a container of .qi blocks; qmap: id -> q ; key: id -> storage key ; after(qi, ok) for sheet next
function wire(box, qmap, key, nextOf) {
  box.querySelectorAll('.qi').forEach(qi => { const k = key(qi.dataset.id); if (k in S.ans) showAnswer(qi, qmap[qi.dataset.id], S.ans[k]); });
  box.addEventListener('click', e => {
    const b = e.target.closest('.op');
    if (b && !b.disabled) {
      const qi = b.closest('.qi'), q = qmap[qi.dataset.id], j = +b.dataset.j;
      S.ans[key(qi.dataset.id)] = j; save();
      showAnswer(qi, q, j);
      const nx = nextOf(qi);
      openSheet(j === q.a, q, nx ? nx.label : '继续', nx ? nx.go : null);
      box.dispatchEvent(new CustomEvent('answered'));
      return;
    }
    const r = e.target.closest('[data-reset]');
    if (r) {
      const qz = r.closest('.quiz');
      qz.querySelectorAll('.qi').forEach(qi => { delete S.ans[key(qi.dataset.id)]; resetQ(qi); });
      save(); box.dispatchEvent(new CustomEvent('answered'));
    }
  });
}

// ---------- views ----------
function courseView(cid) {
  const c = course(cid);
  setTabs(cid); setBar(c.full || c.name, c.full ? c.name : '', null);
  if (!c.lectures.length) { view.innerHTML = `<h2>${esc(c.name)}</h2><div class="empty">这门课的内容还没有加进来。</div>`; return; }
  const open = new Set(S.open[cid] || []);
  view.innerHTML = c.lectures.map(l => {
    const on = open.has(l.id), p = `${cid}-${l.id}`;
    const item = (ok, href, text, note) => ok ? `<li><a href="#${href}">${text}${note ? `<small>${note}</small>` : ''}</a></li>` : `<li><div>${text}<small>${note}</small></div></li>`;
    return `<div class="lec" data-l="${esc(l.id)}"><button aria-expanded="${on}"><span class="ln">L${l.no}</span><span class="lt"><b>${esc(l.title)}</b><span>${esc(l.cn || '')}</span></span><span class="pm">${on ? '−' : '+'}</span></button>
<ul ${on ? '' : 'hidden'}>${item(l.notes, p + '-notes', `L${l.no} 逐页讲解`, l.notes ? '' : '制作中')}${item(l.ps, p + '-ps', `L${l.no} Problem Set`, l.ps ? '' : '还没上传')}${item(l.notes, p + '-quiz', `L${l.no} 课后习题`, l.notes ? '' : '制作中')}</ul></div>`;
  }).join('');
  view.querySelectorAll('.lec>button').forEach(b => b.addEventListener('click', () => {
    const box = b.parentElement, ul = box.querySelector('ul'), id = box.dataset.l;
    const on = ul.hidden; ul.hidden = !on; b.setAttribute('aria-expanded', on); b.querySelector('.pm').textContent = on ? '−' : '+';
    const s = new Set(S.open[cid] || []); on ? s.add(id) : s.delete(id); S.open[cid] = [...s]; save();
  }));
}

async function notesView(cid, lid) {
  const c = course(cid), l = lecture(cid, lid);
  setTabs(cid); setBar(`L${l.no} 逐页讲解`, l.title, cid);
  view.innerHTML = '<p class="load">加载中…</p>';
  const g0 = gen; let d; try { d = await loadLec(cid, lid); } catch (e) { view.innerHTML = '<div class="empty">讲解没能加载，请稍后刷新。</div>'; return; } if (g0 !== gen) return;
  const img = d.img, qmap = {}, order = [];
  const pageHTML = p => {
    const n = String(p.n).padStart(2, '0');
    const lab = p.label || `第 ${p.n} 页`;
    const pics = p.src
      ? `<details class="pic"><summary>看原页</summary><img loading="lazy" src="${img}${p.src}.webp" alt="${lab}"></details>`
      : p.ann
      ? `<div class="cmp"><figure><figcaption>原版</figcaption><img loading="lazy" src="${img}o${n}.webp" alt="第 ${p.n} 页原版"></figure><figure class="ann"><figcaption>批注版</figcaption><img loading="lazy" src="${img}n${n}.webp" alt="第 ${p.n} 页批注版"></figure></div><div class="diff"><b>批注版补了什么：</b>${p.ann}</div>`
      : `<details class="pic"><summary>看原页</summary><img loading="lazy" src="${img}o${n}.webp" alt="第 ${p.n} 页"></details>`;
    const faq = p.faq && p.faq.length ? `<div class="faq"><div class="fh">你可能会问</div>${p.faq.map(([a, b]) => `<details><summary>${a}</summary><p>${b}</p></details>`).join('')}</div>` : '';
    let qz = '';
    if (p.quiz.length) {
      const qs = p.quiz.map((q, i) => { const id = `p${p.n}-${i}`; const x = Object.assign({ id }, q); qmap[id] = x; order.push(id); return qHTML(x, i); });
      qz = `<div class="quiz"><div class="qt">小测 · ${lab}</div>${qs.join('')}<div class="score"></div></div>`;
    }
    return `<article id="pg${p.n}" class="${p.ann ? 'd' : ''}"><header><span class="no">${lab}</span><h4>${p.t}</h4>${p.ann ? '<span class="tag">批注有补充</span>' : ''}</header>${pics}<div class="txt">${p.body}</div>${faq}</article>${qz}`;
  };
  view.innerHTML = (d.intro ? `<div class="intro">${d.intro} 每一两页后有小测，点选项就弹出答案和解析。</div>` : '')
    + `<div class="jump">${d.sections.map((s, i) => `<a href="javascript:void 0" data-s="${i}">${s.title.replace(/^第.部分\s*/, '')}</a>`).join('')}</div>`
    + d.sections.map((s, i) => `<section id="sec${i}"><h3 class="sec">${s.title}</h3><p class="lead">${s.lead}</p>${s.pages.map(pageHTML).join('')}</section>`).join('');
  view.querySelectorAll('.jump a').forEach(a => a.addEventListener('click', e => { e.preventDefault(); document.getElementById('sec' + a.dataset.s).scrollIntoView(); }));
  const key = id => akey(cid, lid, id);
  const upd = () => view.querySelectorAll('.quiz').forEach(qz => {
    const ids = [...qz.querySelectorAll('.qi')].map(x => x.dataset.id);
    let dn = 0, r = 0; ids.forEach(id => { const k = key(id); if (k in S.ans) { dn++; if (S.ans[k] === qmap[id].a) r++; } });
    qz.querySelector('.score').innerHTML = dn ? `已答 ${dn}/${ids.length}，答对 ${r}<button class="small-btn" data-reset>重做</button>` : '';
  });
  wire(view, qmap, key, qi => {
    const sib = qi.nextElementSibling;
    if (sib && sib.classList.contains('qi')) return { label: '下一题', go: () => sib.scrollIntoView({ block: 'center' }) };
    const qz = qi.closest('.quiz'), nxt = qz.nextElementSibling || qz.parentElement.nextElementSibling;
    return { label: '继续往下读', go: () => nxt && nxt.scrollIntoView({ block: 'start' }) };
  });
  view.addEventListener('answered', upd); upd();
  math(view);
  window.scrollTo(0, 0);
}

async function quizView(cid, lid, onlyIds) {
  const wrongOnly = !!onlyIds;
  const l = lecture(cid, lid);
  setTabs('practice'); setBar(`L${l.no} 课后习题`, l.title, cid);
  view.innerHTML = '<p class="load">加载中…</p>';
  const g0 = gen; let d; try { d = await loadLec(cid, lid); } catch (e) { view.innerHTML = '<div class="empty">题目没能加载，请稍后刷新。</div>'; return; } if (g0 !== gen) return;
  const key = id => akey(cid, lid, id);
  let qs = allQ(d);
  if (wrongOnly) qs = qs.filter(q => onlyIds.includes(q.id));
  const pk = `${cid}/${lid}` + (wrongOnly ? '/w' : '');
  let i = wrongOnly ? 0 : Math.min(S.pos[pk] || 0, qs.length);
  const render = () => {
    if (!wrongOnly) { S.pos[pk] = i; save(); }
    if (i >= qs.length) {
      const st = stats(cid, lid, allQ(d));
      const wrong = allQ(d).filter(q => key(q.id) in S.ans && S.ans[key(q.id)] !== q.a).length;
      view.innerHTML = `<p class="muted">${wrongOnly ? '错题这一轮做完了' : '这一讲的题做完了'}</p><div class="big">${st.r}/${st.n}</div><p class="muted">全讲共 ${st.n} 题，已答 ${st.d} 题，答对 ${st.r} 题，现在错 ${wrong} 题。</p>
<div class="row">${wrong ? '<button class="btn" id="rw">只做错题</button>' : ''}<button class="btn g" id="ra">全部重做</button></div><div class="row"><a class="btn g" href="#${cid}-${lid}-notes">回到逐页讲解</a></div>`;
      $('#ra') && ($('#ra').onclick = () => { allQ(d).forEach(q => delete S.ans[key(q.id)]); S.pos[`${cid}/${lid}`] = 0; save(); quizView(cid, lid, null); window.scrollTo(0, 0); });
      $('#rw') && ($('#rw').onclick = () => { const ids = allQ(d).filter(q => key(q.id) in S.ans && S.ans[key(q.id)] !== q.a).map(q => q.id); ids.forEach(id => delete S.ans[key(id)]); save(); quizView(cid, lid, ids); window.scrollTo(0, 0); });
      return;
    }
    const q = qs[i];
    view.innerHTML = `<div class="muted">第 ${i + 1} / ${qs.length} 题${q.page ? ` · 来自${q.page}` : ''}</div><div class="prog"><i style="width:${(i / qs.length) * 100}%"></i></div>
<div class="quiz solo">${qHTML(q, i, ' ')}</div><div class="row"><button class="btn g" id="prev" ${i ? '' : 'disabled'}>上一题</button><button class="btn g" id="skip">${key(q.id) in S.ans ? '下一题' : '跳过'}</button></div>`;
    const qmap = { [q.id]: q };
    wire(view.querySelector('.quiz'), qmap, key, () => ({ label: i + 1 < qs.length ? '下一题' : '看结果', go: () => { i++; render(); window.scrollTo(0, 0); } }));
    $('#prev').onclick = () => { i--; render(); };
    $('#skip').onclick = () => { i++; render(); };
    math(view);
  };
  render();
}

function psView(cid, lid) {
  const l = lecture(cid, lid);
  setTabs(cid); setBar(`L${l.no} Problem Set`, l.title, cid);
  view.innerHTML = `<div class="empty">Problem Set ${l.no} 还没有上传。把题目 PDF 发给我，我会按同样的方式做讲解和解析放到这里。</div>`;
}

async function practiceView() {
  setTabs('practice'); setBar('习题', '按课程和讲次做题', null);
  view.innerHTML = '<p class="load">加载中…</p>';
  let html = '', wrongN = 0;
  for (const c of REG.courses) {
    const ls = c.lectures.filter(l => l.notes);
    if (!ls.length) continue;
    html += `<div class="ctitle">${esc(c.name)}</div><div class="plist">`;
    for (const l of ls) {
      let st = { d: 0, r: 0, n: 0 };
      try { const d = await loadLec(c.id, l.id); const qs = allQ(d); st = stats(c.id, l.id, qs); wrongN += st.d - st.r; } catch (e) {}
      html += `<a href="#${c.id}-${l.id}-quiz"><span>L${l.no} 课后习题<br><small>${esc(l.cn || l.title)}</small></span><small>${st.n} 题 · 已做 ${st.d} · 对 ${st.r}</small></a>`;
    }
    html += '</div>';
  }
  view.innerHTML = `<div class="plist"><a href="#practice-wrong"><span>错题本<br><small>所有课程里答错的题，可以重新做</small></span><small>${wrongN} 题</small></a></div>` + (html || '<div class="empty">还没有题目。</div>');
}

async function wrongView() {
  setTabs('practice'); setBar('错题本', '答对后会自动移出', 'practice');
  view.innerHTML = '<p class="load">加载中…</p>';
  const parts = [], qmap = {}, keys = {};
  for (const c of REG.courses) for (const l of c.lectures.filter(x => x.notes)) {
    let d; try { d = await loadLec(c.id, l.id); } catch (e) { continue; }
    const qs = allQ(d).filter(q => { const k = akey(c.id, l.id, q.id); return k in S.ans && S.ans[k] !== q.a; });
    if (!qs.length) continue;
    parts.push(`<div class="ctitle">${esc(c.name)} · L${l.no}</div>` + qs.map(q => { const uid = `${c.id}|${l.id}|${q.id}`; qmap[uid] = Object.assign({}, q, { id: uid }); keys[uid] = akey(c.id, l.id, q.id); return `<div class="quiz">${qHTML(qmap[uid], 0, q.page ? `来自${q.page}` : ' ')}</div>`; }).join(''));
  }
  if (!parts.length) { view.innerHTML = '<div class="empty">现在没有错题。</div>'; return; }
  view.innerHTML = parts.join('');
  // show fresh (unanswered) so they can retry: wire with a key that is not yet answered this session
  wire(view, qmap, id => 'tmp:' + id, qi => ({ label: '下一题', go: () => { const nx = qi.closest('.quiz').nextElementSibling; nx && nx.scrollIntoView({ block: 'center' }); } }));
  view.addEventListener('answered', () => { Object.keys(S.ans).filter(k => k.startsWith('tmp:')).forEach(k => { const uid = k.slice(4); S.ans[keys[uid]] = S.ans[k]; delete S.ans[k]; }); save(); });
  math(view);
}

function route() {
  closeSheet();
  const nv = view.cloneNode(false); view.replaceWith(nv); view = nv; gen++;
  const h = decodeURIComponent(location.hash.slice(1));
  const first = REG.courses[0].id;
  if (!h) return courseView(first);
  if (h === 'practice') return practiceView();
  if (h === 'practice-wrong') return wrongView();
  if (course(h)) return courseView(h);
  const m = h.match(/^([a-z0-9]+)-([a-z0-9]+)-(notes|quiz|ps)$/);
  if (m && lecture(m[1], m[2])) {
    window.scrollTo(0, 0);
    if (m[3] === 'notes') return notesView(m[1], m[2]);
    if (m[3] === 'quiz') return quizView(m[1], m[2], null);
    return psView(m[1], m[2]);
  }
  courseView(first);
}

fetch('courses.json').then(r => r.json()).then(reg => { REG = reg; addEventListener('hashchange', route); route(); })
  .catch(() => { view.innerHTML = '<div class="empty">目录没能加载，请刷新重试。</div>'; });
}
