// Pesquisa rápida da página principal. O toque é o único ponto de leitura
// da área de transferência. O conteúdo não passa pelo armazenamento da extensão.
(() => {
  'use strict';
  if (window !== window.top || !/^https?:$/.test(location.protocol) ||
      /\/sip\//i.test(location.pathname) ||
      !/\/(?:controlador\.php|sei\/(?:index\.php)?)$/i.test(location.pathname) ||
      document.querySelector('#frmLogin, #frmUsuarioExternoLogin')) return;

  const id = 'sei-pro-ios-paste';
  const byId = name => document.getElementById(name);
  const nav = byId('navInfraBarraNavegacao');
  let cleanup;

  function attach() {
    const form = byId('frmProtocoloPesquisaRapida');
    const field = byId('txtPesquisaRapida');
    if (!form || !field || field.form !== form || !['text','search'].includes(field.type) || byId(id)) return;
    function available() {
      if (!form.isConnected || !field.isConnected || field.form !== form ||
          field.disabled || field.readOnly || form.method === 'dialog') return false;
      const dest = new URL(form.action || location.href, location.href);
      const action = dest.searchParams.get('acao');
      return dest.origin === location.origin && (!action || action === 'protocolo_pesquisa_rapida');
    }
    if (!available()) return;
    cleanup?.();
    const button = document.createElement('button');
    button.type = 'button';
    button.id = id;
    button.title = 'Colar e ir';
    button.setAttribute('aria-label', 'Colar e ir');
    const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('aria-hidden','true');
    const path = document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d','M8 4H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h11a2 2 0 0 0 2-2v-1M14 4h2a2 2 0 0 1 2 2v1M8 2h6v4H8zM9 13h13m-5-5 5 5-5 5');
    svg.append(path);
    const label = document.createElement('span');
    label.textContent = 'Colar e ir';
    button.append(svg, label);
    const parent = form.parentElement;
    // Evite transformar um contêiner global (por exemplo, body) em flex.
    const dedicated = parent.children.length === 1 && parent !== document.body;
    if (dedicated) {
      parent.classList.add('sei-pro-ios-search');
      form.after(button);
    } else {
      form.classList.add('sei-pro-ios-search');
      form.append(button);
    }
    const status = document.createElement('div');
    status.id = id + '-status';
    status.setAttribute('role','status');
    document.body.append(status);
    let feedbackTimer, busy = false;
    function feedback(message) {
      clearTimeout(feedbackTimer);
      status.textContent = message;
      if (message) feedbackTimer = setTimeout(() => { status.textContent = ''; }, 5000);
    }

    button.addEventListener('click', async event => {
      if (!event.isTrusted || busy || !available()) return;
      busy = true;
      button.setAttribute('aria-busy','true');
      feedback('');
      const before = field.value;
      try {
        let text;
        try { text = (await navigator.clipboard.readText()).trim(); }
        catch {
          feedback('Cole no campo de pesquisa e toque na lupa.');
          if (field.isConnected) field.focus();
          return;
        }
        if (!available() || !button.isConnected || before !== field.value) return;
        if (!text) return feedback('Copie um número ou texto antes de pesquisar.');
        if (/[\r\n]/.test(text)) return feedback('Copie apenas uma linha por pesquisa.');
        if (text.length > (field.maxLength > 0 ? field.maxLength : 512)) {
          return feedback('O texto é longo demais. Copie apenas o trecho que deseja pesquisar.');
        }
        field.value = text;
        field.dispatchEvent(new Event('input', {bubbles:true}));
        if (!available() || !field.reportValidity()) return;
        // A lupa do SEI 5 é uma imagem com ação própria. Em outras versões,
        // use o envio normal do formulário, sem construir URLs de processos.
        const search = form.querySelector('.input-group-btn img[onclick*="frmProtocoloPesquisaRapida"]');
        if (search) search.click();
        else form.requestSubmit();
      } catch {
        feedback('Confira o campo e toque na lupa para pesquisar.');
      } finally {
        setTimeout(() => { busy = false; button.removeAttribute('aria-busy'); }, 600);
      }
    });

    // Na barra do SEI 5, o próprio formulário fica dentro do menu recolhido.
    // Reutilize o nó com seus eventos em uma linha acessível ao toque.
    const bar = byId('divInfraBarraSistema');
    const row = dedicated && window.matchMedia('(pointer: coarse)').matches && bar && nav?.contains(bar) &&
      parent.parentElement === byId('divInfraBarraSistemaPadraoD') &&
      parent.children.length === 2 && !parent.id;
    let pending, settle;
    function size() {
      // A largura física disponível é estável durante o zoom por pinça.
      const view = window.visualViewport;
      const screenWidth = view ? view.width * view.scale : window.innerWidth;
      if (!screenWidth) return;
      const scale = Math.min(9, Math.max(1, document.documentElement.clientWidth / screenWidth));
      parent.style.setProperty('--sei-search-unit', scale + 'px');
      parent.classList.toggle('sei-pro-ios-icon', screenWidth < 360);
      status.style.setProperty('--sei-search-unit', scale + 'px');
    }
    function resize() {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(size);
      // Em uma rotação o navegador pode publicar a nova escala após o resize.
      clearTimeout(settle);
      settle = setTimeout(size, 260);
    }
    if (row) {
      bar.classList.add('sei-pro-ios-bar');
      parent.classList.add('sei-pro-ios-row');
      bar.append(parent);
      size();
      window.addEventListener('resize', resize);
      window.addEventListener('orientationchange', resize);
      window.visualViewport?.addEventListener('resize', resize);
    }
    cleanup = () => {
      clearTimeout(feedbackTimer);
      status.remove();
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
      window.visualViewport?.removeEventListener('resize', resize);
      clearTimeout(settle);
      cancelAnimationFrame(pending);
    };
  }

  attach();
  if (nav) new MutationObserver(() => {
    if (!byId(id)) attach();
  }).observe(nav, {childList:true, subtree:true});
})();
