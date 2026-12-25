// Comandos locais do SEI Pro para Safari. Um painel por janela, inclusive com CKEditor em iframe.
(() => {
  'use strict';
  const KEY = 'seiProIOS';
  const HOST = 'sei-pro-ios-comandos';
  const editor = '#frmEditor, #divEditores, .infra-editor__editor-completo';
  const markers = editor + ', #ifrArvore, #frmArvore, #divArvore, #frmProtocoloPesquisaRapida, #frmPesquisaProtocolo, #frmProcedimentoControlar, #frmProcedimentoCadastro, #frmDocumentoCadastro';
  const richText = '.cke_editable, .ck-editor__editable, .ck-editor__editable_inline';
  const plainText = 'textarea#txaTexto, textarea#txaConteudo, textarea[name="txaConteudo"]';
  const actions = new Map([
    ['insertText', 'Inserir texto no editor'],
    ['copyText', 'Copiar texto'],
    ['copyProcess', 'Copiar número do processo'],
    ['insertReference', 'Inserir número do documento SEI']
  ]);

  function isSEI(doc) {
    const url = new URL(doc.URL);
    return url.origin === location.origin && /^https?:$/.test(url.protocol)
      && /\/controlador\.php$/i.test(url.pathname) && !/\/sip\//i.test(url.pathname)
      && /^(?:procedimento|processo|documento|arvore|editor|texto_padrao_interno|secao_modelo|protocolo|pesquisa|bloco|inicio)(?:_|$)/.test(url.searchParams.get('acao') || '')
      && !!doc.querySelector(markers);
  }

  function valid(command) {
    return actions.has(command?.type) && typeof command.label === 'string' && command.label.trim()
      && (!command.type.endsWith('Text') || (typeof command.text === 'string' && command.text.length));
  }

  // Somente campos do próprio SEI. Não usar IDs internos, URL ou o texto livre da minuta.
  function numberFrom(documents, reference) {
    const numbers = new Set();
    const fields = reference
      ? '#hdnProtocoloDocumentoFormatado, #txtProtocoloDocumentoExibir'
      : '#hdnProtocoloProcedimentoFormatado, #txtProtocoloExibir, #hdnProtocoloFormatado, #divArvore a[id^="anchor"] > span[id^="span"]';
    const format = reference ? /^\d{5,12}$/ : /^\d{4,6}\.\d{5,8}\/\d{4}-\d{2}$/;
    for (const doc of documents) {
      for (const field of doc.querySelectorAll(fields)) {
        if (field.closest('[contenteditable]')) continue;
        const value = (field.value ?? field.textContent).trim();
        if (format.test(value)) numbers.add(value);
      }
      if (reference) {
        const title = doc.title.trim().match(/^SEI(?:\/[\w.-]+)?\s+-\s+(\d{5,12})\s+-\s+\S/i)
          || doc.title.trim().match(/^SEI\s+n[º°.]\s*(\d{5,12})$/i);
        if (title && new URL(doc.URL).searchParams.get('acao') === 'editor_montar') numbers.add(title[1]);
      }
    }
    return numbers.size === 1 ? [...numbers][0] : null;
  }

  function processDocuments() {
    const docs = [document];
    for (const frame of document.querySelectorAll('iframe#ifrArvore, iframe#ifrVisualizacao')) {
      const doc = frame.contentDocument;
      if (doc && isSEI(doc)) docs.push(doc);
    }
    return docs;
  }

  // O toque no botão tira o foco do editor. Guardar apenas a seleção da ação atual.
  function capture() {
    let doc = document;
    let context = doc;
    let target = doc.activeElement;
    while (target?.tagName === 'IFRAME') {
      const child = target.contentDocument;
      if (!child || !target.getClientRects().length) return null;
      if (isSEI(child)) context = child;
      else if (!target.matches('iframe.cke_wysiwyg_frame') || !doc.querySelector(editor)) return null;
      doc = child;
      target = doc.activeElement;
    }
    if (!target || !context.querySelector(editor)) return null;
    if (target.matches(plainText) && target.closest(editor)) {
      return { target, context, value: target.value, start: target.selectionStart, end: target.selectionEnd };
    }
    if (!target.matches(richText) || !target.isContentEditable) return null;
    const selection = doc.getSelection();
    if (selection?.rangeCount !== 1) return null;
    const range = selection.getRangeAt(0);
    if (!target.contains(range.commonAncestorContainer)) return null;
    const {startContainer, startOffset, endContainer, endOffset} = range;
    return { target, context, content: target.textContent, range: range.cloneRange(),
      startContainer, startOffset, endContainer, endOffset };
  }

  function insert(saved, text) {
    const { target, context, range, start, end } = saved;
    const doc = target.ownerDocument;
    if (!target.isConnected || doc.defaultView?.document !== doc || !isSEI(context)
        || !target.getClientRects().length || target.closest('[inert], [aria-readonly="true"]')) return false;
    for (let frame = doc.defaultView.frameElement; frame; frame = frame.ownerDocument.defaultView.frameElement) {
      if (!frame.isConnected || !frame.getClientRects().length) return false;
    }
    if (!range) {
      if (target.disabled || target.readOnly || !target.matches(plainText) || !target.closest(editor)) return false;
      if (target.maxLength >= 0 && target.value.length - end + start + text.length > target.maxLength) return false;
      target.focus();
      if (doc.activeElement !== target || target.value !== saved.value || target.selectionStart !== start || target.selectionEnd !== end) return false;
      target.setRangeText(text, start, end, 'end');
      target.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      return true;
    }
    if (!target.isContentEditable || !target.matches(richText) || !target.contains(range.commonAncestorContainer)) return false;
    target.focus();
    if (doc.activeElement !== target || target.textContent !== saved.content) return false;
    // Um Range acompanha a reconstrução do DOM mesmo se o texto continuar igual.
    if (!saved.startContainer.isConnected || !saved.endContainer.isConnected ||
        range.startContainer !== saved.startContainer || range.startOffset !== saved.startOffset ||
        range.endContainer !== saved.endContainer || range.endOffset !== saved.endOffset) return false;
    const selection = doc.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    // CKEditor 5 pode interceptar beforeinput e atualizar seu próprio modelo.
    const previous = target.textContent;
    if (!target.dispatchEvent(new InputEvent('beforeinput', {
      bubbles: true, cancelable: true, inputType: 'insertText', data: text
    }))) return target.textContent !== previous;
    // Inserção nativa de texto simples preserva o histórico de desfazer do navegador.
    return doc.activeElement === target && doc.execCommand('insertText', false, text);
  }

  const styles = `
    :host { all:initial; color-scheme:light; position:fixed; z-index:2147483646; -webkit-tap-highlight-color:transparent;
      bottom:calc(12px + env(safe-area-inset-bottom,0px) + var(--keyboard,0px));
      right:calc(12px + env(safe-area-inset-right,0px)); color:#122d49;
      font:16px/1.35 -apple-system,BlinkMacSystemFont,system-ui,sans-serif;
      display:flex; flex-direction:column; align-items:flex-end; gap:8px }
    [hidden], [role=status]:empty { display:none }
    button { border:0; font:inherit; color:inherit; background:transparent; padding:10px 14px;
      display:flex; align-items:center; gap:12px; min-height:46px; min-width:46px; cursor:pointer;
      touch-action:manipulation; -webkit-tap-highlight-color:rgba(18,89,154,.12) }
    button:hover,button:active { background:#eaf4fc }
    button:focus-visible { outline:3px solid #00736a; outline-offset:-3px }
    svg { width:21px; height:21px; flex:none; fill:none; stroke:currentColor; stroke-width:1.8;
      stroke-linecap:round; stroke-linejoin:round }
    section, #toggle, [role=status] { box-shadow:0 4px 20px #122d4933; background:#fff; border-radius:16px }
    section, [role=status] { width:min(344px,calc(100vw - 28px - env(safe-area-inset-left,0px) - env(safe-area-inset-right,0px)));
      box-sizing:border-box; overflow-wrap:anywhere; border:1px solid #c3d8e9 }
    #toggle { border-radius:24px; background:#12599a; color:#fff; font-weight:650; gap:8px; padding:0 16px }
    #toggle:hover,#toggle:active { background:#0c4274 }
    #toggle:focus-visible { outline-color:#fff }
    section { display:flex; flex-direction:column; overflow:hidden; max-height:min(64vh,calc(var(--available,100vh) - 108px)) }
    header { display:flex; align-items:center; justify-content:space-between; padding-left:16px; background:#eaf4fc }
    h2 { font-size:17px; margin:0 }
    nav { overflow-y:auto; overscroll-behavior:contain }
    nav button { width:100%; text-align:left; font-weight:600; content-visibility:auto }
    nav button + button { border-top:1px solid #dbe7f1 }
    nav svg { color:#00736a }
    span { min-width:0 }
    small { display:block; color:#405e78; font-size:13px; font-weight:400; margin-top:2px }
    [role=status] { font-size:15px; padding:12px 15px; border-left:5px solid #00736a }
    @media print { :host { display:none !important } }
  `;

  function element(tag, text) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    return el;
  }

  function button(path, label) {
    const btn = element('button');
    btn.type = 'button';
    if (label) btn.setAttribute('aria-label', label);
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    const glyph = document.createElementNS(ns, 'path');
    glyph.setAttribute('d', path);
    svg.append(glyph);
    btn.append(svg);
    return btn;
  }

  function mount(commands) {
    const host = element('div');
    host.id = HOST;
    host.lang = 'pt-BR';
    const root = host.attachShadow({ mode: 'closed' });
    const panel = element('section');
    panel.id = 'panel';
    panel.hidden = true;
    const toggle = button('M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11');
    toggle.id = 'toggle';
    toggle.append('SEI Pro');
    toggle.setAttribute('aria-controls', panel.id);
    toggle.setAttribute('aria-expanded', 'false');
    const header = element('header');
    const close = button('M6 6l12 12M18 6L6 18', 'Fechar comandos');
    header.append(element('h2', 'Comandos'), close);
    const list = element('nav');
    list.setAttribute('aria-label', 'Comandos do SEI Pro');
    panel.append(header, list);
    const status = element('div');
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    root.append(element('style', styles), status, panel, toggle);
    let saved;
    let timer;
    const events = new AbortController();
    const { signal } = events;

    let watch;
    function protectSelection() {
      watch?.abort();
      watch = new AbortController();
      const options = {capture:true, signal:watch.signal};
      if (!saved) return;
      // O foco e o toque não atravessam iframes. Uma segunda seção editável
      // pode ser irmã da original ou ficar em outro quadro do mesmo processo.
      const pending = [document];
      while (pending.length) {
        const doc = pending.pop();
        for (const frame of doc.querySelectorAll('iframe')) {
          frame.addEventListener('load', hide, options);
          const child = frame.contentDocument;
          if (!child) continue;
          for (const type of ['pointerdown','keydown','input','focusin']) child.addEventListener(type, hide, options);
          pending.push(child);
        }
      }
    }
    function hide() {
      watch?.abort();
      panel.hidden = true;
      toggle.setAttribute('aria-expanded', 'false');
      saved = null;
    }
    function feedback(message) {
      hide();
      status.textContent = message;
      clearTimeout(timer);
      timer = setTimeout(() => { status.textContent = ''; }, 4500);
    }
    async function run(command) {
      if (!isSEI(document) || panel.hidden) return;
      if (command.type.startsWith('copy')) {
        const text = command.type === 'copyProcess' ? numberFrom(processDocuments(), false) : command.text;
        if (!text) return feedback('Abra um processo com um único número de protocolo identificado.');
        hide();
        try {
          await navigator.clipboard.writeText(text);
          feedback(command.type === 'copyProcess' ? 'Número do processo copiado.' : 'Texto copiado.');
        } catch {
          feedback('O navegador bloqueou a cópia. Verifique a permissão da área de transferência.');
        }
        return;
      }
      if (!saved) return feedback('Toque no ponto de inserção no editor do SEI e abra os comandos novamente.');
      const text = command.type === 'insertReference' ? numberFrom([saved.context], true) : command.text;
      if (!text) return feedback('Não foi possível confirmar o número SEI deste documento.');
      watch?.abort();
      if (!insert(saved, text)) return feedback('Confira o cursor e se o documento permite edição.');
      feedback('Texto inserido. Confira a minuta antes de salvar.');
    }

    for (const command of commands) {
      const btn = button(command.type.startsWith('copy')
        ? 'M9 9h11v12H9zM5 15H4V3h11v2' : 'M4 16L17 3l4 4L8 20l-5 1zM14 6l4 4');
      const label = element('span', command.label);
      label.append(element('small', actions.get(command.type)));
      btn.append(label);
      btn.addEventListener('click', event => {
        if (event.isTrusted) run(command).catch(() => feedback('Confira o editor e tente novamente.'));
      });
      list.append(btn);
    }
    toggle.addEventListener('pointerdown', () => { if (panel.hidden) saved = capture(); });
    toggle.addEventListener('click', event => {
      if (!event.isTrusted) return;
      if (!panel.hidden) return hide();
      status.textContent = '';
      toggle.setAttribute('aria-expanded', 'true');
      panel.hidden = false;
      protectSelection();
      if (!event.detail) list.firstElementChild.focus();
    });
    close.addEventListener('click', () => { hide(); toggle.focus(); });
    root.addEventListener('keydown', event => {
      if (event.key === 'Escape') { hide(); toggle.focus(); }
    });
    document.addEventListener('pointerdown', event => {
      if (event.target !== host) { hide(); status.textContent = ''; }
    }, { capture: true, signal });
    document.addEventListener('focusin', event => {
      if (!panel.hidden && event.target !== host) hide();
    }, { signal });
    document.addEventListener('keydown', event => {
      if (event.key === 'Tab' && panel.hidden && event.target !== host) saved = capture();
    }, { capture: true, signal });
    function fitKeyboard() {
      const view = window.visualViewport;
      if (!view) return;
      const offset = Math.max(0, innerHeight - view.height - view.offsetTop);
      host.style.setProperty('--keyboard', offset + 'px');
      host.style.setProperty('--available', view.height + 'px');
    }
    window.visualViewport?.addEventListener('resize', fitKeyboard, { signal });
    window.visualViewport?.addEventListener('scroll', fitKeyboard, { signal });
    fitKeyboard();
    document.body.append(host);
    return () => { events.abort(); watch?.abort(); clearTimeout(timer); host.remove(); };
  }

  function start() {
    const storage = (globalThis.browser || globalThis.chrome)?.storage;
    if (!storage?.local || !isSEI(document) || document.getElementById(HOST)) return;
    let dispose;
    let changed = false;
    function render(value) {
      dispose?.();
      const commands = Array.isArray(value?.commands) ? value.commands.filter(valid) : [];
      if (commands.length && !document.getElementById(HOST)) dispose = mount(commands);
    }
    storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY]) return;
      changed = true;
      render(changes[KEY].newValue);
    });
    storage.local.get(KEY).then(data => { if (!changed) render(data[KEY]); }).catch(() => {});
  }
  if (window !== window.top) return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
