import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync, readFileSync, renameSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {convert, verify} from '../prepare.mjs';

test('gera a cópia iOS, mantém as 40 regras e bloqueia um pacote incompleto',t=>{
  const dir=mkdtempSync(join(tmpdir(),'safari-sei-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root=join(dir,'extension');
  const m=convert(root);
  assert.equal(m.content_scripts.slice(0,40).filter(c=>c.all_frames).length,30);
  assert.equal(m.background.scripts.length,2);
  assert.deepEqual(m.permissions,['storage']);
  assert.equal(m.action.default_popup,'ios/popup.html');
  assert.deepEqual(m.content_scripts.at(-1).js,['ios/desktop.js','ios/paste.js','ios/commands.js']);
  assert.deepEqual(m.content_scripts.at(-1).css,['ios/paste.css']);
  assert.equal(m.content_scripts.at(-1).matches.some(p=>p.includes('sip/')),false);
  assert.doesNotMatch(readFileSync(join(root,'background.js'),'utf8'),/importScripts\(|windows\.create\(/);
  assert.throws(()=>convert(root),{code:'EEXIST'});
  renameSync(join(root,'ios/commands.js'),join(root,'ios/absent.js'));
  assert.throws(()=>verify(root),/commands.js/);
});
