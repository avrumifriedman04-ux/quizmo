import { rpc } from './api.js';
import { TILES, TRAITS, IDEAS } from './data.js';
import { buildFinale, computePersonalities } from './finale.js';
import { sfx, unlock, music, setMuted, muted, isUnlocked } from './sound.js';

const app = document.getElementById('app');
const BASE = location.origin + location.pathname;
const link = path => `${BASE}#/${path}`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = app) => root.querySelector(sel);
const $$ = (sel, root = app) => [...root.querySelectorAll(sel)];
const sleep = ms => new Promise(r => setTimeout(r, ms));

let cleanup = [];
const onCleanup = fn => cleanup.push(fn);
function every(ms, fn) { let alive = true; (async () => { while (alive) { try { await fn(); } catch (e) { console.warn(e); } await sleep(ms); } })(); onCleanup(() => { alive = false; }); }

function toast(msg) {
  const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
  document.body.appendChild(t); setTimeout(() => t.remove(), 2200);
}
async function copy(text, msg = 'Link copied') {
  try { await navigator.clipboard.writeText(text); toast(msg); }
  catch { window.prompt('Copy this link:', text); }
}
function share(text, url) {
  if (navigator.share) navigator.share({ text, url }).catch(() => {});
  else window.open('https://wa.me/?text=' + encodeURIComponent(text + '\n' + url), '_blank');
}
// "tap again to confirm" without browser pop-ups
function confirmTap(btn, label = 'Tap again to confirm') {
  if (btn.dataset.armed) return true;
  const old = btn.textContent; btn.dataset.armed = '1'; btn.textContent = label;
  setTimeout(() => { if (btn.isConnected) { btn.textContent = old; delete btn.dataset.armed; } }, 3000);
  return false;
}
const tile = (i, text, extra = '') => {
  const t = TILES[i % TILES.length];
  return `<div class="tile ${extra}" style="background:${t.bg};color:${t.fg}"><span class="sym">${t.sym}</span><span>${esc(text)}</span></div>`;
};
const kindLabel = { mc: 'Multiple choice', poll: 'Poll', people: "Who's most likely" };

// ---------------- router ----------------
function route() {
  cleanup.forEach(f => f()); cleanup = []; music(false); window.scrollTo(0, 0);
  const [, view, arg] = (location.hash.replace(/^#\/?/, '') || '').match(/^([a-z]*)\/?(.*)$/) || [];
  document.body.style.overflow = '';
  if (view === 'd') return dashboard(arg);
  if (view === 'a') return admin(arg);
  if (view === 'tv') return tv(arg);
  if (view === 'p') return player(arg.toUpperCase());
  if (view === 'login') return login();
  return landing();
}
window.addEventListener('hashchange', route);
route();

// ---------------- landing ----------------
function landing() {
  app.innerHTML = `<div class="wrap center" style="padding-top:8vh">
    <img class="logo" src="logo.jpg" alt="Quizmo" style="max-width:420px">
    <div class="card" style="max-width:380px;margin:24px auto">
      <label>Game code</label>
      <input id="code" placeholder="ABC123" maxlength="6" style="text-transform:uppercase;text-align:center;font-size:26px;letter-spacing:4px">
      <button class="primary" id="go" style="width:100%;margin-top:12px">Join game</button>
    </div>
    ${savedOwner() ? `<button class="ghost" id="mydash">Go to my dashboard</button>` : `<a href="#/login" class="muted small-t">Organiser login</a>`}</div>`;
  $('#mydash') && ($('#mydash').onclick = () => { location.hash = '#/d/' + savedOwner(); });
  const go = () => { const c = $('#code').value.trim().toUpperCase(); if (c) location.hash = '#/p/' + c; };
  $('#go').onclick = go; $('#code').onkeydown = e => e.key === 'Enter' && go();
}

// ---------------- organiser login ----------------
function savedOwner() { try { return localStorage.getItem('quizmo_owner'); } catch { return null; } }
function login() {
  if (savedOwner()) { location.hash = '#/d/' + savedOwner(); return; }
  app.innerHTML = `<div class="wrap center" style="padding-top:8vh"><img class="logo" src="logo.jpg" style="max-width:360px">
    <form class="card" id="lf" style="max-width:380px;margin:24px auto;text-align:left">
      <h2 style="margin-top:0">Organiser login</h2>
      <input type="text" name="username" autocomplete="username" value="quizmo-organiser" style="display:none">
      <label>Password</label><input type="password" id="pw" autocomplete="current-password" required>
      <button class="primary" style="width:100%;margin-top:14px">Log in</button><div class="err" id="lerr"></div>
    </form><a href="#/" class="muted small-t">Joining a game? Enter the code here</a></div>`;
  $('#pw').focus();
  $('#lf').onsubmit = async e => {
    e.preventDefault(); $('#lerr').textContent = '';
    try {
      const r = await rpc('qz_owner_login', { p_password: $('#pw').value });
      if (r.error) { $('#lerr').textContent = r.error; return; }
      localStorage.setItem('quizmo_owner', r.token); location.hash = '#/d/' + r.token;
    } catch (err) { $('#lerr').textContent = err.message; }
  };
}

// ---------------- dashboard ----------------
async function dashboard(owner) {
  app.innerHTML = `<div class="wrap"><div class="nav"><a class="navbtn" href="#/">← Home</a><span></span></div>
    <img class="logo" src="logo.jpg" style="max-width:300px">
    <h2 style="margin-top:10px">Your games</h2>
    <div class="card"><div class="row"><input class="grow" id="newname" placeholder="Friedmans Hanukkah party"><button class="primary" id="create">Create game</button></div><div class="err" id="cerr"></div></div>
    <div id="list"><p class="muted">Loading…</p></div>
    <div class="card" id="pwcard"></div></div>`;
  const drawPw = async () => {
    let info; try { info = await rpc('qz_owner_info', { p_owner: owner }); } catch { $('#pwcard').remove(); return; }
    try { localStorage.setItem('quizmo_owner', owner); } catch { }
    $('#pwcard').innerHTML = `<h3 style="margin-top:0">🔐 Your login</h3>
      <p class="muted small-t">${info.has_password ? 'Password is set. You can log in from any device: go to the Quizmo site and tap "Organiser login".' : 'Set a password so you can always get back in, even without this link.'}</p>
      <form id="pwf"><input type="text" name="username" autocomplete="username" value="quizmo-organiser" style="display:none">
        <div class="row"><input class="grow" type="password" id="np" autocomplete="new-password" placeholder="${info.has_password ? 'New password' : 'Choose a password (8+ characters)'}">
        <input class="grow" type="password" id="np2" autocomplete="new-password" placeholder="Type it again"></div>
        <div class="row" style="margin-top:10px"><button class="primary small">${info.has_password ? 'Change password' : 'Set password'}</button>
        <button type="button" class="ghost small" id="logout">Log out on this device</button></div><div class="err" id="perr"></div></form>`;
    $('#pwf').onsubmit = async e => {
      e.preventDefault(); const a = $('#np').value, b = $('#np2').value; $('#perr').textContent = '';
      if (a.length < 8) return $('#perr').textContent = 'Use at least 8 characters.';
      if (a !== b) return $('#perr').textContent = "The two passwords don't match.";
      try { await rpc('qz_set_password', { p_owner: owner, p_password: a }); toast('Password saved'); drawPw(); } catch (err) { $('#perr').textContent = err.message; }
    };
    $('#logout').onclick = () => { localStorage.removeItem('quizmo_owner'); location.hash = '#/'; };
  };
  drawPw();
  const load = async () => {
    let games;
    try { games = await rpc('qz_owner_games', { p_owner: owner }); }
    catch (e) { $('#list').innerHTML = `<div class="card err">${esc(e.message)}</div>`; return; }
    if (!games.length) { $('#list').innerHTML = `<p class="muted">No games yet. Create one above, one for each family or group.</p>`; return; }
    $('#list').innerHTML = games.map(g => {
      const me = g.admins.find(a => a.is_owner);
      return `<div class="card" data-g="${g.id}">
        <div class="row"><h3 class="grow">${esc(g.name)}</h3><span class="pill">${g.status === 'lobby' ? 'Not started' : g.status === 'final' ? 'Finished' : 'Playing'}</span></div>
        <p class="muted small-t">Code <b style="color:var(--yellow)">${g.code}</b> · ${g.questions} questions · ${g.players} players</p>
        <div class="row">
          <button class="primary small" data-open="${me.token}">Edit and run</button>
          <button class="small" data-copy="${link('tv/' + g.screen_token)}">Copy big-screen link</button>
          <button class="small ghost" data-rename>Rename</button>
          <button class="small danger" data-del>Delete</button>
        </div>
        <label>Admins</label>
        ${g.admins.filter(a => !a.is_owner).map(a => `<div class="row" style="margin:6px 0;${a.active ? '' : 'opacity:.5'}">
            <span class="grow">${esc(a.name)} ${a.active ? '' : '<span class="pill">switched off</span>'}</span>
            ${a.active ? `<button class="small" data-share="${a.token}" data-name="${esc(a.name)}" data-gname="${esc(g.name)}">Send link</button>
              <button class="small ghost" data-copy="${link('a/' + a.token)}">Copy</button>
              <button class="small ghost" data-adm="${a.id}" data-act="off">Switch off</button>`
            : `<button class="small" data-adm="${a.id}" data-act="newlink">New link</button>`}
            <button class="small danger" data-adm="${a.id}" data-act="delete">✕</button></div>`).join('') || '<p class="muted small-t">Only you so far.</p>'}
        <div class="row" style="margin-top:8px"><input class="grow" data-newadm placeholder="Admin's name, e.g. Shimmy"><button class="small" data-addadm>Add admin</button></div>
      </div>`;
    }).join('');
  };
  $('#create').onclick = async () => {
    const n = $('#newname').value.trim(); $('#cerr').textContent = '';
    if (!n) { $('#cerr').textContent = 'Give the game a name.'; return; }
    try { await rpc('qz_create_game', { p_owner: owner, p_name: n }); $('#newname').value = ''; load(); }
    catch (e) { $('#cerr').textContent = e.message; }
  };
  $('#list').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    const card = b.closest('[data-g]'); const gid = card?.dataset.g;
    try {
      if (b.dataset.open) location.hash = '#/a/' + b.dataset.open;
      else if (b.dataset.copy) copy(b.dataset.copy);
      else if (b.dataset.share) share(`Hi ${b.dataset.name}! You're an admin for our Quizmo game "${b.dataset.gname}". Use this link to add questions:`, link('a/' + b.dataset.share));
      else if ('rename' in b.dataset) {
        const h = $('h3', card); const n = window.prompt('New name', h.textContent);
        if (n) { await rpc('qz_rename_game', { p_owner: owner, p_game: gid, p_name: n }); load(); }
      } else if ('del' in b.dataset) {
        if (!confirmTap(b, 'Delete forever?')) return;
        await rpc('qz_delete_game', { p_owner: owner, p_game: gid }); load();
      } else if (b.dataset.adm) {
        if (b.dataset.act === 'delete' && !confirmTap(b, 'Remove?')) return;
        await rpc('qz_admin_set', { p_owner: owner, p_admin: b.dataset.adm, p_action: b.dataset.act }); load();
      } else if ('addadm' in b.dataset) {
        const inp = $('[data-newadm]', card); if (!inp.value.trim()) { inp.focus(); return; }
        const r = await rpc('qz_add_admin', { p_owner: owner, p_game: gid, p_name: inp.value });
        const nm = inp.value.trim(); await load();
        share(`Hi ${nm}! You're an admin for our Quizmo game. Use this link to add questions:`, link('a/' + r.token));
      }
    } catch (err) { toast(err.message); }
  };
  load();
}

// ---------------- admin ----------------
async function admin(arg) {
  const [token, sub = 'questions', subId] = arg.split('/');
  const go = path => { location.hash = `#/a/${token}/${path}`; };
  const inQuestionsSub = ['new', 'edit', 'ideas'].includes(sub);
  let D, tab = ['questions', 'people', 'run'].includes(sub) ? sub : 'questions', live = null, finale = null, finaleFor = null;
  app.innerHTML = `<div class="wrap"><p class="muted">Loading…</p></div>`;
  const reload = async () => { D = await rpc('qz_admin_load', { p_token: token }); };
  try { await reload(); } catch (e) { app.innerHTML = `<div class="wrap"><div class="card err">${esc(e.message)}</div></div>`; return; }

  const shell = () => {
    const owner = savedOwner();
    const back = inQuestionsSub ? ['← Questions', `#/a/${token}/questions`] : owner ? ['← My games', `#/d/${owner}`] : null;
    app.innerHTML = `<div class="wrap">
      <div class="nav">${back ? `<a class="navbtn" href="${back[1]}">${back[0]}</a>` : '<span></span>'}<a href="#/" class="navlogo" title="Quizmo home"><img src="logo.jpg" alt="Quizmo"></a></div>
      <div class="row"><img src="icon.png" style="width:46px;border-radius:10px"><div class="grow"><h2 style="margin:0">${esc(D.game.name)}</h2>
        <div class="muted small-t">Admin: ${esc(D.admin)} · Code <b style="color:var(--yellow)">${D.game.code}</b></div></div></div>
      <div class="row" style="margin-top:10px"><button class="small" id="tvlink">Copy big-screen link</button><button class="small ghost" id="tvopen">Open big screen</button></div>
      <div class="tabs"><button data-tab="questions">Questions</button><button data-tab="people">People</button><button data-tab="run">Run game</button></div>
      <div id="body"></div></div>`;
    $('#tvlink').onclick = () => copy(link('tv/' + D.game.screen_token));
    $('#tvopen').onclick = () => window.open(link('tv/' + D.game.screen_token), '_blank');
    $$('[data-tab]').forEach(b => b.onclick = () => go(b.dataset.tab));
    draw();
  };
  const draw = () => {
    $$('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
    cleanup.forEach(f => f()); cleanup = [];
    if (sub === 'new') editor(null);
    else if (sub === 'edit') { const q = D.questions.find(x => x.id === subId); q ? editor(q) : go('questions'); }
    else if (sub === 'ideas') ideas();
    else if (tab === 'questions') drawQuestions();
    else if (tab === 'people') drawPeople();
    else drawRun();
  };

  // ---- questions list
  const drawQuestions = () => {
    const qs = D.questions;
    $('#body').innerHTML = `
      <div class="row"><button class="primary grow" id="newq">+ New question</button><button class="pink grow" id="ideas">💡 Add from ideas</button></div>
      ${qs.length ? '' : '<p class="muted center" style="margin-top:20px">No questions yet. Tap "Add from ideas" for a quick start.</p>'}
      ${qs.map((q, i) => `<div class="card qitem" data-q="${q.id}">
        <div class="qnum">${i + 1}</div>
        <div class="grow" style="flex:1;min-width:0">
          <div class="row"><span class="pill ${q.kind}">${kindLabel[q.kind]}</span>${q.has_image ? '<span class="pill">📷 picture</span>' : ''}<span class="pill">${q.time_limit}s</span></div>
          <div style="margin:6px 0;font-weight:500">${esc(q.text)}</div>
          <div class="muted small-t">${q.options.map((o, j) => (q.kind === 'mc' && j === q.correct ? '✅ ' : '') + esc(o.text)).join(' · ')}</div>
          ${q.traits?.length ? `<div class="small-t" style="margin-top:4px">${q.traits.map(t => TRAITS[t] ? TRAITS[t].emoji + ' ' + TRAITS[t].title : '').join(' · ')}</div>` : ''}
          ${q.has_image ? `<div data-thumb="${q.id}"></div>` : ''}
          <div class="row" style="margin-top:8px">
            <button class="small" data-edit>Edit</button>
            <button class="small ghost" data-up ${i === 0 ? 'disabled' : ''}>↑</button>
            <button class="small ghost" data-down ${i === qs.length - 1 ? 'disabled' : ''}>↓</button>
            <button class="small danger" data-delq>Delete</button>
          </div></div></div>`).join('')}`;
    $$('[data-thumb]').forEach(async el => {
      const src = await loadImg(el.dataset.thumb);
      if (src && el.isConnected) el.innerHTML = `<img class="qthumb" src="${src}" alt="Question picture">`;
    });
    $('#newq').onclick = () => go('new');
    $('#ideas').onclick = () => go('ideas');
    $('#body').onclick = async e => {
      const b = e.target.closest('button'); const card = b?.closest('[data-q]'); if (!card) return;
      const id = card.dataset.q; const idx = D.questions.findIndex(q => q.id === id);
      try {
        if ('edit' in b.dataset) return go('edit/' + id);
        if ('delq' in b.dataset) { if (!confirmTap(b, 'Delete?')) return; await rpc('qz_delete_question', { p_token: token, p_id: id }); }
        if ('up' in b.dataset || 'down' in b.dataset) {
          const ids = D.questions.map(q => q.id); const j = idx + ('up' in b.dataset ? -1 : 1);
          [ids[idx], ids[j]] = [ids[j], ids[idx]];
          await rpc('qz_reorder', { p_token: token, p_ids: ids });
        }
        await reload(); drawQuestions();
      } catch (err) { toast(err.message); }
    };
  };

  // ---- question editor
  const editor = q => {
    const st = q ? { ...q, options: q.options.map(o => ({ ...o })), traits: [...(q.traits || [])] }
      : { kind: 'mc', text: '', options: [{ text: '' }, { text: '' }, { text: '' }, { text: '' }], correct: 0, time_limit: 15, traits: [] };
    let image; // undefined = unchanged, null = removed, string = new
    const render = () => {
      const peopleSel = new Set(st.options.map(o => o.person_id).filter(Boolean));
      $('#body').innerHTML = `<div class="card">
        <h3>${q ? 'Edit question' : 'New question'}</h3>
        <label>Type</label>
        <div class="chips">${['mc', 'poll', 'people'].map(k => `<button class="chip ${st.kind === k ? 'on' : ''}" data-kind="${k}">${kindLabel[k]}</button>`).join('')}</div>
        <p class="muted small-t">${st.kind === 'mc' ? 'One right answer. Points for getting it right.' : st.kind === 'poll' ? 'No right answer. Points for picking what most people picked.' : 'Answers are family members. Votes build everyone\'s personality at the end. Points for picking the most popular.'}</p>
        <label>Question</label>
        <textarea id="qtext" rows="2" maxlength="200" placeholder="${st.kind === 'people' ? "Who's most likely to go on a podcast?" : 'How many nights does Hanukkah last?'}">${esc(st.text)}</textarea>
        <label>Picture (optional)</label>
        <div class="row"><input type="file" accept="image/*" id="qimg" class="grow">${(q?.has_image && image !== null) || image ? '<button class="small danger" id="rmimg">Remove picture</button>' : ''}</div>
        <div id="imgprev"></div>
        ${st.kind === 'people' ? `
          <label>Who are the options? (players pick one)</label>
          ${D.people.length ? `<div class="chips">${D.people.map(p => `<button class="chip ${peopleSel.has(p.id) ? 'on' : ''}" data-person="${p.id}">${esc(p.name)}</button>`).join('')}
            ${st.options.map((o, i) => [o, i]).filter(([o]) => !D.people.some(p => p.id === o.person_id)).map(([o, i]) => `<button class="chip on" data-orphan="${i}" title="No longer on the People list">${esc(o.text)} (removed) ✕</button>`).join('')}</div>
            <div class="row" style="margin-top:8px"><button class="small primary" id="allp">Everyone (${D.people.length})</button><button class="small ghost" id="rand4">Pick 4 at random</button><button class="small ghost" id="clearp">Clear</button></div>`
            : '<p class="err">Add family members on the People tab first.</p>'}
          <label>What does this question say about someone? (up to 3)</label>
          <div class="chips">${Object.entries(TRAITS).map(([k, t]) => `<button class="chip ${st.traits.includes(k) ? 'on' : ''}" data-trait="${k}">${t.emoji} ${t.title}</button>`).join('')}</div>`
        : `<label>Answers ${st.kind === 'mc' ? '(tap the circle for the right one)' : ''}</label>
          ${st.options.map((o, i) => `<div class="row" style="margin:6px 0">
            <span class="sym" style="width:32px;height:32px;border-radius:8px;display:grid;place-items:center;background:${TILES[i % 8].bg};color:${TILES[i % 8].fg}">${TILES[i % 8].sym}</span>
            <input class="grow" data-opt="${i}" value="${esc(o.text)}" maxlength="60" placeholder="Answer ${i + 1}">
            ${st.kind === 'mc' ? `<button class="small ${st.correct === i ? 'primary' : 'ghost'}" data-correct="${i}">${st.correct === i ? '✓ Right' : '○'}</button>` : ''}
            ${st.options.length > 2 ? `<button class="small danger" data-rmopt="${i}">✕</button>` : ''}</div>`).join('')}
          ${st.options.length < 8 ? '<button class="small ghost" id="addopt">+ Add answer</button>' : ''}`}
        <label>Time limit</label>
        <div class="chips">${[10, 15, 20, 30, 45, 60].map(s => `<button class="chip ${st.time_limit === s ? 'on' : ''}" data-time="${s}">${s}s</button>`).join('')}</div>
        <div class="err" id="eerr"></div>
        <div class="row" style="margin-top:14px"><button class="primary grow" id="save">Save question</button><button class="ghost" id="cancel">Cancel</button></div>
      </div>`;
      if (image) $('#imgprev').innerHTML = `<img class="qthumb big" src="${image}">`;
      else if (image === undefined && q?.has_image) loadImg(q.id).then(src => { if (src && $('#imgprev')) $('#imgprev').innerHTML = `<img class="qthumb big" src="${src}"><div class="muted small-t">Current picture</div>`; });
      const sync = () => { st.text = $('#qtext').value; $$('[data-opt]').forEach(inp => st.options[+inp.dataset.opt].text = inp.value); };
      $$('[data-kind]').forEach(b => b.onclick = () => {
        sync(); const k = b.dataset.kind; if (k === st.kind) return;
        if (k === 'people') st.options = D.people.slice(0, 40).map(p => ({ text: p.name, person_id: p.id }));
        else if (st.kind === 'people') st.options = [{ text: '' }, { text: '' }, { text: '' }, { text: '' }];
        st.kind = k; render();
      });
      $$('[data-person]').forEach(b => b.onclick = () => {
        sync(); const p = D.people.find(x => x.id === b.dataset.person);
        const i = st.options.findIndex(o => o.person_id === p.id);
        if (i >= 0) st.options.splice(i, 1); else if (st.options.length < 40) st.options.push({ text: p.name, person_id: p.id }); else toast('40 names maximum');
        render();
      });
      $$('[data-orphan]').forEach(b => b.onclick = () => { sync(); st.options.splice(+b.dataset.orphan, 1); render(); });
      $('#allp') && ($('#allp').onclick = () => { sync(); st.options = D.people.slice(0, 40).map(p => ({ text: p.name, person_id: p.id })); render(); });
      $('#rand4') && ($('#rand4').onclick = () => { sync(); st.options = [...D.people].sort(() => Math.random() - .5).slice(0, 4).map(p => ({ text: p.name, person_id: p.id })); render(); });
      $('#clearp') && ($('#clearp').onclick = () => { sync(); st.options = []; render(); });
      $$('[data-trait]').forEach(b => b.onclick = () => {
        sync(); const t = b.dataset.trait; const i = st.traits.indexOf(t);
        if (i >= 0) st.traits.splice(i, 1); else if (st.traits.length < 3) st.traits.push(t); else toast('Up to 3');
        render();
      });
      $$('[data-correct]').forEach(b => b.onclick = () => { sync(); st.correct = +b.dataset.correct; render(); });
      $$('[data-rmopt]').forEach(b => b.onclick = () => { sync(); const i = +b.dataset.rmopt; st.options.splice(i, 1); if (st.correct >= st.options.length || st.correct === i) st.correct = 0; render(); });
      $('#addopt') && ($('#addopt').onclick = () => { sync(); st.options.push({ text: '' }); render(); });
      $$('[data-time]').forEach(b => b.onclick = () => { sync(); st.time_limit = +b.dataset.time; render(); });
      $('#rmimg') && ($('#rmimg').onclick = () => { sync(); image = null; q && (q.has_image = false); render(); });
      $('#qimg').onchange = async e => { sync(); const f = e.target.files[0]; if (!f) return; image = await shrinkImage(f); render(); };
      $('#cancel').onclick = () => go('questions');
      $('#save').onclick = async () => {
        sync(); const err = $('#eerr');
        const opts = st.options.map(o => ({ ...o, text: o.text.trim() })).filter(o => o.text);
        if (!st.text.trim()) return err.textContent = 'Write the question first.';
        if (opts.length < 2) return err.textContent = st.kind === 'people' ? 'Pick at least 2 people.' : 'Add at least 2 answers.';
        if (st.kind === 'people' && !st.traits.length) return err.textContent = 'Pick at least one trait, so it counts towards personalities.';
        let correct = st.correct;
        if (st.kind === 'mc') { const ct = st.options[st.correct]?.text.trim(); correct = opts.findIndex(o => o.text === ct); if (correct < 0) return err.textContent = 'The right answer is empty.'; }
        const payload = { id: q?.id ?? null, kind: st.kind, text: st.text.trim(), options: opts, correct, time_limit: st.time_limit, traits: st.kind === 'people' ? st.traits : [] };
        if (image !== undefined) payload.image = image;
        try { $('#save').disabled = true; await rpc('qz_save_question', { p_token: token, p_q: payload }); if (q?.id) delete imgStore[q.id]; toast('Saved'); go('questions'); }
        catch (e2) { err.textContent = e2.message; $('#save').disabled = false; }
      };
    };
    render();
    window.scrollTo(0, 0);
  };

  // ---- ideas
  const ideas = () => {
    let cat = 'people';
    const existing = new Set(D.questions.map(q => q.text));
    const render = () => {
      const list = IDEAS[cat];
      $('#body').innerHTML = `<div class="row"><button class="ghost small" id="back">← Back to questions</button></div>
        <div class="tabs">${[['people', "Who's most likely"], ['mc', 'Hanukkah trivia'], ['poll', 'Polls']].map(([k, l]) => `<button data-cat="${k}" class="${cat === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        ${cat === 'people' && D.people.length < 2 ? '<div class="card err">Add family members on the People tab first. These questions use their names as answers.</div>' : ''}
        ${cat === 'people' ? '<p class="muted small-t">Each question lists everyone on the People tab. You can narrow it down with Edit.</p>' : ''}
        ${list.map((it, i) => `<div class="card row"><div class="grow"><div>${esc(it[0])}</div>
          <div class="muted small-t">${cat === 'people' ? it[1].map(t => TRAITS[t].emoji + ' ' + TRAITS[t].title).join(' · ') : it[1].join(' · ')}</div></div>
          ${existing.has(it[0]) ? '<span class="pill">Added ✓</span>' : `<button class="small primary" data-add="${i}">Add</button>`}</div>`).join('')}`;
      $('#back').onclick = () => go('questions');
      $$('[data-cat]').forEach(b => b.onclick = () => { cat = b.dataset.cat; render(); });
      $$('[data-add]').forEach(b => b.onclick = async () => {
        const it = IDEAS[cat][+b.dataset.add]; let payload;
        if (cat === 'people') {
          if (D.people.length < 2) return toast('Add people first');
          const pool = D.people.slice(0, 40);
          payload = { kind: 'people', text: it[0], options: pool.map(p => ({ text: p.name, person_id: p.id })), traits: it[1], time_limit: 15 };
        } else if (cat === 'mc') payload = { kind: 'mc', text: it[0], options: it[1].map(t => ({ text: t })), correct: it[2], time_limit: 15 };
        else payload = { kind: 'poll', text: it[0], options: it[1].map(t => ({ text: t })), time_limit: 15 };
        try { b.disabled = true; await rpc('qz_save_question', { p_token: token, p_q: payload }); existing.add(it[0]); await reload(); render(); toast('Added'); }
        catch (e) { toast(e.message); b.disabled = false; }
      });
    };
    render();
  };

  // ---- people
  const drawPeople = () => {
    $('#body').innerHTML = `<div class="card">
        <p class="muted small-t" style="margin-top:0">Add everyone at the party. To fix a spelling, use Rename: it updates every question. Remove takes the person out of every question too. Their names become answers for "Who's most likely" questions, and players pick their own name when they join.</p>
        <textarea id="names" rows="3" placeholder="Yanky, Moishe, Avrumi, Bubby"></textarea>
        <button class="primary" id="addp" style="margin-top:10px;width:100%">Add names</button></div>
      <div class="card">${D.people.length ? D.people.map(p => `<div class="row" style="margin:6px 0"><span class="grow">${esc(p.name)}</span><button class="small ghost" data-renp="${p.id}" data-name="${esc(p.name)}">Rename</button><button class="small danger" data-rmp="${p.id}">Remove</button></div>`).join('') : '<p class="muted">No one added yet.</p>'}</div>`;
    $('#addp').onclick = async () => {
      const names = $('#names').value.split(/[\n,]+/).map(s => s.trim()).filter(Boolean);
      if (!names.length) return;
      try { await rpc('qz_add_people', { p_token: token, p_names: names }); await reload(); drawPeople(); } catch (e) { toast(e.message); }
    };
    $$('[data-renp]').forEach(b => b.onclick = async () => {
      const n = window.prompt('New name (it updates in every question too)', b.dataset.name);
      if (!n || n.trim() === b.dataset.name) return;
      try { await rpc('qz_rename_person', { p_token: token, p_id: b.dataset.renp, p_name: n }); await reload(); drawPeople(); toast('Renamed everywhere'); } catch (e) { toast(e.message); }
    });
    $$('[data-rmp]').forEach(b => b.onclick = async () => {
      if (!confirmTap(b, 'Sure?')) return;
      try { await rpc('qz_delete_person', { p_token: token, p_id: b.dataset.rmp }); await reload(); drawPeople(); } catch (e) { toast(e.message); }
    });
  };

  // ---- run
  const drawRun = () => {
    $('#body').innerHTML = `<div class="card">
        <div class="row"><div class="grow"><b>📱 Phone-only mode</b><div class="muted small-t">No big screen? Every phone shows the timer, pictures, vote results and the full finale.</div></div>
          <button class="small" id="pmode">…</button></div>
        <div class="row" style="margin-top:10px"><button class="small" id="sharejoin">Send join link</button><button class="small ghost" id="copyjoin">Copy join link</button></div></div>
      <div class="card center" id="status"><p class="muted">Loading…</p></div>
      <div class="row"><button class="primary grow" id="next" style="padding:20px;font-size:20px">…</button></div>
      <div class="row" style="margin-top:8px"><button class="grow" id="pause">Pause</button><button class="grow ghost" id="skip">Skip question</button><button class="ghost" id="back">← Slide</button></div>
      <div class="card"><h3 style="margin-top:0">Jump to a question</h3>
        <p class="muted small-t" style="margin:4px 0 10px">Play any question right now. After it, Next carries on from there.</p>
        <select id="jump"></select>
        <button class="pink" id="jumpgo" style="width:100%;margin-top:10px">▶ Play this question now</button></div>
      <div class="card"><div class="row"><h3 class="grow">Players (<span id="pc">0</span>)</h3></div><div id="plist" class="small-t"></div></div>
      <div class="card"><h3>Start again</h3><p class="muted small-t">Clear answers but keep players, or clear everything.</p>
        <div class="row"><button class="small" id="reset">Restart game</button><button class="small danger" id="resetall">Restart and remove players</button></div></div>`;
    const act = async (a, btn) => {
      try { btn && (btn.disabled = true); await rpc('qz_control', { p_token: token, p_action: a }); await tick(); }
      catch (e) { toast(e.message); } finally { btn && (btn.disabled = false); }
    };
    $('#next').onclick = e => act('next', e.target);
    $('#pause').onclick = e => act(live?.paused ? 'resume' : 'pause', e.target);
    $('#skip').onclick = e => act('skip', e.target);
    $('#back').onclick = e => act('back', e.target);
    $('#reset').onclick = e => confirmTap(e.target) && act('reset');
    const joinUrl = link('p/' + D.game.code);
    $('#sharejoin').onclick = () => share(`Join our Quizmo game "${D.game.name}"! Tap the link, pick your name and play:`, joinUrl);
    $('#copyjoin').onclick = () => copy(joinUrl);
    $('#pmode').onclick = async e => {
      try { e.target.disabled = true; await rpc('qz_set_phone_mode', { p_token: token, p_on: !live?.phone_mode }); await tick(); toast(live?.phone_mode ? 'Phone-only mode on' : 'Phone-only mode off'); }
      catch (err) { toast(err.message); } finally { e.target.disabled = false; }
    };
    let jumpKey = '', jumpCur = null;
    const fillJump = () => {
      const cur = live && ['question', 'reveal'].includes(live.phase) ? live.q_index : -1;
      const key = D.questions.map(q => q.id).join() + '|' + cur;
      if (key === jumpKey) return; jumpKey = key;
      const keep = key.split('|')[1] === String(jumpCur) ? $('#jump').value : null; jumpCur = cur;
      $('#jump').innerHTML = D.questions.map((q, i) => `<option value="${i + 1}">${i === cur ? '▶ ' : ''}${i + 1}. ${esc(q.text.length > 70 ? q.text.slice(0, 68) + '…' : q.text)}</option>`).join('');
      $('#jump').value = keep && +keep <= D.questions.length ? keep : String(Math.min(cur + 2, D.questions.length) || 1);
    };
    $('#jumpgo').onclick = async e => {
      const n = +$('#jump').value; if (!n) return;
      try { e.target.disabled = true; await rpc('qz_goto', { p_token: token, p_number: n }); toast(`Playing question ${n}`); jumpKey = ''; await tick(); }
      catch (err) { toast(err.message); } finally { e.target.disabled = false; }
    };
    $('#resetall').onclick = e => confirmTap(e.target) && act('reset_all');
    $('#plist').onclick = async e => {
      const b = e.target.closest('[data-kick]'); if (!b || !confirmTap(b, 'Remove?')) return;
      try { await rpc('qz_kick_player', { p_token: token, p_id: b.dataset.kick }); toast('Removed'); } catch (err) { toast(err.message); }
    };
    let n = 0;
    const tick = async () => {
      live = await rpc('qz_state', { p_code: D.game.code });
      if (n++ % 3 === 0) { const L = await rpc('qz_admin_load', { p_token: token }); D.players = L.players; D.questions = L.questions; }
      const s = live, st = $('#status'); if (!st) return;
      let label = 'Next', info = '';
      if (s.phase === 'lobby') { label = '▶ Start game'; info = `<h2>Waiting in the lobby</h2><p class="muted">${s.players} joined · ${s.total} questions</p>`; }
      else if (s.phase === 'question') {
        label = 'Reveal answers now';
        info = `<p class="muted">Question ${s.q_index + 1} of ${s.total}${s.paused ? ' · ⏸ PAUSED' : ''}</p><h3>${esc(s.question.text)}</h3>
          <p style="font-size:22px"><b>${s.question.answered}</b> / ${s.players} answered · ${Math.ceil(s.question.remaining)}s left</p>`;
      } else if (s.phase === 'reveal') {
        label = s.q_index + 1 >= s.total ? '🏆 Show the finale' : `Next question (${s.q_index + 2} of ${s.total})`;
        info = `<p class="muted">Question ${s.q_index + 1} of ${s.total} · showing results</p><h3>${esc(s.question.text)}</h3>`;
      } else if (s.phase === 'final') {
        if (finaleFor !== s.code + s.total + s.players || !finale) {
          try { finale = buildFinale(await rpc('qz_results', { p_code: D.game.code })); finaleFor = s.code + s.total + s.players; } catch { }
        }
        const sl = finale?.slides || []; const i = Math.min(s.finale_step, sl.length - 1);
        const nx = sl[i + 1];
        label = nx ? `Next: ${slideName(nx)}` : 'Finale finished 🎉';
        info = `<h2>Finale</h2><p class="muted">Slide ${i + 1} of ${sl.length}: ${sl[i] ? slideName(sl[i]) : ''}</p>`;
      }
      st.innerHTML = info;
      $('#next').textContent = label;
      $('#pmode').textContent = s.phone_mode ? '✓ On' : 'Off';
      $('#pmode').className = 'small ' + (s.phone_mode ? 'primary' : '');
      $('#pause').textContent = s.paused ? '▶ Resume' : '⏸ Pause';
      $('#pause').style.display = $('#skip').style.display = s.phase === 'question' || s.phase === 'reveal' ? '' : 'none';
      $('#back').style.display = s.phase === 'final' ? '' : 'none';
      $('#pc').textContent = D.players.length;
      fillJump();
      $('#plist').innerHTML = D.players.map(p => `<span class="chip" style="display:inline-flex;gap:6px;margin:3px">${esc(p.name)} <a href="javascript:void 0" data-kick="${p.id}" style="color:var(--red);text-decoration:none">✕</a></span>`).join('') || '<span class="muted">No one yet. Put the big screen up so people can scan the QR code.</span>';
    };
    every(1000, tick);
  };
  shell();
}
function slideName(s) {
  return { intro: 'Results intro', podium: 'Winners podium', award: s.title, pintro: 'Personalities intro', person: `${s.name}'s personality`, pgrid: 'Everyone\'s personalities', end: 'Grand finale' }[s.type];
}
const imgStore = {};
async function loadImg(id) {
  if (!(id in imgStore)) imgStore[id] = rpc('qz_image', { p_qid: id }).then(r => r?.image || null).catch(() => null);
  return imgStore[id];
}
function shrinkImage(file) {
  return new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1000; let { width: w, height: h } = img;
      if (w > max || h > max) { const r = Math.min(max / w, max / h); w = Math.round(w * r); h = Math.round(h * r); }
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      c.getContext('2d').drawImage(img, 0, 0, w, h); URL.revokeObjectURL(url);
      res(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = rej; img.src = url;
  });
}

// ---------------- player (phone) ----------------
async function player(code) {
  const key = 'quizmo_' + code;
  let me = null; try { me = JSON.parse(localStorage.getItem(key)); } catch { }
  if (!me) return joinScreen();

  let lastKey = '', results = null, deadline = 0, limit = 20;
  const imgs = {};
  app.innerHTML = `<div class="play"><div class="top"><span id="nm">${esc(me.name)}</span><span id="sc"></span></div><div class="big" id="pb"><p class="muted">Connecting…</p></div></div>`;
  const pb = () => $('#pb');
  const tl = setInterval(() => {
    const el = $('#ptimer'); if (!el) return;
    const ms = deadline - performance.now(), left = Math.max(0, Math.ceil(ms / 1000));
    el.querySelector('b').textContent = left;
    el.querySelector('i').style.width = Math.max(0, Math.min(100, ms / (limit * 10))) + '%';
    el.classList.toggle('low', left <= 5);
  }, 200);
  onCleanup(() => clearInterval(tl));
  const nameChips = list => (list || []).map(n => `<span>${esc(n)}</span>`).join('');
  const myCard = (R, s) => {
    const mp = R.people.find(p => p.name.toLowerCase() === me.name.toLowerCase());
    const awards = R.slides.filter(x => x.type === 'award' && x.names.includes(me.name));
    return `<h2>You finished #${s.me.rank}</h2><p class="muted" style="margin-top:-6px">${s.me.score} points</p>
      ${mp ? `<div class="pcard"><div class="emoji-xl">${mp.emoji}</div><div class="muted">Your personality</div><h2 style="color:var(--yellow)">${esc(mp.title)}</h2><p>${esc(mp.line)}</p>
        ${mp.also.length ? `<p class="muted small-t">Also: ${mp.also.map(esc).join(', ')}</p>` : ''}${mp.best ? `<p class="small-t">${esc(mp.best)}</p>` : ''}</div>` : ''}
      ${awards.map(a => `<div class="card"><b>${a.emoji} ${esc(a.title)}</b><div class="muted small-t">${esc(a.line)}</div></div>`).join('')}`;
  };
  every(1000, async () => {
    let s;
    try { s = await rpc('qz_state', { p_code: code, p_player: me.token }); }
    catch (e) { pb().innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
    if (!s.me) { localStorage.removeItem(key); return route(); }
    if (s.phase !== 'final') results = null;
    $('#sc').textContent = s.me.score != null ? `${s.me.score} pts · #${s.me.rank}` : '';
    const q = s.question, P = !!s.phone_mode;
    if (P && s.phase === 'question' && q) {
      limit = q.time_limit;
      const target = performance.now() + q.remaining * 1000;
      if (Math.abs(target - deadline) > 400 || s.paused) deadline = target;
    }
    // live bits that change without a full redraw
    if ($('#pans') && q) $('#pans').textContent = `${q.answered} / ${s.players} answered`;
    if ($('#pnames') && s.player_names) { $('#pnames').innerHTML = nameChips(s.player_names); $('#pcount').textContent = s.player_names.length; }
    const k = [s.phase, s.q_index, q?.my ? 1 : 0, s.paused, s.phase === 'final' ? s.finale_step : 0, P].join('|');
    if (k === lastKey) return; lastKey = k;
    const timer = P ? `<div class="ptimer" id="ptimer"><i></i><b>${q ? Math.ceil(q.remaining) : ''}</b></div>` : '';
    const answered = P && q ? `<p class="muted small-t" id="pans" style="margin:0">${q.answered} / ${s.players} answered</p>` : '';
    if (s.phase === 'lobby') {
      pb().innerHTML = P
        ? `<div class="emoji-xl">🎉</div><h2>You're in, ${esc(me.name)}!</h2><p class="muted">The host will start the game soon.</p>
           <div class="card"><div class="muted small-t" style="margin-bottom:8px"><b id="pcount">${(s.player_names || []).length}</b> players in</div><div class="names ph" id="pnames">${nameChips(s.player_names)}</div></div>`
        : `<div class="emoji-xl">🎉</div><h2>You're in, ${esc(me.name)}!</h2><p class="muted">Look at the big screen. The game starts soon.</p>`;
    } else if (s.phase === 'question') {
      if (s.paused) { pb().innerHTML = `<div class="emoji-xl">⏸</div><h2>Paused</h2>`; return; }
      if (q.my) { pb().innerHTML = `${timer}<div class="emoji-xl">🔒</div><h2>Locked in!</h2><p class="muted">Waiting for everyone else…</p>${answered}`; return; }
      let img = '';
      if (P && q.has_image) {
        if (!(q.id in imgs)) { try { imgs[q.id] = (await rpc('qz_image', { p_qid: q.id })).image; } catch { imgs[q.id] = null; } }
        if (imgs[q.id]) img = `<img class="pqimg" src="${imgs[q.id]}" alt="">`;
      }
      pb().innerHTML = `${timer}<p class="muted small-t" style="margin:0">Question ${s.q_index + 1} of ${s.total}</p>${img}<h3 style="margin:0 0 6px;${P ? 'font-size:22px' : ''}">${esc(q.text)}</h3>
        <div class="tiles ${q.options.length > 8 ? 'many' : q.options.length > 4 || q.kind === 'people' ? 'one' : ''}">${q.options.map((o, i) => `<button data-ans="${i}" style="padding:0;background:none">${tile(i, o)}</button>`).join('')}</div>${answered}`;
      $$('[data-ans]').forEach(b => b.onclick = async () => {
        $$('[data-ans]').forEach(x => x.disabled = true); b.style.outline = '3px solid #fff';
        if (navigator.vibrate) navigator.vibrate(30);
        try { await rpc('qz_answer', { p_player: me.token, p_qid: q.id, p_choice: +b.dataset.ans }); lastKey = ''; }
        catch (e) { toast(e.message); lastKey = ''; }
      });
    } else if (s.phase === 'reveal') {
      const my = q.my?.choice;
      let em, msg;
      if (my == null) { em = '⏰'; msg = 'You didn\'t answer that one'; }
      else if (q.kind === 'mc') { const ok = my === q.correct; em = ok ? '✅' : '❌'; msg = ok ? 'Correct! +1000' : `Not this time. It was "${q.options[q.correct]}"`; }
      else { const mx = Math.max(...q.counts); const ok = q.counts[my] === mx; em = ok ? '🐑' : '🤘'; msg = ok ? 'You picked with the crowd! +1000' : 'You went against the crowd'; }
      if (P) {
        const mx = Math.max(1, ...q.counts), top = Math.max(...q.counts);
        const good = i => q.kind === 'mc' ? i === q.correct : q.counts[i] === top && top > 0;
        pb().innerHTML = `<p class="muted small-t" style="margin:0">Question ${s.q_index + 1} of ${s.total}</p><h3 style="margin:0">${esc(q.text)}</h3>
          <div class="pbars ${q.options.length > 6 ? 'compact' : ''}">${q.options.map((o, i) => i).sort((a, b) => q.options.length > 6 ? q.counts[b] - q.counts[a] || a - b : a - b).filter(i => q.options.length <= 6 || q.counts[i] > 0 || i === my).map(i => [q.options[i], i]).map(([o, i]) => `<div class="r ${good(i) ? 'good' : 'dim'}">
            <div class="lbl"><span class="sym" style="background:${TILES[i % 8].bg};color:${TILES[i % 8].fg}">${TILES[i % 8].sym}</span>${good(i) ? (q.kind === 'mc' ? '✓ ' : '👑 ') : ''}${esc(o)}${my === i ? ' <span class="pill">you</span>' : ''}</div>
            <div class="track"><i style="width:0;background:${TILES[i % 8].bg}" data-w="${Math.round(q.counts[i] / mx * 100)}"></i><b>${q.counts[i]}</b></div></div>`).join('')}</div>
          <div class="card" style="margin:4px 0 0;text-align:center"><b>${em} ${esc(msg)}</b><div class="muted small-t">You're #${s.me.rank} with ${s.me.score} points</div></div>`;
        requestAnimationFrame(() => setTimeout(() => $$('.pbars i').forEach(x => x.style.width = x.dataset.w + '%'), 50));
      } else {
        pb().innerHTML = `<div class="emoji-xl">${em}</div><h2>${esc(msg)}</h2><p class="muted">You're #${s.me.rank} with ${s.me.score} points</p>`;
      }
    } else if (s.phase === 'final') {
      if (!results) { try { results = buildFinale(await rpc('qz_results', { p_code: code })); } catch { lastKey = ''; return; } }
      const last = results.slides.length - 1, i = Math.min(s.finale_step, last);
      if (P) {
        pb().innerHTML = `<div class="phslide">${renderSlide(results.slides[i])}</div>${i === last ? `<div style="margin-top:14px">${myCard(results, s)}</div>` : '<p class="muted small-t">The host moves to the next reveal</p>'}`;
        playSlide(results.slides[i]);
        return;
      }
      if (s.finale_step < last) { pb().innerHTML = `<div class="emoji-xl">🍿</div><h2>Watch the big screen!</h2><p class="muted">You finished #${s.me.rank} with ${s.me.score} points</p>`; return; }
      pb().innerHTML = myCard(results, s);
      if (window.confetti) confetti({ particleCount: 120, spread: 80, origin: { y: .6 } });
    }
  });

  async function joinScreen() {
    app.innerHTML = `<div class="wrap center"><div class="nav"><a class="navbtn" href="#/">← Home</a><span></span></div><img class="logo" src="logo.jpg" style="max-width:300px"><div id="jb"><p class="muted">Loading…</p></div></div>`;
    let info;
    try { info = await rpc('qz_lobby_info', { p_code: code }); }
    catch (e) { $('#jb').innerHTML = `<div class="card err">${esc(e.message)}</div><a href="#/">Try another code</a>`; return; }
    if (info.status === 'final') { $('#jb').innerHTML = `<div class="card"><h3>${esc(info.name)}</h3><p class="muted">This game has finished.</p></div>`; return; }
    $('#jb').innerHTML = `<h2>${esc(info.name)}</h2>
      ${info.people.length ? `<p class="muted">Who are you? Tap your name.</p><div class="stack">${info.people.map(p => `<button style="width:100%;font-size:19px" data-pid="${p.id}">${esc(p.name)}</button>`).join('')}</div>
        <p class="muted" style="margin-top:22px">Not on the list?</p>` : '<p class="muted">Type your name to join</p>'}
      <div class="card" style="text-align:left"><input id="nm" maxlength="24" placeholder="Your name"><button class="primary" id="join" style="width:100%;margin-top:10px">Join</button><div class="err" id="jerr"></div></div>`;
    const join = async (name, person) => {
      $('#jerr').textContent = '';
      if (!person && !name.trim()) { $('#jerr').textContent = 'Type your name first.'; return; }
      try {
        const r = await rpc('qz_join', { p_code: code, p_name: name, p_person: person || null });
        localStorage.setItem(key, JSON.stringify({ token: r.token, name: r.name }));
        route();
      } catch (e) { $('#jerr').textContent = e.message; toast(e.message); }
    };
    $$('[data-pid]').forEach(b => b.onclick = () => join('', b.dataset.pid));
    $('#join').onclick = () => join($('#nm').value, null);
    $('#nm').onkeydown = e => e.key === 'Enter' && join($('#nm').value, null);
  }
}

// ---------------- TV (big screen) ----------------
async function tv(screen) {
  document.body.style.overflow = 'hidden';
  let info;
  try { info = await rpc('qz_screen_code', { p_screen: screen }); } catch (e) { info = null; }
  if (!info) { app.innerHTML = `<div class="wrap"><div class="card err">This big-screen link isn't valid.</div></div>`; return; }
  const code = info.code, joinUrl = link('p/' + code);
  let lastKey = '', names = [], finale = null, deadline = 0, lastTick = -1, imgCache = {}, limit = 20;

  const sparks = Array.from({ length: 28 }, () => {
    const c = ['#ff3fbf', '#2ea8ff', '#ffd23f', '#8f5bff', '#2ee07a'][Math.floor(Math.random() * 5)];
    return `<i style="left:${Math.random() * 100}%;background:${c};color:${c};animation-duration:${8 + Math.random() * 14}s;animation-delay:-${Math.random() * 20}s;transform:scale(${0.5 + Math.random()})"></i>`;
  }).join('');
  app.innerHTML = `<div class="tv"><div class="sparks">${sparks}</div><div id="tvb" style="display:contents"></div></div>
    <div class="corner"><button class="small" id="mute">🔊</button><button class="small" id="fs">⛶ Full screen</button></div>
    ${isUnlocked() ? '' : `<div class="overlay" id="start"><div><img src="logo.jpg" style="width:50vw;max-width:700px"><h2 style="font-size:2.4vw">${esc(info.name)}</h2>
      <button class="primary" id="go" style="font-size:2.4vw;padding:1.4vw 3vw;margin-top:2vw">▶ Start the show</button>
      <p class="muted" style="font-size:1.4vw">This turns on sound and full screen</p></div></div>`}`;
  const goFull = () => document.documentElement.requestFullscreen?.().catch(() => {});
  $('#go') && ($('#go').onclick = () => { unlock(); goFull(); $('#start').remove(); lastKey = ''; });
  $('#fs').onclick = goFull;
  $('#mute').onclick = () => { setMuted(!muted); $('#mute').textContent = muted ? '🔇' : '🔊'; };
  const B = () => $('#tvb');

  const qr = () => {
    if (!window.qrcode) return `<p>${esc(joinUrl)}</p>`;
    const q = window.qrcode(0, 'M'); q.addData(joinUrl); q.make();
    return q.createImgTag(8, 0);
  };
  const timerLoop = () => {
    const el = $('#timer'); if (!el) return;
    const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
    el.textContent = left; el.classList.toggle('low', left <= 5);
    el.style.setProperty('--p', Math.max(0, Math.min(100, (deadline - performance.now()) / (limit * 10))) + '%');
    if (left !== lastTick && left <= 5 && left > 0) sfx.tick();
    lastTick = left;
  };
  const tl = setInterval(timerLoop, 200); onCleanup(() => clearInterval(tl));

  every(900, async () => {
    const s = await rpc('qz_state', { p_code: code });
    const q = s.question;
    const k = [s.phase, s.q_index, s.paused, s.phase === 'final' ? s.finale_step : ''].join('|');
    // lobby: update names without full re-render
    music({ lobby: 'lobby', question: 'question', reveal: 'reveal', final: 'finale' }[s.phase]);
    if (s.phase === 'lobby') {
      finale = null;
      if (k !== lastKey) {
        lastKey = k; names = [];
        B().innerHTML = `<div class="lobby">
          <div class="center"><img src="logo.jpg" style="width:38vw"><h2 style="font-size:2.6vw;margin:1vw 0">${esc(s.name)}</h2>
            <div class="names" id="names"></div><p class="muted" style="font-size:1.8vw"><span class="eq"><b></b><b></b><b></b><b></b></span><span id="cnt"></span></p></div>
          <div class="center"><p class="scan">Scan to play!</p><div class="qrbox">${qr()}</div>
            <p class="muted" style="font-size:1.4vw;margin:1.2vw 0 .2vw">or go to ${esc(BASE.replace(/^https?:\/\//, ''))} and enter</p><div class="code">${code}</div></div></div>`;
      }
      const list = s.player_names || [];
      const fresh = list.filter(n => !names.includes(n));
      if (fresh.length) { fresh.forEach(() => sfx.join()); $('#names').insertAdjacentHTML('beforeend', fresh.map(n => `<span>${esc(n)}</span>`).join('')); }
      if (list.length < names.length) $('#names').innerHTML = list.map(n => `<span>${esc(n)}</span>`).join('');
      names = list;
      $('#cnt').textContent = list.length ? `${list.length} player${list.length > 1 ? 's' : ''} joined` : 'Waiting for players…';
      return;
    }
    if (s.phase === 'question') {
      limit = q.time_limit;
      const target = performance.now() + q.remaining * 1000;
      if (Math.abs(target - deadline) > 400 || s.paused) deadline = target;
      if (k !== lastKey) {
        const firstTime = !lastKey.startsWith('question|' + s.q_index);
        lastKey = k;
        if (firstTime) sfx.question();
        if (q.has_image && !imgCache[q.id]) { try { imgCache[q.id] = (await rpc('qz_image', { p_qid: q.id })).image; } catch { } }
        B().innerHTML = `<div class="bar"><span>Question ${s.q_index + 1} of ${s.total}</span><img src="logo.jpg" style="height:4vw"><span id="ans">0 answered</span></div>
          <div class="main">${s.paused ? '<div class="paused">⏸ Paused</div>' : ''}
            <div style="display:flex;justify-content:center;margin-bottom:1vw"><div class="timer" id="timer">${Math.ceil(q.remaining)}</div></div>
            <h1>${esc(q.text)}</h1>${imgCache[q.id] ? `<img class="qimg" src="${imgCache[q.id]}">` : ''}
            <div class="tiles ${q.options.length > 8 ? 'many' : ''}">${q.options.map((o, i) => tile(i, o)).join('')}</div></div>`;
      }
      const a = $('#ans'); if (a) { const was = +(a.dataset.n || 0); a.textContent = `${q.answered} / ${s.players} answered`; if (q.answered > was) sfx.answer(); a.dataset.n = q.answered; }
      return;
    }
    if (s.phase === 'reveal') {
      if (k === lastKey) return; lastKey = k;
      sfx.reveal();
      const total = q.counts.reduce((x, y) => x + y, 0), mx = Math.max(1, ...q.counts);
      const top = Math.max(...q.counts);
      const good = i => q.kind === 'mc' ? i === q.correct : q.counts[i] === top && top > 0;
      B().innerHTML = `<div class="bar"><span>Question ${s.q_index + 1} of ${s.total}</span><img src="logo.jpg" style="height:4vw"><span>${total} answered</span></div>
        <div class="main reveal"><h1 style="margin-bottom:1vw">${esc(q.text)}</h1>
          ${q.options.length > 6 ? (() => {
            const order = q.options.map((o, i) => i).sort((a, b) => q.counts[b] - q.counts[a] || a - b);
            const shown = order.filter((i, n) => n < 8 && (q.counts[i] > 0 || n < 3));
            return `<div class="hbars">${shown.map(i => `<div class="hr ${good(i) ? 'good' : ''}"><span class="nm">${good(i) ? '👑 ' : ''}${esc(q.options[i])}</span>
              <span class="tr"><i class="fill" data-h="${Math.round(q.counts[i] / mx * 100)}" style="width:0;background:${TILES[i % 8].bg}"></i></span><b>${q.counts[i]}</b></div>`).join('')}</div>`;
          })() : `<div class="bars">${q.counts.map((c, i) => `<div class="b"><div class="n">${c}</div><div class="fill" data-h="${Math.round(c / mx * 100)}" style="height:0;background:${TILES[i % 8].bg};${good(i) ? 'box-shadow:0 0 2vw ' + TILES[i % 8].bg : 'opacity:.45'}"></div></div>`).join('')}</div>
          <div class="tiles" style="margin-top:2vw">${q.options.map((o, i) => tile(i, (good(i) ? (q.kind === 'mc' ? '✓ ' : '👑 ') : '') + o, good(i) ? '' : 'dim')).join('')}</div>`}
          ${q.kind !== 'mc' && top > 0 ? `<p class="center muted" style="font-size:1.8vw">Everyone who picked the most popular answer gets 1000 points</p>` : ''}</div>`;
      requestAnimationFrame(() => setTimeout(() => $$('.fill').forEach(f => { if (f.closest('.hbars')) f.style.width = f.dataset.h + '%'; else f.style.height = f.dataset.h + '%'; }), 50));
      return;
    }
    if (s.phase === 'final') {
      if (!finale) { finale = buildFinale(await rpc('qz_results', { p_code: code })); }
      if (k === lastKey) return; lastKey = k;
      const sl = finale.slides, i = Math.min(s.finale_step, sl.length - 1);
      B().innerHTML = `<div class="bar"><span>${esc(s.name)}</span><img src="logo.jpg" style="height:4vw"><span>Results</span></div><div class="main">${renderSlide(sl[i])}</div>`;
      playSlide(sl[i]);
    }
  });
}

function renderSlide(s) {
  if (s.type === 'intro') return `<div class="slide"><div class="em">🥁</div><h2>The results are in…</h2><p>Who won? Who are the soulmates? Who's secretly The Wildcard?</p></div>`;
  if (s.type === 'podium') {
    const t = s.top; const order = [t[1], t[0], t[2]];
    const hs = ['18vh', '26vh', '12vh'], cols = ['#C0C7D6', '#FFD23F', '#E08A3C'], place = [2, 1, 3];
    return `<div class="slide"><h2>🏆 The winners</h2><div class="podium">${order.map((p, i) => p ? `<div class="step"><div class="nm">${esc(p.name)}</div><div class="sc">${p.score} pts</div>
      <div class="blk" style="height:${hs[i]};background:${cols[i]};color:#1a1400">${place[i]}</div></div>` : '').join('')}</div></div>`;
  }
  if (s.type === 'award') return `<div class="slide"><div class="em">${s.emoji}</div><h2>${esc(s.title)}</h2><div class="who">${s.names.map(esc).join(' & ')}</div><p>${esc(s.line)}</p></div>`;
  if (s.type === 'pintro') return `<div class="slide"><div class="em">🔮</div><h2>Personality reveal</h2><p>Based on how the family voted. No complaints, the people have spoken.</p></div>`;
  if (s.type === 'person') return `<div class="slide"><div class="em">${s.emoji}</div><div class="who">${esc(s.name)}</div><h2>${esc(s.title)}</h2><p>${esc(s.line)}</p>
    ${s.also.length ? `<p style="font-size:2vw">Also: ${s.also.map(esc).join(' · ')}</p>` : ''}${s.best ? `<p style="font-size:2vw;color:#fff">${esc(s.best)}</p>` : ''}</div>`;
  if (s.type === 'pgrid') return `<div class="slide"><h2 style="font-size:3vw">Everyone's personality</h2><div class="pgrid">${s.people.map(p => `<div><b>${p.emoji} ${esc(p.name)}</b><div class="muted">${esc(p.title)}</div></div>`).join('')}</div></div>`;
  if (s.type === 'end') return `<div class="slide"><img src="logo.jpg" style="width:40vw"><h2>Chag sameach!</h2>${s.winner ? `<p>Congratulations ${esc(s.winner.name)}, champion with ${s.winner.score} points!</p>` : ''}<p>Thanks for playing Quizmo 🎉</p></div>`;
  return '';
}
function playSlide(s) {
  const boom = (n = 1) => { if (!window.confetti) return; for (let i = 0; i < n; i++) setTimeout(() => { confetti({ particleCount: 160, spread: 90, origin: { x: .2 + Math.random() * .6, y: .6 } }); }, i * 350); };
  if (s.type === 'intro' || s.type === 'pintro') sfx.drumroll();
  else if (s.type === 'podium') { sfx.tada(); boom(4); }
  else if (s.type === 'award' || s.type === 'person') { sfx.whoosh(); boom(1); }
  else if (s.type === 'pgrid') sfx.reveal();
  else if (s.type === 'end') { sfx.tada(); boom(6); }
}
