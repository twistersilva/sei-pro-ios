import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const source = await readFile(new URL('../web/commands.js', import.meta.url), 'utf8');
const url = 'https://sei.example.invalid/orgaos/sei/controlador.php?acao=editor_montar&id_documento=99999999';

// DOM mínimo para executar o script inteiro sem bibliotecas ou uma instância do SEI.
async function fixture({ address = url, marker = true, iframe = false, frames = [], fields = [], title = '' } = {}) {
  const copies = [];
  const events = [];
  let host, changed, key;
  const window = {};
  window.top = iframe ? {} : window;
  class Element {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.children = [];
      this.events = {};
    }
    append(...children) { this.children.push(...children); }
    attachShadow(options) {
      assert.equal(options.mode, 'closed');
      return this.shadow = new Element('shadow');
    }
    setAttribute(name, value) { this[name] = value; }
    addEventListener(type, fn) { this.events[type] = fn; }
    remove() { if (this === host) host = undefined; }
    focus() { document.activeElement = this; }
  }
  const document = {
    URL: address, title, readyState: 'complete', defaultView: window,
    querySelector: () => marker,
    querySelectorAll: selector => selector === 'iframe' ? frames : fields
      .filter(([id]) => selector.split(', ').includes('#' + id))
      .map(([, value]) => ({ value, closest: () => null })),
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
    getElementById: () => host,
    body: { append: el => { host = el; } },
    addEventListener() {}
  };
  window.document = document;
  const area = {
    tagName: 'TEXTAREA', value: 'aBc', selectionStart: 1, selectionEnd: 2, maxLength: -1,
    ownerDocument: document, isConnected: true, getClientRects: () => [{}],
    matches: selector => selector.includes('textarea#txaTexto'),
    closest: selector => selector.includes('#frmEditor'),
    focus() { document.activeElement = this; },
    setRangeText(text, start, end) { this.value = this.value.slice(0, start) + text + this.value.slice(end); },
    dispatchEvent(event) { events.push(event.type); }
  };
  const commands = ['insertText', 'copyText', 'copyProcess', 'insertReference', 'arbitrary'].map(type => ({
    type, label: type, text: '<script>teste</script>'
  }));
  const storage = {
    local: { async get(k) { key = k; return { seiProIOS: { commands } }; } },
    onChanged: { addListener(callback) { changed = callback; } }
  };
  runInNewContext(source, {
    URL, document, window, location: new URL(address), browser: { storage },
    navigator: { clipboard: { async writeText(text) { copies.push(text); } } },
    AbortController, InputEvent: class { constructor(type) { this.type = type; } },
    setTimeout() {}, clearTimeout() {}
  });
  await new Promise(resolve => setImmediate(resolve));
  const [, status, panel, toggle] = host?.shadow.children ?? [];
  const buttons = panel?.children[1].children;
  async function click(index, trusted = true, before = () => {}) {
    document.activeElement = area;
    const event = { isTrusted: trusted, detail: 1 };
    toggle.events.pointerdown(event);
    toggle.events.click(event);
    before();
    buttons[index].events.click(event);
    await new Promise(resolve => setImmediate(resolve));
  }
  return { key, click, events, area, copies, buttons, status, changed, mounted: () => Boolean(host) };
}

test('ignora login, páginas sem marcas do SEI e instâncias em subquadros antes de ler a configuração', async () => {
  for (const options of [{ marker: false }, { address: url.replace('controlador', 'login') },
    { address: url.replace('editor_montar', 'login') }, { iframe: true }]) {
    assert.equal((await fixture(options)).key, undefined);
  }
});

test('não executa ações durante a carga ou em cliques sintéticos e reage à remoção local', async () => {
  const f = await fixture();
  assert.equal(f.key, 'seiProIOS');
  assert.equal(f.buttons.length, 4);
  assert.ok(f.buttons.every(button => button.type === 'button'));
  await f.click(1, false);
  assert.deepEqual(f.copies, []);
  assert.deepEqual(f.events, []);
  f.changed({ seiProIOS: {} }, 'sync');
  assert.ok(f.mounted());
  f.changed({ seiProIOS: {} }, 'local');
  assert.ok(!f.mounted());
});

test('substitui apenas a seleção, como texto literal, e respeita somente leitura', async () => {
  const f = await fixture();
  f.area.readOnly = true;
  await f.click(0);
  assert.equal(f.area.value, 'aBc');
  f.area.readOnly = false;
  await f.click(0);
  assert.equal(f.area.value, 'a<script>teste</script>c');
  assert.deepEqual(f.events, ['input']);
  await f.click(1);
  assert.deepEqual(f.copies, ['<script>teste</script>']);
});

test('copia só um protocolo inequívoco e recusa números conflitantes', async () => {
  const fields = [['hdnProtocoloProcedimentoFormatado', '0000.000000/2000-00']];
  const f = await fixture({ fields });
  await f.click(2);
  fields.push(['txtProtocoloExibir', '00000.000001/2000-00']);
  await f.click(2);
  assert.deepEqual(f.copies, ['0000.000000/2000-00']);
  assert.match(f.status.textContent, /único/);
});

test('referência preserva zeros e recusa ID interno ou identificadores conflitantes', async () => {
  const missing = await fixture({ title: 'Despacho 12345678' });
  await missing.click(3);
  assert.equal(missing.area.value, 'aBc');
  const fields = [['hdnProtocoloDocumentoFormatado', '00123456']];
  const f = await fixture({ fields });
  await f.click(3);
  assert.equal(f.area.value, 'a00123456c');
  const conflict = await fixture({ fields, title: 'SEI/RO - 11111111 - Despacho' });
  await conflict.click(3);
  assert.equal(conflict.area.value, 'aBc');
  assert.match(conflict.status.textContent, /confirmar/);
});

test('não altera texto ou seleção modificados depois de abrir os comandos', async () => {
  const f = await fixture();
  await f.click(0,true,()=>{f.area.value='outra versão';});
  assert.equal(f.area.value,'outra versão');
  await f.click(0,true,()=>{f.area.selectionStart=2;});
  assert.deepEqual(f.events,[]);
});

test('mudar para outro quadro fecha o menu sem reutilizar o cursor anterior', async () => {
  const listeners = {};
  const sibling = {
    addEventListener() {},
    contentDocument: {
      querySelectorAll: () => [],
      addEventListener(type, callback) { listeners[type] = callback; }
    }
  };
  const f = await fixture({frames:[sibling]});
  await f.click(0,true,()=>listeners.pointerdown());
  assert.equal(f.area.value,'aBc');
  assert.deepEqual(f.events,[]);
});

test('não restaura um Range deslocado pela reconstrução do DOM com texto idêntico', async () => {
  const f = await fixture();
  const text = {isConnected:true};
  const range = {startContainer:text, endContainer:text, startOffset:1, endOffset:2,
    commonAncestorContainer:text, cloneRange() {return this;}};
  Object.assign(f.area, {tagName:'DIV', textContent:'abc', isContentEditable:true,
    contains:()=>true, matches:selector=>selector.includes('.cke_editable')});
  f.area.ownerDocument.getSelection = ()=>({rangeCount:1, getRangeAt:()=>range});
  await f.click(0,true,()=>{text.isConnected=false;range.startContainer=f.area;});
  assert.deepEqual(f.events,[]);
  assert.match(f.status.textContent,/cursor/);
});
