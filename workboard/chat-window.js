// The team chat in a small window at the bottom right of every screen. It reads the same rows as the chat page,
// and shows requests (a favour, a meeting topic, a vote, an issue) as cards that can be answered right here.
import {cloud,identity} from './transport.js';
import {teamApi} from './team-api.js';
import {meetingApi,uploadFile,mediaBlob,linkedText,watching,chatPage,emptyField,call,joinVoice,setRecording,recordingNote,CHANNELS} from './meetings.js';
import {saveBlob} from './meeting-storage.js';
import {teamProfiles,profileEvents,avatarMarkup,profileFor,escapeProfile as esc} from './profiles.js';
import {nameTag,nick,colorOf} from './people.js';
import {wall,moment,both} from './my-time.js';
import {askBox,askEvents,dayLabel} from './ask-box.js';
import {isPicture,showPictures,pictureLink,downloadFile} from './result-files.js';
import {saw,sawChat} from './seen.js';
import {feed} from './my-asks.js';
import {setUnread} from './navigation.js';
import {phone,move,choose,SHEET} from './feel.js';
const MAIN='일반',label={ask:'부탁',agenda:'회의 안건',news:'이슈',poll:'투표',time:'회의 시간'};
let button,panel,asking,channel=MAIN,messages=[],posts=[],polls=[],hasMore=false,key='',open=false,target=null,files=[],outbox=[],sending=Promise.resolve(),timer=null,working=0,queue=Promise.resolve(),turns=0,shown=0,voice={room:null,people:[]},joining=false,at='',known=new Set(),fullAt=0,busyAt=Date.now(),reads={},page=null,wasOpen=false,writing=false,atEnd=true,drawnFor='',lastSeen='',hotAt=0,leaving=null,pulled=0,backing=false,fetching=false;
const kept={},cacheKey=()=>'workboard-chat-cache-'+me();
const $=s=>panel.querySelector(s),me=()=>identity?.id,readKey=()=>'workboard-chat-read-'+me(),forMe=x=>!x.to||x.to.includes(me());
const name=id=>nick(id,profileFor(id).displayName),others=x=>x.to||teamProfiles().map(p=>p.userId).filter(id=>id!==x.by);
const lastRead=()=>localStorage.getItem(readKey())||new Date(Date.now()-864e5).toISOString();
// Posts and votes share one shape here. Something meant for one person is only shown to the two it concerns.
const cards=()=>[...posts.filter(p=>label[p.kind]&&(p.author_id===me()||forMe(p))).map(p=>({id:p.id,kind:p.kind,by:p.author_id,to:p.to,at:p.created_at,post:p})),
 ...polls.filter(p=>p.createdBy===me()||forMe(p)).map(p=>({id:p.id,kind:'poll',by:p.createdBy,to:p.to,at:p.createdAt,poll:p}))];
const face=id=>profileFor(id).photoUrl?avatarMarkup(id):esc([...name(id)][0]||'?');
const sample=x=>x.sample?'<i class="sample">예시</i>':'';
// Voting and marking times happen on their own screens; the chat stays open beside them.
function pollBody(p){return `<h4>${esc(p.question)}${sample(p)}</h4>${p.closed||p.endsAt?`<p class="chat-note">${p.closed?'마감됐어요':esc(moment(p.endsAt))+'까지'}</p>`:''}<div class="chat-actions"><a class="${p.closed||p.myChoice!==null?'':'primary-button'}" data-away href="#todos/vote/${p.id}">${p.closed?'결과 보기':p.myChoice!==null?'내 투표 보기':'투표하기'}</a></div>`;}
function timeBody(p){const d=p.decided,done=p.read.includes(me());return `<h4>${esc(p.title)}${sample(p)}</h4><p class="chat-text">${p.dates.map(dayLabel).join(', ')}</p>${p.state==='done'?`<p class="chat-note">${d?`${dayLabel(d.start.slice(0,10))} ${both(...d.start.split('T'))}로 정했어요`:'끝났어요'}</p>`:''}<div class="chat-actions"><a class="${done||p.state==='done'?'':'primary-button'}" data-away href="#todos/time/${p.id}">${p.state==='done'?'정한 시간 보기':done?'내 시간 고치기':'시간 적기'}</a></div>`;}
function postBody(p){return `<h4>${esc(p.title)}${sample(p)}</h4>${p.body?`<p class="chat-text">${esc(p.body)}</p>`:''}${p.link?`<p><a href="${esc(p.link)}" target="_blank" rel="noopener noreferrer">링크 열기 ↗</a></p>`:''}`;}
function replies(c){
 const said=id=>c.poll?(c.poll.voters.includes(id)?'투표했어요':''):c.post.read.includes(id)?c.post.thoughts.find(t=>t.user_id===id)?.text||(c.kind==='ask'?'확인했어요':c.kind==='time'?'시간을 적었어요':'읽었어요'):'';
 return `<div class="chat-who">${others(c).map(id=>`<p>${nameTag(id,name(id))} ${said(id)?esc(said(id)):'<span>아직</span>'}</p>`).join('')}</div>`;
}
function actions(c){
 if(c.poll||c.kind==='time')return '';const p=c.post;if(p.state!=='open')return `<p class="chat-note">${c.kind==='ask'?'끝난 부탁이에요':c.kind==='agenda'?'회의에서 다뤘어요':'회의에서 소개했어요'}</p>`;
 if(c.by===me())return c.kind==='ask'?`<div class="chat-actions"><button type="button" data-finish="${c.id}">끝내기</button></div>`:'';
 const read=p.read.includes(me()),wrote=p.thoughts.some(t=>t.user_id===me());
 return `<div class="chat-actions">${read?'':`<button type="button" class="primary-button" data-seen="${c.id}">${c.kind==='ask'?'확인했어요':'읽었어요'}</button>`}${c.kind==='news'?'':`<button type="button" data-answer-to="${c.id}">${wrote?'답 고치기':c.kind==='ask'?'답 쓰기':'내 생각 쓰기'}</button>`}</div>`;
}
const cardView=c=>`<article class="chat-card" data-card="${c.id}"><p class="chat-kind"><b>${label[c.kind]}</b>${c.to?`→ ${c.to.map(id=>nameTag(id,name(id))).join(' ')}`:'모두에게'}</p>${c.poll?pollBody(c.poll):c.kind==='time'?timeBody(c.post):postBody(c.post)}${replies(c)}${actions(c)}</article>`;
function bubble(m){
 if(m.deleted)return '<div class="chat-bubble is-gone">삭제한 메시지예요</div>';
 const parent=messages.find(x=>x.id===m.reply_to);
 return `<div class="chat-bubble">${m.reply_to?`<blockquote>${parent?esc(parent.deleted?'삭제한 메시지':`${name(parent.user_id)}: ${parent.text.slice(0,80)}`):'이전 메시지에 대한 답장'}</blockquote>`:''}${m.text?`<div class="chat-text">${linkedText(m.text)}</div>`:''}${m.attachments.filter(f=>!isPicture(f)).map(f=>`<button type="button" class="chat-get" data-get="${f.id}">↙ ${esc(f.name)}</button>`).join('')}</div>`;
}
const photos=m=>{const list=m.deleted?[]:m.attachments.filter(isPicture);return list.length?`<div class="chat-photos">${list.map(f=>`<button type="button" data-photo="${f.id}" data-name="${esc(f.name)}" aria-label="사진 크게 보기"><img data-picture="${f.id}" alt="${esc(f.name)}"></button>`).join('')}</div>`:'';};
// How many people have not read a message yet, as in other chat apps. Nothing is shown for what was written before reading was recorded.
function unread(m){
 const t=Date.parse(m.created_at),from=Math.min(...Object.values(reads).map(r=>Date.parse(r.from)));if(m.state||m.deleted||!(t>from))return 0;
 return teamProfiles().map(p=>p.userId).filter(id=>id!==m.user_id&&id!==me()&&!(Date.parse(reads[id]?.at)>=t)&&!messages.some(x=>x.user_id===id&&Date.parse(x.created_at)>=t)).length;
}
const dayName=at=>new Date(wall(Date.parse(at)).date+'T00:00:00Z').toLocaleDateString('ko-KR',{timeZone:'UTC',month:'long',day:'numeric',weekday:'long'});
function stream(){
 const waiting=outbox.filter(m=>m.channel===channel&&!messages.some(x=>x.id===m.id)),from=hasMore?messages[0]?.created_at||'':'',all=[...[...messages,...waiting].map(m=>({by:m.user_id,at:m.created_at,id:m.id,message:m})),...(channel===MAIN?cards().filter(c=>c.at>=from):[])].sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
 const when=x=>wall(Date.parse(x.at)),joined=(a,b)=>a&&b&&a.by===b.by&&when(a).date===when(b).date&&when(a).time===when(b).time;
 let day='';const parts=hasMore?[['older','<button type="button" class="chat-older" data-older>이전 대화 더 보기</button>']]:[];
 all.forEach((x,i)=>{
  const d=dayName(x.at),m=x.message,mine=x.by===me(),same=joined(all[i-1],x),more=joined(x,all[i+1]),count=m?unread(m):0;if(d!==day)parts.push(['day:'+d,`<p class="chat-day"><span>${d}</span></p>`]);day=d;
  const side=m?.state==='failed'?'':`<p class="chat-meta">${m?.state?'<span class="chat-going">보내는 중</span>':`${count?`<b class="chat-unread" title="아직 안 읽은 사람">${count}<span class="sr-only">명이 아직 안 읽음</span></b>`:''}${more?'':`<time>${when(x).time}</time>`}`}</p>`;
  const tools=m?.state==='failed'?`<p class="chat-failed">보내지 못했어요 <button type="button" data-resend="${x.id}">다시 보내기</button><button type="button" data-discard="${x.id}">지우기</button></p>`:m?.state||m?.deleted?'':`<p class="chat-tools">${m?`<button type="button" data-reply-to="${x.id}">답장</button>`:''}${mine&&(m||x.post)?`<button type="button" data-erase="${x.id}">지우기</button>`:''}</p>`;
  parts.push([x.id,`<div class="chat-line ${mine?'mine':''} ${same?'same':''} ${m?.state||''}" data-line="${x.id}">${mine?'':`<span class="chat-face ${colorOf(x.by)}">${same?'':face(x.by)}</span>`}<div class="chat-said">${mine||same?'':`<strong>${esc(name(x.by))}</strong>`}<div class="chat-row-in"><div class="chat-body">${m?(m.text||m.deleted||m.reply_to||m.attachments.some(f=>!isPicture(f))?bubble(m):'')+photos(m):cardView(x)}</div>${side}${tools}</div></div></div>`,x]);
 });
 return parts.length?parts:[['empty','<p class="chat-empty">아직 대화가 없어요. 첫 메시지를 남겨보세요.</p>']];
}
// Only the lines that changed are touched, so pictures, scrolling and pressed buttons stay as they are.
function draw(bottom){
 const list=$('.chat-list'),flow=$('.chat-flow'),parts=stream(),steady=open&&drawnFor===channel,end=bottom||atEnd,height=flow.offsetHeight,old=new Map([...flow.children].map(n=>[n.dataset.k,n])),keys=new Set(parts.map(p=>p[0])),added=[];
 old.forEach((n,k)=>{if(!keys.has(k))n.remove();});let spot=flow.firstElementChild;
 for(const [k,html,x] of parts){
  let node=old.get(k);
  if(!node||node.made!==html){
   const next=document.createElement('template');next.innerHTML=html;const made=next.content.firstElementChild;made.made=html;made.dataset.k=k;
   if(node){made.querySelectorAll('img[data-picture]').forEach(i=>{const had=node.querySelector(`img[data-picture="${i.dataset.picture}"][src]`);if(had)i.replaceWith(had);});if(spot===node)spot=made;node.replaceWith(made);}
   else if(x&&Date.parse(x.at)>=Date.parse(lastSeen||0))added.push([made,x]);
   node=made;
  }
  if(node===spot)spot=spot.nextElementSibling;else flow.insertBefore(node,spot);
 }
 const tail=parts.at(-1)?.[2];if(tail)lastSeen=tail.at;drawnFor=channel;
 if(end){const grew=flow.offsetHeight-height;list.scrollTop=list.scrollHeight;atEnd=true;if(steady&&added.length&&grew>0)move(flow,{transform:`translateY(${Math.min(grew,360)}px)`},{transform:'none'},220);}
 if(steady&&added.length)for(const [n] of added.slice(-4))move(n,{opacity:0},{opacity:1},180);
 const theirs=steady&&!end&&added.filter(([,x])=>x.by!==me()).at(-1)?.[1];if(theirs)$('.chat-down').dataset.news=`${name(theirs.by)}: ${(theirs.message?theirs.message.text||'파일을 보냈어요':label[theirs.kind]).slice(0,60)}`;
 down();showPictures(flow);look();
}
// Someone reading older messages is not pulled away; a line at the bottom says what arrived.
function down(){const b=$('.chat-down'),list=$('.chat-list');if(atEnd)b.dataset.news='';const far=list.scrollHeight-list.scrollTop-list.clientHeight>500,was=b.hidden;b.hidden=!b.dataset.news&&!far;b.querySelector('span').textContent=b.dataset.news||'';b.classList.toggle('has-news',Boolean(b.dataset.news));if(was&&!b.hidden)move(b,{opacity:0,transform:'translateY(8px)'},{opacity:1,transform:'none'},160);}
// What is open in front of this person counts as read; a request counts once its card is really in view.
function look(){
 if(!open||document.hidden||key!==channel)return;const list=$('.chat-list'),box=list.getBoundingClientRect(),newest=messages.at(-1);if(newest)sawChat(channel,newest.created_at);
 if(channel===MAIN)saw(cards().filter(c=>c.by!==me()).filter(c=>{const r=list.querySelector(`[data-card="${c.id}"]`)?.getBoundingClientRect();return r&&r.bottom>box.top+40&&r.top<box.bottom-40;}).map(c=>c.id));
}
function enlarge(b){
 const box=document.createElement('dialog');box.className='chat-big';box.setAttribute('aria-label','사진');box.innerHTML=`<img alt="${esc(b.dataset.name)}"><div><button type="button" data-save>내려받기</button><button type="button" data-close>닫기</button></div>`;
 document.body.append(box);box.querySelector('img').src=b.querySelector('img').src;pictureLink(b.dataset.photo).then(u=>{box.querySelector('img').src=u;}).catch(()=>{});
 box.addEventListener('click',e=>{if(e.target.closest('[data-save]'))downloadFile(b.dataset.photo).catch(error=>say(error.message));else box.close();});box.addEventListener('close',()=>box.remove());box.showModal();
}
function badge(){
 const since=Date.parse(lastRead()),latest=[...(channel===MAIN?messages:[]).map(m=>({by:m.user_id,at:m.created_at})),...cards()].filter(x=>x.by!==me()&&Date.parse(x.at)>since);
 if(open&&!document.hidden){if(channel===MAIN&&latest.length)localStorage.setItem(readKey(),latest.reduce((a,x)=>Date.parse(x.at)>Date.parse(a)?x.at:a,lastRead()));button.dataset.count='';}
 else if(channel===MAIN)button.dataset.count=latest.length?latest.length>99?'99+':latest.length:'';
 setUnread(button.dataset.count);button.setAttribute('aria-label',open?'채팅 닫기':button.dataset.count?`채팅 열기, 안 읽은 글 ${button.dataset.count}개`:'채팅 열기');
}
const merge=(a,b)=>[...new Map([...a,...b].map(m=>[m.id,m])).values()].sort((x,y)=>Date.parse(x.created_at)-Date.parse(y.created_at)||x.id.localeCompare(y.id));
// What is already here is shown first the next time, while the newest is on its way.
function keep(){kept[channel]={messages,hasMore};try{sessionStorage.setItem(cacheKey(),JSON.stringify({messages:(kept[MAIN]?.messages||[]).slice(-60),hasMore:Boolean(kept[MAIN]?.hasMore||kept[MAIN]?.messages.length>60),posts,polls,outbox}));}catch{}}
function recall(){try{const old=JSON.parse(sessionStorage.getItem(cacheKey()));if(!old)return;kept[MAIN]={messages:old.messages,hasMore:old.hasMore};if(channel===MAIN)({messages,hasMore}=old);({posts,polls}=old);outbox=old.outbox.map(m=>({...m,state:'failed'}));}catch{}}
async function load({older=false,bottom=false}={}){
 watching('window',open?channel:null);
 const turn=++turns,asked=channel,first=key!==asked,query={channel:asked,...(older&&messages.length?{before:messages[0].created_at}:{})};
 const got=await meetingApi('window',undefined,query);if(asked!==channel||turn<shown)return;shown=turn;fullAt=Date.now();
 posts=got.posts||posts;polls=got.polls||polls;reads=got.reads||reads;if(got.posts&&got.polls)feed(got);if(got.voice)voice=got.voice;if(!at||got.at>at)at=got.at;if(older||first)hasMore=got.hasMore;
 messages=first?got.messages:merge(messages,got.messages);key=asked;outbox=outbox.filter(m=>!messages.some(x=>x.id===m.id));
 const list=$('.chat-list'),height=list.scrollHeight,top=list.scrollTop;draw(bottom||first);if(older)list.scrollTop=top+list.scrollHeight-height;badge();drawVoice();keep();
}
// The light question an open window asks again and again: only what was written since the last answer.
async function peek(){
 if(key!==channel||Date.now()-fullAt>(open?10000:30000))return load();
 const asked=channel,got=await meetingApi('window',undefined,{channel:asked,after:new Date(Date.parse(at)-2000).toISOString()});if(asked!==channel)return;
 if(got.voice)voice=got.voice;drawVoice();const moved=got.reads&&JSON.stringify(got.reads)!==JSON.stringify(reads);if(moved)reads=got.reads;if(got.at>at)at=got.at;
 const fresh=got.messages.some(m=>!messages.some(x=>x.id===m.id)),answered=got.others.some(id=>!known.has(id));got.others.forEach(id=>known.add(id));
 if(fresh){busyAt=hotAt=Date.now();messages=merge(messages,got.messages);outbox=outbox.filter(m=>!messages.some(x=>x.id===m.id));draw();badge();keep();}
 if(moved&&!fresh)draw();
 if(answered)await load();
}
// The voice button enters the same meeting room the meeting page shows. Recording is a separate press.
const talkers=()=>call.active?[...new Map(call.peers.map(p=>[p.user_id,{id:p.user_id,muted:p.id===call.id?call.muted:p.muted,state:p.id===call.id?'connected':call.connections.get(p.id)?.pc.connectionState}])).values()]:voice.people.filter(p=>p.userId!==me()).map(p=>({id:p.userId,muted:p.muted,state:'connected'}));
function drawVoice(){
 const on=call.active,people=talkers(),room=on?call.room:voice.room,start=$('[data-voice]'),bar=$('.chat-voice'),note=on?recordingNote(room,call.peers,name):room?.recording?'● 녹음 중':'';
 const html=!on&&!people.length?'':`<div class="voice-people">${people.map(p=>`<span>${nameTag(p.id,name(p.id))}${p.state==='failed'?' 연결 안 됨':p.state!=='connected'?' 연결 중':p.muted?' 음소거':''}</span>`).join('')}</div>${on?`<button type="button" data-mute aria-pressed="${call.muted}">${call.muted?'마이크 켜기':'음소거'}</button><button type="button" data-record aria-pressed="${room.recording}">${room.recording?'녹음 끝내기':'녹음 시작'}</button><button type="button" class="voice-leave" data-leave>나가기</button>`:''}<p><span class="${room?.recording?'is-recording':''}">${esc(note)}</span><a href="#meetings/${room?.id}">회의방 열기</a></p>`;
 start.hidden=on;start.disabled=joining;start.textContent=joining?'연결 중':people.length?`참여 · ${people.length}명`:'음성';start.classList.toggle('is-live',people.length>0);
 if(bar.dataset.html!==html){bar.dataset.html=html;bar.innerHTML=html;}bar.hidden=!html;
 button.classList.toggle('in-voice',people.length>0);button.querySelector('b').textContent=on?room.recording?'녹음 중':'음성 중':people.length?`음성 ${people.length}명`:button.classList.contains('is-back')?'대화로 돌아가기':'대화';
}
async function enterVoice(){
 if(joining)return;joining=true;say('');drawVoice();
 try{await joinVoice();}catch(error){say(error.message);}finally{joining=false;drawVoice();}
}
async function leaveVoice(){voice={room:null,people:[]};await call.stop();await load();}
const say=text=>{$('.chat-say').textContent=text;};
// What the next message belongs to: an earlier message, or a card that is being answered.
function aim(next){
 target=next;const bar=$('.chat-target');bar.hidden=!next;if(!next)return;
 bar.querySelector('span').textContent=next.card?`${label[next.card.kind]} “${next.card.post.title}”에 답하기`:`${name(next.message.user_id)}님에게 답장`;
 if(next.card){const old=next.card.post.thoughts.find(t=>t.user_id===me())?.text;if(old&&!$('.chat-write textarea').value)$('.chat-write textarea').value=old;}
 grow();$('.chat-write textarea').focus();
}
function grow(){const t=$('.chat-write textarea');t.style.height='auto';t.style.height=Math.min(t.scrollHeight+2,120)+'px';}
function showFiles(){$('.chat-files').innerHTML=files.map((f,i)=>`<button type="button" data-drop="${i}" aria-label="${esc(f.name)} 빼기">${esc(f.name)} ×</button>`).join('');}
// Presses wait for each other, so a quick second one is never lost. The result is drawn at once and then saved.
function act(b,work,now){if(b)b.disabled=true;working++;say('');if(now){now();shown=++turns;draw();}queue=queue.then(async()=>{try{await work();working--;shown=++turns;await load();askEvents.dispatchEvent(new Event('sent'));}catch(error){working=Math.max(0,working-1);say(error.message);if(b)b.disabled=false;load().catch(()=>{});}});return queue;}
const post=id=>posts.find(p=>p.id===id);
const markRead=p=>{if(!p.read.includes(me()))p.read=[...p.read,me()];};
// A message is on my screen the moment it is sent. One that could not be saved stays there with a way to send it again.
function deliver(m){
 m.state='waiting';draw(true);keep();
 sending=sending.then(async()=>{
  try{const {message}=await meetingApi('send',{id:m.id,channel:m.channel,text:m.text,replyTo:m.reply_to,attachments:m.attachments.map(f=>f.id)});outbox=outbox.filter(x=>x!==m);if(m.channel===channel)messages=merge(messages,[message]);}
  catch(error){m.state='failed';say(error.message);}draw();keep();
 });
}
function send(){
 const field=$('.chat-write textarea'),text=field.value.trim(),to=target;if(!text&&!files.length)return;
 if(to?.card&&files.length)return say('답에는 파일을 넣을 수 없어요. 파일은 빼거나 따로 보내주세요.');if(to?.card&&text.length>1000)return say('답은 1000자 안으로 적어주세요.');
 say('');busyAt=hotAt=Date.now();plan();const list=files;emptyField(field);files=[];showFiles();aim(null);grow();if(writing)field.focus({preventScroll:true});
 if(to?.card){const id=to.card.id;act(null,()=>teamApi('posts/reply',{postId:id,text}).catch(error=>{if(!field.value)field.value=text;aim({card:to.card});throw error;}),()=>{const p=post(id);if(p){markRead(p);p.thoughts=[...p.thoughts.filter(t=>t.user_id!==me()),{user_id:me(),text}];}});return;}
 const m={id:crypto.randomUUID(),channel,user_id:me(),text,reply_to:to?.message.id||null,attachments:list,created_at:new Date().toISOString()};outbox.push(m);deliver(m);
}
function request(on){
 $('.chat-ask').hidden=!on;$('.chat-write').hidden=on;if(!on)return;move($('.chat-ask'),{opacity:0,transform:'translateY(24px)'},{opacity:1,transform:'none'},200);
 const typed=$('.chat-write textarea'),box=asking.elements.text;if(typed.value.trim()&&!box.value.trim()){box.value=typed.value;typed.value='';grow();}aim(null);box.focus();
}
// It rises from the bottom on a phone and from its button on a computer. Pressing again halfway turns it around.
function slide(on){
 const small=phone(),side=panel.classList.contains('is-beside'),away=small?{transform:'translateY(calc(100% + 110px))'}:side?{transform:'translateX(calc(100% + 16px))'}:{opacity:0,transform:'translateY(10px) scale(.97)'},now=pulled?{transform:`translateY(${pulled}px)`}:{opacity:1,transform:'none'};leaving?.cancel();leaving=null;panel.style.transform='';pulled=0;
 if(on)return void move(panel,away,{opacity:1,transform:'none'},small?280:side?240:170,small||side?SHEET:undefined);
 const a=leaving=move(panel,now,away,small?220:side?180:120,small||side?SHEET:undefined);if(!a){panel.hidden=true;return;}a.onfinish=()=>{if(leaving===a){leaving=null;panel.hidden=true;}};
}
function toggle(on,quietly,still){
 if(page&&!on&&!quietly){location.hash='today';return;}
 const was=open,inPage=panel.classList.contains('is-page')&&!phone();open=on;busyAt=hotAt=Date.now();button.classList.remove('is-back');button.classList.toggle('is-open',on);button.setAttribute('aria-expanded',String(on));watching('window',on?channel:null);document.documentElement.classList.toggle('chat-open',on);
 if(on)panel.hidden=false;beside();if(was!==on&&!quietly&&!phone()&&!page)try{localStorage.setItem('workboard-chat-beside',on?'1':'');}catch{}
 if(was!==on&&!still&&!inPage)slide(on);else if(!on&&!leaving)panel.hidden=true;badge();plan();
 // On a phone the back gesture closes the conversation instead of leaving the page behind it.
 if(on&&!was&&phone()&&!page&&!history.state?.chat)history.pushState({chat:1},'');
 if(on){fit();draw(true);drawVoice();load({bottom:!was}).catch(error=>say(error.message));if(!quietly&&!phone()&&matchMedia('(pointer:fine)').matches)($('.chat-ask').hidden?$('.chat-write textarea'):asking.elements.text).focus();}else if(!quietly)button.focus({preventScroll:true});
}
// On anything wider than a phone the conversation stands next to the page, and the page makes room for it.
function beside(){
 const root=document.documentElement,on=open&&!page&&innerWidth>=720;if(open)panel.classList.toggle('is-beside',on);root.classList.toggle('chat-beside',on);
 const bar=document.querySelector('.topbar'),main=document.querySelector('.main-column');if(!main)return;const sub=document.querySelector('#subnav');root.style.setProperty('--bar',bar.offsetHeight+'px');root.style.setProperty('--tabs',(sub?.offsetHeight||0)+'px');root.classList.toggle('chat-near',!open&&!page&&!phone());root.classList.toggle('is-narrow',!phone()&&main.clientWidth-(on?panel.offsetWidth+24:84)<640);
}
function shut(){document.activeElement?.blur?.();if(!page&&history.state?.chat){backing=true;history.back();}else toggle(false);}
// The chat menu shows this very window inside the page, so there is only one chat to learn.
function settle(){
 const next=chatPage(),small=phone();if(!next&&!page)return;
 if(next){
  if(!page)wasOpen=open;page=next;panel.classList.add('is-page');button.hidden=true;if(!small&&panel.parentElement!==next.host)next.host.append(panel);
  if(!$('select').querySelector('[value=체크인]'))$('select').append(new Option('체크인','체크인'));
  if(channel!==next.channel)turnTo(next.channel);toggle(true);
 }else{const docked=panel.parentElement!==document.body;page=null;$('select').querySelector('[value=체크인]')?.remove();toggle(wasOpen&&!small,true,docked);panel.classList.remove('is-page');button.hidden=false;if(docked)document.body.append(panel);beside();}
}
function turnTo(next){channel=next;$('select').value=next;({messages,hasMore}=kept[channel]||{messages:[],hasMore:false});reads={};key='';aim(null);}
// A phone keyboard shrinks the visible part of the page; the window follows it so the field is never covered.
function fit(){const v=window.visualViewport;if(!v||!open)return;panel.style.setProperty('--seen',v.height+'px');panel.style.setProperty('--seen-top',v.offsetTop+'px');panel.classList.toggle('is-typing',innerHeight-v.height>120);}
// Twice a second while words are going back and forth, every second and a half in the minutes around it, slower after ten quiet minutes, and every six seconds while closed, so an answer shows up without a reload.
function plan(){clearTimeout(timer);timer=setTimeout(()=>{(document.hidden||working?Promise.resolve():peek()).catch(()=>{}).finally(plan);},!open?6000:Date.now()-hotAt<45000?450:Date.now()-busyAt<600000?1500:5000);}
async function erase(id){
 const m=messages.find(x=>x.id===id),p=post(id),sure=await choose(m?'이 메시지를 지울까요? 모두에게서 지워지고 되돌릴 수 없어요.':`이 ${label[p?.kind]||'요청'}을(를) 지울까요? 채팅과 모두의 할 일에서 사라져요.${p?.decided?' 달력에 넣은 이 회의도 보관함으로 옮겨요.':''}`,[['yes','지우기','is-red']]);if(!sure)return;
 act(null,()=>m?meetingApi('erase',{id}):teamApi('posts/mark',{postId:id,state:'removed'}),()=>{if(m)messages=messages.map(x=>x.id===id?{...x,text:'',attachments:[],deleted:true}:x);else posts=posts.filter(x=>x.id!==id);if(target&&(target.message||target.card)?.id===id)aim(null);});
}
// Holding a message opens what can be done with it. A computer shows the same on hover or with the right button.
function hold(list){
 let wait=null,from=null,held=false;const stop=()=>{clearTimeout(wait);wait=null;};
 const open=async el=>{
  const id=el.dataset.line,m=messages.find(x=>x.id===id),c=m?null:cards().find(x=>x.id===id);if(!m&&!c||m?.deleted)return;const mine=(m?.user_id||c?.by)===me(),text=m?m.text:[c.post?.title||c.poll?.question,c.post?.body].filter(Boolean).join('\n'),items=[...(m?[['reply','답장']]:[]),...(text?[['copy','복사']]:[]),...(mine&&(m||c.post)?[['erase','지우기','is-red']]:[])];if(!items.length)return;
  const key=await choose(text.slice(0,60)||'사진·파일',items);
  if(key==='reply')aim({message:m});else if(key==='erase')erase(id);else if(key==='copy')navigator.clipboard.writeText(text).catch(()=>say('복사하지 못했어요.'));
 };
 list.addEventListener('pointerdown',e=>{held=false;stop();if(e.pointerType==='mouse'||!e.isPrimary)return;const el=e.target.closest('.chat-body')?.closest('[data-line]');if(!el)return;from=[e.clientX,e.clientY];wait=setTimeout(()=>{wait=null;held=true;open(el);},420);});
 list.addEventListener('pointermove',e=>{if(wait&&Math.hypot(e.clientX-from[0],e.clientY-from[1])>8)stop();});for(const n of ['pointerup','pointercancel'])list.addEventListener(n,stop);list.addEventListener('scroll',stop,{passive:true});
 list.addEventListener('click',e=>{if(held){held=false;e.preventDefault();e.stopPropagation();}},true);
 list.addEventListener('contextmenu',e=>{const el=e.target.closest('.chat-body')?.closest('[data-line]');if(!el||e.target.closest('a')&&matchMedia('(hover:hover)').matches)return;e.preventDefault();if(matchMedia('(hover:hover)').matches&&!getSelection().toString())open(el);});
}
// Pulling the top bar down puts the conversation away, as on other phone screens.
function pull(bar){
 let start=null;bar.addEventListener('pointerdown',e=>{if(!phone()||!e.isPrimary||e.target.closest('button,select'))return;start=[e.clientY,e.timeStamp];bar.setPointerCapture(e.pointerId);});
 bar.addEventListener('pointermove',e=>{if(!start)return;pulled=Math.max(0,e.clientY-start[0]);panel.style.transform=pulled?`translateY(${pulled}px)`:'';});
 const end=e=>{if(!start)return;const fast=pulled/(e.timeStamp-start[1])>.5;start=null;if(e.type==='pointerup'&&(pulled>140||pulled>30&&fast))return shut();const at=pulled;pulled=0;panel.style.transform='';if(at)move(panel,{transform:`translateY(${at}px)`},{transform:'none'},200);};bar.addEventListener('pointerup',end);bar.addEventListener('pointercancel',end);
}
export function startChatWindow(){
 if(!cloud||button)return;
 button=Object.assign(document.createElement('button'),{id:'chat-float',type:'button'});button.innerHTML='<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="talk" d="M4 5h16v11H10l-5 4v-4H4zM8 9.3h8M8 12.3h5"/><path class="shut" d="m6 6 12 12M18 6 6 18"/></svg><b>대화</b>';button.setAttribute('aria-controls','chat-window');button.setAttribute('aria-expanded','false');
 panel=document.createElement('section');panel.id='chat-window';panel.hidden=true;panel.setAttribute('role','dialog');panel.setAttribute('aria-label','팀 채팅');
 panel.innerHTML=`<header><h2>팀 채팅</h2><select aria-label="채널">${CHANNELS.filter(c=>c!=='체크인').map(c=>`<option>${c}</option>`).join('')}</select><button type="button" class="voice-start" data-voice>음성</button><button type="button" data-shut aria-label="채팅 닫기">×</button></header><div class="chat-voice" hidden></div><div class="chat-middle"><div class="chat-list" role="log" aria-live="polite"><div class="chat-flow"></div></div><button type="button" class="chat-down" data-down aria-label="맨 아래로" hidden><span></span><i aria-hidden="true">↓</i></button></div><p class="chat-say" role="status"></p><div class="chat-ask" hidden></div>
 <form class="chat-write"><div class="chat-target" hidden><span></span><button type="button" data-untarget aria-label="답장 취소">×</button></div><div class="chat-files"></div><div class="chat-row"><button type="button" class="chat-plus" data-request aria-label="부탁·안건·투표·이슈 보내기" title="부탁·안건·투표·이슈 보내기">+ 요청</button><div class="chat-pill"><textarea rows="1" maxlength="6000" aria-label="메시지" placeholder="메시지 쓰기"></textarea><label class="chat-clip" title="파일 넣기"><input type="file" multiple aria-label="파일 넣기"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="m19 11-7.5 7.5a4.6 4.6 0 0 1-6.5-6.5l8-8a3 3 0 0 1 4.3 4.3l-8 8a1.5 1.5 0 0 1-2.1-2.1L14 7.5"/></svg></label><button type="submit" class="primary-button chat-go" aria-label="보내기" title="보내기"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button></div></div></form>`;
 document.body.append(button,panel);asking=askBox({sent:()=>{request(false);if(channel!==MAIN){channel=MAIN;$('select').value=MAIN;key='';}load({bottom:true}).catch(error=>say(error.message));},cancel:()=>request(false)});$('.chat-ask').append(asking);
 recall();button.onclick=()=>open?shut():toggle(true);
 panel.addEventListener('submit',e=>{if(e.target.matches('.chat-write')){e.preventDefault();send();}});
 $('.chat-write textarea').addEventListener('input',grow);
 // 229 is Safari's Enter that only finishes a Korean letter. On a phone Enter makes a new line and the button sends.
 $('.chat-write textarea').addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.keyCode!==229&&matchMedia('(pointer:fine)').matches){e.preventDefault();send();}});
 // Pressing the button must not take the keyboard away from someone who is writing.
 const field=$('.chat-write textarea'),go=$('.chat-go');go.addEventListener('pointerdown',()=>{writing=document.activeElement===field;});go.addEventListener('mousedown',e=>e.preventDefault());field.addEventListener('keydown',()=>{writing=true;});
 let looking=null;const list=$('.chat-list');list.addEventListener('scroll',()=>{if(panel.hidden)return;atEnd=list.scrollHeight-list.scrollTop-list.clientHeight<90;down();if(list.scrollTop<160&&hasMore&&!fetching&&key===channel&&drawnFor===channel){fetching=true;load({older:true}).catch(()=>{}).finally(()=>{fetching=false;});}looking??=setTimeout(()=>{looking=null;look();},300);},{passive:true});
 // The keyboard, a longer message or a picture makes the list shorter; the newest line stays in view.
 new ResizeObserver(()=>{if(atEnd)list.scrollTop=list.scrollHeight;}).observe(list);
 field.addEventListener('input',()=>{if(Date.now()-hotAt>20000){hotAt=Date.now();plan();}});
 hold(list);pull($('header'));
 addEventListener('popstate',()=>{const wants=Boolean(history.state?.chat);if(wants===open||page||!phone()){backing=false;return;}const pressed=backing;backing=false;toggle(wants,false,!pressed);});
 document.addEventListener('chat-page',settle);
 $('select').addEventListener('change',e=>{if(e.target.value==='체크인'){location.hash='chat/'+encodeURIComponent('체크인');return;}turnTo(e.target.value);draw(true);load({bottom:true}).catch(error=>say(error.message));});
 $('.chat-clip input').addEventListener('change',async e=>{const list=[...e.target.files];e.target.value='';try{for(const file of list){if(files.length>=5)throw new Error('한 번에 5개까지 넣을 수 있어요.');say(`${file.name} 올리는 중…`);files.push(await uploadFile(file));showFiles();}say('');}catch(error){say(error.message);}});
 panel.addEventListener('click',e=>{
  // On a phone the window covers the page, so it folds away and the button leads back.
  if(!page&&e.target.closest('[data-away],.chat-voice a')&&matchMedia('(max-width:619px)').matches){toggle(false);button.classList.add('is-back');drawVoice();return;}
  const b=e.target.closest('button');if(!b||b.disabled)return;const d=b.dataset;
  if('shut' in d)shut();else if('down' in d){if(d.news||list.scrollHeight-list.scrollTop>6000)list.scrollTop=list.scrollHeight;else list.scrollTo({top:list.scrollHeight,behavior:'smooth'});}else if('voice' in d)enterVoice();else if('mute' in d)call.mute();else if('leave' in d)leaveVoice().catch(error=>say(error.message));
 else if('record' in d){b.disabled=true;setRecording(!call.room.recording).then(({room})=>{if(call.active)call.room=room;drawVoice();}).catch(error=>say(error.message)).finally(()=>{b.disabled=false;});}
  else if(d.resend)deliver(outbox.find(m=>m.id===d.resend));else if(d.discard){outbox=outbox.filter(m=>m.id!==d.discard);draw();keep();}
  else if('request' in d)request(true);else if('untarget' in d)aim(null);
  else if('older' in d)load({older:true}).catch(error=>say(error.message));
  else if(d.drop){files.splice(Number(d.drop),1);showFiles();}
  else if(d.replyTo)aim({message:messages.find(m=>m.id===d.replyTo)});
  else if(d.answerTo){request(false);aim({card:cards().find(c=>c.id===d.answerTo)});}
  else if(d.seen)act(b,()=>teamApi('posts/reply',{postId:d.seen}),()=>{const p=post(d.seen);if(p)markRead(p);});
  else if(d.erase)erase(d.erase);
  else if(d.finish)act(b,()=>teamApi('posts/mark',{postId:d.finish,state:'done'}));
  else if(d.photo)enlarge(b);
  else if(d.get)mediaBlob(d.get).then(({blob,name})=>saveBlob(blob,name)).catch(error=>say(error.message));
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open&&!page&&!e.isComposing&&(panel.contains(document.activeElement)||document.activeElement===document.body||document.activeElement===button)&&!document.querySelector('dialog[open]'))shut();});
 call.addEventListener('state',drawVoice);call.addEventListener('error',e=>{if(call.active||open)say(e.detail);});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)load().catch(()=>{});});
 window.visualViewport?.addEventListener('resize',fit);window.visualViewport?.addEventListener('scroll',fit);
 profileEvents.addEventListener('change',()=>{draw();badge();drawVoice();});
 // A phone alert about a message opens the conversation it belongs to.
 const wanted=new URLSearchParams(location.search).get('chat');
 if(CHANNELS.includes(wanted)&&wanted!=='체크인'){channel=wanted;$('select').value=wanted;const url=new URL(location);url.searchParams.delete('chat');history.replaceState(history.state,'',url);toggle(true);}
 else{load().catch(()=>{});plan();}
 addEventListener('resize',beside);const rows=new ResizeObserver(beside);for(const bar of document.querySelectorAll('.topbar,#subnav'))rows.observe(bar);
 let stay=false;try{stay=Boolean(localStorage.getItem('workboard-chat-beside'));}catch{}
 settle();if(stay&&!open&&!page&&innerWidth>=720)toggle(true,true,true);beside();
}
