import test from 'node:test';
import assert from 'node:assert/strict';
import { translate } from '../assets/js/script/translate/translate.js';
import { conflictingFile } from '../assets/js/script/translate/protected-names.js';
import { linkExternalFiles } from '../assets/js/script/translate/external-files.js';
test('protected filenames and data names',()=>{assert.equal(conflictingFile('sin.m'),true);assert.equal(conflictingFile('plot.evls'),true);assert.equal(conflictingFile('sin.csv'),false);});
for(const mode of ['debug','fast']) {
 test(mode+' protects native names',()=>{assert.equal(translate('sin=3;', {mode}).errors[0].code,'protectedName');assert.ok(translate('i=3;', {mode}).ok);});
 test(mode+' links external script and function',()=>{const result=translate('setup\ny=twice(x);',{mode,externalFiles:{'setup.m':'x=3;','twice.m':'function y=twice(x)\ny=2*x;\nend'}});assert.ok(result.ok,JSON.stringify(result.errors));});
}
test('script cycle rejected',()=>assert.throws(()=>linkExternalFiles('a',{'a.m':'b','b.m':'a'})));

test('subdirectory functions and duplicate source names',()=>{
  assert.ok(translate('x=twice(2);',{externalFiles:{'sub/twice.m':'function y=twice(x)\ny=2*x;\nend'}}).ok);
  assert.equal(translate('x=twice(2);',{externalFiles:{'sub/twice.m':'','twice.evls':''}}).ok,false);
});
