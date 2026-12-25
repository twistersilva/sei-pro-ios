import { readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const original = fileURLToPath(new URL('../dist/', import.meta.url))
const asset = file => readFileSync(new URL('./bridge/' + file, import.meta.url), 'utf8')

// Um novo build do SEI Pro pode mudar até os identificadores minificados.
// Nesse caso, falhe antes de publicar uma extensão parcialmente adaptada.
function once(code, pattern, replacement, label) {
  const matches = code.match(new RegExp(pattern.source, 'g'))
  if (matches?.length !== 1) throw new Error('Revisar adaptação para Safari em ' + label)
  return code.replace(pattern, replacement)
}

export function adaptBridge(extensionDir) {
  const base = realpathSync(extensionDir)
  if (base === realpathSync(original)) throw new Error('Use uma cópia de dist.')
  const edits = new Map()
  function edit(file, transform) {
    const path = join(base, file)
    const before = edits.get(path) ?? readFileSync(path, 'utf8')
    edits.set(path, transform(before, file))
  }

  edit('background.js', (code, file) => once(code,
    /\/\*+\s+\* Painel lateral \(html\/painel\.html[\s\S]*?\/\*+\s+\* Rotinas do Agente[\s\S]*$/,
    () => asset('background.js') + '\n', file)
    .replace('browser.runtime.onInstalled.addListener', 'browser.runtime.onInstalled?.addListener'))

  // Múltiplas abas podem conectar agentes de órgãos distintos. Só a execução
  // explícita pelo operador está habilitada até haver um agendador por conta.
  edit('js/agente/painel.js', (code, file) => {
    const manual = once(code, /this\.rodarRotinas\(\),this\.sincronizarAlarmes\(\)[\s\S]*?catch\{\}/,
      '', file)
    const semAlarme = once(manual, /async sincronizarAlarmes\(\)\{/, 'async sincronizarAlarmes(){return;', file)
    return once(semAlarme, /"A rotina roda no SEU navegador[^"]*"/,
      '"No iPhone, apenas Rodar agora executa a rotina. Confira o órgão e a unidade antes de iniciar."', file)
  })
  // Não propagar a abertura do agente para outras abas por storage.local.
  // A aba solicitada confirma a ligação no início e a cada pedido do painel.
  edit('js/init_agente.js', (code,file) => once(code,
    /let m=new Set,p=g=>\{let h=Wo\(g\)[\s\S]*?setInterval\(\(\)=>\{n&&s\(\),A\(\)\.then\(E\)\},5e3\);/,
    `async function verificarPainelIOS(){
      if(n)return;
      try{
        const aberto=await browser.runtime.sendMessage({tipo:'ios-agente-aguardando'});
        if(aberto===true&&!n)l()
      }catch{}
    }
    browser.runtime.onMessage.addListener((msg,sender)=>{
      if(sender.id===browser.runtime.id&&msg?.tipo==='ios-agente-conectar')void verificarPainelIOS()
    });
    void verificarPainelIOS();
    setInterval(()=>{if(n)s()},5e3);`,file))

  edit('js/aviso-atribuicao-bg.js', code => code
    .replace('.permissions.onAdded.addListener', '.permissions?.onAdded?.addListener')
    .replace('.notifications.onClicked.addListener', '.notifications?.onClicked?.addListener')
    .replace('.windows.update(', '.windows?.update?.('))

  // A disponibilidade do painel é determinada pelo adaptador, sem side_panel.
  for (const path of ['init_favoritos', 'init_historico', 'favoritos/opcoes', 'favoritos/app']) {
    edit('js/' + path + '.js', (code, file) => once(code,
      /!!\(\w+\.side_panel\|\|\w+\.sidebar_action\)/,
      ' typeof chrome.runtime.sendMessage==="function"', file)
      .replaceAll('No painel lateral', 'No painel em outra aba')
      .replaceAll('no painel lateral', 'no painel em outra aba'))
  }

  // Um anúncio de outra guia não deve interromper uma operação já ligada.
  for (const path of ['init_favoritos','init_historico','projetos/pagina','demandas/pagina']) {
    edit('js/' + path + '.js', (code,file) => once(code,
      /if\((\w+)\|\|!(\w+)\((\w+),!!(\w+)\?\.aberta,(\w+)\)\)return;\4\?\.fechar\(\)/,
      'if($1||$4?.aberta||!$2($3,false,$5))return;$4?.fechar()', file))
  }
  // O painel iOS é da aba, não da janela. Só a sua própria ponte pode
  // tornar visível um iframe já montado sem perder o trabalho do usuário.
  edit('js/favoritos/painel.js', (code,file) => once(code,
    /e\.sessao\.aoMudar\(i=>\{if\(!\(p in i\)\)return;[^}]+\}\),\{mostrar:g/,
    'window.addEventListener("ios-selecionar",ev=>{const id=f(ev.detail);if(id)g(id)}),{mostrar:g',file))

  const lateral = ['favoritos', 'historico', 'projetos', 'demandas']
  const modais = [...lateral, 'acoes-lote', 'documentos-lote', 'processos-lote', 'link-permanente', 'comparador']
  for (const name of modais) {
    edit('js/' + name + '/app.js', (code, file) => once(code,
      /\.startsWith\("moz-extension:"\)/, '.startsWith("safari-web-extension:")', file))
  }
  for (const name of [...lateral, 'agente']) {
    const path = name === 'agente' ? 'agente/painel' : name + '/app'
    const channel = name === 'agente' ? 'seipro-agente' : 'seipro-' + name + '-lateral'
    edit('js/' + path + '.js', (code, file) => {
      const updated = once(code,
        /chrome\.runtime\.onConnect\.addListener\((?=\w+=>\{(?:if\(|\w+\.name===))/,
        'ouvirPainelSafari("' + channel + '",', file)
      return asset('panel.js') + '\n' + updated
        .replaceAll('(await chrome.windows.getCurrent()).id', '(await chrome.windows?.getCurrent?.())?.id')
        .replaceAll(' (F5).', ' e volte a abrir o painel.')
    })
  }
  for (const path of ['agente/painel', 'estudio/estudio']) {
    edit('js/' + path + '.js', code => code
      .replace('protocol==="moz-extension:"', 'protocol==="safari-web-extension:"')
      .replaceAll('chrome.permissions.contains(', 'chrome.permissions?.contains?.(')
      .replaceAll('chrome.permissions.request(', 'chrome.permissions?.request?.(')
      .replaceAll('(await chrome.windows.getCurrent()).id', '(await chrome.windows?.getCurrent?.())?.id'))
  }
  for (const path of ['favoritos/app', 'agente/painel', 'projetos/app', 'demandas/app']) {
    edit('js/' + path + '.js', (code, file) => once(code,
      /typeof (\w+)\.showSaveFilePicker=="function"/,
      'typeof $1.showSaveFilePicker=="function"&&typeof $1.showOpenFilePicker=="function"', file))
  }
  for (const [path, text] of edits) writeFileSync(path, text)
}
