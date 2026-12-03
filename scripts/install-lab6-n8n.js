import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const envFile=new URL('.env',root);
if(existsSync(envFile)) process.loadEnvFile(envFile);
const container=process.env.N8N_CONTAINER || 'n8n';
const keyFile=new URL('.lab6-workflow-key',root);
if(!existsSync(keyFile)) writeFileSync(keyFile,process.env.LAB6_WORKFLOW_KEY || randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
const key=process.env.LAB6_WORKFLOW_KEY || readFileSync(keyFile,'utf8').trim();
const engine=process.env.CONTAINER_ENGINE || 'docker';
function runContainer(args,input){
  const result=spawnSync(engine,args,{input,encoding:'utf8',windowsHide:true});
  if(result.status!==0) throw Error(result.error?.message || result.stderr || result.stdout || engine+' failed.');
  return result.stdout.trim();
}
const dir='/tmp/lab6-'+randomUUID();
runContainer(['exec',container,'mkdir','-m','700',dir]);
function send(file,data){
  runContainer(['exec','-i',container,'node','-e',"const fs=require('fs');fs.writeFileSync(process.argv[1],fs.readFileSync(0),{mode:0o600})",dir+'/'+file],JSON.stringify(data));
}
try{
  send('credential.json',[{id:'lab6ApprovalKey1',name:'Lab 6 workflow key',type:'httpHeaderAuth',data:{name:'X-Lab-Key',value:key}}]);
  runContainer(['exec',container,'n8n','import:credentials','--input='+dir+'/credential.json']);
}finally{
  runContainer(['exec',container,'node','-e',"require('fs').rmSync(process.argv[1],{recursive:true,force:true})",dir]);
}
console.log('Prepared the Lab 6 webhook credential. Use Terraform to deploy workflows.');
