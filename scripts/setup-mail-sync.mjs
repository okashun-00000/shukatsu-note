// One-time setup for mail sync: stores credentials outside the repo and registers Worker secrets.
// Usage: node scripts/setup-mail-sync.mjs  (prompts for the Access service token)
import { randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const dir = join(homedir(), '.shukatsu-note');
const file = join(dir, 'mail-sync.json');
const current = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};

const rl = createInterface({ input: process.stdin, output: process.stdout });
const ask = async (label, existing) => (await rl.question(`${label}${existing ? ' (Enterで既存の値)' : ''}: `)).trim() || existing;
const accessClientId = await ask('Access service token の Client ID', current.accessClientId);
const accessClientSecret = await ask('Access service token の Client Secret', current.accessClientSecret);
rl.close();
if (!accessClientId || !accessClientSecret) throw new Error('Client ID と Client Secret が必要です。');

const credentials = { token: current.token ?? randomBytes(32).toString('base64url'), accessClientId, accessClientSecret };
mkdirSync(dir, { recursive: true });
writeFileSync(file, JSON.stringify(credentials, null, 2), { mode: 0o600 });
console.log(`保存しました: ${file}`);

const secrets = {
  MAIL_SYNC_TOKEN: credentials.token,
  MAIL_SYNC_MAILBOX_ID: '106217954003553809799',
  MAIL_SYNC_MAILBOX_EMAIL: 'okano.shunsuke@image.iit.tsukuba.ac.jp',
};
for (const [name, value] of Object.entries(secrets)) {
  execFileSync('npx', ['--no-install', 'wrangler', 'secret', 'put', name, '--name', 'shukatsu-note'], { input: value, stdio: ['pipe', 'inherit', 'inherit'], shell: true });
}
console.log('Worker の secret を登録しました。');
