'use strict';
// Conta (nick e senha) e sincronização pelo Firebase, usando só a API REST.
// A chave abaixo é pública por natureza (identifica o projeto, não dá acesso):
// quem protege os dados é a regra do Firestore, em que cada conta só lê e grava users/{o próprio uid}.
const Sync = (() => {
  const API = 'AIzaSyBLuvCiGtMnXYAeGrFGY68xKWKSfBAbYLg', PROJ = 'fala-ai-ae19d';
  const DOCS = `https://firestore.googleapis.com/v1/projects/${PROJ}/databases/(default)/documents`;
  const CONTA = 'falaai.conta', DONO = 'falaai.dono', DEV = 'falaai.dev';
  const MSG = {
    EMAIL_EXISTS: 'Esse nick já existe. Se é seu, toque em Entrar; senão, escolha outro.',
    INVALID_LOGIN_CREDENTIALS: 'Nick ou senha não conferem.', EMAIL_NOT_FOUND: 'Nick ou senha não conferem.', INVALID_PASSWORD: 'Nick ou senha não conferem.',
    WEAK_PASSWORD: 'A senha precisa ter pelo menos 6 caracteres.',
    TOO_MANY_ATTEMPTS_TRY_LATER: 'Muitas tentativas. Espere alguns minutos e tente de novo.'
  };
  const erro = (code, msg) => Object.assign(new Error(msg || code), {code});

  /* ---------- juntar dois progressos (função pura) ---------- */
  const maisNovo = (a, b) => {
    if (!a || !b) return a || b;
    const k = x => [x.at || 0, (x.reps || 0) + (x.lapses || 0), x.due || 0], A = k(a), B = k(b);
    for (let i = 0; i < 3; i++) if (A[i] !== B[i]) return A[i] > B[i] ? a : b;
    return a;
  };
  // minutos: cada aparelho tem o próprio contador (by); o total é a soma deles.
  // O que foi contado antes da conta existir não tem dono: vale o maior dos dois.
  function juntaDia(a = {}, b = {}) {
    const r = {sec: 0, novos: 0, by: {}};
    for (const id of new Set([...Object.keys(a.by || {}), ...Object.keys(b.by || {})])) {
      const x = a.by?.[id] || {}, y = b.by?.[id] || {};
      r.by[id] = {sec: Math.max(x.sec || 0, y.sec || 0), novos: Math.max(x.novos || 0, y.novos || 0)};
      if (x.frases || y.frases) r.by[id].frases = Math.max(x.frases || 0, y.frases || 0);
    }
    for (const k of ['sec', 'novos', 'frases']) {
      if (k === 'frases' && a.frases === undefined && b.frases === undefined) continue; // dia anterior à contagem de frases
      const antigo = d => Math.max(0, (d[k] || 0) - Object.values(d.by || {}).reduce((s, x) => s + (x[k] || 0), 0));
      r[k] = Math.max(antigo(a), antigo(b)) + Object.values(r.by).reduce((s, x) => s + (x[k] || 0), 0);
    }
    return r;
  }
  function junta(nuvem, local) {
    const cada = (f, a = {}, b = {}) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map(k => [k, f(a[k], b[k])]));
    const gone = cada((a, b) => Math.max(a || 0, b || 0), nuvem.gone, local.gone);
    const srs = cada(maisNovo, nuvem.srs, local.srs);
    for (const id in gone) delete srs[id];
    const custom = new Map([...(nuvem.custom || []), ...(local.custom || [])].filter(c => !gone[c.id]).map(c => [c.id, c]));
    const cfgLocal = (local.cfgAt || 0) > (nuvem.cfgAt || 0);
    return {v: 1, srs, gone, custom: [...custom.values()], days: cada(juntaDia, nuvem.days, local.days),
      cfg: (cfgLocal ? local : nuvem).cfg || local.cfg, cfgAt: Math.max(local.cfgAt || 0, nuvem.cfgAt || 0)};
  }
  // texto igual para conteúdo igual, qualquer que seja a ordem das chaves
  const texto = x => JSON.stringify(x, (k, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v);

  /* ---------- rede ---------- */
  async function req(url, opt = {}) {
    let r;
    try { r = await fetch(url, {...opt, cache: 'no-store', signal: AbortSignal.timeout(20000)}); }
    catch { throw erro('REDE', 'Sem conexão agora. Tente de novo com internet.'); }
    const j = await r.json().catch(() => ({}));
    if (r.ok) return j;
    const code = String(j.error?.message || r.status).split(' ')[0];
    throw Object.assign(erro(code, MSG[code] || 'Não deu certo agora. Tente de novo daqui a pouco.'), {status: r.status, st: j.error?.status});
  }
  const post = (url, body) => req(url, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});

  /* ---------- conta ---------- */
  const ler = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch { return null; } };
  const conta = () => ler(CONTA);
  let tk = null; // {uid, id, exp}
  async function entrar(nick, senha, nova) {
    nick = nick.trim().toLowerCase();
    if (!/^[a-z0-9._-]{3,20}$/.test(nick) || /^\.|\.$|\.\./.test(nick)) throw erro('NICK', 'O nick precisa ter de 3 a 20 letras ou números, sem espaço e sem acento.');
    if (senha.length < 6) throw erro('WEAK_PASSWORD', MSG.WEAK_PASSWORD);
    // o Firebase exige formato de e-mail; ".invalid" é reservado e nunca pertence a ninguém
    const r = await post(`https://identitytoolkit.googleapis.com/v1/accounts:${nova ? 'signUp' : 'signInWithPassword'}?key=${API}`,
      {email: `${nick}@fala-ai.invalid`, password: senha, returnSecureToken: true});
    return {uid: r.localId, nick, rt: r.refreshToken, id: r.idToken, exp: Date.now() + (r.expiresIn - 120) * 1000};
  }
  function usar(c) {
    tk = {uid: c.uid, id: c.id, exp: c.exp};
    localStorage.setItem(CONTA, JSON.stringify({uid: c.uid, nick: c.nick, rt: c.rt}));
    localStorage.setItem(DONO, JSON.stringify({uid: c.uid, nick: c.nick}));
  }
  function sair() { tk = null; localStorage.removeItem(CONTA); }
  async function token(c) {
    if (tk?.uid === c.uid && tk.exp > Date.now()) return tk.id;
    let r;
    try { r = await req(`https://securetoken.googleapis.com/v1/token?key=${API}`, {method: 'POST', body: new URLSearchParams({grant_type: 'refresh_token', refresh_token: c.rt})}); }
    catch (e) { if (['TOKEN_EXPIRED', 'USER_DISABLED', 'USER_NOT_FOUND', 'INVALID_REFRESH_TOKEN'].includes(e.code)) throw erro('LOGIN', 'Sua entrada venceu. Saia e entre de novo.'); throw e; }
    tk = {uid: c.uid, id: r.id_token, exp: Date.now() + (r.expires_in - 120) * 1000};
    if (conta()?.uid === c.uid) localStorage.setItem(CONTA, JSON.stringify({...conta(), rt: r.refresh_token}));
    return tk.id;
  }

  /* ---------- sincronizar: baixa, junta, envia ---------- */
  // aplica(nuvem) junta com o progresso atual e devolve o resultado; nuvem é null se a conta está vazia
  async function sincronizar(aplica) {
    const c = conta();
    if (!c) return false;
    const url = `${DOCS}/users/${c.uid}`;
    for (let i = 0; ; i++) {
      const h = {Authorization: `Bearer ${await token(c)}`};
      const doc = await req(url, {headers: h}).catch(e => { if (e.status === 404) return null; throw e; });
      const nuvem = doc && JSON.parse(doc.fields.d.stringValue);
      if (conta()?.uid !== c.uid) return false; // saiu ou trocou de conta no meio
      const d = texto(aplica(nuvem));
      if (nuvem && d === texto(nuvem)) return true;
      // só grava se ninguém gravou desde a leitura; senão, lê e junta de novo
      const pre = doc ? `currentDocument.updateTime=${encodeURIComponent(doc.updateTime)}` : 'currentDocument.exists=false';
      try {
        await req(`${url}?${pre}`, {method: 'PATCH', headers: {...h, 'Content-Type': 'application/json'}, body: JSON.stringify({fields: {d: {stringValue: d}}})});
        return true;
      } catch (e) { if (i >= 4 || !['FAILED_PRECONDITION', 'ALREADY_EXISTS', 'ABORTED'].includes(e.st)) throw e; }
    }
  }
  function aparelho() {
    let id = localStorage.getItem(DEV);
    if (!id) { id = Math.random().toString(36).slice(2, 10); try { localStorage.setItem(DEV, id); } catch {} }
    return id;
  }
  return {junta, conta, dono: () => ler(DONO), entrar, usar, sair, sincronizar, aparelho};
})();
