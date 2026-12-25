import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../web/session.js',import.meta.url),'utf8');
const ro='https://sei.sistemas.ro.gov.br', pvh='https://sei.portovelho.ro.gov.br';
const path='/sei/controlador.php?acao=procedimento_controlar';
const loginPmpv='/sip/login.php?sigla_sistema=SEI&sigla_orgao_sistema=PMPV';

async function open(origin=ro, route=path, auto=false, layout=390, context={}) {
  const location=new URL(origin+route);
  const nodes=[], events={}, clicks=[];
  function create(tag,textContent='') {
    const el={tag,textContent,get innerText(){return this.rendered ?? this.textContent;},append(){},setAttribute(){},getAttribute:()=>null,focus(){},hasAttribute:()=>false,
      addEventListener(name,fn){events[name]=fn;}, getClientRects:()=>[{width:100,height:44,left:0,top:0}],closest:()=>null,
      click(){clicks.push(el.textContent);},classList:{toggle(){}},attachShadow:()=>create('root')};
    nodes.push(el);
    return el;
  }
  const native=create('button','Renovar sessão');
  native.getBoundingClientRect=()=>native.getClientRects()[0];
  native.contains=el=>el===native;
  const alert=Object.assign(create('div','Sua sessão vai expirar.'),{id:'divInfraAviso',
    querySelector:()=>null,querySelectorAll:()=>[native]});
  const user=create('user'), pass=create('pass'), access=create('submit','Acessar');
  user.matches=pass.matches=()=>true;
  Object.defineProperty(pass,'value',{get(){throw Error('Leitura da senha');}});
  const form=Object.assign(create('form'),{action:location.href,method:'post',
    querySelector:s=>s.startsWith('input#txt')?user:s.startsWith('input[name')?pass:s.startsWith('#sbm')?access:null});
  user.form=pass.form=access.form=form;
  const document=Object.assign(create('document'),{referrer:context.referrer || '',body:create('body'),createElement:create,documentElement:{clientWidth:layout},
    getElementById:()=>null,elementFromPoint:()=>native,hasFocus:()=>true,querySelectorAll:()=>[alert],
    querySelector:s=>s==='form#frmLogin'?form:s.includes('#lnkInfraUnidade')});
  const styles=new Map();
  document.body.append=el=>{el.style={setProperty:(k,v)=>styles.set(k,v)};};
  const window=create('window');
  window.top=window;
  window.BroadcastChannel=context.Channel;
  window.visualViewport={width:layout,height:800,offsetLeft:0,offsetTop:0,scale:390/layout,addEventListener(name,fn){this[name]=fn;}};
  const tab={window,document,location,URL,AbortController,queueMicrotask,performance:{timeOrigin:context.start || 123,now:()=>10},
    localStorage:context.store || {getItem:()=>null,setItem(){},removeItem(){}},browser:{storage:{local:{get:async k=>({[k]:{auto}})}}},
    MutationObserver:class{observe(){}},getComputedStyle:el=>({visibility:'visible',opacity:el.opacity ?? '1',clipPath:el.clipPath || 'none'}),
    requestAnimationFrame(fn){fn();},cancelAnimationFrame(){},
    setTimeout(fn,ms){if(ms===200)fn();},clearTimeout(){}};
  if (context.loading) { document.readyState='loading'; document.body=null; }
  runInNewContext(script,tab);
  await new Promise(resolve=>setImmediate(resolve));
  return {tab,document,clicks,alert,native,form,events,access,pass,styles,
    control:label=>nodes.find(e=>e.textContent===label),
    use:()=>events.pointerdown({target:document,isTrusted:true})};
}

test('mantém o tamanho de toque em larguras de computador e preserva o zoom por pinça',async()=>{
  const a=await open(pvh,path,false,1024);
  const view=a.tab.window.visualViewport;
  const unit=()=>a.styles.get('--sei-session-unit');
  assert.equal(unit(),1024/390+'px');
  a.document.documentElement.clientWidth=2560;
  Object.assign(view,{width:2560,scale:320/2560});
  a.events.resize();
  assert.equal(unit(),'8px');
  // A pinça reduz a largura visível e aumenta a escala na mesma proporção.
  view.width/=2;
  view.scale*=2;
  view.resize();
  assert.equal(unit(),'8px');
  assert.equal(view.scale,0.25);
  a.document.documentElement.clientWidth=320;
  Object.assign(view,{width:320,scale:1});
  a.events.orientationchange();
  assert.equal(unit(),'1px');
  assert.deepEqual(a.clicks,[]);
});

test('exige uso recente e aba visível, com um único pedido por aviso',async()=>{
  const a=await open(ro,path,true);
  assert.deepEqual(a.clicks,[]);
  a.document.hidden=true;
  a.use();
  a.document.hidden=false;
  a.events.visibilitychange();
  assert.deepEqual(a.clicks,[]);
  a.use();
  a.use();
  assert.deepEqual(a.clicks,['Renovar sessão']);
  const b=await open(pvh);
  b.use();
  assert.deepEqual(b.clicks,[]);
  b.control('Renovar agora').onclick({isTrusted:true});
  assert.deepEqual(b.clicks,['Renovar sessão']);
  assert.equal(b.control('Abrir SEI em nova aba').href,pvh+'/sei/');
});

test('evita renovação com aviso ambíguo, expiração, senha adicional ou aba anterior',async()=>{
  for(const change of [
    a=>{a.native.textContent='OK';}, a=>{a.native.form=a.form;},
    a=>{a.alert.textContent='Sua sessão expirou.';},
    a=>{a.tab.localStorage.getItem=()=>999;}, a=>{a.document.querySelector=()=>true;}
  ]) {
    const a=await open(pvh,path,true);
    change(a);
    a.use();
    assert.deepEqual(a.clicks,[]);
  }
});

test('atalho do SIP exige gesto e mesma origem sem consultar o valor da senha',async()=>{
  const login='/sip/login.php?sigla_sistema=SEI&sigla_orgao_sistema=RO';
  const a=await open(ro,login);
  const enter=a.control('Entrar com senha salva');
  enter.onclick({isTrusted:false});
  assert.deepEqual(a.clicks,[]);
  enter.onclick({isTrusted:true});
  assert.deepEqual(a.clicks,['Acessar']);
  a.form.action=pvh+login;
  enter.onclick({isTrusted:true});
  assert.deepEqual(a.clicks,['Acessar']);
  assert.equal((await open(pvh,login)).control('Entrar com senha salva'),undefined);
});

test('SIP de Porto Velho aguarda o preenchimento do Safari e permite uma única tentativa',async()=>{
  const a=await open(pvh,loginPmpv);
  a.pass.matches=()=>false;
  a.control('Entrar com senha salva').onclick({isTrusted:true});
  assert.deepEqual(a.clicks,[]);
  a.pass.matches=()=>true;
  a.events.input({isTrusted:false,target:a.pass});
  await Promise.resolve();
  assert.deepEqual(a.clicks,[]);
  a.events.input({isTrusted:true,target:a.pass});
  a.events.change({isTrusted:true,target:a.pass});
  await Promise.resolve();
  assert.deepEqual(a.clicks,['Acessar']);
  assert.equal((await open(ro,loginPmpv)).control('Entrar com senha salva'),undefined);
});

test('não inicia o login com destino ou método sobrescrito no botão Acessar',async()=>{
  for(const override of ['formaction','formmethod','formtarget']) {
    const a=await open(pvh,loginPmpv);
    a.access.hasAttribute=name=>name===override;
    a.control('Entrar com senha salva').onclick({isTrusted:true});
    assert.deepEqual(a.clicks,[],override);
    assert.equal(a.events.input,undefined,override);
  }
});

test('revalida o SIP entre o toque e a confirmação do Safari',async()=>{
  for(const change of [
    a=>{a.access.hasAttribute=name=>name==='formaction';},
    a=>{a.access.hasAttribute=name=>name==='formmethod';},
    a=>{a.access.hasAttribute=name=>name==='formtarget';},
    a=>{a.form.action=ro+loginPmpv;},
    a=>{a.form.action=pvh+loginPmpv.replace('PMPV','RO');},
    a=>{a.form.method='get';},
    a=>{a.access.disabled=true;},
    a=>{a.document.hasFocus=()=>false;},
    a=>{a.document.hidden=true;}
  ]) {
    const a=await open(pvh,loginPmpv);
    a.pass.matches=()=>false;
    a.control('Entrar com senha salva').onclick({isTrusted:true});
    change(a);
    a.pass.matches=()=>true;
    a.events.input({isTrusted:true,target:a.pass});
    await Promise.resolve();
    assert.deepEqual(a.clicks,[],String(change));
  }
});

test('exclui outros domínios, assinaturas e acesso externo',async()=>{
  for(const a of [await open('https://sei.example.invalid'),await open(ro,'/sei/controlador.php?acao=documento_assinar'),
    await open(pvh,'/sei/controlador_externo.php')]) assert.equal(a.control('Sessão'),undefined);
});

test('outro login SIP bloqueia a renovação da aba anterior mesmo sem a proteção original',async()=>{
  const values=new Map();
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const old=await open(pvh,path,true,390,{store,start:100});
  const fresh=await open(pvh,path,true,390,{store,start:300,referrer:pvh+loginPmpv});
  await open(pvh,path,true,390,{store,start:200,referrer:pvh+loginPmpv});
  assert.equal(store.getItem('seipro_sessaoInicio'),null);
  assert.deepEqual([...values.values()],['300']);
  old.use();
  old.control('Renovar agora').onclick({isTrusted:true});
  assert.deepEqual(old.clicks,[]);
  fresh.use();
  assert.deepEqual(fresh.clicks,['Renovar sessão']);
});

test('bloqueia renovação quando o armazenamento entre abas estiver indisponível',async()=>{
  const store={getItem(){throw Error('armazenamento bloqueado');}};
  const a=await open(ro,path,true,390,{store});
  a.use();
  assert.deepEqual(a.clicks,[]);
});

test('não usa textos ocultos nem ações transparentes para renovar',async()=>{
  for (const hide of [
    a=>{a.alert.rendered='Aviso geral';},
    a=>{a.alert.getClientRects=()=>[{width:100,height:0}];},
    a=>{a.native.getClientRects=()=>[{width:0,height:0}];},
    a=>{a.document.elementFromPoint=()=>null;},
    a=>{a.native.rendered='OK';},
    a=>{a.native.opacity='0';},
    a=>{a.native.parentElement={opacity:'0'};},
    a=>{a.alert.opacity='0';},
    ...[{clipPath:'inset(50%)'},{getClientRects:()=>[{left:-9999,top:0,width:100,height:24}]}].map(css=>a=>{
      const span={...a.native,textContent:'Sua sessão vai expirar.',...css};
      a.alert.querySelectorAll=s=>s==='*'?[a.native,span]:[a.native];
    }),
    ...['Sua sessão vai expirar.', 'Renovar sessão'].map(text=>a=>{
      const span={...a.native,textContent:text,opacity:'0'};
      a.alert.querySelectorAll=s=>s==='*'?[a.native,span]:[a.native];
    })
  ]) {
    const a=await open(ro,path,true);
    hide(a);
    a.use();
    assert.deepEqual(a.clicks,[]);
  }
});

test('avisa uma aba aberta mesmo quando não há espaço para salvar o novo login',async()=>{
  const peers=new Set();
  class Channel {
    constructor(name) { this.name=name; peers.add(this); }
    postMessage(data) {
      for (const peer of peers) if (peer!==this && peer.name===this.name) peer.onmessage?.({data});
    }
    close() { peers.delete(this); }
  }
  let full=true;
  const store={getItem:()=>null,setItem(){if(full)throw Error('quota');},removeItem(){}};
  const old=await open(pvh,path,true,390,{store,Channel,start:100});
  const loading=await open(pvh,path,true,390,{store,Channel,start:150,loading:true});
  const fresh=await open(pvh,path,true,390,{store,Channel,start:200,referrer:pvh+loginPmpv});
  full=false;
  loading.document.body=old.document.body;
  loading.events.DOMContentLoaded();
  await new Promise(resolve=>setImmediate(resolve));
  old.use();
  loading.use();
  fresh.use();
  assert.deepEqual(old.clicks,[]);
  assert.deepEqual(loading.clicks,[]);
  assert.deepEqual(fresh.clicks,[]);
});

test('a aba iniciada antes do login e carregada depois recusa renovação sem armazenamento gravável',async()=>{
  const store={getItem:()=>null,setItem(){throw Error('quota');}};
  await open(pvh,path,true,390,{store,start:200,referrer:pvh+loginPmpv});
  const delayed=await open(pvh,path,true,390,{store,start:100});
  delayed.use();
  delayed.control('Renovar agora').onclick({isTrusted:true});
  assert.deepEqual(delayed.clicks,[]);
});

test('o retorno do SIP invalida a aba antiga antes da criação do corpo da página',async()=>{
  const values=new Map();
  const store={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
  const old=await open(pvh,path,true,390,{store,start:100});
  const fresh=await open(pvh,path,true,390,{store,start:200,referrer:pvh+loginPmpv,loading:true});
  assert.equal(fresh.document.body,null);
  old.use();
  assert.deepEqual(old.clicks,[]);
  assert.equal(fresh.control('Renovar agora'),undefined);
  fresh.document.body=old.document.body;
  fresh.events.DOMContentLoaded();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(fresh.control('Renovar agora'));
});
