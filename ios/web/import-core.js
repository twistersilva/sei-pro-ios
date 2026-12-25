// A análise só lê o arquivo selecionado. O chamador apresenta a prévia e decide
// quando guardar a lista anterior para desfazer e aplicar a nova lista.
const MAX_JSON = 256 * 1024;
const MAX_ZIP = 32 * 1024 * 1024;
const MAX_COMMANDS = 100;
const utf8 = new TextDecoder('utf-8', { fatal: true });

function check(condition, message = 'ZIP inválido ou incompleto.') {
  if (!condition) throw new Error(message);
}

function decode(bytes) {
  try { return utf8.decode(bytes); }
  catch { throw new Error('O arquivo deve usar texto UTF-8 válido.'); }
}

async function read(file, start, length) {
  check(start >= 0 && length >= 0 && start + length <= file.size);
  try {
    const buffer = await file.slice(start, start + length).arrayBuffer();
    check(buffer.byteLength === length);
    return new DataView(buffer);
  } catch {
    throw new Error('Falha ao ler o arquivo. Selecione uma cópia local completa.');
  }
}

const u16 = (view, pos) => view.getUint16(pos, true);
const u32 = (view, pos) => view.getUint32(pos, true);

function zipPath(bytes) {
  const name = decode(bytes).replaceAll('\\', '/').replace(/^\.\//, '');
  check(name && !/^[\/]|[:\u0000-\u001f]/.test(name) && !name.split('/').includes('..'),
    'Caminho inválido no ZIP.');
  return name;
}

// Só o diretório central e o manifest.json são lidos. Bibliotecas, scripts e
// outros recursos aparecem no inventário sem serem extraídos ou executados.
async function zipIndex(file) {
  check(file.size <= MAX_ZIP, 'O ZIP excede o limite de 32 MiB.');
  const tailLength = Math.min(file.size, 22 + 65535);
  const tail = await read(file, file.size - tailLength, tailLength);
  let end = tailLength - 22;
  while (end >= 0 && (u32(tail, end) !== 0x06054b50 || end + 22 + u16(tail, end + 20) !== tailLength)) end--;
  check(end >= 0);
  const count = u16(tail, end + 10);
  const length = u32(tail, end + 12);
  const offset = u32(tail, end + 16);
  check(u32(tail, end + 4) === 0 && count === u16(tail, end + 8), 'ZIP dividido não é compatível.');
  check(count <= 2048 && length <= 2 * 1024 * 1024, 'Diretório do ZIP acima do limite.');
  check(offset + length === file.size - tailLength + end);
  const index = await read(file, offset, length);
  const names = new Set();
  let pos = 0;
  let entry;
  for (let i = 0; i < count; i++) {
    check(pos + 46 <= length && u32(index, pos) === 0x02014b50);
    const n = u16(index, pos + 28);
    const next = pos + 46 + n + u16(index, pos + 30) + u16(index, pos + 32);
    check(n <= 1024 && next <= length);
    const name = zipPath(new Uint8Array(index.buffer, pos + 46, n));
    check(!names.has(name), 'O ZIP contém caminhos repetidos.');
    names.add(name);
    if (/(^|\/)manifest\.json$/i.test(name)) {
      check(!entry, 'Há mais de um manifest.json no ZIP. Selecione uma única extensão.');
      entry = {
        name, flags: u16(index, pos + 8), method: u16(index, pos + 10),
        crc: u32(index, pos + 16), packed: u32(index, pos + 20),
        size: u32(index, pos + 24), start: u32(index, pos + 42)
      };
    }
    pos = next;
  }
  check(pos === length);
  check(entry, 'O ZIP não contém manifest.json.');
  return { entry, names, offset };
}

async function inflate(bytes, size) {
  // Alimente o descompressor aos poucos, mesmo se o tamanho no ZIP for falso.
  let pos = 0;
  const input = new ReadableStream({
    pull(controller) {
      if (pos >= bytes.length) return controller.close();
      controller.enqueue(bytes.subarray(pos, pos + 1024));
      pos += 1024;
    }
  });
  let reader;
  try {
    reader = input.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  } catch {
    throw new Error('Este navegador não descompacta Deflate. Selecione o manifest.json diretamente.');
  }
  const output = new Uint8Array(size);
  let written = 0;
  while (true) {
    let chunk;
    try { chunk = await reader.read(); }
    catch { throw new Error('Dados Deflate inválidos no ZIP.'); }
    if (chunk.done) break;
    if (written + chunk.value.length > size) {
      await reader.cancel().catch(() => {});
      throw new Error('A descompactação ultrapassou o tamanho informado no ZIP.');
    }
    output.set(chunk.value, written);
    written += chunk.value.length;
  }
  check(written === size, 'Tamanho do manifesto diferente do informado no ZIP.');
  return output;
}

function crc32(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

async function readZip(file) {
  const { entry, names, offset } = await zipIndex(file);
  const { start, flags, name, size, packed, crc, method } = entry;
  check((flags & ~0x80e) === 0, 'O ZIP usa criptografia ou opções incompatíveis.');
  check(method === 0 || method === 8, 'O ZIP precisa usar armazenamento simples ou Deflate.');
  check(size <= MAX_JSON && packed <= MAX_JSON + 1024, 'Manifesto no ZIP acima do limite de 256 KiB.');
  check(start + 30 <= offset);
  const header = await read(file, start, 30);
  check(u32(header, 0) === 0x04034b50 && u16(header, 6) === flags && u16(header, 8) === method);
  if (!(flags & 8)) {
    check(u32(header, 14) === crc && u32(header, 18) === packed && u32(header, 22) === size);
  }
  const n = u16(header, 26);
  const data = start + 30 + n + u16(header, 28);
  check(n <= 1024 && data + packed <= offset);
  check(zipPath(await read(file, start + 30, n)) === name);
  const bytes = new Uint8Array((await read(file, data, packed)).buffer);
  const content = method === 8 ? await inflate(bytes, size) : bytes;
  check(content.length === size && crc32(content) === crc, 'O manifest.json no ZIP está corrompido.');
  return { content, names, prefix: name.slice(0, name.lastIndexOf('/') + 1) };
}

async function readPackage(file) {
  check(file && typeof file.slice === 'function' && file.size > 0, 'Selecione um manifest.json ou ZIP válido.');
  if (/\.zip$/i.test(file.name) || (file.size >= 4 && u32(await read(file, 0, 4), 0) === 0x04034b50)) {
    return readZip(file);
  }
  check(file.size <= MAX_JSON, 'O manifest.json excede o limite de 256 KiB.');
  return { content: await read(file, 0, file.size) };
}

const object = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const validName = (v, max) => typeof v === 'string' && v.length <= max && !!v.trim()
  && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(v);
const unique = list => [...new Set(list)];
const pending = (label, reason) => ({ label, status: 'pending', reason });

function inventory(m, { names, prefix }, items) {
  const requested = ['permissions', 'host_permissions', 'optional_permissions', 'optional_host_permissions']
    .flatMap(key => {
      if (!(key in m)) return [];
      check(Array.isArray(m[key]) && m[key].every(p => validName(p, 512)), 'Lista de permissões inválida no manifesto.');
      return m[key];
    });
  const permissions = unique(requested);
  check(permissions.length <= 512, 'O manifesto ultrapassa o limite de permissões.');
  const groups = new Map();
  function add(label, paths) {
    if (paths === undefined) return;
    const list = Array.isArray(paths) ? paths : [paths];
    check(list.every(path => validName(path, 1024)), 'Caminho de recurso inválido no manifesto.');
    if (!groups.has(label)) groups.set(label, new Set());
    for (const path of list) groups.get(label).add(path);
  }
  add('Segundo plano', m.background?.scripts);
  add('Segundo plano', m.background?.service_worker);
  add('Segundo plano', m.background?.page);
  for (const action of [m.action, m.browser_action, m.page_action]) add('Janelas', action?.default_popup);
  add('Opções', m.options_page);
  add('Opções', m.options_ui?.page);
  add('Painel lateral', m.side_panel?.default_path);
  add('Ícones', object(m.icons) ? Object.values(m.icons) : m.icons);
  check(m.content_scripts === undefined || Array.isArray(m.content_scripts), 'Lista de scripts inválida no manifesto.');
  const matches = new Set();
  for (const block of m.content_scripts ?? []) {
    check(object(block), 'Grupo de scripts inválido no manifesto.');
    add('Scripts de conteúdo', block.js);
    add('Estilos', block.css);
    if (block.matches !== undefined) {
      check(Array.isArray(block.matches) && block.matches.every(v => validName(v, 1024)),
        'Lista de páginas inválida no manifesto.');
      for (const pattern of block.matches) matches.add(pattern);
    }
  }
  check(m.web_accessible_resources === undefined || Array.isArray(m.web_accessible_resources),
    'Lista de recursos inválida no manifesto.');
  for (const resource of m.web_accessible_resources ?? []) {
    add('Recursos públicos', object(resource) ? resource.resources : resource);
  }
  const summary = values => values.slice(0, 5).join(', ') + (values.length > 5 ? ' e mais ' + (values.length - 5) : '');
  for (const [label, paths] of groups) {
    if (!paths.size) continue;
    const list = [...paths];
    const missing = names ? list.filter(path => !path.includes('*') && !names.has(prefix + path.replace(/^\.?\//, ''))) : [];
    let reason = 'Apenas inventário. ' + summary(list) + '.';
    if (missing.length) reason += ' Ausentes no ZIP (' + missing.length + ') — ' + summary(missing) + '.';
    items.push(pending(label + ' (' + paths.size + ')', reason));
  }
  if (matches.size) items.push(pending('Páginas dos scripts (' + matches.size + ')',
    'Nenhum acesso adicionado. ' + summary([...matches])));
  if (object(m.commands)) items.push(pending('Atalhos do navegador',
    'Dependem da extensão original. ' + summary(Object.keys(m.commands))));
  return permissions;
}

const actions = new Map([
  ['copyText', 'Copiar texto'], ['insertText', 'Inserir texto'],
  ['copyProcess', 'Copiar número do processo'], ['insertReference', 'Inserir referência']
]);
const validId = id => typeof id === 'string' && /^[A-Za-z][\w.-]{0,63}$/.test(id)
  && !['constructor', 'prototype'].includes(id);

function inspect(raw, index) {
  const label = validName(raw?.label, 80) ? raw.label.trim() : '';
  const reject = reason => ({ error: pending(label || 'Comando ' + (index + 1), reason) });
  if (!object(raw) || !label || !validId(raw.id)) return reject('Identificador ou nome inválido.');
  const { id, type, text, requires } = raw;
  if (!actions.has(type) || Object.keys(raw).some(k => !['id', 'label', 'type', 'text', 'requires'].includes(k))) {
    return reject('Ação ou campo incompatível com os comandos locais.');
  }
  const command = { id, label, type };
  if (type === 'copyText' || type === 'insertText') {
    if (typeof text !== 'string' || !text.trim() || text.length > 4096 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text)) {
      return reject('Informe texto simples com até 4.096 caracteres.');
    }
    command.text = text;
  } else if (text !== undefined) return reject('Esta ação não recebe texto.');
  if (requires !== undefined) {
    if (!Array.isArray(requires) || requires.length > 32 || !requires.every(validId)) {
      return reject('Lista de dependências inválida.');
    }
    command.requires = unique(requires);
  }
  const adapted = label !== raw.label || command.requires?.length !== requires?.length;
  return { command, adapted };
}

function merge(current, incoming, items) {
  check(Array.isArray(current) && current.length <= MAX_COMMANDS, 'Lista de comandos locais inválida.');
  const result = new Map();
  for (const [i, raw] of current.entries()) {
    const { command } = inspect(raw, i);
    check(command && !result.has(command.id), 'Revise os comandos locais antes de importar.');
    result.set(command.id, command);
  }
  const candidates = incoming.map(inspect);
  const proposed = new Map();
  const repeated = new Set();
  for (const [i, raw] of incoming.entries()) {
    if (!validId(raw?.id)) continue;
    if (proposed.has(raw.id)) repeated.add(raw.id);
    proposed.set(raw.id, candidates[i].command);
  }

  // A versão recusada também bloqueia as propostas que dependem dela. Não
  // substitua a dependência por sua versão antiga para aprovar uma atualização.
  const active = new Set();
  const failures = new Map();
  function issue(id) {
    if (failures.has(id)) return failures.get(id);
    if (active.has(id)) return 'Ciclo de dependências em ' + id + '.';
    if (repeated.has(id)) return 'Identificador repetido no pacote: ' + id + '.';
    const command = proposed.has(id) ? proposed.get(id) : result.get(id);
    if (!command) return 'Dependência ausente ou incompatível: ' + id + '.';
    active.add(id);
    let reason = '';
    for (const dependency of command.requires ?? []) {
      reason = issue(dependency);
      if (reason) break;
    }
    active.delete(id);
    failures.set(id, reason);
    return reason;
  }
  for (const { command, adapted, error } of candidates) {
    if (error) {
      items.push(error);
      continue;
    }
    const { label, id, type, requires } = command;
    const reason = issue(id);
    if (reason) {
      items.push(pending(label, reason));
      continue;
    }
    const description = [result.has(id) ? 'Atualizar' : 'Adicionar', actions.get(type), id];
    if (requires?.length) description.push('Requer ' + requires.join(', '));
    if (adapted) description.push('Nome ajustado ou dependências repetidas removidas');
    const item = { label, status: adapted ? 'adapted' : 'accepted', reason: description.join(' · ') };
    if (command.text !== undefined) item.text = command.text;
    items.push(item);
    result.set(id, command);
  }
  check(result.size <= MAX_COMMANDS, 'A importação ultrapassa o limite de 100 comandos locais.');
  return [...result.values()];
}

export async function analyze(file, currentCommands = []) {
  const pkg = await readPackage(file);
  const text = decode(pkg.content);
  let data;
  try { data = JSON.parse(text); }
  catch { throw new Error('O manifest.json contém JSON inválido.'); }
  check(object(data) && [2, 3].includes(data.manifest_version) && validName(data.name, 256)
    && validName(data.version, 64), 'Manifesto inválido. Confira o nome, a versão e manifest_version (2 ou 3).');
  if ('sei_pro_ios' in data) {
    check(object(data.sei_pro_ios) && Array.isArray(data.sei_pro_ios.commands),
      'A seção sei_pro_ios do manifesto deve conter uma lista de comandos.');
  }
  const incoming = data.sei_pro_ios?.commands ?? [];
  check(incoming.length <= MAX_COMMANDS, 'Limite de 100 comandos por manifesto.');
  const items = [];
  const permissions = inventory(data, pkg, items);
  if (!incoming.length) items.push(pending(data.name + ' ' + data.version, 'Sem comandos declarativos em sei_pro_ios.commands.'));
  const commands = merge(currentCommands, incoming, items);
  return { commands, items, permissions };
}
