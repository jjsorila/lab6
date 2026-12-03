import {spawnSync} from 'node:child_process';
import {randomBytes,randomUUID} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
const container=process.env.N8N_CONTAINER || 'n8n';
const root=new URL('../',import.meta.url);
const keyFile=new URL('.lab6-workflow-key',root);
if(!existsSync(keyFile)) writeFileSync(keyFile,process.env.LAB6_WORKFLOW_KEY || randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});
const key=process.env.LAB6_WORKFLOW_KEY || readFileSync(keyFile,'utf8').trim();
function docker(args,input){
  const result=spawnSync('docker',args,{input,encoding:'utf8',windowsHide:true});
  if(result.status!==0) throw Error(result.stderr || result.stdout || 'Docker failed.');
  return result.stdout.trim();
}
const dir='/tmp/lab6-'+randomUUID();
docker(['exec',container,'mkdir','-m','700',dir]);
function send(file,data){
  docker(['exec','-i',container,'node','-e',"const fs=require('fs');fs.writeFileSync(process.argv[1],fs.readFileSync(0),{mode:0o600})",dir+'/'+file],JSON.stringify(data));
}
try{
  send('credential.json',[{id:'lab6ApprovalKey1',name:'Lab 6 workflow key',type:'httpHeaderAuth',data:{name:'X-Lab-Key',value:key}}]);
  docker(['exec',container,'n8n','import:credentials','--input='+dir+'/credential.json']);
}finally{
  docker(['exec',container,'node','-e',"require('fs').rmSync(process.argv[1],{recursive:true,force:true})",dir]);
}
console.log('Prepared the Lab 6 webhook credential. Use Terraform to deploy workflows.');
