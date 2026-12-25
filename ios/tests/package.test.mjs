import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync, readdirSync, renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {convert, verify, here} from '../prepare.mjs';

test('gera a cópia iOS, mantém as 40 regras e bloqueia um pacote incompleto',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'safari-sei-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'extension');
  const m=convert(root);
  const original=JSON.parse(readFileSync(join(here,'..','dist','manifest.json'),'utf8'));
  assert.equal(m.content_scripts.length,42);
  assert.deepEqual(m.content_scripts.slice(0,40),original.content_scripts);
  assert.equal(m.content_scripts.slice(0,40).filter(c=>c.all_frames).length,30);
  assert.equal(m.background.scripts.length,2);
  assert.deepEqual(m.permissions,['storage']);
  assert.equal(m.optional_permissions,undefined);
  assert.deepEqual(m.host_permissions,original.host_permissions);
  assert.deepEqual(m.optional_host_permissions,original.optional_host_permissions);
  assert.equal(m.action.default_popup,'ios/popup.html');
  assert.deepEqual(m.content_scripts.at(-1).js,['ios/desktop.js','ios/paste.js','ios/commands.js']);
  assert.deepEqual(m.content_scripts.at(-1).css,['ios/paste.css']);
  assert.equal(m.content_scripts.at(-1).matches.some(p=>p.includes('sip/')),false);
  assert.doesNotMatch(readFileSync(join(root,'background.js'),'utf8'),/importScripts\(|windows\.create\(/);

  await t.test('injeta Sessão só na página principal dos dois SEIs e no login SIP por HTTPS',()=>{
    const rule=m.content_scripts[40];
    assert.deepEqual({...rule,matches:[...rule.matches].sort()},{
      matches:[
        'https://sei.portovelho.ro.gov.br/sei/*',
        'https://sei.portovelho.ro.gov.br/sip/login.php*',
        'https://sei.sistemas.ro.gov.br/sei/*',
        'https://sei.sistemas.ro.gov.br/sip/login.php*'
      ],
      js:['ios/session.js'], all_frames:false, run_at:'document_start'
    });
  });

  await t.test('empacota os recursos de produção de Maré e Sessão sem a demonstração',()=>{
    const ios=join(root,'ios');
    assert.deepEqual(readdirSync(ios).sort(),[
      'commands.js','desktop.js','import-core.js','import.html','import.js','ios.css',
      'mare.css','mare.js','paste.css','paste.js','popup.html','popup.js','session.js'
    ]);
    for (const file of ['popup.html','popup.js','mare.css','mare.js','session.js']) {
      const packaged=readFileSync(join(ios,file),'utf8');
      assert.ok(packaged.trim(),file);
      assert.equal(packaged,readFileSync(join(here,'web',file),'utf8'),file);
    }
  });

  await t.test('Maré carrega popup.js antes de mare.js e aponta para as ferramentas reais',()=>{
    const popup=readFileSync(join(root,m.action.default_popup),'utf8');
    assert.match(popup,/<link\b[^>]*rel="stylesheet"[^>]*href="mare\.css"/);
    const scripts=[...popup.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.deepEqual(scripts.map(([,attrs,body])=>{
      assert.match(attrs,/\bdefer\b/);
      assert.equal(body.trim(),'');
      return attrs.match(/\bsrc="([^"]+)"/)?.[1];
    }),['popup.js','mare.js']);
    const links=[...popup.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)].map(match=>match[1]);
    assert.deepEqual(links,['import.html','../html/ferramentas-pdf.html','../html/options.html']);
    for (const href of links) assert.ok(readFileSync(join(root,'ios',href)).length,href);
    for (const id of ['desktop','desktop-help','width-options','width','manual','pixels']) {
      assert.ok(popup.includes('id="'+id+'"'),id);
    }
    const widths=[...popup.matchAll(/<option\b[^>]*value="([^"]+)"/g)].map(match=>match[1]);
    assert.deepEqual(widths,['auto','1024','1280','1440','1680','custom']);
    assert.match(popup,/<input\b[^>]*id="pixels"[^>]*min="992"[^>]*max="2560"/);
  });

  assert.throws(()=>convert(root),{code:'EEXIST'});
  renameSync(join(root,'ios/commands.js'),join(root,'ios/absent.js'));
  assert.throws(()=>verify(root),/commands.js/);
});
