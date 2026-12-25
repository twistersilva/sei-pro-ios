import {cpSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {adaptBridge} from './bridge.mjs';

// A saída é sempre nova. Nunca alterar dist/ nem reutilizar sobras de outro pacote.
export const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const utf = path => readFileSync(path, 'utf8');
const readManifest = root => JSON.parse(utf(join(root, 'manifest.json')));
const writeManifest = (root, m) => writeFileSync(join(root, 'manifest.json'), JSON.stringify(m, null, 2) + '\n');

export function convert(root) {
  mkdirSync(root);
  cpSync(dist, root, {recursive:true});
  cpSync(join(here,'web'), join(root, 'ios'), {recursive:true});
  adaptBridge(root);
  const manifest = readManifest(root);
  if (manifest.manifest_version !== 3 || manifest.content_scripts.length !== 40 ||
      manifest.background.service_worker !== 'background.js') {
    throw Error('Revisar a nova versão do manifesto original antes de empacotar.');
  }
  manifest.name = manifest.short_name = 'SEI Pro iOS';
  manifest.action = {default_title:manifest.name, default_popup:'ios/popup.html', default_icon:manifest.icons};
  delete manifest.side_panel;
  delete manifest.options_page;
  manifest.permissions = manifest.permissions.filter(p => p !== 'sidePanel' && p !== 'alarms');
  // Mantém o acesso opcional aos provedores configurados pelo usuário.
  // O Safari controla a concessão de acesso por site.
  delete manifest.optional_permissions;
  const bg = join(root, 'background.js');
  const background = utf(bg).replace(/^try \{ importScripts\("js\/aviso-atribuicao-bg.js"\); \} catch \(e\) \{ console.log\(e\); \}\r?$/m,'');
  if (background.includes('importScripts(')) throw Error('Importação de segundo plano não convertida');
  writeFileSync(bg, background);
  manifest.background = {scripts:['js/aviso-atribuicao-bg.js','background.js'], persistent:false};
  manifest.content_scripts.push({
    matches:['sei.sistemas.ro.gov.br','sei.portovelho.ro.gov.br'].flatMap(host => [
      'https://' + host + '/sei/*', 'https://' + host + '/sip/login.php*'
    ]),
    js:['ios/session.js'], all_frames:false, run_at:'document_start'
  });
  const first = manifest.content_scripts[0];
  manifest.content_scripts.push({
    matches: first.matches.filter(s => !s.includes('/sip/') && !s.includes('sip-sei.')),
    exclude_matches: [...new Set([...first.exclude_matches, '*://*/*login.php*','*://*/*controlador_externo.php*'])],
    js:['ios/desktop.js','ios/paste.js','ios/commands.js'], css:['ios/paste.css'],
    all_frames:true, run_at:'document_idle'
  });
  writeManifest(root, manifest);
  return verify(root);
}

export function verify(root) {
  const m = readManifest(root);
  const original = readManifest(dist);
  const files = readdirSync(root,{recursive:true}).filter(f => statSync(join(root,f)).isFile())
    .map(f=>f.replaceAll('\\','/'));
  const present = new Set(files);
  // Conferir inclusive scripts carregados em tempo de execução e dados do OCR.
  const needed = [
    ...readdirSync(dist,{recursive:true}).filter(f=>statSync(join(dist,f)).isFile()).map(f=>f.replaceAll('\\','/')),
    ...Object.values(m.icons), ...m.background.scripts, m.options_ui.page, m.action.default_popup,
    ...m.content_scripts.flatMap(c=>[...c.js||[], ...c.css||[]]),
    ...m.web_accessible_resources.flatMap(g=>g.resources),
    ...readdirSync(join(here,'web')).map(f=>'ios/'+f)
  ];
  const missing = [...new Set(needed)].filter(f=>f.includes('*')?
    !files.some(x=>x.startsWith(f.split('*')[0]) && x.endsWith(f.split('*')[1])) : !present.has(f));
  if (missing.length) throw Error('Arquivos ausentes: ' + missing.join(', '));
  if (JSON.stringify(m.content_scripts.slice(0,40)) !== JSON.stringify(original.content_scripts) ||
      m.content_scripts.length !== 42 || m.content_scripts[40].js?.[0] !== 'ios/session.js' ||
      m.permissions.includes('sidePanel') || m.side_panel ||
      m.background.persistent !== false) throw Error('Manifesto inconsistente');
  console.log(relative(process.cwd(),root), m.name, m.version, files.length, 'arquivos, 40 regras preservadas + sessão e comandos locais');
  return m;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const build = join(here,'build');
  if (process.argv[2] === '--verify') verify(process.argv[3]);
  else {
    mkdirSync(build,{recursive:true});
    convert(join(build, 'extension'));
  }
}
