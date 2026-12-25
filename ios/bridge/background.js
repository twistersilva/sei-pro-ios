// A ligação é efêmera e específica da origem. Se o Safari descarregar o
// processo, abrir o painel novamente pelo SEI cria um novo vínculo.
const vinculosSafari = new Map()
async function abrirPainelSafari(aba, sender) {
  const origem = sender.tab.id
  if (origem < 0 || sender.frameId !== 0 || !/^https?:\/\//.test(sender.url ?? '')) return
  const sessao = crypto.randomUUID()
  if (vinculosSafari.size >= 64) vinculosSafari.delete(vinculosSafari.keys().next().value)
  vinculosSafari.set(sessao, {origem, site: new URL(sender.url).origin})
  const hash = new URLSearchParams({ aba, origem, sessao })
  await browser.tabs.create({ url: browser.runtime.getURL('html/painel.html') + '#' + hash, active: true })
}

;(() => {
  const modais = new Map([
    ['spro-acoes-lote', 'acoes-lote'],
    ['seipro-comparador', 'comparador-documentos'],
    ...['documentos-lote', 'processos-lote', 'link-permanente', 'favoritos',
      'historico', 'projetos', 'demandas'].map(nome => ['seipro-' + nome, nome])
  ])
  const abas = ['favoritos', 'historico', 'projetos', 'demandas', 'agente']
  const laterais = new Map(abas.map(nome =>
    ['seipro-' + nome + (nome === 'agente' ? '' : '-lateral'), nome]))
  const interno = (sender, nome) => sender.url?.split(/[?#]/)[0] === browser.runtime.getURL('html/' + nome + '.html')

  async function escolher(msg) {
    const { id, modo } = msg
    if (typeof id !== 'string' || !id || !['novo', 'existente'].includes(modo)) return
    // Sincronia requer handles persistentes. Não simular uma gravação com um download.
    if (typeof globalThis.showSaveFilePicker === 'function' && typeof globalThis.showOpenFilePicker === 'function') {
      const q = new URLSearchParams({ id, modo, nome: msg.nome || '', descricao: msg.descricao || '' })
      try {
        await browser.tabs.create({ url: browser.runtime.getURL('html/escolher-arquivo.html?' + q), active: true })
        return
      } catch { /* encerrar a espera na tela que fez o pedido */ }
    }
    await browser.runtime.sendMessage({ tipo: 'arquivoEscolhidoEmJanela', id, ok: false }).catch(() => {})
  }

  browser.runtime.onMessage.addListener((msg, sender) => {
    if (!msg || !sender || (sender.id && sender.id !== browser.runtime.id)) return
    if (msg.tipo === 'ios-agente-aguardando' && sender.frameId === 0 && sender.tab &&
        /^https?:\/\//.test(sender.url ?? '')) {
      const chave = 'seipro-agente:' + sender.tab.id + ':' + new URL(sender.url).origin + ':true'
      return Promise.resolve(esperando.has(chave))
    }
    if (msg.tipo === 'escolherArquivoEmJanela' && abas.some(nome => interno(sender, nome))) return escolher(msg)
    if (msg.tipo !== 'abrirPainel' && msg.tipo !== 'abrirAgente') return
    if (!Number.isSafeInteger(sender.tab?.id)) return
    const aba = msg.tipo === 'abrirAgente' ? 'agente' : abas.includes(msg.aba) ? msg.aba : 'favoritos'
    if (sender.frameId !== 0 || !/^https?:\/\//.test(sender.url ?? '')) return
    const nome = aba === 'agente' ? 'seipro-agente' : 'seipro-' + aba + '-lateral'
    const ativo = abertos.get(nome + ':' + sender.tab.id + ':' + new URL(sender.url).origin + ':true')
    const id = ativo?.sender.tab?.id
    if (Number.isSafeInteger(id) && browser.tabs.update) {
      ativo.porta.postMessage({tipo:'ios-mostrar',aba})
      return browser.tabs.update(id, {active:true})
    }
    return abrirPainelSafari(aba, sender)
  })

  // Os modais estão na própria aba do SEI. O painel, em outra aba, pede uma
  // conexão somente com a origem que o abriu. O protocolo RPC original segue intacto.
  const esperando = new Map()
  const abertos = new Map()
  browser.runtime.onConnect.addListener(porta => {
    const pedido = /^ios-painel:(\d+):([a-z-]+):([0-9a-f-]+)$/.exec(porta.name)
    const canal = pedido?.[2] ?? porta.name
    const lateral = laterais.has(canal)
    if (!lateral && !modais.has(canal)) return
    const sender = porta.sender ?? {}
    const origem = pedido ? Number(pedido[1]) : sender.tab?.id
    const pagina = lateral ? laterais.get(canal) : modais.get(canal)
    const app = interno(sender, pagina)
    if ((sender.id && sender.id !== browser.runtime.id) || !Number.isSafeInteger(origem) || origem < 0 ||
        (!!pedido !== (lateral && app)) ||
        (!app && (sender.frameId !== 0 || !/^https?:\/\//.test(sender.url ?? '')))) {
      porta.disconnect()
      return
    }
    const vinculo = pedido && vinculosSafari.get(pedido[3])
    if (pedido && vinculo?.origem !== origem) {
      porta.postMessage({tipo:'ios-expirado'})
      porta.disconnect()
      return
    }
    const site = lateral ? (app ? vinculo.site : new URL(sender.url).origin) : ''
    const chave = canal + ':' + origem + ':' + site + ':'
    const proprio = chave + app
    const outro = chave + !app
    const atual = { porta, sender, mensagens: [], par: null, fechado: false }
    if (lateral && app) {
      if (abertos.has(proprio)) {
        porta.postMessage({tipo:'ios-em-uso'})
        porta.disconnect()
        return
      }
      atual.painel = proprio
      abertos.set(proprio, atual)
    }
    function fechar(lado, desligar = true) {
      if (!lado || lado.fechado) return
      lado.fechado = true
      clearTimeout(lado.timer)
      if (abertos.get(lado.painel) === lado) abertos.delete(lado.painel)
      if (esperando.get(lado.chave) === lado) esperando.delete(lado.chave)
      if (desligar) lado.porta.disconnect()
      fechar(lado.par)
    }
    porta.onDisconnect.addListener(() => fechar(atual, false))
    porta.onMessage.addListener(msg => {
      if (atual.fechado) return
      if (atual.par) atual.par.porta.postMessage(msg)
      else if (atual.mensagens.length < 16 && !(app && lateral)) atual.mensagens.push(msg)
      else fechar(atual)
    })
    const par = esperando.get(outro)
    if (!par) {
      fechar(esperando.get(proprio))
      atual.chave = proprio
      esperando.set(proprio, atual)
      if (app && canal === 'seipro-agente') {
        browser.tabs.sendMessage(origem, {tipo:'ios-agente-conectar'}, {frameId:0}).catch(() => {})
      }
      atual.timer = setTimeout(() => fechar(atual), 15000)
      return
    }
    esperando.delete(outro)
    clearTimeout(par.timer)
    atual.par = par
    par.par = atual
    if (lateral) {
      const aba = (app ? par : atual).sender.tab
      const painel = app ? atual : par
      painel.porta.postMessage({ tipo: 'ios-conectado', id: origem, janela: aba.windowId ?? -1 })
    }
    for (const msg of par.mensagens.splice(0)) porta.postMessage(msg)
  })
})()
