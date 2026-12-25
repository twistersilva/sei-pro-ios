// Alterar a largura de layout da página principal faz o SEI recalcular as
// colunas, os menus e os quadros. Não recriar os editores ou seus documentos.
(() => {
  'use strict';
  if (window !== window.top || !document.head ||
      !/^https?:$/.test(location.protocol) || /\/sip\//i.test(location.pathname) ||
      !/\/(?:controlador\.php|sei\/(?:index\.php)?)$/i.test(location.pathname) ||
      document.querySelector('#frmLogin, #frmUsuarioExternoLogin') ||
      !document.querySelector('#ifrArvore, #ifrVisualizacao, #frmArvore, #divArvore, #lnkInfraUnidade, #frmProtocoloPesquisaRapida, #frmProcedimentoControlar, #frmEditor, #divEditores, #frmDocumentoCadastro')) return;
  const api = globalThis.browser ?? globalThis.chrome;
  const key = 'seiProIOS.display:' + location.origin + location.pathname.replace(/[^/]*$/, '');
  const steps = [1024, 1152, 1280, 1440, 1680, 1920, 2048];
  const valid = value => value === 'auto' || (Number.isInteger(value) && value >= 992 && value <= 2560);
  let original = null, choice = 'auto', width = 0, timer, attempts = 0;
  let checking = false, limited = false, temporary = false;

  function apply(value) {
    width = value;
    original.meta.content = 'width=' + width + ', minimum-scale=0.1, user-scalable=yes';
  }

  // O SEI 5 alterna as barras dentro do quadro do documento. A árvore pode
  // estar recolhida pelo usuário, por isso não a abrimos nem simulamos cliques.
  function compact() {
    const visible = el => el?.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
    const byId = id => document.getElementById(id);
    if (visible(byId('divInfraBarraSistemaMovel')) && !visible(byId('divInfraBarraSistemaPadrao'))) return true;
    const frame = byId('ifrConteudoVisualizacao') || byId('ifrVisualizacao');
    const doc = frame?.contentDocument;
    if (visible(doc?.getElementById('divArvoreAcoesMovel')) && !visible(doc?.getElementById('divArvoreAcoes'))) return true;
    const tree = byId('ifrArvore');
    if (!frame || !tree) return false;
    // Algumas versões aplicam a regra responsiva apenas ao quadro ou a seu
    // contêiner. Não tente desfazer o recolhimento explícito do usuário.
    return [tree, byId('divIframeArvore'), frame, byId('divIframeVisualizacao')].some(el =>
      el && !el.hidden && el.getAttribute('aria-hidden') !== 'true' &&
      el.style.display !== 'none' && getComputedStyle(el).display === 'none');
  }

  function check() {
    checking = false;
    if (!original || choice !== 'auto') return;
    // Aguarde a atualização dos quadros antes de tentar uma largura maior.
    if (!compact()) { limited = false; attempts = 0; return; }
    const next = steps.find(value => value > width);
    if (!next || window.innerWidth + 2 < width) { limited = true; return; }
    if (++attempts >= 2) { attempts = 0; apply(next); }
    schedule();
  }

  function schedule() {
    if (!original || choice !== 'auto') return;
    clearTimeout(timer);
    checking = true;
    timer = setTimeout(check, 450);
  }

  function setMode(enabled) {
    clearTimeout(timer);
    limited = checking = false;
    attempts = 0;
    if (enabled && !original) {
      const existing = [...document.head.querySelectorAll('meta[name="viewport" i]')].at(-1);
      const meta = existing ?? document.createElement('meta');
      original = {meta, created:!existing, content:meta.getAttribute('content')};
      if (!existing) meta.name = 'viewport';
    }
    if (enabled) {
      apply(choice === 'auto' ? steps[0] : choice);
      if (original.created && !original.meta.isConnected) document.head.append(original.meta);
      schedule();
    } else if (original) {
      const {meta, created, content} = original;
      // Retirar a tag sozinha pode deixar a largura anterior em uso.
      meta.content = content ?? '';
      if (created) meta.remove();
      else if (content === null) meta.removeAttribute('content');
      original = null;
      width = 0;
    }
  }

  async function restore() {
    let pref;
    try { pref = (await api.storage.local.get(key))[key]; }
    catch {
      temporary = true;
      try { pref = JSON.parse(sessionStorage.getItem(key)); } catch { return; }
    }
    if (!valid(pref?.width) || typeof pref.enabled !== 'boolean') return;
    choice = pref.width;
    setMode(pref.enabled);
  }
  async function save() {
    const pref = {enabled:!!original, width:choice};
    try { await api.storage.local.set({[key]:pref}); temporary = false; }
    catch {
      temporary = true;
      try { sessionStorage.setItem(key, JSON.stringify(pref)); } catch { /* Só nesta página. */ }
    }
  }
  let ready = restore();
  window.addEventListener('pageshow', event => { if (event.persisted) ready = restore(); });
  window.addEventListener('resize', schedule);
  document.addEventListener('load', event => {
    if (['ifrConteudoVisualizacao','ifrVisualizacao','ifrArvore'].includes(event.target.id)) schedule();
  }, true);
  api.runtime.onMessage.addListener((msg, sender) => {
    if (msg?.tipo !== 'sei-pro-ios-visualizacao' || sender.tab ||
        (sender.url ? sender.url !== api.runtime.getURL('ios/popup.html')
                    : !sender.id || sender.id !== api.runtime.id)) return;
    return ready.then(async () => {
      if (msg.alternar === true || valid(msg.largura)) {
        if (valid(msg.largura)) choice = msg.largura;
        setMode(msg.alternar === true ? !original : !!original);
        await save();
      }
      return {computador:!!original, largura:choice, atual:width, ajustando:checking,
        limitada:limited, temporaria:temporary};
    });
  });
})();
