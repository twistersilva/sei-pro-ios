import {analyze} from './import-core.js';

const api = globalThis.browser ?? globalThis.chrome;
const key = 'seiProIOS';
const el = id => document.getElementById(id);
const statuses = {accepted:'Compatível', adapted:'Adaptado', pending:'Pendente'};
const actions = {copyProcess:'Copiar número do processo', copyText:'Copiar texto',
  insertText:'Inserir texto', insertReference:'Inserir número SEI do documento'};
let saved, preview;
let busy = false;
function show(text, error = false) {
  el('message').textContent = text;
  el('message').classList.toggle('error',error);
}
function row(label, status, reason, sample) {
  const item = document.createElement('li');
  function add(tag, value) {
    const node = document.createElement(tag);
    node.textContent = value;
    item.append(node);
    return node;
  }
  add('b',label);
  if (status) add('span',statuses[status]).className = status;
  add('span',reason);
  if (sample) add('small',sample);
  return item;
}
async function read() {
  const data = await api.storage.local.get(key);
  const state = data[key] ?? {commands:[]};
  if (!Array.isArray(state.commands)) throw Error('Configuração local inválida. Nenhuma alteração feita.');
  return state;
}
function render(state) {
  saved = state;
  preview = null;
  el('preview').hidden = true;
  el('installed').hidden = !state.commands.length && !state.previous;
  el('list').replaceChildren(...state.commands.map(c=>row(c.label,null,actions[c.type],c.text)));
  el('undo').hidden = !state.previous;
  el('choose').disabled = false;
}
async function run(task) {
  if (busy) return;
  busy = true;
  for (const id of ['choose','apply','cancel','undo']) el(id).disabled = true;
  try { await task(); }
  catch (e) {
    show(e.message || 'Não foi possível concluir. Tente novamente.',true);
    el('message').scrollIntoView({block:'nearest'});
  } finally {
    busy = false;
    for (const id of ['choose','apply','cancel','undo']) el(id).disabled = !saved;
  }
}
el('choose').onclick = () => el('file').click();
el('file').onchange = () => run(async () => {
  const file = el('file').files[0];
  if (!file) return;
  el('file').value = '';
  render(await read());
  show('Conferindo arquivo…');
  const result = await analyze(file,saved.commands);
  const same = JSON.stringify(saved.commands) === JSON.stringify(result.commands);
  el('filename').textContent = file.name;
  el('report').replaceChildren(...result.items.map(i=>row(i.label,i.status,i.reason,i.text)));
  el('requested').textContent = result.permissions.join(', ');
  el('permissions').hidden = !result.permissions.length;
  el('permissions').open = false;
  el('apply').hidden = same;
  el('undo').hidden = true;
  el('cancel').textContent = same ? 'Fechar' : 'Cancelar';
  el('preview').hidden = false;
  preview = same ? null : result;
  show(same ? 'O arquivo não traz mudanças compatíveis.' : '');
  el('title').focus({preventScroll:true});
  el('title').scrollIntoView({block:'start'});
});
el('cancel').onclick = () => { render(saved); show('Nenhuma alteração feita.'); el('choose').focus(); };

async function commit(undo) {
  if (undo ? !saved.previous : !preview) return;
  // Não substituir uma alteração feita por outra aba após a prévia.
  async function write() {
    const current = await read();
    if (current.revision !== saved.revision || (!saved.revision && JSON.stringify(current) !== JSON.stringify(saved))) {
      render(current);
      throw Error('Os comandos mudaram em outra aba. Confira a lista e escolha o arquivo novamente.');
    }
    const next = {revision:crypto.randomUUID(), commands:undo ? saved.previous : preview.commands};
    if (!undo) next.previous = saved.commands;
    await api.storage.local.set({[key]:next});
    render(next);
    show(undo ? 'Última importação desfeita.' : 'Alterações aplicadas. Os comandos estão disponíveis nos sites autorizados.');
    el('message').scrollIntoView({block:'nearest'});
  }
  if (!navigator.locks?.request) throw Error('O Safari precisa oferecer Web Locks para salvar com segurança. Atualize o iOS e tente novamente.');
  await navigator.locks.request(key,write);
}
el('apply').onclick = () => run(()=>commit(false));
el('undo').onclick = () => run(()=>commit(true));
run(async () => {
  if (!api?.storage?.local) throw Error('Abra esta página pelo menu do SEI Pro no Safari.');
  render(await read());
});
