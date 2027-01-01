// Web Push (RFC 8291/8292) with Node's own crypto: no push vendor account or package needed.
import {createCipheriv,createECDH,createPrivateKey,hkdfSync,randomBytes,sign} from 'node:crypto';
const b64=v=>Buffer.from(v).toString('base64url'),raw=v=>Buffer.from(v,'base64url');
// The server calls these addresses, so only real browser push services are accepted.
const HOSTS=[/^fcm\.googleapis\.com$/,/^([\w-]+\.)*push\.apple\.com$/,/^([\w-]+\.)*push\.services\.mozilla\.com$/,/^([\w-]+\.)*notify\.windows\.com$/];
export function validEndpoint(value){try{const u=new URL(value);return typeof value==='string'&&value.length<=2000&&u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&HOSTS.some(h=>h.test(u.hostname));}catch{return false;}}
export function validKeys(p256dh,auth){return typeof p256dh==='string'&&typeof auth==='string'&&raw(p256dh).length===65&&raw(p256dh)[0]===4&&raw(auth).length===16;}
export function createVapid(){const ec=createECDH('prime256v1');ec.generateKeys();const d=Buffer.alloc(32),key=ec.getPrivateKey();key.copy(d,32-key.length);return {publicKey:b64(ec.getPublicKey()),privateKey:b64(d)};}
// `fixed` exists only to check the published RFC 8291 example.
export function encrypt(text,{p256dh,auth},fixed){
 const client=raw(p256dh),ec=createECDH('prime256v1');if(fixed)ec.setPrivateKey(raw(fixed.key));else ec.generateKeys();
 const server=ec.getPublicKey(),shared=ec.computeSecret(client),salt=fixed?raw(fixed.salt):randomBytes(16);
 const ikm=Buffer.from(hkdfSync('sha256',shared,raw(auth),Buffer.concat([Buffer.from('WebPush: info\0'),client,server]),32));
 const key=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16)),nonce=Buffer.from(hkdfSync('sha256',ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12));
 const cipher=createCipheriv('aes-128-gcm',key,nonce),size=Buffer.alloc(4);size.writeUInt32BE(4096);
 return Buffer.concat([salt,size,Buffer.from([server.length]),server,cipher.update(Buffer.concat([Buffer.from(text),Buffer.from([2])])),cipher.final(),cipher.getAuthTag()]);
}
export function vapidHeader(endpoint,{publicKey,privateKey,subject},clock=Date.now()){
 const pub=raw(publicKey),key=createPrivateKey({format:'jwk',key:{kty:'EC',crv:'P-256',x:b64(pub.subarray(1,33)),y:b64(pub.subarray(33)),d:privateKey}});
 const body=b64(JSON.stringify({typ:'JWT',alg:'ES256'}))+'.'+b64(JSON.stringify({aud:new URL(endpoint).origin,exp:Math.floor(clock/1000)+43200,sub:subject}));
 return `vapid t=${body}.${b64(sign('sha256',Buffer.from(body),{key,dsaEncoding:'ieee-p1363'}))}, k=${publicKey}`;
}
// 'sent' | 'gone' (the device unsubscribed) | 'failed' (try again later)
export async function sendPush(subscription,message,vapid,{request=fetch,ttl=1800}={}){
 try{
  const response=await request(subscription.endpoint,{method:'POST',redirect:'error',headers:{TTL:String(ttl),Urgency:'high','Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream',Authorization:vapidHeader(subscription.endpoint,vapid)},body:encrypt(JSON.stringify(message),subscription),signal:AbortSignal.timeout(10000)});
  return response.ok?'sent':[404,410].includes(response.status)?'gone':'failed';
 }catch{return 'failed';}
}
