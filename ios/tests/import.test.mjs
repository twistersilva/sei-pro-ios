import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { crc32, deflateRawSync } from 'node:zlib';
import { analyze } from '../web/import-core.js';

const base = { manifest_version: 3, name: 'Ferramentas SEI', version: '1.0' };
const command = (id, requires = []) => ({ id, label: id, type: 'copyProcess', requires });
const manifest = commands => ({ ...base, sei_pro_ios: { commands } });
const json = data => new File([JSON.stringify(data)], 'manifest.json');
const source = async path => new File([await readFile(new URL(path, import.meta.url))], 'manifest.json');

test('o exemplo permite prever a importação parcial e repetir sem duplicar', async () => {
  const file = await source('../examples/manifest.json');
  const { commands, items, permissions } = await analyze(file);
  assert.deepEqual(permissions, ['storage']);
  assert.deepEqual(commands.map(c => c.id), ['saudacao', 'numero', 'referencia']);
  assert.equal(commands[0].text, 'Prezados,\n\n');
  assert.deepEqual(commands[2].requires, ['numero']);
  assert.ok(items.some(i => i.status === 'accepted' && i.label === commands[0].label));
  assert.ok(items.some(i => i.status === 'adapted' && i.label === commands[2].label));
  assert.ok(items.some(i => i.status === 'pending' && i.reason.includes('modelo-da-unidade')));
  assert.deepEqual((await analyze(file, commands)).commands, commands);
});

test('o manifesto real de desktop só informa recursos e permissões', async () => {
  const file = await source('../../dist/manifest.json');
  const { commands, items, permissions } = await analyze(file);
  assert.deepEqual(commands, []);
  assert.ok(permissions.includes('storage'));
  assert.ok(permissions.includes('https://*/*'));
  assert.ok(permissions.includes('downloads'));
  assert.ok(items.every(i => i.status === 'pending'));
  assert.match(JSON.stringify(items), /background\.js/);
  assert.match(JSON.stringify(items), /scripts/i);
});

test('MV2, permissões repetidas, recursos e comandos nativos continuam informativos', async () => {
  const { commands, items, permissions } = await analyze(json({
    ...base, manifest_version: 2, permissions: ['tabs', 'tabs'],
    host_permissions: ['https://sei.exemplo/*'], optional_permissions: ['storage', 'tabs'],
    background: { scripts: ['antigo.js'] }, web_accessible_resources: ['ajuda.html'],
    commands: { copiar: { description: 'Copiar', type: 'copyProcess' } }
  }));
  assert.deepEqual(commands, []);
  assert.deepEqual(new Set(permissions), new Set(['tabs', 'https://sei.exemplo/*', 'storage']));
  assert.match(JSON.stringify(items), /antigo\.js/);
  assert.match(JSON.stringify(items), /ajuda\.html/);
  assert.match(JSON.stringify(items), /copiar/);
});

test('aceita dependências em qualquer ordem e atualiza pelo id sem alterar a versão anterior', async () => {
  const previous = [command('antigo'), command('base')];
  const snapshot = structuredClone(previous);
  const update = { id: 'base', label: 'Novo', type: 'copyText', text: '01', requires: ['antigo'] };
  const { commands } = await analyze(json(manifest([command('final', ['meio']), command('meio', ['base']), update])), previous);
  assert.deepEqual(commands, [previous[0], update, command('final', ['meio']), command('meio', ['base'])]);
  commands[0].requires.push('outro');
  assert.deepEqual(previous, snapshot);
});

test('a prévia mostra o conteúdo de texto literal antes de substituir um botão', async () => {
  const text = 'Exemplo\n<button>Copiar</button>';
  const update = { ...command('copiar'), label: 'Texto do setor', type: 'copyText', text };
  const { items, commands } = await analyze(json(manifest([update])), [command('copiar')]);
  assert.equal(commands[0].text, text);
  assert.equal(items[0].text, text);
  assert.ok(!items[0].reason.includes(text));
  assert.ok(items[0].reason.includes('Atualizar'));
});

test('preserva toda a cadeia em caso de falha do novo pré-requisito', async () => {
  const current = [command('a', ['b']), command('b', ['c']), command('c')];
  const update = current.map(c => ({ ...c, label: 'Novo ' + c.id }));
  update[2].type = 'eval';
  const { commands, items } = await analyze(json(manifest([...update, command('ok')])), current);
  assert.deepEqual(commands, [...current, command('ok')]);
  assert.equal(items.filter(i => i.status === 'pending').length, 3);
});

test('recusa ciclos entre versões, autorreferência e ids repetidos', async () => {
  const current = [command('a', ['b']), command('b')];
  const { commands, items } = await analyze(json(manifest([
    command('b', ['a']), command('c', ['c']), command('d'), command('d'), command('e', ['d'])
  ])), current);
  assert.deepEqual(commands, current);
  assert.ok(items.every(i => i.status === 'pending'));
  assert.match(JSON.stringify(items), /cicl|cíclic/i);
});

test('a lista permitida exclui ações externas, campos extras, ids reservados e texto inválido', async () => {
  const invalid = [
    null, command('__proto__'), command('constructor'), command('a/b'),
    { ...command('a'), script: 'alert(1)' }, { ...command('b'), type: 'openURL' },
    { ...command('c'), type: 'copyText' }, { ...command('d'), type: 'insertText', text: ' ' },
    { ...command('e'), label: 'Processo\u202e1234' }, command('f', 'abc'),
    { ...command('g'), type: 'copyText', text: 'x'.repeat(5000) },
    { ...command('h'), text: 'sem efeito' }
  ];
  const { commands, items } = await analyze(json(manifest(invalid)));
  assert.deepEqual(commands, []);
  assert.ok(items.every(i => i.status === 'pending'));
});

test('recusa formato incorreto, metadados inválidos e excesso de comandos', async () => {
  for (const data of [null, [], {}, { ...base, manifest_version: 1 }, { ...base, name: '' },
    { ...base, permissions: [false] }, manifest({}), manifest(Array(101).fill(command('a')))]) {
    await assert.rejects(analyze(json(data)), /manifest|permiss|comandos/i);
  }
  await assert.rejects(analyze(new File(['{'], 'manifest.json')), /JSON/i);
  await assert.rejects(analyze(new File([Uint8Array.of(255)], 'manifest.json')), /UTF-8/i);
  await assert.rejects(analyze(new File([' '.repeat(262145)], 'manifest.json')), /limite|tamanho/i);
});

// Monta ZIPs pequenos com cabeçalho local e diretório central independentes.
function zip(entries) {
  const local = [], central = [];
  let offset = 0;
  for (const { name = 'manifest.json', text = JSON.stringify(manifest([command('a')])),
    method = 8, flags = 0, crc, size, localName = name } of entries) {
    const path = Buffer.from(name), body = Buffer.from(text);
    const payload = method === 8 ? deflateRawSync(body) : body;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(flags, 6);
    header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc ?? crc32(body), 14);
    header.writeUInt32LE(payload.length, 18);
    header.writeUInt32LE(size ?? body.length, 22);
    header.writeUInt16LE(path.length, 26);
    const index = Buffer.alloc(46);
    index.writeUInt32LE(0x02014b50);
    header.copy(index, 6, 4);
    index.writeUInt32LE(offset, 42);
    central.push(index, path);
    const descriptor = flags & 8 ? Buffer.from(header.subarray(14, 26)) : Buffer.alloc(0);
    if (flags & 8) header.fill(0, 14, 26);
    const record = Buffer.concat([header, Buffer.from(localName), payload, descriptor]);
    local.push(record);
    offset += record.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return new File([...local, ...central, end], 'extensão.zip');
}

test('lê ZIP armazenado ou Deflate com pasta e descritor, sem importar os demais arquivos', async () => {
  for (const options of [{ method: 0 }, { method: 8 }, { flags: 8 }]) {
    const data = { ...manifest([command('a')]), content_scripts: [{ js: ['foo.js', 'ausente.js'] }] };
    const file = zip([{ name: 'pasta/foo.js', text: 'throw new Error()', crc: 1 },
      { ...options, name: 'pasta/manifest.json', text: JSON.stringify(data) }]);
    const { commands, items } = await analyze(file);
    assert.deepEqual(commands, [command('a')]);
    assert.match(JSON.stringify(items), /foo\.js/);
    assert.match(JSON.stringify(items), /ausente\.js/);
    assert.ok(items.some(i => i.status === 'pending'));
  }
});

test('recusa ZIP truncado, ambíguo, cifrado, adulterado, com caminho inseguro ou método incompatível', async () => {
  for (const entries of [[], [{ name: 'outra.json' }], [{}, { name: 'sub/manifest.json' }],
    [{ name: '../manifest.json' }], [{ flags: 1 }], [{ method: 12 }], [{ crc: 0 }],
    [{ localName: 'manifeso.json' }], [{ size: 290000 }]]) {
    await assert.rejects(analyze(zip(entries)), /ZIP|manifest|tamanho|limite/i);
  }
  await assert.rejects(analyze(new File([zip([{}]).slice(0, -2)], 'a.zip')), /ZIP/);
});

test('interrompe a descompactação quando o tamanho real excede o declarado', async () => {
  await assert.rejects(analyze(zip([{ size: 50, text: ' '.repeat(3_000_000) }])), /tamanho|limite/i);
});

test('recusa pacotes além dos limites antes de reservar espaço para o conteúdo', async () => {
  const huge = { name: 'extensao.zip', size: 32 * 1024 * 1024 + 1, slice: () => assert.fail('arquivo lido') };
  await assert.rejects(analyze(huge), /limite de 32/);
  const current = Array.from({ length: 100 }, (_, i) => command('c' + i));
  await assert.rejects(analyze(json(manifest([command('extra')])), current), /limite de 100/);
  assert.equal(current.length, 100);
});
