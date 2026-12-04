import {build} from 'esbuild';
await build({entryPoints:['scripts/backend-entry.ts'],outfile:'dist/backend.cjs',bundle:true,platform:'node',target:'node24',format:'cjs',packages:'external',tsconfig:'tsconfig.json',logLevel:'info'});
