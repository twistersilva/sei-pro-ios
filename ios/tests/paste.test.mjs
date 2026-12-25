import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const script=readFileSync(new URL('../web/paste.js',import.meta.url),'utf8');

function open({login=false,frame=false,withImage=true,action,read=async()=>'  00123456  '}={}) {
  const location=new URL('https://sei.example.invalid/sei/controlador.php?acao=procedimento_trabalhar');
  const window={matchMedia:()=>({matches:false})};
  window.top=frame?{}:window;
  const events=[];
  const form={
    isConnected:true, parentElement:{classList:{add(){}},children:[{}]},
    action:action??new URL('?acao=protocolo_pesquisa_rapida',location).href,
    after(button){nodes[button.id]=button;},
    querySelector:()=>withImage?{click:()=>events.push('lupa')}:null,
    requestSubmit:()=>events.push('envio')
  };
  const field={form,type:'text',isConnected:true,value:'original',maxLength:-1,
    focus:()=>events.push('foco'),dispatchEvent:e=>events.push(e.type),reportValidity:()=>true};
  const nodes={frmProtocoloPesquisaRapida:form,txtPesquisaRapida:field};
  function element(){
    return {isConnected:true,append(){},setAttribute(){},removeAttribute(){},
      addEventListener(type,fn){this[type]=fn;}};
  }
  const document={getElementById:id=>nodes[id],createElement:element,createElementNS:element,
    querySelector:()=>login,body:{append(node){nodes[node.id]=node;}}};
  const navigator={clipboard:{readText(){events.push('ler');return read();}}};
  runInNewContext(script,{URL,Event,window,location,document,navigator,setTimeout(){},clearTimeout(){}});
  const button=nodes['sei-pro-ios-paste'];
  return {field,form,events,button,click:(trusted=true)=>button.click({isTrusted:trusted}),
    status:()=>nodes['sei-pro-ios-paste-status'].textContent};
}

test('aciona a lupa uma única vez após toque, mantém zeros e avisa o filtro do SEI Pro',async()=>{
  const page=open();
  await page.click(false);
  assert.deepEqual(page.events,[]);
  await Promise.all([page.click(),page.click()]);
  assert.deepEqual(page.events,['ler','input','lupa']);
  assert.equal(page.field.value,'00123456');
});

test('usa envio nativo sem lupa e aceita número formatado ou termo de pesquisa',async()=>{
  for(const term of ['0000.123456/2026-00','Aquisição de material']) {
    const page=open({withImage:false,read:async()=>term});
    await page.click();
    assert.equal(page.field.value,term);
    assert.deepEqual(page.events,['ler','input','envio']);
  }
});

test('não envia nem substitui a pesquisa se a leitura falhar ou o conteúdo não servir',async()=>{
  for(const read of [async()=>{throw Error();},async()=>'  ',async()=>'123\n456',async()=>'a'.repeat(513)]) {
    const page=open({read});
    await page.click();
    assert.equal(page.field.value,'original');
    assert.ok(page.status());
    assert.ok(!page.events.includes('input'));
  }
});

test('não injeta em login, quadro, formulário alheio ou destino externo',()=>{
  for(const options of [{frame:true},{login:true},{action:'https://outro.invalid/'},{action:'?acao=documento_salvar'}]) {
    assert.equal(open(options).button,undefined);
  }
});

test('não substitui o que foi digitado durante a confirmação de colagem',async()=>{
  const page=open();
  const pending=page.click();
  page.field.value='pesquisa mais recente';
  await pending;
  assert.equal(page.field.value,'pesquisa mais recente');
  assert.deepEqual(page.events,['ler']);
});
