import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../web/desktop.js',import.meta.url),'utf8');
const popup={url:'safari-web-extension://local/ios/popup.html'};
const mobile='width=device-width, initial-scale=1, maximum-scale=1';

function open({viewport=mobile, nested=false, login=false, storage=new Map(),
               origin='https://sei.example.invalid', threshold=992, treeHidden='', fallback=false}={}) {
  let listener, applied=viewport, tag, task, pixels=390;
  const signal = {};
  function meta() {
    return {
      getAttribute:()=>viewport,
      set content(value){applied=value; pixels=Number(/^width=(\d+)/.exec(value)?.[1] || 390);},
      remove(){tag=null;}
    };
  }
  if (viewport!==null) tag=meta();
  const window={addEventListener(name,fn){signal[name]=fn;},get innerWidth(){return pixels;}};
  window.top=nested ? {} : window;
  const document={
    head:{querySelectorAll:()=>tag?[tag]:[],append:node=>{tag=node;}},
    addEventListener(name,fn){signal[name]=fn;},
    getElementById(id){
      if(id==='ifrArvore' && treeHidden) {
        return {tree:true,getAttribute:()=>null,style:{display:treeHidden==='manual'?'none':''}};
      }
      if (id!=='ifrConteudoVisualizacao') return null;
      return {getAttribute:()=>null,style:{},contentDocument:{getElementById(name){
        const shown=(name==='divArvoreAcoesMovel')===(pixels<threshold);
        return {getBoundingClientRect:()=>({width:shown?500:0,height:40})};
      }}};
    },
    createElement:meta,
    querySelector:s=>s.includes('#frmLogin')?login:true
  };
  const runtime={getURL:p=>'safari-web-extension://local/'+p,onMessage:{addListener(fn){listener=fn;}}};
  const sessionStorage={getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
  const local={get:async k=>({[k]:storage.get(k)}),set:async obj=>storage.set(...Object.entries(obj)[0])};
  runInNewContext(script,{window,document,location:{origin,protocol:'https:',pathname:'/orgaos/sei/controlador.php'},
    browser:{runtime,storage:fallback?undefined:{local}},sessionStorage,
    getComputedStyle:el=>({display:el.tree && pixels<1200?'none':'block'}),
    setTimeout(fn){task=fn;return 1;},clearTimeout(){task=null;}});
  return {active:!!listener, hasMeta:()=>!!tag, width:()=>applied,
    send:(alternar=true,sender=popup,largura)=>listener({tipo:'sei-pro-ios-visualizacao',alternar,largura},sender),
    run(count=20){for(let i=0; i<count && task; i++){const fn=task;task=null;fn();}},
    frame(limit){threshold=limit;signal.load({target:{id:'ifrConteudoVisualizacao'}});}};
}

test('a consulta não altera a tela e o segundo toque restaura a largura original',async()=>{
  const tab=open();
  assert.equal((await tab.send(false)).computador,false);
  assert.equal(tab.width(),mobile);
  assert.equal((await tab.send()).computador,true);
  assert.match(tab.width(),/width=1024.*user-scalable=yes/);
  assert.equal((await tab.send()).computador,false);
  assert.equal(tab.width(),mobile);
});

test('limpa a largura temporária se o site não declarou viewport e mantém a escolha durante a navegação',async()=>{
  const storage=new Map();
  await open({storage}).send();
  const tab=open({storage,viewport:null});
  await tab.send(false);
  assert.equal(tab.hasMeta(),true);
  assert.match(tab.width(),/width=1024/);
  assert.equal(open().width(),mobile);
  await tab.send();
  assert.equal(tab.width(),'');
  assert.equal(tab.hasMeta(),false);
  assert.equal((await open({storage}).send(false)).computador,false);
});

test('automática espera dois sinais compactos, reavalia o quadro e para no primeiro tamanho suficiente',async()=>{
  const tab=open({threshold:1200});
  assert.equal((await tab.send()).largura,'auto');
  tab.run(1);
  assert.equal((await tab.send(false)).atual,1024);
  tab.run();
  assert.equal((await tab.send(false)).atual,1280);
  tab.frame(1400);
  tab.run();
  assert.equal((await tab.send(false)).atual,1440);
  tab.frame(3000);
  tab.run();
  const state=await tab.send(false);
  assert.equal(state.atual,2048);
  assert.equal(state.limitada,true);
  assert.equal(state.ajustando,false);
});

test('aumenta se só a árvore foi ocultada pelo CSS e respeita o recolhimento manual',async()=>{
  for(const [treeHidden,expected] of [['css',1280],['manual',1024]]) {
    const tab=open({treeHidden});
    await tab.send();
    tab.run();
    assert.equal((await tab.send(false)).atual,expected);
  }
});

test('valor manual interrompe o automático, persiste por site e pode ser substituído ou desativado',async()=>{
  const storage=new Map();
  const tab=open({storage,threshold:1400});
  await tab.send();
  await tab.send(false,popup,1117);
  tab.run();
  assert.equal((await tab.send(false)).atual,1117);
  for(const invalid of [991,2561,1000.4,'1600',null]) {
    assert.equal((await tab.send(false,popup,invalid)).atual,1117);
  }
  assert.equal((await open({storage}).send(false)).atual,1117);
  assert.equal((await open({storage,origin:'https://outro.invalid'}).send(false)).computador,false);
  await tab.send(false,popup,'auto');
  await tab.send();
  tab.run();
  assert.equal(tab.width(),mobile);
});

test('continua funcionando por sessão se a extensão não puder salvar a largura',async()=>{
  const storage=new Map();
  const tab=open({storage,fallback:true});
  assert.equal((await tab.send(true,popup,1440)).temporaria,true);
  assert.equal((await open({storage,fallback:true}).send(false)).atual,1440);
});

test('não altera login, quadros internos ou pedidos de mensagens de uma página',()=>{
  assert.equal(open({login:true}).active,false);
  assert.equal(open({nested:true}).active,false);
  const tab=open();
  assert.equal(tab.send(true,{url:'https://example.invalid/'}),undefined);
  assert.equal(tab.width(),mobile);
});
