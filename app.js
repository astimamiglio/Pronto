/* Pronto — Italian A1→C1 for a Bulgarian doctor (teaching language: English) */
{
'use strict';
const $app = document.getElementById('app');
const CL = (window.claude && typeof window.claude.use === 'function') ? window.claude : null;
const use = name => CL ? CL.use(name).catch(() => null) : Promise.resolve(null);

/* ---------------- utils ---------------- */
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.floor(Math.random() * a.length)];
const now = () => Date.now();
const MIN = 60e3, H = 60 * MIN, DAY = 24 * H;
const today = () => { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
const yesterday = () => { const d = new Date(now() - DAY); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); };
function chunk(a, n){ const r = []; for (let i = 0; i < a.length; i += n) r.push(a.slice(i, i + n)); if (r.length > 1 && r[r.length - 1].length < 3) r[r.length - 2].push(...r.pop()); return r; }
function tokens(s){
  s = s.replace(/’/g, "'").replace(/[\[\]]/g, '').replace(/[.,!?;:…—–«»"“”()]/g, ' ');
  const out = [];
  s.split(/\s+/).filter(Boolean).forEach(t => {
    while (t.indexOf("'") >= 0 && t.indexOf("'") < t.length - 1){ const i = t.indexOf("'"); out.push(t.slice(0, i + 1)); t = t.slice(i + 1); }
    if (t && t !== "'") out.push(t);
  });
  return out;
}
const norm = s => s.toLowerCase().replace(/’/g, "'").replace(/[.,!?;:…—–«»"“”()]/g, ' ').replace(/\s+/g, ' ').trim();
const deacc = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
const SPK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5a10 10 0 0 1 0 14"/></svg>';

/* ---------------- state & sync ---------------- */
const KEY = 'pronto_v1';
const fresh = () => ({hard:true, srs:{}, keys:10, xp:0, streak:{d:'', n:0}, ul:{}, udone:{}, uopen:{}, slow:false, todayN:0, todayD:'', best:{}, updatedAt:0});
let S = fresh();
try { const l = JSON.parse(localStorage.getItem(KEY)); if (l && l.srs) S = Object.assign(fresh(), l); } catch(e){}
let DOC = null, writing = false, dirty = false, saveTimer = null, syncNote = '';
function save(){
  S.updatedAt = now();
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e){}
  dirty = true; clearTimeout(saveTimer); saveTimer = setTimeout(flush, 1500);
}
async function flush(){
  if (!DOC || writing || !dirty) return;
  writing = true; dirty = false;
  try { await DOC.set({s: JSON.stringify(S), updatedAt: S.updatedAt}); syncNote = 'Progress saved to your account.'; }
  catch(e){ if (e && e.code === 'invalid_argument'){ DOC = null; syncNote = 'Saving only on this device (no write access to cloud storage).'; } else { dirty = true; } }
  writing = false; if (dirty) saveTimer = setTimeout(flush, 3000);
}
(async () => {
  const [db, user] = await Promise.all([use('db'), use('user')]);
  if (!db || !user) { syncNote = 'Progress is saved on this iPhone. Copy a backup code in Settings now and then.'; return; }
  let id = null; try { id = await user.id(); } catch(e){}
  if (!id) { syncNote = 'Saving on this device only.'; return; }
  const ref = db.doc('data/users/' + id + '/state');
  const timer = new Promise(r => setTimeout(() => r('timeout'), 10000));
  try {
    const snap = await Promise.race([ref.get(), timer]);
    if (snap === 'timeout'){ syncNote = 'Cloud save not reachable yet — saving on this device.'; return; }
    DOC = ref;
    const d = snap.exists ? snap.data() : null;
    if (d && d.s && (d.updatedAt || 0) > (S.updatedAt || 0)){
      S = Object.assign(fresh(), JSON.parse(d.s));
      try { localStorage.setItem(KEY, JSON.stringify(S)); } catch(e){}
      if (screen === 'home') home();
    } else if (S.updatedAt){ dirty = true; flush(); }
    syncNote = 'Progress syncs to your account.';
  } catch(e){ syncNote = 'Saving on this device only.'; }
})();

/* ---------------- voice ---------------- */
let TTS = null, itVoice = null;
use('tts').then(t => { TTS = t; });
function pickVoice(){ try { const vs = speechSynthesis.getVoices(); itVoice = vs.find(v => /^it[-_]IT/i.test(v.lang) && /Alice|Federica|Google/i.test(v.name)) || vs.find(v => /^it/i.test(v.lang)) || null; } catch(e){} }
try { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; } catch(e){}
let playBtn = null, playT = null;
function playing(on){
  clearTimeout(playT);
  document.querySelectorAll('.speak.playing').forEach(b => b.classList.remove('playing'));
  if (on){ const b = playBtn && document.body.contains(playBtn) ? playBtn : document.querySelector('#q .speak'); if (b) b.classList.add('playing'); playT = setTimeout(() => playing(false), 8000); }
  playBtn = null;
}
function speakLocal(text, slow){
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.lang = 'it-IT'; if (itVoice) u.voice = itVoice; u.rate = slow ? 0.7 : 0.95; u.onend = u.onerror = () => playing(false); speechSynthesis.speak(u); } catch(e){ playing(false); }
}
function speak(text, slow){
  slow = slow || S.slow;
  playing(true);
  if (TTS){ TTS.speak(text, {language:'it', rate: slow ? 0.75 : 1}).then(() => playing(false)).catch(e => { if (e && (e.code === 'not_granted')) TTS = null; if (!e || e.code !== 'viewer_stopped') speakLocal(text, slow); }); return; }
  speakLocal(text, slow);
}
function sfx(ok){
  try { const A = window.AudioContext || window.webkitAudioContext; sfx.c = sfx.c || new A(); const c = sfx.c;
    (ok ? [660, 880] : [240, 190]).forEach((f, i) => { const o = c.createOscillator(), g = c.createGain(); o.frequency.value = f; o.type = ok ? 'sine' : 'triangle';
      const t = c.currentTime + i * 0.09; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.15, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + 0.18); });
  } catch(e){}
}

/* ---------------- data ---------------- */
let D, UNITS = [], WMAP = {}, SMAP = {}, GLOSS = {};
const LEVELS = ['A1','A2','B1','B2','C1'];
const LEVEL_NAME = {A1:'A1 · First steps', A2:'A2 · Everyday life', B1:'B1 · Independent', B2:'B2 · Professional', C1:'C1 · Advanced & clinical'};
const MASTER_LV = 3, MASTER_PCT = 0.6;
const INT = [0, 5*MIN, 30*MIN, 8*H, DAY, 3*DAY, 7*DAY, 16*DAY, 35*DAY, 80*DAY, 180*DAY];

function prep(data){
  D = data; GLOSS = data.gloss || {};
  UNITS = data.units.map(u => Object.assign({}, u));
  UNITS.forEach((u, idx) => {
    u.idx = idx; u.vocabKeys = []; u.sentKeys = [];
    u.cost = idx < 2 ? 0 : Math.round(25 + idx * 10);   // keys come from reviews: prices rise with the course
    u.vocab.forEach(v => { if (!WMAP[v[0]]) WMAP[v[0]] = {w:v[0], m:v[1], e:v[2] || '', u:u.id}; u.vocabKeys.push('W:' + v[0]); });
    u.sents.forEach(x => {
      const m = x[0].match(/\[(.+?)\]/), clean = x[0].replace(/[\[\]]/g, '');
      if (!SMAP[clean]) SMAP[clean] = {s:clean, raw:x[0], en:x[1], tgt: m ? m[1] : null, alts: x[2] ? x[2].split('|') : [], u:u.id};
      u.sentKeys.push('S:' + clean);
    });
    u.items = [...new Set([...u.vocabKeys, ...u.sentKeys])];
    const L = [];
    chunk(u.vocabKeys, 6).forEach((items, i) => L.push({type:'vocab', items, name:'Words ' + (i + 1)}));
    chunk(u.sentKeys, 5).forEach((items, i) => L.push({type:'sent', items, name:'Sentences ' + (i + 1), tip: i === 0}));
    if (u.dialog) L.push({type:'dialog', items:[], name:'Role-play: ' + u.dialog.title});
    if (u.story) L.push({type:'story', items:[], name:'Reading: ' + u.story.title});
    u.lessons = L;
  });
  Object.keys(S.srs).forEach(k => { if (!itemOK(k)) delete S.srs[k]; });
}
const itemOK = k => k[0] === 'W' ? !!WMAP[k.slice(2)] : k[0] === 'S' ? !!SMAP[k.slice(2)] : false;
const unitOf = id => UNITS.find(u => u.id === id);
const prevUnit = u => UNITS[u.idx - 1] || null;
function glossOf(t, first){
  const lo = t.toLowerCase();
  const w = first ? (WMAP[lo] || WMAP[t]) : (WMAP[t] || WMAP[lo]);
  if (w) return w.m;
  return GLOSS[lo] || '';
}

/* ---------------- SRS ---------------- */
function addItem(k, lv){ if (!S.srs[k]) S.srs[k] = {lv: lv || 1, due: now() + (lv >= 3 ? DAY : 10 * MIN), ok:0, bad:0}; }
function grade(k, ok, cap){
  const it = S.srs[k]; if (!it) return;
  if (ok && cap && it.lv >= cap){ it.ok++; return; }
  if (ok){ it.lv = Math.min(it.lv + 1, INT.length - 1); it.ok++; it.due = now() + INT[it.lv] * (0.9 + Math.random() * 0.2); }
  else { it.lv = Math.max(1, it.lv - 2); it.bad++; it.due = now() + MIN; }
}
const dueKeys = () => { const t = now(); return Object.keys(S.srs).filter(k => S.srs[k].due <= t).sort((a, b) => S.srs[a].due - S.srs[b].due); };
function mastery(u){ return u.items.filter(k => S.srs[k] && S.srs[k].lv >= MASTER_LV).length / Math.max(1, u.items.length); }
function bumpDay(){
  const d = today();
  if (S.streak.d !== d){ S.streak.n = S.streak.d === yesterday() ? S.streak.n + 1 : 1; S.streak.d = d; }
  if (S.todayD !== d){ S.todayD = d; S.todayN = 0; }
}
const streakShown = () => (S.streak.d === today() || S.streak.d === yesterday()) ? S.streak.n : 0;
function levelPct(lv){ const us = UNITS.filter(u => u.lvl === lv); const items = us.flatMap(u => u.items); return items.filter(k => S.srs[k] && S.srs[k].lv >= MASTER_LV).length / Math.max(1, items.length); }

/* ---------------- progression ---------------- */
function reqs(u){
  const p = prevUnit(u), out = [];
  if (p){
    out.push({ok: !!S.udone[p.id], t: 'Complete “' + p.name + '”'});
    const m = mastery(p);
    out.push({ok: m >= MASTER_PCT, t: 'Master ' + Math.round(MASTER_PCT * 100) + '% of it (now ' + Math.round(m * 100) + '%)', practice: p.id});
  }
  if (u.cost) out.push({ok: S.keys >= u.cost, t: u.cost + ' keys (you have ' + S.keys + ')', keys: true});
  return out;
}
function status(u){
  if (S.udone[u.id]) return 'done';
  if (S.uopen[u.id]) return 'open';
  return reqs(u).every(r => r.ok) ? 'ready' : 'locked';
}
const curUnit = () => UNITS.find(u => !S.udone[u.id]) || null;
const canTestOut = u => !S.udone[u.id] && (!prevUnit(u) || S.udone[prevUnit(u).id]) && !u.story;
function nextLesson(u){ const n = S.ul[u.id] || 0; return n < u.lessons.length ? n : -1; }

/* ---------------- question builders ---------------- */
const knownWords = () => Object.keys(S.srs).filter(k => k[0] === 'W').map(k => WMAP[k.slice(2)]).filter(Boolean);
const knownSents = () => Object.keys(S.srs).filter(k => k[0] === 'S').map(k => SMAP[k.slice(2)]).filter(Boolean);
function wordDistr(w, n){
  const same = shuffle(Object.values(WMAP).filter(x => x.u === w.u && x !== w && x.m !== w.m));
  const known = shuffle(knownWords().filter(x => x !== w && x.m !== w.m && x.u !== w.u));
  const all = shuffle(Object.values(WMAP).filter(x => x !== w && x.m !== w.m));
  const out = [];
  [...same.slice(0, 2), ...known, ...same, ...all].forEach(x => { if (out.length < n && !out.includes(x) && !out.some(o => o.w === x.w || o.m === x.m)) out.push(x); });
  return out;
}
function sentDistr(s, n){
  const pool = Object.values(SMAP).filter(x => x !== s && x.en !== s.en);
  const same = shuffle(pool.filter(x => x.u === s.u)), known = shuffle(knownSents().filter(x => x !== s && x.u !== s.u)), all = shuffle(pool);
  const out = [];
  [...same.slice(0, 2), ...known, ...same, ...all].forEach(x => { if (out.length < n && !out.includes(x)) out.push(x); });
  return out;
}
const Q = {
  introWord: w => ({t:'introWord', w}),
  readWord: w => ({t:'readWord', w, opts: shuffle([w, ...wordDistr(w, 3)]), key:'W:' + w.w}),
  meanWord: w => ({t:'meanWord', w, opts: shuffle([w, ...wordDistr(w, 3)]), key:'W:' + w.w}),
  hearWord: w => ({t:'hearWord', w, opts: shuffle([w, ...wordDistr(w, 3)]), key:'W:' + w.w}),
  dictWord: w => ({t:'dictWord', w, key:'W:' + w.w}),
  spellPick: (w, pair) => ({t:'spellPick', w, opts: shuffle([w.w, pair]), key:'W:' + w.w}),
  introSent: (s, tr) => ({t:'introSent', s}),
  readSent: s => ({t:'readSent', s, opts: shuffle([s, ...sentDistr(s, 3)]), key:'S:' + s.s}),
  hearSent: s => ({t:'hearSent', s, opts: shuffle([s, ...sentDistr(s, 3)]), key:'S:' + s.s}),
  buildSent: s => ({t:'buildSent', s, key:'S:' + s.s}),
  cloze: s => ({t:'cloze', s, opts: shuffle([s.tgt, ...s.alts]), key:'S:' + s.s}),
  clozeType: s => ({t:'clozeType', s, key:'S:' + s.s}),
  dictSent: s => ({t:'dictSent', s, key:'S:' + s.s}),
  speakSent: s => ({t:'speakSent', s, key:'S:' + s.s}),
};
function pairFor(w){ const u = unitOf(w.u); const p = u && u.pairs && u.pairs.find(x => x[0] === w.w); return p ? p[1] : null; }
function qFor(k){
  const it = S.srs[k] || {lv:1}, lv = it.lv, v = k.slice(2);
  if (k[0] === 'W'){
    const w = WMAP[v]; if (!w) return null;
    const pr = pairFor(w);
    if (pr && Math.random() < 0.4) return Q.spellPick(w, pr);
    const typeable = !w.w.includes(' ');
    if (S.hard){
      if (lv <= 1) return pick([Q.meanWord, Q.hearWord])(w);
      if (lv === 2) return pick(typeable ? [Q.dictWord, Q.meanWord] : [Q.meanWord, Q.hearWord])(w);
      return typeable ? Q.dictWord(w) : Q.meanWord(w);
    }
    if (lv <= 1) return pick([Q.readWord, Q.hearWord])(w);
    if (lv === 2) return pick([Q.meanWord, Q.hearWord, Q.readWord])(w);
    return pick([Q.dictWord, Q.meanWord, Q.hearWord, Q.dictWord])(w);
  }
  const s = SMAP[v]; if (!s) return null;
  if (S.hard){
    if (lv <= 1) return pick([Q.buildSent, Q.hearSent])(s);
    if (lv === 2) return pick(s.tgt ? [Q.clozeType, Q.buildSent, Q.dictSent] : [Q.buildSent, Q.dictSent])(s);
    return pick(s.tgt ? [Q.dictSent, Q.clozeType, Q.speakSent] : [Q.dictSent, Q.speakSent])(s);
  }
  if (lv <= 1) return pick([Q.readSent, Q.hearSent])(s);
  if (lv === 2) return pick(s.tgt ? [Q.readSent, Q.buildSent, Q.cloze] : [Q.readSent, Q.buildSent, Q.hearSent])(s);
  return pick(s.tgt ? [Q.dictSent, Q.clozeType, Q.buildSent, Q.speakSent] : [Q.dictSent, Q.buildSent, Q.hearSent, Q.speakSent])(s);
}
function reviewMix(exclude, n){
  const t = now(), ks = Object.keys(S.srs).filter(k => !exclude.includes(k));
  const due = shuffle(ks.filter(k => S.srs[k].due <= t));
  const weak = shuffle(ks.filter(k => S.srs[k].due > t).sort((a, b) => S.srs[a].lv - S.srs[b].lv).slice(0, 12));
  return [...due, ...weak].slice(0, n).map(k => { const q = qFor(k); if (q) q.g = true; return q; }).filter(Boolean);
}
function interleave(main, extra){
  const out = main.slice(), gap = Math.max(2, Math.floor(main.length / (extra.length + 1)));
  extra.forEach((e, i) => out.splice(Math.min(out.length, (i + 1) * gap + i), 0, e));
  return out;
}
function taughtTokens(extra){
  const set = new Set();
  [...Object.keys(S.srs), ...(extra || [])].forEach(k => tokens(k.slice(2)).forEach(t => set.add(t.toLowerCase())));
  return set;
}
function newTokens(lines, extra){
  const known = taughtTokens(extra), out = [];
  lines.forEach(l => tokens(l).forEach(t => { t = t.toLowerCase(); if (!known.has(t) && !out.includes(t) && !/^[\d%]+$/.test(t)) out.push(t); }));
  return out;
}

/* ---------------- lessons ---------------- */
function startLesson(u, li){
  const L = u.lessons[li], steps = [];
  const late = LEVELS.indexOf(u.lvl) >= 1;
  if (L.type === 'vocab'){
    const ws = L.items.map(k => WMAP[k.slice(2)]);
    ws.forEach(w => steps.push(Q.introWord(w)));
    const qs = [];
    ws.forEach((w, i) => {
      const pr = pairFor(w), typeable = !w.w.includes(' ');
      if (S.hard){
        qs.push(Q.meanWord(w)); qs.push(Q.hearWord(w));
        qs.push(pr ? Q.spellPick(w, pr) : (typeable ? Q.dictWord(w) : Q.readWord(w)));
      } else {
        qs.push(Q.readWord(w)); qs.push(Q.meanWord(w));
        qs.push(pr ? Q.spellPick(w, pr) : (late && i % 2 === 0 && typeable ? Q.dictWord(w) : Q.hearWord(w)));
      }
    });
    steps.push(...interleave(shuffle(qs), reviewMix(L.items, 4)));
  } else if (L.type === 'sent'){
    if (L.tip) steps.push({t:'tip', u});
    const ss = L.items.map(k => SMAP[k.slice(2)]);
    ss.forEach(s => steps.push(Q.introSent(s)));
    const qs = [];
    ss.forEach((s, i) => {
      if (S.hard){
        qs.push(Q.buildSent(s));
        qs.push(s.tgt ? Q.clozeType(s) : Q.hearSent(s));
        qs.push(i % 2 === 0 ? Q.dictSent(s) : Q.readSent(s));
        if (i === ss.length - 1) qs.push(Q.speakSent(s));
      } else {
        qs.push(Q.readSent(s));
        qs.push(s.tgt ? Q.cloze(s) : Q.hearSent(s));
        qs.push(Q.buildSent(s));
        if (LEVELS.indexOf(u.lvl) >= 2 && i < 2) qs.push(Q.dictSent(s));
        if (LEVELS.indexOf(u.lvl) >= 1 && i === ss.length - 1) qs.push(Q.speakSent(s));
      }
    });
    steps.push(...interleave(shuffle(qs), reviewMix(L.items, 4)));
  } else if (L.type === 'dialog'){
    const lines = u.dialog.turns.map(t => t[0] === 'them' ? t[1] : t[1][0]);
    const nt = newTokens(lines, u.items);
    if (nt.length) steps.push({t:'preteach', words: nt, title:'New words in this conversation'});
    u.dialog.turns.forEach((t, i) => { if (t[0] === 'me') steps.push({t:'dlgTurn', u, idx:i, opts: shuffle(t[1]), noRetry:true}); });
    steps.push({t:'dlgEnd', u});
  } else if (L.type === 'story'){
    const nt = newTokens(u.story.text.map(l => l[0]), u.items);
    if (nt.length) steps.push({t:'preteach', words: nt, title:'New words in this text'});
    steps.push({t:'storyRead', u});
    u.story.qs.forEach(q => steps.push({t:'storyQ', u, q, opts: shuffle(q.slice(1)), noRetry:true}));
  }
  runSession({title: u.name, steps, onDone: res => {
    L.items.forEach(k => addItem(k));
    const first = (S.ul[u.id] || 0) <= li;
    S.ul[u.id] = Math.max(S.ul[u.id] || 0, li + 1);
    const acc = res.ok / Math.max(1, res.ok + res.bad);
    const bonus = first ? (acc >= 0.9 ? 3 : 2) : 0;
    S.keys += bonus; res.keys += bonus;
    let msg = L.name + ' complete.';
    if (S.ul[u.id] >= u.lessons.length && !S.udone[u.id]){
      S.udone[u.id] = true;
      const nx = UNITS[u.idx + 1];
      msg = '“' + u.name + '” complete! Review it until ' + Math.round(MASTER_PCT * 100) + '% is mastered' + (nx ? ' to unlock “' + nx.name + '”.' : '.');
    }
    save(); finish(res, msg);
  }});
}
function startReview(){
  const ks = dueKeys().slice(0, 16);
  if (!ks.length) return startPractice();
  runSession({title:'Review', steps: shuffle(ks).map(qFor).filter(Boolean), grade:true, keyPer:1, onDone: res => finish(res, dueKeys().length ? dueKeys().length + ' more due — another round earns more keys.' : 'All reviews done for now.')});
}
function startPractice(uid){
  const u = uid != null ? unitOf(uid) : null;
  let pool = Object.keys(S.srs); if (u) pool = pool.filter(k => u.items.includes(k));
  const ks = pool.sort((a, b) => (S.srs[a].lv - S.srs[b].lv) || (S.srs[b].bad - S.srs[a].bad) || (Math.random() - .5)).slice(0, 12);
  if (!ks.length) return home();
  runSession({title:'Practice', steps: shuffle(ks).map(qFor).filter(Boolean), grade:true, cap:MASTER_LV, keyPer:1, onDone: res => finish(res, u ? '“' + u.name + '” mastery: ' + Math.round(mastery(u) * 100) + '%' + (mastery(u) < MASTER_PCT ? ' (60% unlocks the next unit).' : ' ✓') : 'Weak spots drilled.')});
}
function startListening(){
  const ws = shuffle(knownWords()).slice(0, 5).map(w => Q.dictWord(w));
  const ss = shuffle(knownSents()).slice(0, 6).map(s => pick([Q.hearSent, Q.dictSent])(s));
  runSession({title:'Listening', steps: shuffle([...ws, ...ss]), grade:false, keyPer:1, onDone: res => finish(res, 'Ears trained.')});
}
function startSpeaking(){
  const ss = shuffle(knownSents()).slice(0, 8).map(s => Q.speakSent(s));
  runSession({title:'Speaking', steps: ss, grade:false, keyPer:1, onDone: res => finish(res, 'Speaking practice done. Saying sentences aloud is what makes them automatic.')});
}
function startTestOut(u){
  const qs = shuffle(u.items).slice(0, 12).map(k => k[0] === 'W' ? Q.meanWord(WMAP[k.slice(2)]) : (SMAP[k.slice(2)].tgt ? Q.cloze(SMAP[k.slice(2)]) : Q.readSent(SMAP[k.slice(2)])));
  qs.forEach(q => q.noRetry = true);
  runSession({title:'Placement test', steps: qs, grade:false, onDone: res => {
    const acc = res.ok / Math.max(1, res.ok + res.bad);
    if (acc >= 0.8){
      u.items.forEach(k => addItem(k, 3)); S.udone[u.id] = true; S.uopen[u.id] = true; S.ul[u.id] = u.lessons.length; S.keys += 3; res.keys += 3; save();
      finish(res, 'Passed! “' + u.name + '” is marked as known; its items join your reviews at an advanced level.');
    } else { save(); finish(res, Math.round(acc * 100) + '% — you need 80% to skip. Take the lessons: they will go quickly.'); }
  }});
}

/* ---------------- starting level ---------------- */
function setLevel(lv){
  const target = LEVELS.indexOf(lv), t = now();
  const below = UNITS.filter(u => LEVELS.indexOf(u.lvl) < target);
  const items = below.flatMap(u => u.items).filter(k => !S.srs[k]);
  const span = Math.max(14, Math.ceil(items.length / 15));        // about 15 old items a day come back for review
  shuffle(items).forEach((k, i) => { S.srs[k] = {lv:4, due: t + DAY * (1 + Math.floor(i / Math.max(1, items.length) * span)), ok:1, bad:0}; });
  below.forEach(u => { S.udone[u.id] = true; S.uopen[u.id] = true; S.ul[u.id] = u.lessons.length; });
  const first = UNITS.find(u => !S.udone[u.id]);
  if (first) S.uopen[first.id] = true;                            // first unit of the chosen level opens free
  S.levelChosen = lv; save();
}
function levelTestSteps(lv){
  const us = UNITS.filter(u => u.lvl === lv && !u.story);
  const ws = shuffle(us.flatMap(u => u.vocabKeys)).slice(0, 4).map(k => Q.meanWord(WMAP[k.slice(2)]));
  const ss = shuffle(us.flatMap(u => u.sentKeys).map(k => SMAP[k.slice(2)]).filter(x => x.tgt)).slice(0, 6).map(x => Q.cloze(x));
  const steps = shuffle([...ws, ...ss]); steps.forEach(q => q.noRetry = true); return steps;
}
function placement(i, results){
  i = i || 0; results = results || [];
  const lv = LEVELS[i];
  runSession({title:'Placement · ' + lv, steps: levelTestSteps(lv), grade:false, onDone: res => {
    const acc = res.ok / Math.max(1, res.ok + res.bad);
    results.push({lv, acc, pass: acc >= 0.75});
    if (acc >= 0.75 && i < LEVELS.length - 1) return placement(i + 1, results);
    const startLv = acc >= 0.75 ? 'C1' : lv;
    const before = Object.keys(S.srs).length;
    setLevel(startLv);
    placementResult(results, startLv, Object.keys(S.srs).length - before);
  }});
}
const LEVEL_TITLE = {A1:'Beginner', A2:'Elementary', B1:'Intermediate', B2:'Upper-intermediate', C1:'Advanced'};
function placementResult(results, lv, known){
  shell(false); screen = 'done'; session = null;
  const first = UNITS.find(u => !S.udone[u.id]);
  const below = LEVELS.slice(0, LEVELS.indexOf(lv));
  $app.innerHTML = '<div class="done-screen place"><p class="tiny muted" style="margin:0">Placement result</p><h1 style="font-size:30px;margin:6px 0 16px">You\'re placed at</h1>' +
    '<div class="badge"><b>' + lv + '</b><span>' + LEVEL_TITLE[lv] + '</span></div>' +
    '<div class="card" style="text-align:left;margin-top:20px">' + results.map(r => '<div class="exrow"><span class="lvl" style="flex:none">' + r.lv + '</span><span class="sp">' + (r.pass ? 'Passed' : 'Your level starts here') + '</span><b style="color:' + (r.pass ? 'var(--ok)' : 'var(--red)') + '">' + Math.round(r.acc * 100) + '%</b></div>').join('') + '</div>' +
    '<p class="small muted" style="text-align:left">' + (below.length ? (below.length > 1 ? below.slice(0, -1).join(', ') + ' and ' + below[below.length - 1] : below[0]) + ' marked as known: ' + known + ' words and sentences will come back in short daily reviews so the basics stay solid. ' : '') + 'You can change your level any time in Settings.</p>' +
    (first ? '<button class="btn" id="go1">Start: ' + esc(first.name) + '</button>' : '') +
    '<button class="link" id="redo" style="display:block;margin:8px auto">Choose a different level</button></div>';
  on('#go1', () => { const li = nextLesson(first); if (li >= 0 && (S.uopen[first.id] || status(first) === 'open')) startLesson(first, li); else unitScreen(first.id); });
  on('#redo', onboarding);
}
function onboarding(){
  shell(false);
  screen = 'onb';
  const opts = [
    ['A1','Beginner','I know only a few words'],
    ['A2','Elementary','I can introduce myself, order food, ask simple questions'],
    ['B1','Intermediate','I can manage everyday conversations, with effort'],
    ['B2','Upper-intermediate','I can talk about work and health, with some mistakes'],
    ['C1','Advanced','I want polished, professional and medical Italian']
  ];
  const known = Object.keys(S.srs).length > 0;
  $app.innerHTML = '<div class="hdr"><div class="logo">Pronto<span>.</span></div></div>' +
    '<h1 style="font-size:32px;margin-bottom:8px">Where do you want to start?</h1><p class="muted">Pick your level, or take a 5-minute placement test. Levels below your start are marked as known and come back in short reviews, so the basics stay solid.</p>' +
    '<button class="btn" id="pt" style="margin:14px 0">Not sure? Take the placement test</button>' +
    opts.map(o => '<button class="unit" data-lv="' + o[0] + '"><div class="num">' + o[0] + '</div><div class="sp"><div class="ttl">' + o[1] + '</div><div class="tiny muted">' + o[2] + '</div></div></button>').join('') +
    '<div class="card" style="margin-top:14px"><div class="toggle" style="border:0;padding:0"><span><b>Challenge mode</b><br><span class="tiny muted">More typing, dictation and speaking; less multiple choice.</span></span><button class="btn ' + (S.hard ? 'teal' : 'ghost') + '" style="width:auto;min-height:44px;padding:8px 16px" id="hard">' + (S.hard ? 'On' : 'Off') + '</button></div></div>' +
    (known ? '<button class="link" id="back" style="display:block;margin:6px auto">Keep my current progress as it is</button>' : '');
  on('#hard', () => { S.hard = !S.hard; save(); onboarding(); });
  on('#pt', () => placement(0));
  on('#back', () => { S.levelChosen = 'kept'; save(); home(); });
  $app.querySelectorAll('[data-lv]').forEach(b => b.onclick = () => { setLevel(b.dataset.lv); home(); });
  window.scrollTo(0, 0);
}

/* ---------------- app shell (native-style lesson screen) ---------------- */
function syncViewport(){
  const v = window.visualViewport, h = v ? v.height : window.innerHeight, t = v ? v.offsetTop : 0;
  document.documentElement.style.setProperty('--vvh', h + 'px');
  document.documentElement.style.setProperty('--vvt', t + 'px');
}
if (window.visualViewport){ visualViewport.addEventListener('resize', syncViewport); visualViewport.addEventListener('scroll', syncViewport); }
window.addEventListener('resize', syncViewport); syncViewport();
const shell = on => { document.body.classList.toggle('in-session', !!on); if (!on) window.scrollTo(0, 0); };

/* ---------------- session runner ---------------- */
let screen = 'home', session = null;
function runSession(o){
  screen = 'session';
  session = Object.assign({i:0, ok:0, bad:0, graded:{}, retried:{}, xp:0, keys:0}, o);
  window.__lastSession = {steps: session.steps.slice(), deckBefore: Object.keys(S.srs)};
  bumpDay(); save(); render();
}
function render(){
  const s = session; if (!s) return;
  if (s.i >= s.steps.length){
    S.xp += s.xp; S.keys += s.keys;
    if (s.keyPer && s.ok + s.bad >= 5 && s.ok / (s.ok + s.bad) >= 0.8){ S.keys += 3; s.keys += 3; }
    save(); return s.onDone({ok:s.ok, bad:s.bad, xp:s.xp, keys:s.keys});
  }
  const st = s.steps[s.i];
  const pct = s.i / s.steps.length * 100, prev = s.pct == null ? pct : s.pct; s.pct = pct;
  shell(true);
  $app.innerHTML = '<div class="top"><button class="x" id="quit" aria-label="Close">✕</button><div class="bar"><i id="pbar" style="width:' + prev + '%"></i></div><span class="chip">' + (s.keys ? '🔑 ' + s.keys : '★ ' + s.xp) + '</span></div><div id="q"></div><div class="dock" id="dock"></div>' +
    '<div class="fb" id="fb" role="status"><div class="in"><h3 id="fbh"></h3><div id="fbp" class="fbp"></div><button class="btn teal" id="fbn">Continue</button></div></div>';
  on('#quit', home);
  requestAnimationFrame(() => requestAnimationFrame(() => { const b = document.getElementById('pbar'); if (b) b.style.width = pct + '%'; }));
  const qel = document.getElementById('q');
  R[st.t](qel, st, (ok, msg, soft) => answered(st, ok, msg, soft));
  const dock = document.getElementById('dock');
  qel.querySelectorAll('#go, #chk').forEach(b => dock.appendChild(b));
  qel.scrollTop = 0;
}
function answered(st, ok, msg, soft){
  const s = session;
  if (st.key && !(st.key in s.graded)){
    s.graded[st.key] = ok;
    if (s.grade || st.g) grade(st.key, ok, s.cap);
    if (ok && (s.keyPer || st.g)) s.keys += 1;
  }
  if (ok){ s.ok++; s.xp += 10; S.todayN++; } else {
    s.bad++;
    const rk = (st.key || '') + st.t;
    if (!st.noRetry && !s.retried[rk]){ s.retried[rk] = 1; const c = Object.assign({}, st); if (c.opts) c.opts = shuffle(c.opts); s.steps.splice(Math.min(s.i + 3, s.steps.length), 0, c); }
  }
  save(); sfx(ok);
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  const dk = document.getElementById('dock'); if (dk) dk.style.display = 'none';
  const fb = document.getElementById('fb');
  fb.className = 'fb show ' + (ok ? 'ok' : 'bad');
  document.getElementById('fbh').dataset.icon = ok ? '✓' : '✕';
  document.getElementById('fbh').textContent = ok ? (soft ? 'Almost perfect' : pick(['Esatto!', 'Bravissima!', 'Perfetto!', 'Giusto!', 'Ottimo!'])) : 'Not quite';
  document.getElementById('fbp').innerHTML = msg || '';
  const n = document.getElementById('fbn');
  n.onclick = () => { s.i++; render(); };
  setTimeout(() => { try { n.focus({preventScroll:true}); } catch(e){} syncViewport(); }, 60);
}
const next = () => { session.i++; render(); };
function on(sel, fn, root){ const el = (root || $app).querySelector(sel); if (el) el.onclick = fn; }
function spk(text, big){ return '<button class="speak' + (big ? '' : ' sm') + '" data-say="' + esc(text) + '" aria-label="Play audio">' + SPK + '</button>'; }
function wire(root){
  root.querySelectorAll('[data-say]').forEach(b => b.onclick = e => { e.stopPropagation(); playBtn = b.classList.contains('speak') ? b : null; speak(b.dataset.say); });
  root.querySelectorAll('[data-slow]').forEach(b => b.onclick = () => { playBtn = b.previousElementSibling && b.previousElementSibling.classList.contains('speak') ? b.previousElementSibling : null; speak(b.dataset.slow, true); });
}
const slowBtn = t => '<button class="slow" data-slow="' + esc(t) + '">Play slower</button>';
function optsHTML(items, cls, label){ return '<div class="opts' + (cls.indexOf('one') >= 0 ? ' one' : '') + '">' + items.map((x, i) => '<button class="opt ' + cls + '" data-i="' + i + '">' + label(x) + '</button>').join('') + '</div>'; }
function wireOpts(root, items, correct, cb, after){
  const bs = root.querySelectorAll('.opt');
  bs.forEach(b => b.onclick = () => {
    const x = items[+b.dataset.i], ok = x === correct;
    bs.forEach(o => { o.disabled = true; if (items[+o.dataset.i] === correct) o.classList.add('ok'); });
    if (!ok) b.classList.add('bad');
    if (after) after(ok);
    cb(ok);
  });
}
function gloss(s){
  const seen = new Set();
  return tokens(s).map((t, i) => { const lo = t.toLowerCase(); if (seen.has(lo)) return ''; seen.add(lo);
    return '<span class="gl"><b class="it">' + esc(t) + '</b> ' + esc(glossOf(t, i === 0)) + '</span>'; }).join('');
}
function typeBox(placeholder){
  return '<input class="ans" id="ans" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="' + esc(placeholder) + '" lang="it">' +
    '<div class="acc">' + ['à','è','é','ì','ò','ù',"'"].map(c => '<button data-acc="' + c + '">' + c + '</button>').join('') + '</div>' +
    '<button class="btn teal" id="chk">Check</button>';
}
function wireType(q, check){
  const inp = q.querySelector('#ans');
  inp.addEventListener('focus', () => setTimeout(() => inp.scrollIntoView({block:'center', behavior:'smooth'}), 300));
  q.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { const p = inp.selectionStart || inp.value.length; inp.value = inp.value.slice(0, p) + b.dataset.acc + inp.value.slice(p); inp.focus(); inp.setSelectionRange(p + 1, p + 1); });
  const go = () => { if (!inp.value.trim()) return; inp.disabled = true; document.getElementById('chk').style.display = 'none'; check(inp.value); };
  q.querySelector('#chk').onclick = go;
  inp.onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } };
  setTimeout(() => { try { inp.focus(); } catch(e){} }, 300);
}
function compare(given, target){
  const g = norm(given), t = norm(target);
  if (g === t) return {ok:true};
  if (deacc(g) === deacc(t)) return {ok:true, soft:true};
  const gw = g.split(' '), tw = t.split(' ');
  const html = tw.map((w, i) => '<span class="w ' + (gw[i] && deacc(gw[i]) === deacc(w) ? 'ok' : 'bad') + '">' + esc(w) + '</span>').join(' ');
  return {ok:false, html};
}

function speechScore(given, target){
  const g = deacc(norm(given)).split(' ').filter(Boolean), t = deacc(norm(target)).replace(/'/g, "' ").split(' ').filter(Boolean);
  const pool = g.join(' ').replace(/'/g, "' ").split(' ').filter(Boolean);
  let hit = 0; const used = new Set();
  const marks = t.map(w => { const i = pool.findIndex((x, j) => !used.has(j) && x === w); if (i >= 0){ used.add(i); hit++; return true; } return false; });
  return {score: hit / Math.max(1, t.length), marks, words: norm(target).replace(/'/g, "' ").split(' ').filter(Boolean)};
}
const MIC_HELP = [
  ['Add the Italian keyboard', 'Settings → General → Keyboard → Keyboards → Add New Keyboard → Italiano.'],
  ['Turn on Dictation', 'Settings → General → Keyboard → switch on “Enable Dictation” (tap Enable Dictation if asked). Italian appears under Dictation Languages once the Italian keyboard is added.'],
  ['Speak into Pronto', 'Tap the answer box. Tap the globe key to switch to the Italian keyboard, then tap the microphone key (bottom right of the keyboard) and speak. Tap the microphone again, or the keyboard, to stop.'],
  ['No microphone key?', 'Check Settings → Screen Time → Content & Privacy Restrictions → Allowed Apps & Features → “Siri & Dictation” is on, and that Settings → Privacy & Security → Microphone isn\'t blocking dictation. Restarting the iPhone often helps.']
];
function micHelpHTML(){ return '<div class="card"><b>Turn on the microphone (iPhone)</b>' + MIC_HELP.map((m, i) => '<div class="exrow" style="align-items:flex-start"><span class="lvl" style="flex:none">' + (i + 1) + '</span><div class="sp"><b>' + esc(m[0]) + '</b><br><span class="small">' + esc(m[1]) + '</span></div></div>').join('') + '<p class="tiny muted" style="margin:8px 0 0">Dictation is done by your iPhone keyboard, so it works in every answer box here — no extra permission for this app is needed. Your speech is not stored by Pronto.</p></div>'; }

/* ---------------- renderers ---------------- */
const R = {
  introWord(q, st){
    const w = st.w;
    q.innerHTML = '<p class="tiny muted" style="text-align:center">New word</p><div class="emo">' + (w.e || '') + '</div><div class="big it">' + esc(w.w) + '</div><p class="en"><b>' + esc(w.m) + '</b></p>' +
      spk(w.w, true) + slowBtn(w.w) + '<button class="btn teal" id="go" style="margin-top:22px">Got it</button>';
    wire(q); setTimeout(() => speak(w.w), 250); on('#go', next, q);
  },
  readWord(q, st, cb){
    const w = st.w;
    q.innerHTML = '<div class="prompt">What does this mean?</div><div class="big it">' + esc(w.w) + '</div>' + optsHTML(st.opts, '', x => '<span class="e">' + (x.e || '') + '</span>' + esc(x.m));
    wireOpts(q, st.opts, w, ok => cb(ok, '<b class="it">' + esc(w.w) + '</b> = ' + esc(w.m)), () => speak(w.w));
  },
  meanWord(q, st, cb){
    const w = st.w;
    q.innerHTML = '<div class="prompt">How do you say this in Italian?</div><div class="emo">' + (w.e || '') + '</div><div class="big" style="font-size:26px">' + esc(w.m) + '</div>' + optsHTML(st.opts, 'one it', x => esc(x.w));
    wireOpts(q, st.opts, w, ok => cb(ok, '<b class="it">' + esc(w.w) + '</b> = ' + esc(w.m)), () => speak(w.w));
  },
  hearWord(q, st, cb){
    const w = st.w;
    q.innerHTML = '<div class="prompt">Which word do you hear?</div>' + spk(w.w, true) + slowBtn(w.w) + optsHTML(st.opts, 'one it', x => esc(x.w));
    wire(q); setTimeout(() => speak(w.w), 250);
    wireOpts(q, st.opts, w, ok => cb(ok, '<b class="it">' + esc(w.w) + '</b> = ' + esc(w.m)));
  },
  spellPick(q, st, cb){
    const w = st.w;
    q.innerHTML = '<div class="prompt">Which spelling matches the sound?</div>' + spk(w.w, true) + slowBtn(w.w) + '<p class="en">' + esc(w.m) + '</p>' + optsHTML(st.opts, 'it', x => esc(x));
    wire(q); setTimeout(() => speak(w.w), 250);
    wireOpts(q, st.opts, w.w, ok => cb(ok, '<b class="it">' + esc(w.w) + '</b> = ' + esc(w.m)));
  },
  dictWord(q, st, cb){
    const w = st.w;
    q.innerHTML = '<div class="prompt">Type what you hear</div>' + spk(w.w, true) + slowBtn(w.w) + '<p class="en">' + esc(w.m) + '</p>' + typeBox('scrivi qui…');
    wire(q); setTimeout(() => speak(w.w), 250);
    wireType(q, v => { const r = compare(v, w.w); cb(r.ok, r.soft ? 'Check the accent: <b class="it">' + esc(w.w) + '</b>' : '<b class="it">' + esc(w.w) + '</b> = ' + esc(w.m), r.soft); });
  },
  tip(q, st){
    const t = st.u.tip;
    q.innerHTML = '<div class="tipcard"><p class="tiny muted">Grammar spotlight</p><h2 style="margin:4px 0 10px">' + esc(t.t) + '</h2><p>' + esc(t.b) + '</p>' +
      (t.bg ? '<div class="bgnote"><b>For Bulgarian speakers:</b> ' + esc(t.bg) + '</div>' : '') +
      '<div class="card" style="margin:0">' + t.ex.map(e => '<div class="exrow"><div class="sp"><b class="it">' + esc(e[0]) + '</b><br><span class="small muted">' + esc(e[1]) + '</span></div>' + spk(e[0].split(' / ')[0].split(' → ')[0]) + '</div>').join('') + '</div></div>' +
      '<button class="btn teal" id="go" style="margin-top:16px">Let\'s use it</button>';
    wire(q); on('#go', next, q);
  },
  introSent(q, st){
    const s = st.s;
    q.innerHTML = '<p class="tiny muted" style="text-align:center">New sentence</p><div class="sent it">' + esc(s.s) + '</div><p class="en"><b>' + esc(s.en) + '</b></p>' +
      spk(s.s, true) + slowBtn(s.s) + '<div class="gls">' + gloss(s.s) + '</div><button class="btn teal" id="go" style="margin-top:18px">Got it</button>';
    wire(q); setTimeout(() => speak(s.s), 250); on('#go', next, q);
  },
  readSent(q, st, cb){
    const s = st.s;
    q.innerHTML = '<div class="prompt">What does this mean?</div><div class="sent it">' + esc(s.s) + '</div>' + optsHTML(st.opts, 'one', x => esc(x.en));
    wireOpts(q, st.opts, s, ok => cb(ok, '<b class="it">' + esc(s.s) + '</b><br>' + esc(s.en)), () => speak(s.s));
  },
  hearSent(q, st, cb){
    const s = st.s;
    q.innerHTML = '<div class="prompt">Which sentence do you hear?</div>' + spk(s.s, true) + slowBtn(s.s) + optsHTML(st.opts, 'one it', x => esc(x.s));
    wire(q); setTimeout(() => speak(s.s), 250);
    wireOpts(q, st.opts, s, ok => cb(ok, '<b class="it">' + esc(s.s) + '</b> = ' + esc(s.en)));
  },
  cloze(q, st, cb){
    const s = st.s, shown = esc(s.raw).replace(/\[(.+?)\]/, '<span class="gap">&nbsp;?&nbsp;</span>');
    q.innerHTML = '<div class="prompt">Fill the gap</div><div class="sent it">' + shown + '</div><p class="en">' + esc(s.en) + '</p>' + optsHTML(st.opts, 'it', x => esc(x));
    wireOpts(q, st.opts, s.tgt, ok => cb(ok, '<b class="it">' + esc(s.s) + '</b>' + (ok ? '' : '<br><span class="small">Tip: ' + esc(unitOf(s.u).tip.t) + '</span>')), () => speak(s.s));
  },
  clozeType(q, st, cb){
    const s = st.s, shown = esc(s.raw).replace(/\[(.+?)\]/, '<span class="gap">&nbsp;?&nbsp;</span>');
    q.innerHTML = '<div class="prompt">Type the missing word(s)</div><div class="sent it">' + shown + '</div><p class="en">' + esc(s.en) + '</p>' + typeBox('missing word…');
    wireType(q, v => { const r = compare(v, s.tgt); speak(s.s); cb(r.ok, r.soft ? 'Check the accent: <b class="it">' + esc(s.s) + '</b>' : '<b class="it">' + esc(s.s) + '</b>', r.soft); });
  },
  buildSent(q, st, cb){
    const s = st.s, NAMES = /^(Maria|Marco|Elena|Paolo|Bianchi|Rossi|Ferrari|Conti|Padova|Sofia|Varna|Roma|Venezia|Verona|Italia|Galileo|Vesalio|Fleming|Ancona)$/;
    const target = tokens(s.s).map((t, i) => i === 0 && !NAMES.test(t) ? t.toLowerCase() : t);
    const extra = shuffle(sentDistr(s, 4).flatMap(x => tokens(x.s)).filter(t => !target.some(x => x.toLowerCase() === t.toLowerCase()))).slice(0, target.length > 5 ? 3 : 2).map(t => NAMES.test(t) ? t : t.toLowerCase());
    const tiles = shuffle([...target, ...extra]).map((t, i) => ({t, i, used:false})), got = [];
    let locked = false;
    q.innerHTML = '<div class="prompt">Build it in Italian</div><p class="en" style="font-size:19px"><b>' + esc(s.en) + '</b></p>' +
      '<div class="build it" id="bl" aria-live="polite"></div><div class="tiles it" id="tl"></div>' +
      '<p class="tiny muted" style="text-align:center;margin:10px 0">Tap a word to place it. Tap a placed word to send it back.</p><button class="btn teal" id="chk" disabled>Check</button>';
    const bl = q.querySelector('#bl'), tl = q.querySelector('#tl'), chk = q.querySelector('#chk');
    const draw = added => {
      bl.classList.toggle('full', got.length === target.length);
      bl.innerHTML = got.length ? got.map((t, j) => '<button class="wt placed' + (t.i === added ? ' pop' : '') + '" data-g="' + j + '" aria-label="Remove ' + esc(t.t) + '">' + esc(t.t) + '</button>').join('') : '<span class="ph">Your sentence appears here</span>';
      tl.innerHTML = tiles.map(t => '<button class="wt' + (t.used ? ' used' : '') + '" data-i="' + t.i + '"' + (t.used ? ' tabindex="-1" aria-hidden="true"' : '') + '>' + esc(t.t) + '</button>').join('');
      chk.disabled = got.length !== target.length;
      bl.querySelectorAll('[data-g]').forEach(b => b.onclick = () => { if (locked) return; const t = got.splice(+b.dataset.g, 1)[0]; t.used = false; draw(); });
      tl.querySelectorAll('[data-i]').forEach(b => b.onclick = () => { if (locked) return; const t = tiles.find(x => x.i === +b.dataset.i); if (t.used || got.length >= target.length) return; t.used = true; got.push(t); draw(t.i); });
    };
    chk.onclick = () => {
      locked = true; chk.style.display = 'none';
      const marks = got.map((t, j) => t.t.toLowerCase() === (target[j] || '').toLowerCase());
      bl.querySelectorAll('[data-g]').forEach((b, j) => b.classList.add(marks[j] ? 'good' : 'wrong'));
      const ok = marks.every(Boolean);
      speak(s.s); cb(ok, '<b class="it">' + esc(s.s) + '</b>');
    };
    draw();
  },
  dictSent(q, st, cb){
    const s = st.s;
    q.innerHTML = '<div class="prompt">Dictation: type the whole sentence</div>' + spk(s.s, true) + slowBtn(s.s) + '<p class="tiny muted" style="text-align:center">Replay as often as you like. Punctuation doesn\'t matter.</p>' + typeBox('scrivi la frase…');
    wire(q); setTimeout(() => speak(s.s), 250);
    wireType(q, v => { const r = compare(v, s.s); cb(r.ok, r.ok ? (r.soft ? 'Watch the accents: ' : '') + '<b class="it">' + esc(s.s) + '</b><br>' + esc(s.en) : '<div class="diff it">' + r.html + '</div><span class="small">' + esc(s.en) + '</span>', r.soft); });
  },
  speakSent(q, st, cb){
    const s = st.s, first = !S.micSeen;
    q.innerHTML = '<div class="prompt">Say it aloud in Italian</div><p class="en" style="font-size:19px"><b>' + esc(s.en) + '</b></p>' +
      '<details class="small" style="margin:8px 0"><summary class="link">Show the Italian (makes it easier)</summary><p class="it" style="font-size:20px;text-align:center">' + esc(s.s) + '</p>' + spk(s.s) + '</details>' +
      '<textarea class="ans" id="ans" lang="it" style="min-height:90px" placeholder="Tap here, then the microphone key on your keyboard, and speak…"></textarea>' +
      '<div class="row" style="justify-content:space-between;margin:6px 0"><button class="link" id="mh">How do I turn on the microphone?</button><button class="link" id="skip">Can\'t speak now</button></div>' +
      '<div id="mhb" style="display:' + (first ? 'block' : 'none') + '">' + micHelpHTML() + '</div><button class="btn teal" id="chk">Check</button>';
    if (first){ S.micSeen = true; save(); }
    wire(q);
    const ta = q.querySelector('#ans');
    ta.addEventListener('focus', () => setTimeout(() => ta.scrollIntoView({block:'center', behavior:'smooth'}), 300));
    on('#mh', () => { const b = q.querySelector('#mhb'); b.style.display = b.style.display === 'none' ? 'block' : 'none'; }, q);
    on('#skip', () => { session.skipped = (session.skipped || 0) + 1; next(); }, q);
    on('#chk', () => {
      const v = ta.value.trim(); if (!v) { ta.focus(); return; }
      ta.disabled = true; document.getElementById('chk').style.display = 'none';
      const r = speechScore(v, s.s), ok = r.score >= 0.8;
      speak(s.s);
      cb(ok, '<div class="diff it">' + r.words.map((w, i) => '<span class="w ' + (r.marks[i] ? 'ok' : 'bad') + '">' + esc(w) + '</span>').join(' ') + '</div><span class="small">' + Math.round(r.score * 100) + '% of the words recognised' + (ok ? '' : ' — listen, repeat it aloud twice, then move on') + '.</span>');
    }, q);
  },
  preteach(q, st){
    q.innerHTML = '<div class="prompt">' + esc(st.title) + '</div><p class="small muted">You haven\'t practised these yet. Tap to hear each one — the text will make sense after this.</p><div class="card">' +
      st.words.map(t => '<div class="exrow"><div class="sp"><b class="it">' + esc(t) + '</b><br><span class="small muted">' + esc(glossOf(t)) + '</span></div>' + spk(t) + '</div>').join('') + '</div><button class="btn teal" id="go">I\'m ready</button>';
    wire(q); on('#go', next, q);
  },
  dlgTurn(q, st, cb){
    const u = st.u, t = u.dialog.turns[st.idx], prev = u.dialog.turns[st.idx - 1];
    q.innerHTML = '<div class="prompt">' + esc(u.dialog.title) + ' <span class="small muted">— you are the doctor</span></div><div class="chat" id="chat">' + transcript(u, st.idx) + '</div>' +
      '<div class="prompt small" style="margin-top:14px">Your reply:</div>' + optsHTML(st.opts, 'one it', x => esc(x));
    wireBubbles(q); const ch = q.querySelector('#chat'); ch.scrollTop = ch.scrollHeight;
    if (prev && prev[0] === 'them') setTimeout(() => speak(prev[1]), 300);
    wireOpts(q, st.opts, t[1][0], ok => cb(ok, '<b class="it">' + esc(t[1][0]) + '</b><br>' + esc(t[2])), () => speak(t[1][0]));
  },
  dlgEnd(q, st){
    const u = st.u, last = u.dialog.turns[u.dialog.turns.length - 1];
    q.innerHTML = '<div class="prompt">' + esc(u.dialog.title) + ' — done</div><div class="chat full">' + transcript(u, u.dialog.turns.length) + '</div>' +
      '<div class="note">Shadowing: tap each line, listen, and say it aloud at the same speed. Replay this role-play tomorrow without opening the translations.</div><button class="btn teal" id="go">Finish</button>';
    wireBubbles(q); if (last[0] === 'them') setTimeout(() => speak(last[1]), 300); on('#go', next, q);
  },
  storyRead(q, st){
    const sto = st.u.story;
    q.innerHTML = '<div class="prompt">' + esc(sto.title) + '</div><p class="small muted">Read once for the gist. Tap a sentence to hear it. Open the translation only if you are stuck.</p><div class="card story it">' +
      sto.text.map(l => '<button class="sl" data-say="' + esc(l[0]) + '">' + esc(l[0]) + '<span class="entr">' + esc(l[1]) + '</span></button>').join('') + '</div>' +
      '<button class="link" id="tg">Show / hide translation</button><button class="btn teal" id="go" style="margin-top:10px">Questions</button>';
    wire(q); on('#tg', () => q.querySelector('.story').classList.toggle('showen'), q); on('#go', next, q);
  },
  storyQ(q, st, cb){
    const sto = st.u.story;
    q.innerHTML = '<div class="prompt">' + esc(st.q[0]) + '</div>' + optsHTML(st.opts, 'one', x => esc(x)) +
      '<details style="margin-top:16px"><summary class="link">Look back at the text</summary><div class="card story it" style="margin-top:8px">' + sto.text.map(l => '<button class="sl" data-say="' + esc(l[0]) + '">' + esc(l[0]) + '</button>').join('') + '</div></details>';
    wire(q); wireOpts(q, st.opts, st.q[1], ok => cb(ok, ok ? 'You understood a real Italian text.' : 'Answer: <b>' + esc(st.q[1]) + '</b>'));
  },
};
function bubble(who, it, en, mine){
  return '<div class="bub ' + (mine ? 'me' : 'them') + '"><div class="who">' + esc(who) + '</div><button class="bt it" data-say="' + esc(it) + '">' + esc(it) + '</button><br><button class="ent">EN</button><div class="entr">' + esc(en) + '</div></div>';
}
function transcript(u, upto){ return u.dialog.turns.slice(0, upto).map(t => t[0] === 'them' ? bubble(u.dialog.who, t[1], t[2], false) : bubble('You', t[1][0], t[2], true)).join(''); }
function wireBubbles(q){ wire(q); q.querySelectorAll('.ent').forEach(b => b.onclick = () => b.parentNode.classList.toggle('showen')); }

function finish(res, msg){
  shell(false);
  screen = 'done'; session = null;
  const acc = res.ok + res.bad ? Math.round(res.ok / (res.ok + res.bad) * 100) : 100;
  $app.innerHTML = '<div class="done-screen"><h1 style="font-size:40px;color:var(--teal)">' + (acc >= 90 ? 'Eccellente!' : acc >= 70 ? 'Brava!' : 'Avanti così!') + '</h1><p class="muted">' + esc(msg) + '</p>' +
    '<div class="stats"><div><b>' + acc + '%</b><span class="tiny muted">accuracy</span></div><div><b>+' + (res.keys || 0) + '</b><span class="tiny muted">keys</span></div><div><b>' + streakShown() + '</b><span class="tiny muted">day streak</span></div></div>' +
    '<button class="btn" id="h">Continue</button></div>';
  on('#h', home);
}

/* ---------------- home ---------------- */
function nextAction(){
  const due = dueKeys().length, u = curUnit();
  if (due >= 10) return {t:'Review ' + due + ' due', sub:'Reviews first — they lock in what you learned and earn keys', fn: startReview};
  if (!u) return due ? {t:'Review ' + due + ' due', fn: startReview} : {t:'Practise weakest items', sub:'Course complete — keep it alive', fn: () => startPractice()};
  const st = status(u);
  if (st === 'open'){ const li = nextLesson(u); return {t:'Continue: ' + u.lessons[li].name, sub: u.name, fn: () => startLesson(u, li)}; }
  if (st === 'ready') return {t: u.cost ? 'Unlock “' + u.name + '” · ' + u.cost + ' keys' : 'Start “' + u.name + '”', sub: u.sub, fn: () => unitScreen(u.id)};
  const r = reqs(u).find(x => !x.ok);
  if (r && r.practice != null) return {t:'Strengthen “' + unitOf(r.practice).name + '”', sub: r.t, fn: () => due ? startReview() : startPractice(r.practice)};
  if (r && r.keys) return {t: due ? 'Review ' + due + ' due · earn keys' : 'Practise · earn keys', sub:'“' + u.name + '” needs ' + u.cost + ' keys (you have ' + S.keys + ')', fn: () => due ? startReview() : startPractice()};
  return {t:'Practise', fn: () => startPractice()};
}
let coach = null;
function home(){
  if (!S.levelChosen && !Object.keys(S.srs).length) return onboarding();
  shell(false); screen = 'home'; session = null;
  const due = dueKeys().length, na = nextAction(), cu = curUnit();
  const nW = Object.keys(S.srs).filter(k => k[0] === 'W').length, nS = Object.keys(S.srs).filter(k => k[0] === 'S').length;
  const ladder = LEVELS.map(l => { const p = Math.round(levelPct(l) * 100); return '<div class="rung' + (p >= 50 ? ' full' : '') + '" title="' + l + ' ' + p + '%"><i style="width:' + p + '%"></i><b>' + l + '</b></div>'; }).join('');
  const path = LEVELS.map(lv => '<h3 class="lvh"><span class="lvl">' + lv + '</span>' + esc(LEVEL_NAME[lv].split(' · ')[1]) + '</h3>' + UNITS.filter(u => u.lvl === lv).map(u => {
    const st = status(u), m = mastery(u), d = S.ul[u.id] || 0, cur = cu && cu.id === u.id;
    const info = st === 'done' ? 'Mastery ' + Math.round(m * 100) + '%' : st === 'open' ? 'Lesson ' + Math.min(d + 1, u.lessons.length) + ' of ' + u.lessons.length : st === 'ready' ? (u.cost ? 'Ready · ' + u.cost + ' keys' : 'Ready') : 'Locked · ' + u.cost + ' keys';
    const icon = st === 'done' ? '✓' : u.med ? '✚' : u.story ? '¶' : st === 'locked' ? '·' : (u.id < 100 ? u.id : '•');
    return '<button class="unit' + (u.med ? ' med' : '') + (st === 'done' ? ' done' : '') + (cur ? ' cur' : '') + (st === 'locked' ? ' lock' : '') + '" data-u="' + u.id + '"><div class="num">' + icon + '</div><div class="sp"><div class="ttl">' + esc(u.name) + '</div><div class="tiny muted">' + esc(u.sub) + '</div><div class="tiny" style="margin-top:3px">' + info + '</div>' + (st !== 'locked' ? '<div class="bar"><i style="width:' + m * 100 + '%"></i></div>' : '') + '</div></button>';
  }).join('')).join('');
  $app.innerHTML =
    '<div class="hdr"><div class="logo">Pronto<span>.</span></div><div class="sp"></div><span class="chip">🔥 ' + streakShown() + '</span><span class="chip">🔑 ' + S.keys + '</span></div>' +
    '<div class="card hero"><div class="row small"><span>Your road to C1</span><span class="sp"></span><span>' + nW + ' words · ' + nS + ' sentences</span></div><div class="ladder">' + ladder + '</div>' +
    '<p class="tiny muted" style="margin:0 0 12px">Each bar fills as you master that level in spaced reviews.</p>' +
    '<button class="btn" id="cont">' + esc(na.t) + '</button>' + (na.sub ? '<p class="tiny muted" style="text-align:center;margin:8px 0 0">' + esc(na.sub) + '</p>' : '') +
    (due && due < 10 ? '<button class="btn ghost" id="rev" style="margin-top:10px">Review ' + due + ' due</button>' : '') + '</div>' +
    (!S.levelChosen ? '<div class="card" style="border:2px solid var(--red)"><b>Too easy?</b><p class="small" style="margin:4px 0 10px">Jump to your real level (A2, B1, B2 or C1) or take the placement test. Your progress so far is kept.</p><button class="btn" id="lvl">Choose my level</button></div>' : '') +
    '<div class="grid2">' +
      '<button class="tile" id="t-coach"><b>AI coach</b><span>Write or chat in Italian and get corrections</span></button>' +
      '<button class="tile" id="t-prac" ' + (nW ? '' : 'disabled') + '><b>Practice</b><span>Your weakest items · earns keys</span></button>' +
      '<button class="tile" id="t-listen" ' + (nS >= 4 ? '' : 'disabled') + '><b>Listening & dictation</b><span>Train your ear and spelling</span></button>' +
      '<button class="tile" id="t-speak" ' + (nS >= 4 ? '' : 'disabled') + '><b>Speaking</b><span>Say sentences aloud with the iPhone mic</span></button>' +
      '<button class="tile" id="t-set"><b>Settings & help</b><span>Microphone setup, voice, backup</span></button>' +
    '</div>' + path +
    '<p class="tiny muted" style="text-align:center;margin-top:20px">' + esc(syncNote || 'Saving progress…') + '</p>';
  on('#cont', na.fn); on('#rev', startReview); on('#lvl', onboarding); on('#t-prac', () => startPractice()); on('#t-listen', startListening); on('#t-speak', startSpeaking); on('#t-set', settings); on('#t-coach', coachHome);
  $app.querySelectorAll('[data-u]').forEach(b => b.onclick = () => unitScreen(+b.dataset.u));
  window.scrollTo(0, 0);
}
function unitScreen(id){
  shell(false);
  screen = 'unit';
  const u = unitOf(id), st = status(u), m = mastery(u), d = S.ul[u.id] || 0, t = u.tip;
  let body;
  if (st === 'locked' || st === 'ready'){
    body = '<div class="card"><b>To unlock</b>' + (reqs(u).length ? reqs(u).map(r => '<div class="req' + (r.ok ? ' ok' : '') + '">' + (r.ok ? '✓ ' : '○ ') + esc(r.t) + (!r.ok && r.practice != null ? ' <button class="link" data-p="' + r.practice + '">practise</button>' : '') + (!r.ok && r.keys ? ' <button class="link" id="earn">earn keys</button>' : '') + '</div>').join('') : '<div class="req ok">✓ Free</div>') +
      '<button class="btn" id="unl" style="margin-top:14px" ' + (st === 'ready' ? '' : 'disabled') + '>' + (u.cost ? 'Unlock for ' + u.cost + ' keys' : 'Start') + '</button>' +
      (canTestOut(u) ? '<button class="btn ghost" id="to" style="margin-top:10px">Already know this? Take the placement test</button><p class="tiny muted">12 questions, 80% to skip the unit.</p>' : '') + '</div>';
  } else {
    body = '<div class="card">' + u.lessons.map((L, i) => { const s = i < d ? 'done' : i === d ? 'cur' : 'lock';
      return '<button class="lesson ' + s + '" data-l="' + i + '" ' + (s === 'lock' ? 'disabled' : '') + '><span class="ln">' + (s === 'done' ? '✓' : i + 1) + '</span><span class="sp">' + esc(L.name) + '<br><span class="tiny muted">' + (L.type === 'vocab' ? L.items.length + ' words' : L.type === 'sent' ? L.items.length + ' sentences' + (L.tip ? ' · grammar' : '') : L.type === 'dialog' ? 'conversation with the ' + esc(u.dialog.who.toLowerCase()) : 'reading + questions') + '</span></span></button>'; }).join('') + '</div>' +
      '<button class="btn ghost" id="up" ' + (u.items.some(k => S.srs[k]) ? '' : 'disabled') + '>Practise this unit</button>' +
      (st === 'open' && canTestOut(u) && d === 0 ? '<button class="link" id="to" style="display:block;margin:8px auto">Already know this? Placement test</button>' : '');
  }
  $app.innerHTML = '<div class="top"><button class="x" id="quit" aria-label="Back">✕</button><span class="lvl">' + u.lvl + '</span><span class="sp small muted">' + (u.med ? 'Medical track' : u.story ? 'Reading' : 'Core course') + '</span><span class="chip">🔑 ' + S.keys + '</span></div>' +
    '<h1 style="font-size:30px">' + esc(u.name) + '</h1><p class="muted">' + esc(u.sub) + '</p>' +
    '<div class="row small" style="margin-bottom:14px"><span>Mastery</span><div class="bar sp"><i style="width:' + m * 100 + '%"></i></div><b>' + Math.round(m * 100) + '%</b></div>' + body +
    '<div class="card"><p class="tiny muted">Grammar & notes</p><h3 style="margin:4px 0 8px">' + esc(t.t) + '</h3><p class="small">' + esc(t.b) + '</p>' + (t.bg ? '<div class="bgnote"><b>For Bulgarian speakers:</b> ' + esc(t.bg) + '</div>' : '') +
    t.ex.map(e => '<div class="exrow"><div class="sp"><b class="it">' + esc(e[0]) + '</b><br><span class="small muted">' + esc(e[1]) + '</span></div>' + spk(e[0].split(' / ')[0].split(' → ')[0]) + '</div>').join('') + '</div>';
  on('#quit', home); wire($app);
  on('#unl', () => { if (status(u) !== 'ready') return; S.keys -= u.cost; S.uopen[u.id] = true; save(); unitScreen(u.id); });
  on('#to', () => startTestOut(u)); on('#up', () => startPractice(u.id)); on('#earn', () => dueKeys().length ? startReview() : startPractice());
  $app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => startPractice(+b.dataset.p));
  $app.querySelectorAll('[data-l]').forEach(b => b.onclick = () => startLesson(u, +b.dataset.l));
  window.scrollTo(0, 0);
}

/* ---------------- AI coach (sample capability) ---------------- */
const levelNow = () => { const u = curUnit(); return u ? u.lvl : 'C1'; };
const WRITE_PROMPTS = {
  A1:['Introduce yourself: name, where you are from, your job.','Describe your family in 4–5 sentences.'],
  A2:['What did you do last weekend?','Describe a normal working day.'],
  B1:['Explain to a patient how to take an antibiotic for 7 days.','Write an email to a colleague asking to swap a shift.'],
  B2:['Present a patient admitted with pneumonia to your head of department.','Write a short referral letter to a cardiologist.'],
  C1:['Write the "Decorso clinico" section of a discharge letter.','Argue for or against a 4-day working week for hospital doctors.']
};
const TALK = [
  {k:'patient', t:'A patient with chest pain', r:'a 60-year-old male patient in the emergency department with chest pain who answers the doctor\'s questions'},
  {k:'colleague', t:'Handover with a colleague', r:'an Italian resident doing a shift handover with a new colleague'},
  {k:'primario', t:'Your head of department', r:'a demanding but kind head of department asking about a patient on the ward round'},
  {k:'bar', t:'Small talk at the café', r:'a friendly barista in Padua making small talk'},
  {k:'landlord', t:'Renting a flat in Padua', r:'a landlord in Padua showing a flat to rent'}
];
function parseJSON(t){ try { const a = t.indexOf('{'), b = t.lastIndexOf('}'); return JSON.parse(t.slice(a, b + 1)); } catch(e){ return null; } }
async function coachHome(){
  shell(false);
  screen = 'coach';
  $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">AI coach</h2></div><p class="muted">Loading…</p>';
  on('#quit', home);
  const sample = await use('sample');
  if (screen !== 'coach') return;
  if (!sample){
    $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">AI coach</h2></div><div class="card"><p>The AI coach needs Claude to be available in this view (open the app while signed in to Claude). Everything else works without it.</p></div>';
    on('#quit', home); return;
  }
  coach = sample;
  const lv = levelNow();
  $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">AI coach</h2><span class="lvl">' + lv + '</span></div>' +
    '<p class="muted small">Free production with feedback — the fastest way from B1 to C1. Answers adapt to your current level.</p>' +
    '<h3 class="lvh">Write & get corrected</h3>' + WRITE_PROMPTS[lv].concat(lv !== 'C1' ? WRITE_PROMPTS[LEVELS[LEVELS.indexOf(lv) + 1]] : []).map((p, i) => '<button class="unit" data-w="' + i + '"><div class="num">✎</div><div class="sp">' + esc(p) + '</div></button>').join('') +
    '<h3 class="lvh">Conversation role-play</h3>' + TALK.map((t, i) => '<button class="unit" data-t="' + i + '"><div class="num">💬</div><div class="sp">' + esc(t.t) + '</div></button>').join('');
  on('#quit', home);
  const prompts = WRITE_PROMPTS[lv].concat(lv !== 'C1' ? WRITE_PROMPTS[LEVELS[LEVELS.indexOf(lv) + 1]] : []);
  $app.querySelectorAll('[data-w]').forEach(b => b.onclick = () => coachWrite(prompts[+b.dataset.w], lv));
  $app.querySelectorAll('[data-t]').forEach(b => b.onclick = () => coachTalk(TALK[+b.dataset.t], lv));
}
function coachWrite(prompt, lv){
  shell(false);
  screen = 'coach';
  $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">Write</h2></div><div class="card"><b>' + esc(prompt) + '</b><p class="tiny muted">Write in Italian. Tip: use the iPhone keyboard microphone to dictate, then correct the text.</p></div>' +
    '<textarea id="txt" lang="it" placeholder="Scrivi qui…"></textarea><div class="acc">' + ['à','è','é','ì','ò','ù'].map(c => '<button data-acc="' + c + '">' + c + '</button>').join('') + '</div><button class="btn teal" id="go">Correct my Italian</button><div id="out" style="margin-top:14px"></div>';
  on('#quit', coachHome);
  const ta = document.getElementById('txt');
  $app.querySelectorAll('[data-acc]').forEach(b => b.onclick = () => { const p = ta.selectionStart; ta.value = ta.value.slice(0, p) + b.dataset.acc + ta.value.slice(p); ta.focus(); ta.setSelectionRange(p + 1, p + 1); });
  on('#go', async () => {
    const text = ta.value.trim(); if (text.length < 10) return;
    const out = document.getElementById('out'); out.innerHTML = '<span class="spin"></span> Correcting…';
    const instr = 'You are an expert Italian teacher for a Bulgarian doctor who speaks fluent English and is aiming for C1 Italian for her medical career. Her current level is about ' + lv + '. Task given to her: "' + prompt + '". Correct her text. Reply ONLY with JSON: {"corrected": string (her text corrected, keep her meaning and style), "errors": [{"original": string, "correction": string, "why": string (short explanation in English, mention the grammar rule; if useful, compare with Bulgarian)}], "level": string (CEFR estimate of this text), "better": string (a natural, more advanced version at one level above hers), "tip": string (one concrete thing to practise next, in English)}. Her text:\n\n' + text;
    try {
      const r = await coach(instr, {modelTier:'default'});
      const j = parseJSON(r.text);
      if (!j){ out.textContent = r.text; return; }
      out.innerHTML = '<div class="card"><p class="tiny muted">Corrected · estimated level ' + esc(j.level || '') + '</p><p class="it" style="font-size:18px">' + esc(j.corrected) + '</p>' + spk(j.corrected) + '</div>' +
        (j.errors && j.errors.length ? '<div class="card"><b>' + j.errors.length + ' correction' + (j.errors.length > 1 ? 's' : '') + '</b>' + j.errors.map(e => '<div class="err"><span class="it" style="text-decoration:line-through">' + esc(e.original) + '</span> → <b class="it">' + esc(e.correction) + '</b><br><span class="small">' + esc(e.why) + '</span></div>').join('') + '</div>' : '<div class="card"><b>No errors found. Ottimo!</b></div>') +
        '<div class="card"><p class="tiny muted">A more advanced version</p><p class="it">' + esc(j.better) + '</p>' + spk(j.better) + '</div><div class="note">' + esc(j.tip) + '</div>';
      wire(out); S.keys += 3; bumpDay(); save();
    } catch(e){ out.textContent = e && e.code === 'rate_limited' ? 'The coach is busy — try again in a minute.' : 'The coach is not available right now.'; }
  });
}
function coachTalk(sc, lv){
  shell(false);
  screen = 'coach';
  const msgs = [];
  const sys = 'Role-play in Italian. You are ' + sc.r + '. The learner is a Bulgarian doctor (fluent in English) practising Italian at about ' + lv + ' level; she plays herself (the doctor / the customer). Keep your lines short (1–3 sentences), natural, at her level or slightly above. After each of her messages reply ONLY with JSON: {"reply": string (your next line in Italian, in character), "en": string (English translation of your line), "fix": string (if her last message had mistakes, a short correction in English quoting the corrected Italian; otherwise empty string)}. Start the conversation now with your first line.';
  $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">' + esc(sc.t) + '</h2></div><div class="chat full" id="chat"></div>' +
    '<textarea id="txt" lang="it" style="min-height:90px;margin-top:12px" placeholder="Rispondi in italiano… (the keyboard mic works too)"></textarea><button class="btn teal" id="send">Send</button><p class="tiny muted">Tap EN under a line for the translation.</p>';
  on('#quit', coachHome);
  const chat = document.getElementById('chat');
  const add = (who, it, en, mine, fix) => {
    chat.insertAdjacentHTML('beforeend', (fix ? '<div class="err small">' + esc(fix) + '</div>' : '') + bubble(who, it, en || '', mine));
    wireBubbles(chat); window.scrollTo(0, document.body.scrollHeight);
  };
  const turn = async () => {
    const btn = document.getElementById('send'); btn.disabled = true; btn.innerHTML = '<span class="spin"></span>';
    try {
      const input = msgs.length ? [{role:'user', content: sys}, ...msgs] : sys;
      const r = await coach(input, {modelTier:'default', cache:false});
      const j = parseJSON(r.text) || {reply: r.text, en:'', fix:''};
      msgs.push({role:'assistant', content: JSON.stringify(j)});
      add(sc.t, j.reply, j.en, false, j.fix); speak(j.reply);
    } catch(e){ chat.insertAdjacentHTML('beforeend', '<p class="small muted">The coach is not available right now.</p>'); }
    btn.disabled = false; btn.textContent = 'Send';
  };
  on('#send', () => {
    const ta = document.getElementById('txt'), v = ta.value.trim(); if (!v) return;
    ta.value = ''; add('You', v, '', true); msgs.push({role:'user', content: v}); S.keys += 1; bumpDay(); save(); turn();
  });
  turn();
}

/* ---------------- settings ---------------- */
function settings(){
  shell(false);
  screen = 'set';
  $app.innerHTML = '<div class="top"><button class="x" id="quit">✕</button><h2 class="sp">Settings</h2></div>' +
    '<div class="card"><div class="toggle"><span><b>Challenge mode</b><br><span class="tiny muted">More typing, dictation and speaking</span></span><button class="btn ' + (S.hard ? 'teal' : 'ghost') + '" style="width:auto;min-height:44px;padding:8px 16px" id="hard">' + (S.hard ? 'On' : 'Off') + '</button></div>' +
    '<div class="toggle"><span><b>Starting level</b><br><span class="tiny muted">' + (S.levelChosen && S.levelChosen !== 'kept' ? 'Currently from ' + S.levelChosen : 'Not set') + '</span></span><button class="btn ghost" style="width:auto;min-height:44px;padding:8px 16px" id="chl">Change</button></div></div>' +
    '<div class="card"><div class="toggle"><span>Slower voice by default</span><button class="btn ' + (S.slow ? 'teal' : 'ghost') + '" style="width:auto;min-height:44px;padding:8px 16px" id="slow">' + (S.slow ? 'On' : 'Off') + '</button></div>' +
    '<div class="toggle"><span>Voice test</span><button class="btn ghost" style="width:auto;min-height:44px;padding:8px 16px" id="vt">Play</button></div>' +
    '<p class="tiny muted">' + (TTS ? 'Using the Claude voice.' : 'Using your device\'s Italian voice. On iPhone: Settings → Accessibility → Spoken Content → Voices → Italian, and download an enhanced voice (e.g. Alice or Federica) for the best sound.') + '</p></div>' +
    micHelpHTML() +
    '<div class="card"><b>Backup</b><p class="small muted">' + esc(syncNote) + ' You can also keep a backup code.</p><button class="btn ghost" id="cp">Copy backup code</button><textarea id="rs" style="min-height:80px;margin-top:10px;font-size:13px;font-family:monospace" placeholder="Paste a backup code here to restore"></textarea><button class="btn ghost" id="rst" style="margin-top:8px">Restore from code</button><p class="tiny" id="bmsg"></p></div>' +
    '<div class="card small"><b>How Pronto teaches</b><p>Every word and sentence is taught (with audio and a word-by-word gloss) before you are ever tested on it. Then spaced repetition brings each item back just before you would forget it, moving from recognition (multiple choice) to recall (typing, dictation, building sentences). Units follow the CEFR levels, each with a grammar spotlight and notes that use your Bulgarian as a bridge. A medical track runs alongside: history-taking, examination, prescribing, ward rounds, bad news, discharge letters. New units need keys (earned by reviewing) and 60% mastery of the previous unit, so you never start something you are not ready for. Already know a unit? Take its placement test.</p>' +
    '<p>The app takes you through the grammar and vocabulary core up to C1. To actually reach C1 you also need lots of real input and output: use the AI coach daily for writing and conversation, read Italian news and medical texts, and talk with colleagues.</p></div>' +
    '<div class="card"><div class="toggle"><span>Reset all progress</span><button class="link" style="color:var(--red)" id="reset">Reset</button></div></div>';
  on('#quit', home);
  on('#slow', () => { S.slow = !S.slow; save(); settings(); });
  on('#hard', () => { S.hard = !S.hard; save(); settings(); });
  on('#chl', onboarding);
  on('#vt', () => speak('Buongiorno! Benvenuta a Padova. Come sta?'));
  on('#cp', async () => { const m = document.getElementById('bmsg'); try { await navigator.clipboard.writeText(btoa(unescape(encodeURIComponent(JSON.stringify(S))))); m.textContent = 'Backup code copied — paste it into Notes to keep it safe.'; } catch(e){ document.getElementById('rs').value = btoa(unescape(encodeURIComponent(JSON.stringify(S)))); m.textContent = 'Copy the code shown in the box.'; } });
  on('#rst', () => { const m = document.getElementById('bmsg'); try { const d = JSON.parse(decodeURIComponent(escape(atob(document.getElementById('rs').value.trim())))); if (!d.srs) throw 0; S = Object.assign(fresh(), d); save(); m.textContent = 'Restored.'; } catch(e){ m.textContent = 'That code is not valid.'; } });
  let armed = false;
  on('#reset', e => { if (!armed){ armed = true; e.target.textContent = 'Tap again to confirm'; return; } S = fresh(); save(); home(); });
}

/* ---------------- boot ---------------- */
window.__dbg = { setLevel, S: () => S, UNITS: () => UNITS, save, cur: () => session && session.steps[session.i], now: () => now(), finishNow: () => { if (session){ session.i = session.steps.length; render(); } } };
fetch('data.json').then(r => r.json()).then(d => { prep(d); home(); }).catch(() => { $app.innerHTML = '<div class="boot"><div class="mark">Pronto</div><p>Could not load the course. Please reload.</p></div>'; });
}
