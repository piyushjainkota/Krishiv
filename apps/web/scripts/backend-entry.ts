import {createBackendServer} from '../src/server/render-api';
import {mongo,ensureIndexes,closeMongo} from '../src/server/mongo';
import {closeSeedConnections} from '../src/integration/seed-context';
async function start(){
 if(process.env.API_ROLE!=='backend'||!process.env.APP_URL||!process.env.MONGODB_URI||(process.env.API_PROXY_SECRET||'').length<32)throw new Error('Backend configuration is incomplete.');
 await ensureIndexes((await mongo()).db);
 const server=createBackendServer();server.listen(Number(process.env.PORT||10000),'0.0.0.0',()=>console.log('Krishiv backend ready.'));
 const stop=()=>server.close(()=>{void Promise.all([closeMongo(),closeSeedConnections()]).finally(()=>process.exit(0));});process.on('SIGTERM',stop);process.on('SIGINT',stop);
}
start().catch(()=>{console.error('Krishiv backend could not start. Check server-only environment settings.');process.exitCode=1;});
