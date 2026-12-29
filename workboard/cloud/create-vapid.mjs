// Adds a push key pair to .env.local once. The private key is never printed.
import {appendFileSync,existsSync,readFileSync} from 'node:fs';
import {createVapid} from './push.mjs';
const file=new URL('../.env.local',import.meta.url),current=existsSync(file)?readFileSync(file,'utf8'):'';
if(/^VAPID_(PUBLIC|PRIVATE)_KEY=/m.test(current))console.log('알림 키가 이미 있어요. 바꾸면 모든 기기에서 알림을 다시 켜야 해서 그대로 두었어요.');
else{const keys=createVapid();appendFileSync(file,`${current&&!current.endsWith('\n')?'\n':''}VAPID_PUBLIC_KEY=${keys.publicKey}\nVAPID_PRIVATE_KEY=${keys.privateKey}\n`,{mode:0o600});console.log('.env.local에 알림 키를 추가했어요. 같은 두 값을 배포 환경에도 등록해주세요.');}
