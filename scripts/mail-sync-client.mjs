// Only the Access-protected Worker's mail integration is reachable through this helper.
// Credentials come from a local file outside the repo (never argv or logs); stdin carries only the request body.
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const credentialsPath=join(homedir(),'.shukatsu-note','mail-sync.json');
const endpoint='https://shukatsu-note.kasyr-bzfun.workers.dev/api/mail-sync';
const input=await new Promise((resolve,reject)=>{
  let text='';const terminal=process.stdin.isTTY;
  const finish=()=>{process.stdin.removeListener('data',receive);if(terminal)process.stdin.setRawMode(false);process.stdin.pause();resolve(text);};
  function receive(chunk){text+=chunk;if(text.includes('\u0003')||text.length>512000){if(terminal)process.stdin.setRawMode(false);reject(new Error('Input cancelled or too large'));process.stdin.pause();return;}if(text.includes('\n')||text.includes('\r'))finish();}
  if(terminal){process.stdin.setRawMode(true);process.stderr.write('Ready for mail sync JSON on stdin (input is hidden).\n');}
  process.stdin.setEncoding('utf8');process.stdin.on('data',receive);process.stdin.once('end',finish);process.stdin.resume();
});
try {
  const {token,accessClientId,accessClientSecret}=JSON.parse(readFileSync(credentialsPath,'utf8'));
  const trimmed=input.trim();const body=trimmed?JSON.parse(trimmed):undefined;
  if(typeof token!=='string'||token.length<20||/[\r\n]/.test(token))throw new Error('Missing integration credential');
  if(typeof accessClientId!=='string'||typeof accessClientSecret!=='string')throw new Error('Missing Access service token');
  if(body&&!['import','finish'].includes(body.action))throw new Error('Unsupported integration action');
  const r=await fetch(endpoint,{method:body?'POST':'GET',redirect:'manual',headers:{'CF-Access-Client-Id':accessClientId,'CF-Access-Client-Secret':accessClientSecret,'X-Mail-Sync-Token':token,...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(60000)});
  const result=await r.json();console.log(JSON.stringify({status:r.status,...result}));if(!r.ok)process.exitCode=1;
}catch(error){console.error('Mail sync request failed: '+(error instanceof Error?error.message:'unknown error'));process.exitCode=1;}
