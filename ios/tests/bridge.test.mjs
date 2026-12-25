import { spawnSync } from 'node:child_process'
import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { fileURLToPath } from 'node:url'
import { adaptBridge } from '../bridge.mjs'

const dist = fileURLToPath(new URL('../../dist/', import.meta.url))
const base = 'safari-web-extension://local/'
const read = url => readFileSync(url, 'utf8')
const asset = name => read(new URL('../bridge/' + name + '.js', import.meta.url))

function evento() {
  const ouvintes = new Set()
  return {
    addListener: fn => ouvintes.add(fn),
    removeListener: fn => ouvintes.delete(fn),
    emit: (...args) => [...ouvintes].map(fn => fn(...args))[0]
  }
}

function montar() {
  const tabs = []
  const messages = []
  const runtime = {
    id: 'test', getURL: path => base + path,
    onMessage: evento(), onConnect: evento(),
    sendMessage: async msg => messages.push(msg)
  }
  const browser = { runtime, tabs: { sendMessage: async (id,msg)=>messages.push({id,msg}), create: async tab => tabs.push(tab) } }
  const context = { browser, URL, crypto: {randomUUID:()=> "a7b9"}, URLSearchParams, setTimeout: () => 0, clearTimeout() {} }
  runInNewContext(asset('background'), context)
  function porta(name, url, id = 43, frameId = 0) {
    const port = {
      name, sender: { url, frameId, tab: { id, windowId: 7 } },
      onMessage: evento(), onDisconnect: evento(), recebidas: [],
      disconnect() { this.fechada = true },
      postMessage(msg) { this.recebidas.push(msg) }
    }
    runtime.onConnect.emit(port)
    return port
  }
  return { tabs, messages, runtime, context, porta }
}

test('adapta a cópia e protege a distribuição original', t => {
  assert.throws(() => adaptBridge(dist), /cópia/)
  const dir = mkdtempSync(join(tmpdir(), 'sei-ios-bridge-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const path of ['background.js', 'js']) {
    cpSync(join(dist, path), join(dir, path), { recursive: true, filter: src => !src.endsWith('lib') })
  }
  adaptBridge(dir)
  const scripts = [
    'init_favoritos', 'init_historico', 'favoritos/opcoes', 'aviso-atribuicao-bg',
    'agente/painel', 'estudio/estudio',
    ...['favoritos','historico','projetos','demandas','acoes-lote','documentos-lote',
      'processos-lote','link-permanente','comparador'].map(id => id + '/app')
  ]
  for (const path of ['background.js', ...scripts.map(id => 'js/' + id + '.js')]) {
    const check = spawnSync(process.execPath, ['--input-type=module', '--check'], {
      input: read(join(dir, path)), encoding: 'utf8', maxBuffer: 4096 * 1024
    })
    assert.equal(check.status, 0, path + ' ' + check.stderr.slice(-450))
  }
  // Exercitar a guarda efetiva dos quatro scripts em duas abas, com uma
  // operação ativa na primeira e um novo pedido chegando à segunda.
  for (const id of ['init_favoritos','init_historico','projetos/pagina','demandas/pagina']) {
    const script = read(join(dir,'js/'+id+'.js'))
    const guard = script.match(/if\((\w+)\|\|(\w+)\?\.aberta\|\|!(\w+)\((\w+),false,(\w+)\)\)return;\2\?\.fechar\(\)/)
    assert.ok(guard,id)
    let interrompida = false
    const abrir = runInNewContext('('+guard.slice(1).join(',')+')=>{'+guard[0]+';return true}')
    const ativa = {aberta:true,fechar:()=>{interrompida=true}}
    assert.equal(abrir(false,ativa,()=>true,'guiaB',new Set()),undefined)
    assert.equal(abrir(false,null,()=>true,'guiaB',new Set()),true)
    assert.equal(interrompida,false)
  }
  const shell = read(join(dir,'js/favoritos/painel.js'))
  assert.equal(spawnSync(process.execPath,['--check'],{input:shell}).status,0)
  assert.match(shell,/ios-selecionar/)
  const bg = read(join(dir, 'background.js'))
  assert.doesNotMatch(bg, /chrome\.sidePanel|chrome\.windows|sidebarAction|gravarAbaDoPainel/)
  assert.match(bg, /abrirPainelSafari/)
  const content = read(join(dir,'js/init_agente.js'))
  assert.doesNotMatch(content, /A\(\)\.then\(E\)/)
  assert.match(content, /ios-agente-aguardando/)
  assert.equal(spawnSync(process.execPath,['--check'],{input:content}).status,0)
  assert.doesNotMatch(bg, /alarms\.onAlarm/)
  const agent = read(join(dir,'js/agente/painel.js'))
  assert.doesNotMatch(agent, /this\.rodarRotinas\(\)|agente-vivo/)
  assert.match(agent, /this\.rodarRotina\(\w+,"manual"\)/)
  assert.match(agent, /async sincronizarAlarmes\(\)\{return;/)
  const panel = read(join(dir, 'js/demandas/app.js'))
  assert.match(panel, /ouvirPainelSafari\("seipro-demandas-lateral"/)
  assert.match(panel, /safari-web-extension:/)
  assert.doesNotMatch(panel, /moz-extension:/)
})

test('abre o painel pedido na guia vinculada sem expor a URL do processo', async () => {
  const { runtime, tabs } = montar()
  const sender = { tab: { id: 43 }, frameId:0, url: 'https://sei.example/privado' }
  for (const aba of ['favoritos', 'historico', 'projetos', 'demandas', 'agente']) {
    await runtime.onMessage.emit(aba === 'agente' ? { tipo: 'abrirAgente' } : { tipo: 'abrirPainel', aba }, sender)
    assert.equal(tabs.at(-1).url, base + 'html/painel.html#aba=' + aba + '&origem=43&sessao=a7b9')
  }
  await runtime.onMessage.emit({ tipo: 'abrirPainel' }, { id: 'outro', ...sender })
  assert.equal(tabs.length, 5)
})

test('sem seletor persistente cancela a espera e evita uma janela vazia', async () => {
  const { runtime, messages, tabs, context } = montar()
  const sender = { url: base + 'html/agente.html' }
  const msg = { tipo: 'escolherArquivoEmJanela', modo: 'novo', id: 'abc', nome: 'meu &.json' }
  await runtime.onMessage.emit(msg, sender)
  assert.equal(tabs.length, 0)
  assert.equal(messages[0].ok, false)
  context.showOpenFilePicker = context.showSaveFilePicker = () => {}
  await runtime.onMessage.emit(msg, sender)
  assert.equal(new URL(tabs[0].url).searchParams.get('nome'), msg.nome)
})

test('modais pareiam por aba, retêm a apresentação inicial e rejeitam subframes externos', () => {
  const { porta } = montar()
  const site = 'https://sei.example/sei/'
  const canal = 'seipro-comparador'
  assert.match(read(join(dist,'js/init_comparador.js')), /comparador-documentos\.html/)
  assert.equal(porta(canal, base + 'html/comparador.html',43,2).fechada,true)
  const origem = porta(canal, site)
  origem.onMessage.emit('ola')
  const outra = porta(canal, base + 'html/comparador-documentos.html', 11, 3)
  const app = porta(canal, base + 'html/comparador-documentos.html#modo=modal', 43, 2)
  assert.deepEqual(outra.recebidas, [])
  assert.deepEqual(app.recebidas, ['ola'])
  app.onMessage.emit('pedido')
  assert.deepEqual(origem.recebidas, ['pedido'])
  assert.equal(porta(canal, site, 43, 2).fechada, true)
  origem.onDisconnect.emit()
  assert.equal(app.fechada, true)
})

test('o agente fica vinculado à guia de origem em ambas as direções', async () => {
  const { porta, runtime } = montar()
  await runtime.onMessage.emit({tipo:'abrirAgente'},{url:'https://sei.example/',tab:{id:43},frameId:0})
  const pedido = 'ios-painel:43:seipro-agente:a7b9'
  assert.equal(porta(pedido, 'https://sei.example/').fechada, true)
  const app = porta(pedido, base + 'html/agente.html', 5, 4)
  const espera = (id,url) => runtime.onMessage.emit({tipo:'ios-agente-aguardando'},{url,tab:{id},frameId:0})
  assert.equal(await espera(42,'https://sei.example/'),false)
  assert.equal(await espera(43,'https://outro.example/'),false)
  assert.equal(await espera(43,'https://sei.example/'),true)
  const siteB = porta('seipro-agente','https://outro.example/',43)
  assert.equal(app.recebidas.length,0)
  assert.equal(siteB.recebidas.length,0)
  const outra = porta('seipro-agente', 'https://sei.example/', 42)
  const origem = porta('seipro-agente', 'https://sei.example/')
  assert.equal(app.recebidas[0].id, 43)
  app.onMessage.emit('consulta')
  assert.deepEqual(outra.recebidas, [])
  assert.deepEqual(origem.recebidas, ['consulta'])
  origem.onMessage.emit('resposta')
  assert.equal(app.recebidas[1], 'resposta')
  app.onDisconnect.emit()
  assert.equal(origem.fechada, true)
})

test('o receptor aceita apenas a confirmação do relé para a guia indicada pelo painel', () => {
  const { context, runtime } = montar()
  const nome = 'seipro-demandas-lateral'
  const porta = { onMessage: evento(), onDisconnect: evento() }
  let pedido, aceita
  runtime.connect = ({ name }) => { pedido = name; return porta }
  const location = { href: 'https://sei.example/#origem=42&sessao=a7b9', hash: '#origem=42&sessao=a7b9' }
  Object.assign(context, { parent: { location }, addEventListener() {}, document: { addEventListener() {} } })
  runInNewContext(asset('panel'), context)
  context.ouvirPainelSafari(nome, p => { aceita = p })
  assert.equal(pedido, undefined)
  location.href = base + 'html/painel.html#origem=42&sessao=a7b9'
  context.ouvirPainelSafari(nome, p => { aceita = p })
  assert.equal(pedido, 'ios-painel:42:' + nome + ':a7b9')
  porta.onMessage.emit({ tipo: 'ios-conectado', id: 51 })
  assert.equal(aceita, undefined)
  porta.onMessage.emit({ tipo: 'ios-conectado', id: 42, janela: 1 })
  assert.equal(aceita.sender.tab.id, 42)
  assert.equal(aceita.name, nome)
})

test('reabrir o agente preserva a execução e focaliza a aba associada', async () => {
  const {porta,tabs,runtime,context} = montar()
  const sender = {tab:{id:43},url:'https://sei.example/privado',frameId:0}
  const abrir = () => runtime.onMessage.emit({tipo:'abrirAgente'},sender)
  const focos = []
  context.browser.tabs.update = async id => focos.push(id)
  await abrir()
  const painel = () => porta('ios-painel:43:seipro-agente:a7b9',base+'html/agente.html',5,4)
  const app = painel()
  const origem = porta('seipro-agente',sender.url)
  await abrir()
  assert.equal(tabs.length,1)
  assert.deepEqual(focos,[5])
  assert.equal(app.recebidas.at(-1).tipo,'ios-mostrar')
  assert.equal(app.recebidas.at(-1).aba,'agente')
  const segundo = painel()
  assert.equal(segundo.recebidas[0].tipo,'ios-em-uso')
  assert.equal(segundo.fechada,true)
  app.onMessage.emit('continua')
  assert.deepEqual(origem.recebidas,['continua'])
  app.onDisconnect.emit()
  await abrir()
  assert.equal(tabs.length,2)
})
