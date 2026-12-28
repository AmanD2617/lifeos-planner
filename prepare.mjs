import {existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
if(existsSync('prisma/schema.prisma'))execFileSync(process.execPath,['node_modules/prisma/build/index.js','generate'],{stdio:'inherit'});
