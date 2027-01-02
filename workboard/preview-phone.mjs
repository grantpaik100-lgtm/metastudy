// 이 맥에서만 쓰는 폰 모양 미리보기. 배포 파일에는 들어가지 않는다.
//   node preview-phone.mjs   → http://localhost:4082 (로컬 미리보기 4180이 켜져 있어야 함)
import http from 'node:http';
const PORT=Number(process.env.PORT)||4082,TO=Number(process.env.TO)||4180,here=`http://localhost:${PORT}`,there=`http://localhost:${TO}`;
const page=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>폰 미리보기</title>
<style>html,body{height:100%;margin:0;overflow:hidden;background:#e9e7ef}body{display:grid;place-items:center}#phone{box-sizing:content-box;width:390px;height:844px;padding:12px;border-radius:54px;background:#17151d;box-shadow:0 20px 60px #1d163040}iframe{display:block;width:390px;height:844px;border:0;border-radius:42px;background:#fff}</style>
<div id="phone"><iframe title="폰 화면" allow="microphone;clipboard-write"></iframe></div>
<script>const p=document.querySelector('#phone'),fit=()=>{p.style.zoom=Math.min(1,(innerHeight-20)/868,(innerWidth-20)/414);};document.querySelector('iframe').src='/'+location.search+location.hash;addEventListener('resize',fit);fit();</script></html>`;
http.createServer((req,res)=>{
 if(req.method==='GET'&&req.url.split('?')[0]==='/'&&req.headers['sec-fetch-dest']!=='iframe'){res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});return res.end(page);}
 const headers={...req.headers,host:`localhost:${TO}`};if(headers.origin===here)headers.origin=there;if(headers.referer)headers.referer=headers.referer.replace(here,there);
 headers.connection='close';const up=http.request({agent:false,host:'localhost',port:TO,path:req.url,method:req.method,headers},back=>{const h={...back.headers};delete h.connection;delete h['keep-alive'];if(h.location)h.location=h.location.replace(there,here);res.writeHead(back.statusCode,h);back.pipe(res);});
 up.on('error',e=>{if(!res.destroyed)console.log(new Date().toISOString(),req.method,req.url.slice(0,60),e.code);if(!res.headersSent)res.writeHead(502,{'Content-Type':'text/plain; charset=utf-8'});res.end('로컬 미리보기(4180)가 꺼져 있어요.');});res.on('close',()=>up.destroy());req.pipe(up);
}).listen(PORT,'localhost',()=>console.log('폰 미리보기: '+here));
