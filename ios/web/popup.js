(() => {
  const api = globalThis.browser ?? globalThis.chrome;
  const button = document.getElementById('desktop');
  const help = document.getElementById('desktop-help');

  const options = document.getElementById('width-options');
  const select = document.getElementById('width');
  const manual = document.getElementById('manual');
  const pixels = document.getElementById('pixels');
  let timer, revision = 0, current = 1024;

  async function update(changes = {}, poll = false) {
    const request = ++revision;
    clearTimeout(timer);
    if (!poll) button.disabled = select.disabled = manual.querySelector('button').disabled = true;
    try {
      const [tab] = await api.tabs.query({active:true, currentWindow:true});
      const response = await api.tabs.sendMessage(tab.id,
        {tipo:'sei-pro-ios-visualizacao', ...changes}, {frameId:0});
      if (request !== revision) return;
      if (typeof response?.computador !== 'boolean') throw Error();
      button.setAttribute('aria-checked', String(response.computador));
      options.hidden = !response.computador;
      current = response.atual || 1024;
      if (!poll) {
        select.value = String(response.largura);
        if (!select.value) select.value = 'custom';
        manual.hidden = select.value !== 'custom';
        pixels.value = current;
      }
      const size = current.toLocaleString('pt-BR') + ' px';
      let info = 'Veja a árvore e os botões do processo juntos, como no computador.';
      if (response.computador) {
        info = response.ajustando ? 'Ajustando a página em ' + size + '…'
          : response.limitada ? 'A página continua compacta. Experimente outra largura.'
          : 'Largura de ' + size + '. Amplie com dois dedos.';
      }
      if (response.temporaria) info += ' Preferência temporária.';
      help.textContent = info;
      button.disabled = select.disabled = manual.querySelector('button').disabled = false;
      if (response.ajustando) timer = setTimeout(() => update({}, true), 600);
    } catch {
      if (request !== revision) return;
      options.hidden = true;
      button.disabled = true;
      help.textContent = 'Abra uma tela do SEI e permita o acesso da extensão no Safari.';
    }
  }
  button.addEventListener('click', () => update({alternar:true}));
  select.addEventListener('change', () => {
    manual.hidden = select.value !== 'custom';
    if (!manual.hidden) {
      pixels.value = current;
      pixels.focus();
      pixels.select();
    } else update({largura:select.value === 'auto' ? 'auto' : Number(select.value)});
  });
  manual.addEventListener('submit', event => {
    event.preventDefault();
    if (!select.disabled && pixels.checkValidity()) update({largura:pixels.valueAsNumber});
  });
  update();
})();
