// Executado dentro do iframe do painel. Um site com um iframe de recurso
// acessível não pode escolher o alvo pelo fragmento desse iframe.
function ouvirPainelSafari(canal, aceitar) {
  let origem, sessao
  try {
    if (parent.location.href.split('#')[0] !== browser.runtime.getURL('html/painel.html')) return
    origem = new URLSearchParams(parent.location.hash.slice(1)).get('origem')
    sessao = new URLSearchParams(parent.location.hash.slice(1)).get('sessao')
    if (!sessao || !/^[0-9a-f-]+$/.test(sessao)) return
    if (!origem || !/^\d+$/.test(origem)) return
  } catch { return }
  let ativa = true
  let porta
  function conectar() {
    if (!ativa || porta) return
    const p = browser.runtime.connect({ name: 'ios-painel:' + origem + ':' + canal + ':' + sessao })
    porta = p
    function pronto(msg) {
      if (msg?.tipo === 'ios-expirado' || msg?.tipo === 'ios-em-uso') {
        ativa = false
        const aviso = document.createElement('p')
        aviso.setAttribute('role','alert')
        aviso.textContent = msg.tipo === 'ios-em-uso'
          ? 'Este painel já está aberto. Volte à outra aba do SEI Pro.'
          : 'Conexão encerrada. Volte à aba do SEI para abrir o painel novamente.'
        document.body.prepend(aviso)
        return
      }
      if (msg?.tipo !== 'ios-conectado' || String(msg.id) !== origem) return
      p.onMessage.removeListener(pronto)
      aceitar({
        name: canal,
        sender: { frameId: 0, tab: { id: msg.id, windowId: msg.janela } },
        onMessage: p.onMessage,
        onDisconnect: p.onDisconnect,
        postMessage: valor => p.postMessage(valor),
        disconnect: () => p.disconnect()
      })
    }
    p.onMessage.addListener(msg => {
      if (msg?.tipo === 'ios-mostrar' && typeof msg.aba === 'string') {
        parent.dispatchEvent(new parent.CustomEvent('ios-selecionar',{detail:msg.aba}))
      }
    })
    p.onMessage.addListener(pronto)
    p.onDisconnect.addListener(() => {
      void browser.runtime.lastError
      porta = null
      if (ativa && !document.hidden) setTimeout(conectar, 1000)
    })
  }
  addEventListener('pagehide', () => { ativa = false; porta?.disconnect(); porta = null })
  addEventListener('pageshow', () => { ativa = true; conectar() })
  document.addEventListener('visibilitychange', () => { if (!document.hidden) conectar() })
  conectar()
}
