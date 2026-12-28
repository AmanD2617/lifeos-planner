import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
test('build targets a private Next.js package using strict TypeScript',()=>{
 const pkg=JSON.parse(readFileSync('package.json','utf8'));
 assert.equal(pkg.private,true);
 assert.ok(pkg.dependencies.next);
 assert.equal(JSON.parse(readFileSync('tsconfig.json','utf8')).compilerOptions.strict,true);
});
