'use strict';
{
const $ = s => document.querySelector(s);
const app = $('#app');
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY = 'falaai.v1';
const VOZ = {m: 'Michael', h: 'Heart'};
const DIAS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
const dayNum = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const today = () => dayNum(new Date());

/* ---------- estado salvo ---------- */
const blank = () => ({v: 1, srs: {}, custom: [], gone: {}, days: {}, cfgAt: 0, cfg: {voz: 'alternar', novos: 10, meta: 30}});
const fix = raw => { const b = blank(); return {...b, ...raw, cfg: {...b.cfg, ...(raw.cfg || {})}}; };
let S;
try { const raw = JSON.parse(localStorage.getItem(KEY) || 'null'); S = raw ? fix(raw) : blank(); } catch { S = blank(); }
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); }
  catch { toast('Não consegui salvar o progresso neste navegador.'); }
}
const dayOf = n => S.days[n] || {sec: 0, novos: 0, frases: 0};
const day = () => S.days[today()] || (S.days[today()] = {sec: 0, novos: 0, frases: 0});
const DEV = Sync.aparelho();
function conta1(k) { // soma no total do dia e no contador deste aparelho
  const d = day(), m = (d.by ||= {})[DEV] ||= {sec: 0, novos: 0};
  d[k] = (d[k] || 0) + 1; m[k] = (m[k] || 0) + 1;
  return d;
}

let DECK = [], sess = null, view = 'home', rate = 1, installEvt = null;
const allCards = () => DECK.concat(S.custom);

/* ---------- comparar frases (ditado) ---------- */
const MAP = {
  "i'm": 'i am', "you're": 'you are', "we're": 'we are', "they're": 'they are', "he's": 'he is', "she's": 'she is',
  "it's": 'it is', "that's": 'that is', "what's": 'what is', "there's": 'there is', "i've": 'i have', "you've": 'you have',
  "we've": 'we have', "they've": 'they have', "i'd": 'i would', "you'd": 'you would', "i'll": 'i will', "you'll": 'you will',
  "we'll": 'we will', "don't": 'do not', "doesn't": 'does not', "didn't": 'did not', "isn't": 'is not', "aren't": 'are not',
  "wasn't": 'was not', "weren't": 'were not', "can't": 'cannot', "couldn't": 'could not', "won't": 'will not',
  "wouldn't": 'would not', "shouldn't": 'should not', "haven't": 'have not', "hasn't": 'has not', "let's": 'let us',
  im: 'i am', youre: 'you are', dont: 'do not', doesnt: 'does not', didnt: 'did not', isnt: 'is not', cant: 'cannot',
  ive: 'i have', thats: 'that is', whats: 'what is', wouldnt: 'would not', couldnt: 'could not', wasnt: 'was not',
  gonna: 'going to', wanna: 'want to', gotta: 'got to', lemme: 'let me', gimme: 'give me', kinda: 'kind of',
  sorta: 'sort of', didja: 'did you', whatcha: 'what are you', dunno: 'do not know', cause: 'because', okay: 'ok',
  'can not': 'cannot'
};
const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = ',,twenty,thirty,forty,fifty,sixty,seventy,eighty,ninety'.split(',');
const numWords = n => n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? ' ' + ONES[n % 10] : '') : String(n);
// Cada palavra escrita vira uma ou mais palavras "normais" (doesn't -> does not, 30 -> thirty).
// own[k] diz de qual palavra escrita veio a palavra normal k, para marcar a palavra original na tela.
function normWord(x) {
  return x.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[^a-z0-9' ]+/g, ' ').split(/\s+/)
    .map(y => y.replace(/^'+|'+$/g, '')).filter(Boolean)
    .flatMap(y => MAP[y] ? MAP[y].split(' ') : /^\d+$/.test(y) ? numWords(+y).split(' ') : [y]);
}
function tok(text) {
  const words = String(text).split(/\s+/).filter(Boolean), flat = [], own = [];
  words.forEach((w, i) => normWord(w).forEach(t => { flat.push(t); own.push(i); }));
  for (let i = 0; i + 2 < flat.length; i++) if (flat[i] === 'what' && flat[i + 1] === 'have' && flat[i + 2] === 'you') flat[i + 1] = 'are';
  return {words, flat, own};
}
const norm = t => tok(t).flat;
// maior sequência em comum: okA/okB dizem quais palavras de cada lado batem
function lcs(a, b) {
  const n = a.length, m = b.length, L = Array.from({length: n + 1}, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const okA = new Array(n).fill(false), okB = new Array(m).fill(false);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { okA[i++] = okB[j++] = true; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++; else j++;
  }
  return {okA, okB, ok: L[0][0], total: n};
}
// palavra original marcada se alguma parte dela não bateu
function marked(T, okFlat, cls) {
  const bad = new Set(T.own.filter((_, k) => !okFlat[k]));
  return T.words.map((w, i) => bad.has(i) ? `<mark class="${cls}">${esc(w)}</mark>` : esc(w)).join(' ');
}

/* ---------- repetição espaçada (estilo Anki) ---------- */
function next(st, g) {
  const s = {ivl: 0, ease: 2.5, reps: 0, lapses: 0, ...st};
  if (g === 0) { s.ivl = 0; s.ease = Math.max(1.3, s.ease - 0.2); s.lapses++; s.reps = 0; }
  else if (g === 1) { s.ivl = s.reps ? Math.max(1, Math.round(s.ivl * 1.2)) : 1; s.ease = Math.max(1.3, s.ease - 0.15); s.reps++; }
  else if (g === 2) { s.ivl = s.reps === 0 ? 1 : s.reps === 1 ? 3 : Math.max(s.ivl + 1, Math.round(s.ivl * s.ease)); s.reps++; }
  else { s.ivl = s.reps === 0 ? 4 : Math.max(s.ivl + 2, Math.round(s.ivl * s.ease * 1.3)); s.ease += 0.15; s.reps++; }
  s.due = today() + s.ivl;
  return s;
}
function fmtIvl(d) {
  if (d < 30) return d === 0 ? 'de novo' : d === 1 ? 'amanhã' : `${d} dias`;
  const ano = d >= 365, n = ano ? Math.round(d / 36.5) / 10 : Math.round(d / 30);
  return `${String(n).replace('.', ',')} ${ano ? (n < 2 ? 'ano' : 'anos') : n < 2 ? 'mês' : 'meses'}`;
}

/* ---------- sequência e semana ---------- */
// além do tempo, o dia precisa de um mínimo de frases diferentes: 5 min pedem 2, 30 min pedem 5
const REGRA = dayNum(new Date(2027, 0, 2)); // antes desta data não havia a contagem: vale só o tempo
const minFrases = min => Math.max(2, Math.round(min / 6));
const plural = n => `${n} ${n === 1 ? 'frase' : 'frases'}`;
const faltam = n => `${n === 1 ? 'Falta' : 'Faltam'} ${plural(n)}`;
function faltaFrases(min, n = today()) {
  const f = dayOf(n).frases;
  return n < REGRA || f === undefined ? 0 : Math.max(0, minFrases(min) - f);
}
const valeu = (min, n = today()) => dayOf(n).sec >= min * 60 && !faltaFrases(min, n);
const metaOk = n => valeu(S.cfg.meta, n);
function oQueFalta() { // primeiro para a sequência; depois, se o tempo da meta já foi, para a meta
  const {sec} = dayOf(today()), m = Math.ceil(Math.max(0, 300 - sec) / 60), f = faltaFrases(5), fm = faltaFrases(S.cfg.meta);
  if (m) return `${m === 1 ? 'Falta' : 'Faltam'} ${m} min${f ? ' e ' + plural(f) : ''} para garantir a sequência de hoje.`;
  if (f) return `${faltam(f)} para garantir a sequência de hoje.`;
  return fm && sec >= S.cfg.meta * 60 ? `${faltam(fm)} para bater a meta.` : '';
}
function streak() {
  let n = today(), k = 0;
  if (!valeu(5, n)) n--;
  while (valeu(5, n)) { k++; n--; }
  return k;
}
function week() {
  const t = today(), start = t - (new Date().getDay() + 6) % 7;
  return DIAS.map((l, i) => ({l, n: start + i, full: metaOk(start + i), half: valeu(5, start + i)}));
}
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

/* ---------- áudio e gravação ---------- */
const player = new Audio(), mine = new Audio();
let rec = null, recUrl = null;
function stopAudio() { player.pause(); mine.pause(); speechSynthesis?.cancel(); }
function play(card, voice, onend) {
  stopAudio();
  if (voice === 'tts') {
    const u = new SpeechSynthesisUtterance(card.en);
    u.lang = 'en-US'; u.rate = rate * 0.95; u.onend = onend || null;
    speechSynthesis.speak(u);
    return;
  }
  player.src = `audio/${card.id}_${voice}.mp3`;
  player.defaultPlaybackRate = player.playbackRate = rate;
  player.onended = onend || null;
  player.play().catch(e => { if (e.name !== 'AbortError') toast('Toque no ▶ para ouvir.'); }); // AbortError: trocou de áudio antes de carregar
}
async function toggleRec() {
  if (rec) { rec.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Este navegador não grava áudio. Use o Chrome.');
  const c0 = sess?.card, f0 = sess?.phase;
  try {
    stopAudio();
    const stream = await navigator.mediaDevices.getUserMedia({audio: true});
    if (!sess || sess.card !== c0 || sess.phase !== f0) return stream.getTracks().forEach(t => t.stop()); // mudou de tela enquanto pedia permissão
    const chunks = [], r = new MediaRecorder(stream);
    r.ondataavailable = e => chunks.push(e.data);
    r.onstop = () => {
      stream.getTracks().forEach(t => t.stop());
      if (recUrl) URL.revokeObjectURL(recUrl);
      recUrl = URL.createObjectURL(new Blob(chunks, {type: r.mimeType}));
      rec = null; recUI();
      if (sess?.phase === 'falar') toast('Gravado! Agora veja a resposta.'); // tocar o original aqui entregaria a resposta
      else compare();
    };
    r.start(); rec = r; recUI();
  } catch { toast('Sem acesso ao microfone. Libere a permissão do microfone para este site no Chrome.'); }
}
function compare() {
  if (!recUrl || !sess?.card) return;
  play(sess.card, sess.voice, () => { mine.src = recUrl; mine.play().catch(() => {}); });
}
function recUI() {
  const b = $('#recbtn'), c = $('#cmp');
  if (b) { b.textContent = rec ? '■ Parar' : recUrl ? '● Gravar de novo' : '● Gravar'; b.classList.toggle('on', !!rec); }
  if (c) c.disabled = !recUrl;
}
function clearRec() { if (rec) { rec.onstop = null; rec.stop(); rec.stream.getTracks().forEach(t => t.stop()); rec = null; } if (recUrl) URL.revokeObjectURL(recUrl); recUrl = null; }

/* ---------- sessão ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function startSession(mode) {
  const t = today(), cards = allCards(), limit = mode === 'dificil' ? 300 : 0;
  let q = cards.filter(c => S.srs[c.id] && S.srs[c.id].due <= t).sort((a, b) => S.srs[a.id].due - S.srs[b.id].due);
  // novas antes das revisões; importadas e baralho mais recente na frente
  const recente = c => c.audio ? c.b || 0 : Infinity;
  if (mode === 'normal') q = cards.filter(c => !S.srs[c.id]).sort((a, b) => recente(b) === recente(a) ? 0 : recente(b) - recente(a))
    .slice(0, Math.max(0, S.cfg.novos - day().novos)).concat(q);
  if (!q.length) {
    q = shuffle(cards.filter(c => S.srs[c.id])).slice(0, 15);
    if (!q.length) return toast('Ainda não há frases estudadas. Comece pela sessão normal.');
    if (mode !== 'extra') toast(mode === 'dificil' ? 'Nenhuma revisão vencida: treino livre com frases que você já viu.' : 'Tudo em dia! Treino livre com frases que você já viu.');
    mode = 'extra';
  }
  sess = {mode, limit, sec: 0, queue: q.map(c => c.id), total: q.length, done: 0, card: null, vistas: new Set(), bateu: metaOk() ? today() : 0};
  if (history.state?.s !== 1) history.pushState({s: 1}, '');
  nextCard();
}
function nextCard() {
  clearRec(); stopAudio(); rate = 1; // velocidade lenta vale só para o shadowing da frase atual
  const cinco = sess.limit && sess.sec >= sess.limit, f5 = minFrases(5) - sess.vistas.size, fm = faltaFrases(S.cfg.meta);
  if (sess.stop || cinco && f5 <= 0 || sess.bateu !== today() && metaOk()) sess.queue = []; // bateu a meta ou os 5 min: o resto fica para depois
  else if (cinco) toast(`${faltam(f5)} para fechar os 5 minutos.`);
  else if (fm && dayOf(today()).sec >= S.cfg.meta * 60) toast(`${faltam(fm)} para bater a meta.`);
  const id = sess.queue.shift();
  const card = id && allCards().find(c => c.id === id);
  if (!card) { sess.card = null; save(); render(); syncEm(1); return; }
  const v = S.cfg.voz;
  const st = S.srs[card.id];
  // frase já firme (2+ acertos seguidos, 3+ dias): uma revisão sim, outra não, é falar antes de ver
  sess.fala = !sess.quieto && !!card.pt && !!st && st.reps >= 2 && st.ivl >= 3 && st.reps % 2 === 0;
  sess.card = card; sess.phase = sess.fala ? 'falar' : 'ouvir'; sess.res = null; sess.naosei = sess.hide = false;
  sess.voice = !card.audio ? 'tts' : v === 'm' || v === 'h' ? v : S.srs[card.id] && Math.random() < 0.4 ? 'h' : 'm';
  abrir();
}
function abrir() {
  render(); window.scrollTo(0, 0);
  if (sess.phase !== 'ouvir') return;
  play(sess.card, sess.voice);
  setTimeout(() => $('#typed')?.focus({preventScroll: true}), 50);
}
function irPara(fase) {
  stopAudio();
  if (rec) clearRec();
  sess.phase = fase; render(); window.scrollTo(0, 0);
}
function answer(naosei) { // falar antes de ver: mostra a resposta e toca o original (e a gravação, se houver)
  if (naosei) clearRec();
  sess.naosei = naosei; sess.phase = 'shadow';
  $('#toast').classList.remove('show');
  render(); window.scrollTo(0, 0);
  if (rec) rec.stop(); else if (recUrl) compare(); else play(sess.card, sess.voice);
}
function check(skip) {
  const typed = skip ? '' : ($('#typed')?.value || '').trim();
  if (!skip && !typed) return toast('Digite o que ouviu, ou toque em "Não sei".');
  if (skip) sess.res = null;
  else {
    const E = tok(sess.card.en), T = tok(typed), d = lcs(E.flat, T.flat);
    sess.res = {ok: d.ok, total: d.total, extra: d.okB.some(x => !x), miss: d.okA.some(x => !x),
      yours: marked(T, d.okB, 'bad'), right: marked(E, d.okA, 'hl')};
  }
  sess.phase = 'conf';
  render();
  window.scrollTo(0, 0);
}
// a mesma frase só conta uma vez por dia
const inedita = id => !sess.vistas.has(id) && !(S.srs[id]?.at && dayNum(new Date(S.srs[id].at)) === today());
function rateCard(g) {
  const c = sess.card, prev = S.srs[c.id];
  if (inedita(c.id)) { conta1('frases'); if (sess.mode === 'extra') { save(); syncEm(20); } }
  sess.vistas.add(c.id);
  if (sess.mode !== 'extra') { if (!prev) conta1('novos'); S.srs[c.id] = {...next(prev, g), at: Date.now()}; save(); syncEm(20); }
  sess.done++;
  if (g === 0) sess.queue.push(c.id);
  nextCard();
}
function endSession() { clearRec(); stopAudio(); sess = null; save(); view = 'home'; render(); syncEm(1); }

// o relógio pausa após 1 min sem tocar, digitar, ouvir ou gravar
let ult = Date.now(), parado = false;
const mexeu = () => { ult = Date.now(); };
['pointerdown', 'keydown', 'input', 'scroll'].forEach(ev => addEventListener(ev, mexeu, {passive: true, capture: true}));
setInterval(() => {
  if (!sess?.card || document.visibilityState !== 'visible') return;
  if (rec || !player.paused || !mine.paused || window.speechSynthesis?.speaking) mexeu();
  const p = Date.now() - ult > 60000;
  if (p !== parado) {
    parado = p; $('#clock')?.classList.toggle('pausa', p);
    if (p) toast('Relógio pausado. Toque na tela para continuar.');
  }
  if (p) return;
  const d = conta1('sec'); sess.sec++;
  if (sess.limit && sess.sec === sess.limit) toast(`5 minutos feitos! ${new Set(sess.vistas).add(sess.card.id).size >= minFrases(5) ? 'Termine só esta frase.' : 'Termine esta e faça mais 1 frase.'}`);
  if (d.sec === S.cfg.meta * 60) {
    const f = faltaFrases(S.cfg.meta), b = $('#fim');
    toast(!f ? `Meta de ${S.cfg.meta} min batida! 🎉 Termine só esta frase.`
      : `${S.cfg.meta} min feitos! ${f === 1 && inedita(sess.card.id) ? 'Termine esta frase' : faltam(f)} para bater a meta.`);
    if (b) b.hidden = !!f;
  }
  if (d.sec % 10 === 0) save();
  const el = $('#clock'), {txt, pct} = tempo();
  if (el) { el.textContent = txt; $('#barra').style.width = pct + '%'; }
}, 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { save(); sync(); } else { mexeu(); if (Date.now() - syncAt > 60000) sync(); } });
addEventListener('online', () => sync());

/* ---------- telas ---------- */
function homeView() {
  const t = today(), d = dayOf(t), meta = S.cfg.meta * 60, cards = allCards();
  const due = cards.filter(c => S.srs[c.id] && S.srs[c.id].due <= t).length;
  const novas = Math.min(cards.filter(c => !S.srs[c.id]).length, Math.max(0, S.cfg.novos - d.novos));
  const R = 54, C = 2 * Math.PI * R, p = Math.min(1, d.sec / meta), st = streak(), wk = week();
  return `
  <div class="top-title"><b>Fala Aí</b></div>
  <section class="hero" aria-label="${Math.floor(d.sec / 60)} de ${S.cfg.meta} minutos hoje">
    <svg class="ring" viewBox="0 0 128 128" aria-hidden="true"><circle cx="64" cy="64" r="${R}" class="track"/>
    <circle cx="64" cy="64" r="${R}" class="fill" opacity="${p > 0 ? 1 : 0}" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - p)}"/></svg>
    <div class="ringtxt"><b>${Math.floor(d.sec / 60)}</b><span>de ${S.cfg.meta} min hoje</span></div>
  </section>
  <p class="streak"><b>${st}</b> ${st === 1 ? 'dia seguido' : 'dias seguidos'}</p>
  ${d.sec >= 300 && oQueFalta() ? `<p class="center"><b>${oQueFalta()}</b></p>` : ''}
  <div class="week">${wk.map(x => `<div class="wd ${x.full ? 'full' : x.half ? 'half' : ''} ${x.n === t ? 'today' : ''}"><i></i><span>${x.l}</span></div>`).join('')}</div>
  <p class="muted center">${wk.filter(x => x.full).length} de 5 dias com ${S.cfg.meta} min nesta semana</p>
  <div class="counts"><div><b>${due}</b><span>para revisar</span></div><div><b>${novas}</b><span>frases novas hoje</span></div></div>
  <button class="btn pri big" data-act="start" data-mode="normal">Começar sessão</button>
  <button class="btn" data-act="start" data-mode="dificil">Dia difícil · 5 min<small>Só revisões vencidas. Mantém a sequência.</small></button>
  ${Sync.conta() ? '' : '<button class="btn ghost" data-act="go" data-v="ajustes">Entrar na conta ou criar uma</button>'}
  ${installEvt ? '<button class="btn ghost" data-act="install">Instalar na tela inicial</button>' : ''}`;
}
// relógio e barrinha contam a mesma coisa: os 5 min do dia difícil ou a meta do dia
function tempo() {
  const [s, max] = sess.limit ? [sess.sec, sess.limit] : [dayOf(today()).sec, S.cfg.meta * 60];
  return {txt: clock(s), pct: (100 * Math.min(1, s / max)).toFixed(2)};
}
function topBar() {
  const {txt, pct} = tempo();
  return `<div class="top"><button class="icon" data-act="exit" aria-label="Sair da sessão">✕</button>
    <div class="bar" aria-hidden="true"><i id="barra" style="width:${pct}%"></i></div><span class="clock ${parado ? 'pausa' : ''}" id="clock">${txt}</span></div>`;
}
function chips(c) {
  const modo = sess.mode === 'dificil' ? 'Dia difícil' : sess.mode === 'extra' ? 'Treino livre' : '';
  return `<p class="chips"><span>${esc(c.tema)}</span>${c.foco ? `<span>Foco: ${esc(c.foco)}</span>` : ''}${!S.srs[c.id] ? '<span class="new">Nova</span>' : ''}${modo ? `<span>${modo}</span>` : ''}</p>`;
}
function playRow(big) {
  const c = sess.card;
  return `<div class="playrow"><button class="play ${big ? '' : 'sm'}" data-act="play" aria-label="Ouvir a frase">▶</button>
    ${sess.phase !== 'shadow' ? '' : [0.75, 0.5].map(v => `<button class="pill ${rate === v ? 'on' : ''}" data-act="slow" data-v="${v}" aria-pressed="${rate === v}">${String(v).replace('.', ',')}x</button>`).join('')}
    ${c.audio ? `<button class="pill" data-act="voice">Voz: ${VOZ[sess.voice]}</button>` : '<span class="muted">voz do celular</span>'}</div>`;
}
/* uma tarefa por tela: ouvir -> conf -> shadow -> nota, ou falar -> shadow -> nota */
function passo(corpo, pe, cls = '') {
  return `<div class="step ${cls}">${topBar()}${chips(sess.card)}${corpo}<div class="foot">${pe}
    <button class="btn" id="fim" data-act="finish" ${metaOk() ? '' : 'hidden'}>Concluir por hoje</button></div></div>`;
}
function nivel() { // resultado do ditado e nota sugerida
  const r = sess.res, pct = r ? Math.round(100 * r.ok / Math.max(1, r.total)) : null;
  const perfect = pct === 100 && !r.extra;
  const [cls, label] = pct === null ? ['', 'Veja a frase e ouça de novo'] : perfect ? ['good', 'Perfeito!'] : pct >= 80 ? ['mid', `Quase! ${pct}%`] : ['low', `${pct}% certo`];
  return {r, pct, perfect, cls, label, sug: sess.naosei ? 0 : pct === null ? -1 : perfect ? 2 : pct >= 80 ? 1 : 0};
}
const TELA = {
  // sem "pé" fixo: o botão fica logo abaixo da caixa para não sumir atrás do teclado
  ouvir: () => passo(`<h2 class="q">Ouça e digite o que entendeu</h2>${playRow(true)}
    <textarea id="typed" rows="3" placeholder="Digite em inglês…" autocapitalize="off" autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="done"></textarea>`,
    `<button class="btn pri" data-act="check">Conferir</button>
    <button class="btn ghost" data-act="skip">Não sei / só ouvir</button>`, 'livre'),
  falar: c => passo(`<h2 class="q">Como se diz isso em inglês?</h2>
    <p class="en">${esc(c.pt)}</p>
    <p class="muted">Fale em voz alta antes de ver. Não precisa ser igual palavra por palavra: vale o sentido.</p>
    <div class="playrow"><button class="rec" id="recbtn" data-act="rec">● Gravar</button><span class="muted">Opcional</span></div>
    <button class="linkbtn" data-act="quiet">Não posso falar agora</button>`,
    `<button class="btn pri" data-act="answer">Já falei, ver resposta</button>
    <button class="btn ghost" data-act="answer" data-n="1">Não sei</button>`),
  conf: c => {
    const {r, perfect, cls, label} = nivel();
    return passo(`<div class="result ${cls}"><b>${label}</b>
      ${r && !perfect ? `<p class="lbl">Você escreveu</p><p class="yours">${r.yours}</p>` : ''}</div>
    <p class="lbl">Frase certa</p>
    <p class="en">${r ? r.right : esc(c.en)}</p>
    ${r && r.miss ? '<p class="legend">Em destaque: o que faltou ou saiu diferente.</p>' : ''}
    ${playRow(false)}
    ${c.pt ? `<div class="mean"><h3>O que essa frase quer dizer?</h3>
    <p>Diga a tradução em voz alta ou pense nela. Depois confira.</p></div>` : ''}`,
    `<button class="btn pri" data-act="step" data-p="shadow">${c.pt ? 'Ver tradução' : 'Continuar'}</button>`);
  },
  shadow: c => passo(`<p class="en ${sess.hide ? 'oculto' : ''}">${sess.hide ? 'Texto escondido: repita só de ouvido.' : esc(c.en)}</p>
    ${c.pt ? `<div class="mean"><p class="lbl">${sess.fala ? 'Você falou algo com esse sentido?' : 'Tradução: era isso que você pensou?'}</p><p class="pt">${esc(c.pt)}</p></div>` : ''}
    <h3>Shadowing: repita em voz alta</h3>${playRow(false)}
    <div class="playrow"><button class="rec" id="recbtn" data-act="rec">● Gravar</button>
      <button class="pill" id="cmp" data-act="compare" disabled>Comparar</button></div>
    <div class="links"><button class="linkbtn" data-act="hide">${sess.hide ? 'Mostrar texto' : 'Esconder texto'}</button>
      <button class="linkbtn" data-act="guide">Como fazer shadowing?</button></div>`,
    `<button class="btn pri" data-act="step" data-p="nota">Continuar</button>`),
  nota: c => {
    const {pct, sug} = nivel();
    return passo(`<h2 class="q">Como foi?</h2>
    <p class="en">${esc(c.en)}</p>${c.pt ? `<p class="pt">${esc(c.pt)}</p>` : ''}
    <p class="muted">Pense em como você se saiu <b>antes</b> de ver a resposta${pct === null ? '' : ` (ditado: ${pct}%)`}.</p>
    <button class="linkbtn" data-act="step" data-p="shadow">Treinar mais uma vez</button>`,
    `<div class="rate">${['Errei', 'Difícil', 'Bom', 'Fácil'].map((l, g) => `<button class="r r${g} ${g === sug ? 'sug' : ''}" data-act="rate" data-g="${g}">${l}<small>${sess.mode === 'extra' ? (g ? '' : 'repete') : fmtIvl(next(S.srs[c.id], g).ivl)}</small></button>`).join('')}</div>`);
  }
};
const cardView = () => TELA[sess.phase](sess.card);
function doneView() {
  const t = today(), sec = dayOf(t).sec, falta = oQueFalta();
  const resta = allCards().filter(c => S.srs[c.id] && S.srs[c.id].due <= t).length;
  const bateu = metaOk();
  const mais = !resta ? ['extra', 'Continuar: treino livre'] : sess.limit ? ['dificil', 'Fazer mais 5 min'] : ['normal', 'Continuar estudando'];
  return `<div class="done"><b>✓</b><h2>${bateu ? 'Meta batida!' : 'Sessão concluída!'}</h2>
    <p>${sess.done} ${sess.done === 1 ? 'cartão' : 'cartões'} · ${Math.floor(sec / 60)} min hoje</p>
    ${falta ? `<p>${falta}</p>` : ''}
    ${resta ? `<p class="muted">${resta === 1 ? 'Ficou 1 revisão' : `Ficaram ${resta} revisões`} para depois.${falta ? '' : ' Pode parar por aqui.'}</p>` : ''}</div>
    <button class="btn pri" data-act="exit">Voltar ao início</button>
    <button class="btn" data-act="start" data-mode="${mais[0]}">${mais[1]}</button>`;
}
function status(c) {
  const s = S.srs[c.id], d = s && s.due - today();
  return !s ? ['', 'Nova'] : d <= 0 ? ['hoje', 'Revisar hoje'] : ['', d === 1 ? 'Amanhã' : `Em ${fmtIvl(d)}`];
}
function listHTML(q) {
  const k = norm(q).join(' ');
  const cards = allCards().filter(c => !k || norm(c.en + ' ' + c.pt).join(' ').includes(k));
  if (!cards.length) return '<p class="muted">Nenhuma frase encontrada.</p>';
  return `<ul class="list">${cards.map(c => { const [cl, tx] = status(c); return `<li><div><div class="e">${esc(c.en)}</div><div class="p">${esc(c.pt || '')}</div>
    ${c.audio ? '' : `<button class="del" data-act="del" data-id="${esc(c.id)}">Remover</button>`}</div><span class="tag ${cl}">${tx}</span></li>`; }).join('')}</ul>`;
}
function frasesView() {
  return `<h2>Frases</h2>
  <details><summary>Importar frases</summary>
    <p class="muted">Uma por linha, no formato <b>inglês | português</b>. Elas usam a voz do celular até você gerar o áudio natural no PC.</p>
    <textarea id="imp" rows="6" placeholder="I'm gonna call you later. | Vou te ligar mais tarde." autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>
    <button class="btn pri" data-act="import">Importar</button></details>
  <input id="search" type="search" placeholder="Buscar frase…" aria-label="Buscar frase">
  <p class="muted">${allCards().length} frases · ${allCards().filter(c => S.srs[c.id]).length} já estudadas</p>
  <div id="list">${listHTML('')}</div>`;
}
function contaView() {
  const c = Sync.conta();
  return c ? `<h3>Conta</h3>
  <p>Conectado como <b>${esc(c.nick)}</b></p>
  <p class="muted" id="syncinfo">${esc(syncTxt)}</p>
  <button class="btn" data-act="sync">Sincronizar agora</button>
  <button class="btn ghost" data-act="logout">Sair da conta</button>`
  : `<h3>Conta</h3>
  <p class="muted">Entre com o mesmo nick em cada aparelho para continuar de onde parou. O progresso que já está aqui vai junto.</p>
  <form id="conta">
    <label class="f">Nick<input id="nick" name="username" autocomplete="username" autocapitalize="off" autocorrect="off" spellcheck="false" maxlength="20" required></label>
    <label class="f">Senha<input id="senha" name="password" type="password" autocomplete="current-password" minlength="6" required></label>
    <label class="ver"><input type="checkbox" id="versenha"> Mostrar senha</label>
    <p class="err" id="contaerr" role="alert"></p>
    <button class="btn pri" value="entrar">Entrar</button>
    <button class="btn" value="criar">Criar conta</button>
  </form>
  <p class="muted">Anote a senha: não dá para recuperar. Use uma só para este app.</p>`;
}
function ajustesView() {
  const opt = (vals, cur, fmt) => vals.map(([v, l]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${l}</option>`).join('');
  return `<h2>Ajustes</h2>
  ${contaView()}
  <h3>Treino</h3>
  <label class="f">Voz <span class="muted">(alternar: Michael nas frases novas, às vezes Heart nas revisões)</span><select id="cfg-voz">${opt([['alternar', 'Alternar Michael e Heart'], ['m', 'Só Michael'], ['h', 'Só Heart']], S.cfg.voz)}</select></label>
  <label class="f">Frases novas por dia<select id="cfg-novos">${opt([5, 10, 15, 20].map(n => [n, n]), S.cfg.novos)}</select></label>
  <label class="f">Meta diária<select id="cfg-meta">${opt([15, 20, 30, 45, 60].map(n => [n, `${n} min e ${minFrases(n)} frases`]), S.cfg.meta)}</select></label>
  <h3>Backup</h3>
  <p class="muted">${Sync.conta() ? 'Seu progresso já fica guardado na sua conta. O backup é uma cópia extra.' : 'Sem conta, seu progresso fica salvo só neste aparelho. Baixe um backup de vez em quando, principalmente antes de limpar dados do Chrome.'}</p>
  <button class="btn" data-act="export">Baixar backup</button>
  <label class="btn">Restaurar backup<input type="file" id="restore" accept=".json,application/json" hidden></label>`;
}
/* ---------- guia ---------- */
const SHADOW = `<h3>Shadowing: falar junto com o áudio</h3>
  <p>É falar <b>ao mesmo tempo</b> que o áudio, como uma sombra. Treina a boca a acompanhar o ritmo real e coloca frases prontas no automático.</p>
  <ol>
    <li><b>Ouça uma vez</b> lendo o texto. Repare onde a voz sobe e onde ela “corre”.</li>
    <li><b>Murmure junto (2x):</b> toque ▶ e acompanhe baixinho a melodia, mesmo sem acertar as palavras.</li>
    <li><b>Fale junto em voz alta (2 a 3x):</b> colado na voz. Ficou para trás? Não pare: pule e alcance. Rápido demais? Use <b>0,75x</b> ou <b>0,5x</b> e depois volte ao normal (toque de novo no botão). A próxima frase sempre começa na velocidade normal.</li>
    <li><b>Sem ler:</b> toque em <b>Esconder texto</b> e acompanhe só de ouvido. Depois fale sozinho, imitando o mesmo ritmo.</li>
    <li><b>Grave e compare</b> (● Gravar → Comparar).</li>
  </ol>
  <h3>Ao comparar, ouça UMA coisa por vez</h3>
  <ul>
    <li><b>Ritmo:</b> o inglês corre nas palavras pequenas (to, a, the, you) e pesa nas importantes: let·ting <b>GO</b> doesn't <b>MEAN</b> you <b>STOP</b>…</li>
    <li><b>Finais:</b> você falou o <b>-s</b> (starts) e o <b>-ed</b> (created)?</li>
    <li><b>Palavras grudadas:</b> want to → “wanna”, what are you → “whatcha”, it is → “it's”.</li>
  </ul>
  <p class="muted">Sotaque não importa: o objetivo é ser entendido e ter o ritmo certo.</p>
  <h3>Dicas</h3>
  <ul>
    <li><b>Copie a música</b>, não só as palavras. Exagere a entonação, como um ator.</li>
    <li>Frase longa? Treine <b>só a primeira metade</b> até sair bem.</li>
    <li><b>Fale com voz de verdade.</b> Ler só com os olhos não treina a boca.</li>
    <li><b>2 a 3 min por frase.</b> Numa sessão de 30 min: shadowing completo em 5 ou 6 frases, passada rápida nas outras.</li>
  </ul>`;
function guiaView() {
  return `<h2>Guia</h2><div class="guia">
  <h3>Como é uma sessão</h3>
  <ol>
    <li><b>Ditado:</b> ouça sem ler e digite o que entendeu. Pode tocar ▶ quantas vezes quiser.</li>
    <li><b>Correção:</b> em vermelho, as palavras erradas na sua frase; em destaque na frase certa, o que faltou ou saiu diferente.</li>
    <li><b>Significado:</b> lembre a tradução antes de tocar em “Ver tradução”. Se você entendeu errado, marque <b>Errei</b> ou <b>Difícil</b>, mesmo que tenha escrito tudo certo.</li>
    <li><b>Shadowing:</b> repita junto com o áudio (veja abaixo).</li>
    <li><b>Como foi?</b> Sua nota decide quando a frase volta.</li>
  </ol>
  <p class="muted">As frases novas vêm primeiro; as revisões vêm depois.</p>
  <h3>Falar antes de ver</h3>
  <p>Quando uma frase já está firme, em algumas revisões o app mostra só o português. <b>Fale em inglês primeiro</b> e depois veja a resposta. Gravar é opcional. Não precisa ser igual: vale se tem o mesmo sentido e o inglês está certo.</p>
  <p class="muted">Está num lugar onde não dá para falar? Toque em “Não posso falar agora” e a sessão continua só com ditado.</p>
  <h3>As notas</h3>
  <ul>
    <li><b>Errei:</b> volta ainda nesta sessão.</li>
    <li><b>Difícil:</b> lembrou só uma parte ou sofreu. Volta logo.</li>
    <li><b>Bom:</b> acertou com algum esforço. Frase nova volta amanhã; depois, o tempo vai aumentando.</li>
    <li><b>Fácil:</b> saiu natural. Demora mais para voltar.</li>
  </ul>
  <p class="muted">Seja honesto: marcar “Bom” sem saber faz a frase sumir antes da hora.</p>
  ${SHADOW}
  <h3>Meta e dias difíceis</h3>
  <ul>
    <li><b>Meta:</b> 30 min e pelo menos <b>5 frases</b>, em 5 dos 7 dias da semana (bolinhas cheias na tela inicial).</li>
    <li><b>Dia difícil:</b> 5 min e pelo menos <b>2 frases</b>, só com revisões vencidas. Mantém a sequência, mas não conta como meta.</li>
    <li><b>O que conta como frase:</b> ir até a nota em “Como foi?”. Repetir a mesma frase no mesmo dia não conta de novo.</li>
    <li><b>Relógio:</b> pausa sozinho depois de 1 minuto parado e volta quando você toca na tela.</li>
  </ul>
  <h3>Frases novas</h3>
  <p>Mande as frases para o Claude no formato <b>inglês | português</b> para ganharem voz natural. Ou importe em <b>Frases</b> (usam a voz do celular até lá).</p>
  </div>`;
}
function showGuide() {
  const d = $('#dialog');
  d.innerHTML = `<div class="box guia" role="dialog" aria-modal="true" aria-label="Como fazer shadowing">${SHADOW}
    <button class="btn pri" data-close>Entendi</button></div>`;
  d.hidden = false;
  d.onclick = e => { if (e.target === d || e.target.closest('[data-close]')) d.hidden = true; };
}
function render() {
  document.body.classList.toggle('insess', !!sess);
  app.innerHTML = sess ? (sess.card ? cardView() : doneView()) : view === 'frases' ? frasesView() : view === 'ajustes' ? ajustesView() : view === 'guia' ? guiaView() : homeView();
  document.querySelectorAll('#nav button').forEach(b => b.classList.toggle('on', !sess && b.dataset.v === view));
  if (sess?.card) recUI();
}
function redraw() { // redesenha o cartão atual sem perder o que foi digitado
  const typed = $('#typed')?.value;
  render();
  if (typed && $('#typed')) $('#typed').value = typed;
}

/* ---------- avisos e diálogo ---------- */
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); }
function ask(msg, ok) {
  return new Promise(res => {
    const d = $('#dialog');
    d.innerHTML = `<div class="box" role="dialog" aria-modal="true"><p>${esc(msg)}</p><div class="row"><button class="btn" data-r="0">Cancelar</button><button class="btn pri" data-r="1">${esc(ok)}</button></div></div>`;
    d.hidden = false;
    d.onclick = e => { const b = e.target.closest('[data-r]'); if (!b) return; d.hidden = true; res(b.dataset.r === '1'); };
  });
}

/* ---------- importar, backup ---------- */
function importCards() {
  const txt = $('#imp').value, have = new Set(allCards().map(c => norm(c.en).join(' ')));
  let n = 0, dup = 0;
  txt.split(/\r?\n/).forEach((line, i) => {
    const [en, ...pt] = line.split('|').map(s => s.trim());
    if (!en || !norm(en).length) return;
    const k = norm(en).join(' ');
    if (have.has(k)) { dup++; return; }
    have.add(k);
    S.custom.push({id: 'u' + Date.now().toString(36) + i, en, pt: pt.join(' | '), tema: 'Importadas'});
    n++;
  });
  save(); render(); syncEm(1);
  toast(n ? `${n} ${n === 1 ? 'frase importada' : 'frases importadas'}${dup ? ` (${dup} ${dup === 1 ? 'repetida ignorada' : 'repetidas ignoradas'})` : ''}.` : dup ? 'Essas frases já estão no app.' : 'Nada para importar.');
}
function mergeDeck() {
  // frase importada que depois ganhou áudio no baralho: passa o progresso para o cartão do baralho
  const by = new Map(DECK.map(c => [norm(c.en).join(' '), c]));
  S.custom = S.custom.filter(c => {
    const d = by.get(norm(c.en).join(' '));
    if (!d) return true;
    if (S.srs[c.id] && !S.srs[d.id]) S.srs[d.id] = S.srs[c.id];
    delete S.srs[c.id];
    return false;
  });
  save();
}
function exportBackup() {
  const d = new Date(), name = `fala-ai-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(S)], {type: 'application/json'}));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast('Backup salvo em Downloads.');
}
async function restoreBackup(file) {
  try {
    const raw = JSON.parse(await file.text());
    if (!raw || typeof raw.srs !== 'object' || typeof raw.days !== 'object') throw 0;
    if (!await ask(Sync.conta() ? 'Restaurar este backup? Ele será juntado com o progresso da sua conta; onde houver diferença, vale o mais recente.' : 'Restaurar este backup? O progresso atual deste aparelho será substituído.', 'Restaurar')) return;
    S = fix(raw); mergeDeck(); render(); toast('Backup restaurado.'); syncEm(1);
  } catch { toast('Esse arquivo não é um backup do Fala Aí.'); }
}

/* ---------- conta e sincronização ---------- */
let syncT = null, syncAt = 0, syncing = null, syncTxt = 'Ainda não sincronizado nesta visita.';
function syncEm(s) { // agenda; um pedido mais urgente adianta o que já estava marcado
  if (!Sync.conta()) return;
  const t = Date.now() + s * 1000;
  if (syncT && syncT.t <= t) return;
  clearTimeout(syncT?.id);
  syncT = {t, id: setTimeout(() => sync(), s * 1000)};
}
function sync() {
  if (!Sync.conta()) return Promise.resolve();
  if (syncing) { syncT = null; syncing.then(() => syncEm(1)); return syncing; }
  clearTimeout(syncT?.id); syncT = null;
  return syncing = (async () => {
    let mudou = false;
    try {
      await Sync.sincronizar(nuvem => {
        if (nuvem) {
          const antes = JSON.stringify([allDue(), S.cfg, S.days]);
          S = fix(Sync.junta(nuvem, S)); mergeDeck();
          mudou = antes !== JSON.stringify([allDue(), S.cfg, S.days]);
        }
        return S;
      });
      syncAt = Date.now();
      syncTxt = `Sincronizado às ${new Date().toLocaleTimeString('pt-BR', {hour: '2-digit', minute: '2-digit'})}.`;
    } catch (e) {
      syncTxt = e.code === 'REDE' ? 'Sem internet agora. O progresso está salvo aqui e será enviado quando a conexão voltar.' : e.code === 'LOGIN' ? e.message : 'Não consegui sincronizar agora. O progresso está salvo aqui; vou tentar de novo.';
    }
    syncing = null;
    if ($('#syncinfo')) $('#syncinfo').textContent = syncTxt;
    if (mudou && !sess && (view === 'home' || view === 'ajustes' && Sync.conta())) render();
  })();
}
const allDue = () => allCards().map(c => [c.id, S.srs[c.id]?.due]);
async function login(nova) {
  const err = $('#contaerr'), bts = document.querySelectorAll('#conta button'), nick = $('#nick').value, senha = $('#senha').value;
  err.textContent = ''; bts.forEach(b => b.disabled = true);
  try {
    const c = await Sync.entrar(nick, senha, nova), dono = Sync.dono();
    if (!nova && dono && dono.uid !== c.uid) {
      if (!await ask(`Este aparelho tem o progresso de "${dono.nick}". Ao entrar como "${c.nick}", ele sai daqui e entra o de "${c.nick}".`, 'Trocar')) return;
      S = blank(); save();
    }
    Sync.usar(c); syncTxt = 'Sincronizando…'; render();
    toast(nova ? 'Conta criada!' : `Bem-vindo de volta, ${c.nick}!`);
    await sync();
  } catch (e) { if ($('#contaerr')) $('#contaerr').textContent = e.message; }
  finally { bts.forEach(b => b.disabled = false); }
}
async function logout() {
  await sync();
  const ok = syncTxt.startsWith('Sincronizado');
  if (!await ask(ok ? 'Sair da conta neste aparelho? Seu progresso está guardado na conta.' : 'Não consegui enviar o progresso mais recente. Ele continua neste aparelho, mas só vai para a conta quando você entrar de novo aqui. Sair mesmo assim?', 'Sair')) return;
  Sync.sair(); render(); toast('Você saiu da conta.');
}

/* ---------- eventos ---------- */
const ACT = {
  go: b => { if (b.dataset.v !== view) { view = b.dataset.v; if (view !== 'home' && history.state?.s !== 1) history.pushState({s: 1}, ''); } render(); window.scrollTo(0, 0); },
  start: b => startSession(b.dataset.mode),
  exit: () => endSession(),
  finish: () => { sess.stop = true; nextCard(); },
  play: () => play(sess.card, sess.voice),
  slow: b => { rate = rate === +b.dataset.v ? 1 : +b.dataset.v; redraw(); play(sess.card, sess.voice); },
  voice: () => { sess.voice = sess.voice === 'm' ? 'h' : 'm'; redraw(); play(sess.card, sess.voice); },
  check: () => check(false),
  skip: () => check(true),
  step: b => irPara(b.dataset.p),
  answer: b => answer(!!b.dataset.n),
  quiet: () => { clearRec(); sess.quieto = true; sess.fala = false; sess.phase = 'ouvir'; abrir(); toast('Certo! Nesta sessão, só ditado.'); },
  hide: () => { sess.hide = !sess.hide; render(); },
  rec: () => toggleRec(),
  compare: () => compare(),
  rate: b => rateCard(+b.dataset.g),
  import: () => importCards(),
  del: async b => { if (!await ask('Remover esta frase e o progresso dela?', 'Remover')) return; S.custom = S.custom.filter(c => c.id !== b.dataset.id); delete S.srs[b.dataset.id]; S.gone[b.dataset.id] = Date.now(); save(); render(); syncEm(1); },
  sync: () => { $('#syncinfo').textContent = 'Sincronizando…'; sync(); },
  logout: () => logout(),
  export: () => exportBackup(),
  guide: () => showGuide(),
  install: async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; render(); }
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) ACT[b.dataset.act](b, e); });
document.addEventListener('keydown', e => { if (e.target.id === 'typed' && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); check(false); } });
document.addEventListener('input', e => { if (e.target.id === 'search') $('#list').innerHTML = listHTML(e.target.value); });
document.addEventListener('submit', e => { if (e.target.id === 'conta') { e.preventDefault(); login(e.submitter?.value === 'criar'); } });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'versenha') $('#senha').type = t.checked ? 'text' : 'password';
  if (t.id === 'restore' && t.files[0]) restoreBackup(t.files[0]);
  if (t.id.startsWith('cfg-')) { const k = t.id.slice(4); S.cfg[k] = k === 'voz' ? t.value : +t.value; S.cfgAt = Date.now(); save(); syncEm(1); toast('Ajuste salvo.'); }
});
addEventListener('popstate', () => { if (sess) endSession(); else { view = 'home'; render(); } });
addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; if (!sess && view === 'home') render(); });

/* ---------- início ---------- */
fetch('deck.json', {cache: 'no-cache'}).then(r => r.json()).then(d => {
  DECK = d.map(c => ({...c, audio: true}));
  mergeDeck(); render(); sync();
}).catch(() => { app.innerHTML = '<p class="center">Não consegui carregar as frases. Verifique a internet e abra o app de novo.</p>'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
navigator.storage?.persist?.();
}
