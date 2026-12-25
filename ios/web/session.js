// Assistente de sessão do Safari. Nunca recarrega documentos ou consulta o SEI em segundo plano.
(async () => {
  'use strict';
  const sites = new Map([
    ['https://sei.sistemas.ro.gov.br', {name:'Rondônia', code:'RO'}],
    ['https://sei.portovelho.ro.gov.br', {name:'Porto Velho', code:'PMPV'}]
  ]);
  const url = new URL(location.href);
  const site = sites.get(url.origin);
  const id = 'sei-pro-ios-sessao';
  if (!site || window !== window.top) return;
  const login = url.pathname === '/sip/login.php';
  const alerts = '#divInfraAviso, #divInfraMensagem, #divInfraExcecao, .infraExcecao';
  const excluded = '[contenteditable], .ck-editor, .cke, #divEditores, #frmEditor, #divInfraAreaDados';
  const key = 'seiProIOS.session:' + url.origin;
  const api = globalThis.browser ?? globalThis.chrome;
  const started = Math.floor(performance.timeOrigin || Date.now());
  function visible(el) {
    if (!el || ![...el.getClientRects()].some(r => r.width > 0 && r.height > 0) || el.closest('[hidden], [inert], [aria-hidden="true"]') ||
        getComputedStyle(el).visibility !== 'visible') return false;
    for (let node = el; node; node = node.parentElement) {
      if (Number(getComputedStyle(node).opacity) === 0) return false;
    }
    return true;
  }

  function visibleNotice(el) {
    if (!visible(el)) return false;
    const style = getComputedStyle(el);
    if ((style.clipPath && style.clipPath !== 'none') || (style.clip && style.clip !== 'auto')) return false;
    const view = window.visualViewport;
    const x = view?.offsetLeft ?? 0, y = view?.offsetTop ?? 0;
    const w = view?.width ?? window.innerWidth, h = view?.height ?? window.innerHeight;
    return [...el.getClientRects()].some(r => r.width > 0 && r.height > 0 &&
      r.left < x+w && r.left+r.width > x && r.top < y+h && r.top+r.height > y);
  }

  // A proteção antiga é opcional. Guarde somente a hora de retorno do SIP
  // nesta origem, mesmo na página intermediária antes do controle de processos.
  const lastLogin = 'seiProIOS.lastLogin';
  let inaccessible = false, superseded = false;
  function channel() {
    try { return new window.BroadcastChannel(lastLogin); }
    catch { return null; }
  }
  if (!login && url.pathname.startsWith('/sei/') && document.referrer) {
    try {
      const ref = new URL(document.referrer);
      if (ref.origin === url.origin && ref.pathname.startsWith('/sip/')) {
        // O aviso não depende da cota de armazenamento do site.
        const signal = channel();
        try { signal?.postMessage(started); } catch { /* ainda temos a marca persistente */ }
        finally { signal?.close(); }
        if (started > Number(localStorage.getItem(lastLogin))) localStorage.setItem(lastLogin, String(started));
      }
    } catch { inaccessible = true; }
  }

  let invalidate;
  const listener = !login && url.pathname.startsWith('/sei/') ? channel() : null;
  if (listener) {
    listener.onmessage = event => {
      if (Number.isSafeInteger(event.data) && event.data > started) {
        superseded = true;
        invalidate?.();
      }
    };
    window.addEventListener('pagehide', event => { if (!event.persisted) listener.close(); });
  }

  if (document.readyState === 'loading') {
    await new Promise(resolve => document.addEventListener('DOMContentLoaded', resolve, {once:true}));
  }
  if (!document.body || document.getElementById(id) || location.href !== url.href) return;

  function loginFields() {
    const form = document.querySelector('form#frmLogin');
    if (!form || form.method !== 'post' || url.searchParams.get('sigla_sistema') !== 'SEI' ||
        url.searchParams.get('sigla_orgao_sistema') !== site.code) return;
    const target = new URL(form.action, location.href);
    const user = form.querySelector('input#txtUsuario[name="txtUsuario"]');
    const access = form.querySelector('#sbmAcessar[type="submit"]');
    if (location.href !== url.href || target.origin !== url.origin || target.pathname !== url.pathname ||
        target.searchParams.get('sigla_sistema') !== 'SEI' ||
        target.searchParams.get('sigla_orgao_sistema') !== site.code ||
        !user || !access || access.form !== form || user.form !== form ||
        ['formaction','formmethod','formtarget'].some(name => access.hasAttribute(name))) return;
    const pass = form.querySelector('input[name="pwdSenha"][type="password"]');
    if (pass?.form === form) return {user, pass, access, form};
  }

  if (login) {
    if (!loginFields()) return;
  } else {
    if (!/^\/sei\/(controlador\.php|index\.php)?$/.test(url.pathname) ||
        /externo|assina|autentica|login|senha|logout|encerrar_sessao/i.test(url.searchParams.get('acao') || '') ||
        document.querySelector('#frmLogin, #frmUsuarioExternoLogin') ||
        !document.querySelector('#lnkInfraUnidade, #frmProtocoloPesquisaRapida, #frmProcedimentoControlar, #ifrArvore, #ifrVisualizacao, #frmEditor, #divEditores, #frmDocumentoCadastro, ' + alerts)) return;
  }

  const host = document.createElement('div');
  host.id = id;
  const root = host.attachShadow({mode:'closed'});
  function element(tag, parent, label) {
    const el = document.createElement(tag);
    if (label) el.textContent = label;
    if (tag === 'button') el.type = 'button';
    parent.append(el);
    return el;
  }
  element('style', root, `:host{
      all:initial;--u:var(--sei-session-unit,1px);position:fixed;z-index:2147483645;
      left:max(calc(12 * var(--u)),env(safe-area-inset-left));bottom:calc(12 * var(--u) + env(safe-area-inset-bottom));
      font:calc(16 * var(--u))/1.4 system-ui,sans-serif;color-scheme:light dark;
      --ink:#152d45;--paper:#fff;--muted:#455d73;--line:#ccd9e5;--accent:#12599a;color:var(--ink);
      --border:var(--u) solid var(--line);-webkit-tap-highlight-color:#12599a30
    }
    @media(prefers-color-scheme:dark){:host{--paper:#122338;--ink:#edf6ff;--muted:#c0d1e1;--line:#39536c;--accent:#95ceff}}
    *{box-sizing:border-box}
    section{
      position:absolute;left:0;bottom:calc(100% + 8 * var(--u));
      width:min(calc(345 * var(--u)),calc(100vw - 24 * var(--u) - env(safe-area-inset-left) - env(safe-area-inset-right)));
      max-height:calc(100vh - 98 * var(--u));
      max-height:calc(100dvh - 98 * var(--u) - env(safe-area-inset-bottom) - env(safe-area-inset-top));
      overflow:auto;overscroll-behavior:contain;background:var(--paper);border:var(--border);
      box-shadow:0 calc(5 * var(--u)) calc(24 * var(--u)) #001d3840;
      padding:calc(8 * var(--u)) calc(16 * var(--u));border-radius:calc(16 * var(--u))
    }
    header,label,a{display:flex;align-items:center;gap:calc(10 * var(--u));min-height:calc(46 * var(--u))}
    header,section a{justify-content:space-between}
    header{border-bottom:var(--border)}
    button,a,select,input,label{font:inherit;cursor:pointer;touch-action:manipulation;font-weight:550;color:var(--accent)}
    button,select{background:var(--paper);border-radius:calc(10 * var(--u));border:var(--border);padding:calc(7 * var(--u)) calc(11 * var(--u));min-height:calc(44 * var(--u))}
    button:enabled:hover,a:hover{filter:brightness(.87);text-decoration:underline}
    button:disabled{opacity:.6}
    :host>button,section>button{color:white;background:#12599a;border:none}
    :host>button{border-radius:calc(22 * var(--u));box-shadow:0 calc(2 * var(--u)) calc(10 * var(--u)) #001d3838;padding:calc(8 * var(--u)) calc(17 * var(--u))}
    :host>button.attention{background:#875113}
    section>button{width:100%;margin-bottom:calc(8 * var(--u))}
    header button{border:none;padding-right:calc(2 * var(--u))}
    label{color:inherit}
    input{accent-color:#00736a;flex:none;width:calc(22 * var(--u));height:calc(22 * var(--u));margin:0}
    select{margin-left:auto;color:inherit;max-width:55%}
    small{display:block;font-size:calc(14 * var(--u));color:var(--muted);margin:0 0 calc(12 * var(--u))}
    small:empty{display:none}
    p{margin:calc(12 * var(--u)) 0}
    a{border-top:var(--border);text-underline-offset:calc(3 * var(--u))}
    :focus-visible{outline:calc(3 * var(--u)) solid var(--accent);outline-offset:calc(2 * var(--u))}
    @media print{:host{display:none}}`);
  const panel = element('section', root);
  panel.id = 'panel';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Sessão do SEI de ' + site.name);
  const header = element('header', panel);
  element('strong', header, 'SEI · ' + site.name);
  const close = element('button', header, 'Fechar');
  const status = element('p', panel);
  status.setAttribute('role', 'status');
  const toggle = element('button', root, 'Sessão');
  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.setAttribute('aria-live','polite');
  function show(open) {
    panel.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    (open ? close : toggle).focus({preventScroll:true});
  }
  toggle.onclick = () => show(panel.hidden);
  close.onclick = () => show(false);
  root.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) { event.stopPropagation(); show(false); }
  });
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && event.target !== host) {
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
    }
  }, true);
  document.body.append(host);

  // Como na pesquisa rápida, compense apenas a largura de layout. A pinça
  // altera a largura visível e a escala em proporções inversas.
  let frame, settle;
  function size() {
    const view = window.visualViewport;
    const screenWidth = view ? view.width * view.scale : window.innerWidth;
    if (!screenWidth) return;
    const scale = Math.min(9, Math.max(1, document.documentElement.clientWidth / screenWidth));
    host.style.setProperty('--sei-session-unit', scale + 'px');
  }
  function resize() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(size);
    clearTimeout(settle);
    settle = setTimeout(size, 260);
  }
  size();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', resize);
  window.visualViewport?.addEventListener('resize', resize);

  if (login) {
    status.textContent = 'Ao tocar abaixo, você autoriza uma tentativa de entrada nos próximos 30 segundos. Escolha sua conta no Safari e confirme o Face ID se solicitado.';
    const autofill = element('button', panel, 'Entrar com senha salva');
    element('small', panel, 'Se o Safari não sugerir a conta, ative “Autopreencher senha no login” nas opções do SEI Pro. Se necessário, toque em Acessar no portal.');
    // Só o gesto no botão arma uma tentativa, vinculada a estes campos. Em particular,
    // retornar à tela de login após um erro ou logout nunca envia o formulário.
    let cancel = () => {};
    autofill.onclick = event => {
      if (!event.isTrusted) return;
      cancel();
      const fields = loginFields();
      if (!fields || !visible(fields.user) || !visible(fields.access)) {
        status.textContent = 'O formulário mudou. Use o acesso oficial do SEI.';
        return;
      }
      if (!visible(fields.pass)) {
        status.textContent = 'O SEI ocultou o campo de senha. Use o login oficial ou ative a opção abaixo antes de tentar de novo.';
        return;
      }
      fields.user.autocomplete = 'username';
      fields.pass.autocomplete = 'current-password';
      const {form, user, pass, access} = fields;
      const controller = new AbortController();
      const opts = {capture:true, signal:controller.signal};
      const deadline = Date.now() + 30000;
      const timeout = setTimeout(() => cancel(), 30000);
      cancel = () => { clearTimeout(timeout); controller.abort(); };
      function filled(input) {
        try { return input.matches(':autofill'); }
        catch { try { return input.matches(':-webkit-autofill'); } catch { return false; } }
      }
      function enter() {
        if (controller.signal.aborted || !filled(user) || !filled(pass)) return;
        cancel();
        const current = loginFields();
        if (Date.now() >= deadline || document.hidden || !document.hasFocus() ||
            current?.user !== user || current.pass !== pass || current.access !== access ||
            current.form !== form || ![user,pass,access].every(visible) || access.disabled ||
            form.querySelector('[autocomplete="one-time-code"], [id*="captcha" i], [aria-invalid="true"]')) return;
        access.click();
      }
      function changed(e) {
        if (e.isTrusted && (e.target === user || e.target === pass)) queueMicrotask(enter);
      }
      for (const name of ['input','change']) form.addEventListener(name, changed, opts);
      for (const name of ['submit','reset']) form.addEventListener(name, cancel, opts);
      access.addEventListener('click', cancel, opts);
      window.addEventListener('pagehide', cancel, opts);
      document.addEventListener('visibilitychange', cancel, opts);
      toggle.addEventListener('click', cancel, opts);
      show(false);
      fields.user.focus();
      enter();
    };
    return;
  }

  const renew = element('button', panel, 'Renovar agora');
  const label = element('label', panel);
  const auto = element('input', label);
  auto.type = 'checkbox';
  auto.name = 'renew';
  auto.disabled = true;
  element('span', label, 'Renovar durante o uso');
  element('small', panel, 'Só quando o SEI oferecer a renovação e você estiver usando esta aba.');
  const reminder = element('label', panel);
  element('span', reminder, 'Lembrar de salvar');
  const minutes = element('select', reminder);
  minutes.name = 'minutes';
  minutes.disabled = true;
  const intervals = [0, 5, 10, 15, 30];
  for (const n of intervals) element('option', minutes, n ? n + ' min' : 'Desligado').value = String(n);
  const snooze = element('button', panel, 'Reiniciar lembrete');
  element('small', panel, 'O lembrete é local. O prazo da sessão depende do órgão.');
  const entry = element('a', panel, 'Abrir SEI em nova aba');
  entry.href = url.origin + '/sei/';
  entry.target = '_blank';
  entry.rel = 'noopener noreferrer';
  entry.referrerPolicy = 'no-referrer';
  const storageNote = element('small', panel);
  let recent = 0, attempted = false, nextAutomatic = 0, timer, due = 0, pending = false;

  invalidate = () => { recent = 0; queue(); };

  // A página pode terminar de carregar depois do aviso enviado por outra aba.
  // Só antes de renovar, confira se este site consegue gravar uma marca de login.
  function writable() {
    const probe = lastLogin + '.check';
    try {
      localStorage.setItem(probe, '0000000000000');
      localStorage.removeItem(probe);
      return true;
    } catch {
      inaccessible = true;
      return false;
    }
  }

  function sessionGuard() {
    const stale = 'Houve outro login. Preserve o texto e abra o SEI em uma nova aba.';
    if (superseded || document.getElementById('seiproAvisoSessao')) return stale;
    try {
      if ([lastLogin, 'seipro_sessaoInicio'].some(k => Number(localStorage.getItem(k)) > started)) return stale;
    } catch { inaccessible = true; }
    if (inaccessible) return 'Não foi possível conferir outras abas. Use o aviso oficial do SEI.';
  }

  // Somente avisos nativos no documento principal. Nunca consultar textos de processos,
  // cliques genéricos de confirmação, campos de login ou botões de envio de formulários.
  function inspect() {
    const stop = sessionGuard();
    if (stop) return {stop};
    const offers = [];
    let warning = false;
    for (const box of document.querySelectorAll(alerts)) {
      if (!visible(box) || box.closest(excluded) || box.querySelector('textarea, [contenteditable], iframe')) continue;
      const text = box.innerText.slice(0, 800).replace(/\s+/g, ' ');
      if (/sessão (?:foi |já )?(?:expirou|expirada|encerrada|inválida)|tempo (?:da|de) sessão esgotado|hash inválido/i.test(text))
        return {stop:'O SEI indicou um problema de acesso. Preserve o texto antes de entrar novamente.'};
      if (!/sessão (?:vai expirar|expirará|está prestes a expirar|será encerrada)/i.test(text)) continue;
      warning = true;
      if (!['divInfraAviso','divInfraMensagem'].includes(box.id) ||
          box.querySelector('input, select, a, form') || /senha|código|autentica|assinatura|confirmar presença/i.test(text)) continue;
      // innerText ainda inclui texto com opacidade zero, inclusive no rótulo do botão.
      // Em avisos ambíguos, deixe a decisão na própria página do SEI.
      if (!visibleNotice(box) ||
          [...box.querySelectorAll('*')].some(el => el.textContent.trim() && !visibleNotice(el))) continue;
      for (const b of box.querySelectorAll('button[type="button"]')) {
        if (!b.form && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && visible(b) &&
            /^(?:renovar|prorrogar) (?:a )?sessão$/i.test(b.innerText.trim())) offers.push(b);
      }
    }
    return {warning, button:offers.length === 1 ? offers[0] : null};
  }

  // Exija que o centro do botão nativo seja alcançável, sem sobreposição.
  function reachable(button) {
    const rect = button.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width/2, rect.top + rect.height/2);
    return !!hit && button.contains(hit);
  }

  function active() {
    return !document.hidden && document.hasFocus() && location.href === url.href &&
      !document.querySelector('dialog[open], [aria-modal="true"], input[type="password"], input[autocomplete="one-time-code"]');
  }

  function update(manual = false) {
    const state = inspect();
    const allowed = !state.stop && state.button && !attempted && reachable(state.button);
    const duringUse = recent > 0 && performance.now() - recent < 60000;
    if (allowed && active() && (manual || (auto.checked && duringUse && Date.now() >= nextAutomatic))) {
      if (!writable()) return update();
      attempted = true;
      recent = 0;
      nextAutomatic = Date.now() + 60000;
      state.button.click();
    }
    // Um só pedido por aviso. A remoção do aviso não comprova sucesso no servidor.
    if (!state.warning) attempted = false;
    const remind = due > 0 && Date.now() >= due;
    const message = state.stop || (attempted ? 'Renovação solicitada. Confira a resposta do SEI.' :
      state.button ? 'O SEI oferece a renovação da sessão.' :
      state.warning ? 'Confira o aviso de sessão do SEI.' :
      remind ? 'Lembrete para salvar seu trabalho no SEI.' :
      'Nenhum aviso de renovação detectado.');
    const title = state.stop ? 'Rever acesso' : state.warning ? 'Ver sessão' : remind ? 'Lembrete' : 'Sessão';
    if (toggle.textContent !== title) toggle.textContent = title;
    if (status.textContent !== message) status.textContent = message;
    toggle.classList.toggle('attention', !!(state.stop || state.warning || remind));
    renew.hidden = !allowed || attempted;
    renew.disabled = renew.hidden || !active();
    snooze.hidden = !remind;
  }
  function schedule() {
    clearTimeout(timer);
    const delay = Number(minutes.value) * 60000;
    due = delay ? Date.now() + delay : 0;
    if (delay) timer = setTimeout(() => update(), delay);
    update();
  }
  function queue() {
    if (pending || document.hidden) return;
    pending = true;
    setTimeout(() => { pending = false; update(); }, 200);
  }

  renew.onclick = event => { if (event.isTrusted) update(true); };
  snooze.onclick = schedule;
  function temporary() { storageNote.textContent = 'Preferências disponíveis apenas nesta aba.'; }
  async function save() {
    schedule();
    try { await api.storage.local.set({[key]:{auto:auto.checked, minutes:Number(minutes.value)}}); }
    catch { temporary(); }
  }
  auto.onchange = minutes.onchange = save;
  for (const name of ['keydown','pointerdown']) document.addEventListener(name, event => {
    if (event.target.closest?.(alerts)) { recent = 0; return; }
    if (event.isTrusted && event.target !== host && !document.hidden && !event.repeat) {
      recent = performance.now();
      queue();
    }
  }, true);
  document.addEventListener('visibilitychange', () => { recent = 0; queue(); });
  window.addEventListener('blur', () => { recent = 0; });
  for (const name of ['pageshow','focus','storage']) window.addEventListener(name, queue);
  const relevant = alerts + ', #seiproAvisoSessao';
  new MutationObserver(changes => {
    for (const change of changes) {
      const node = change.target.nodeType === 1 ? change.target : change.target.parentElement;
      if (node?.closest(relevant)) return queue();
      if (change.type !== 'childList') continue;
      for (const added of [...change.addedNodes, ...change.removedNodes]) {
        if (added.matches?.(relevant) || added.querySelector?.(relevant)) return queue();
      }
    }
  }).observe(document.body, {childList:true, subtree:true, characterData:true,
    attributes:true, attributeFilter:['hidden','aria-hidden','disabled','style','class']});
  toggle.addEventListener('click', () => update());
  update();
  function restore(pref) {
    auto.checked = pref?.auto === true;
    minutes.value = String(intervals.includes(pref?.minutes) ? pref.minutes : 0);
  }
  api?.storage?.onChanged?.addListener((changes, area) => {
    if (area !== 'local' || !Object.hasOwn(changes, key)) return;
    const previous = minutes.value;
    restore(changes[key].newValue);
    if (minutes.value !== previous) schedule();
  });
  (async () => {
    try {
      restore((await api.storage.local.get(key))[key]);
    } catch { temporary(); }
    auto.disabled = minutes.disabled = false;
    schedule();
  })();
})();
