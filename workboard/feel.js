// How the screens move and answer a touch. Short, only position and transparency, and no movement for people who asked for less of it.
export const phone=()=>matchMedia('(max-width:619px)').matches;
const calm=matchMedia('(prefers-reduced-motion:reduce)');
export const OUT='cubic-bezier(.23,1,.32,1)',SHEET='cubic-bezier(.32,.72,0,1)';
export function move(el,from,to,ms=180,easing=OUT){
 if(!el?.animate)return null;if(calm.matches){from={opacity:from.opacity??1};to={opacity:to.opacity??1};ms=Math.min(ms,120);}
 return el.animate([from,to],{duration:ms,easing});
}
// A small sheet that rises from the bottom of a phone, or sits in the middle of a computer screen. Answers with the key of what was pressed.
export function choose(title,items){
 return new Promise(done=>{
  const box=document.createElement('dialog');box.className='pick-sheet';box.setAttribute('aria-label',title);
  const text=document.createElement('p');text.textContent=title;box.append(text);
  for(const [key,label,tone] of [...items,['','취소']]){const b=document.createElement('button');b.type='button';b.textContent=label;b.dataset.key=key;if(tone)b.className=tone;box.append(b);}
  let answer='',leaving=false;const leave=key=>{if(leaving)return;leaving=true;answer=key;const a=move(box,{transform:'none',opacity:1},phone()?{transform:'translateY(100%)'}:{opacity:0,transform:'scale(.97)'},140);if(a){box.style.pointerEvents='none';a.finished.catch(()=>{}).then(()=>box.close());}else box.close();};
  box.addEventListener('click',e=>{const b=e.target.closest('button');if(b)leave(b.dataset.key);else if(e.target===box)leave('');});
  box.addEventListener('cancel',e=>{e.preventDefault();leave('');});box.addEventListener('close',()=>{box.remove();done(answer);});
  box.tabIndex=-1;document.body.append(box);box.showModal();box.focus();move(box,phone()?{transform:'translateY(100%)'}:{opacity:0,transform:'scale(.97)'},{opacity:1,transform:'none'},phone()?220:150,phone()?SHEET:OUT);
 });
}
export function startFeel(){
 // Safari only shows the pressed look of a button when somebody listens for touches.
 document.addEventListener('touchstart',()=>{},{passive:true});
 let before=location.hash.split('?')[0];
 addEventListener('hashchange',()=>{const now=location.hash;if(now===before)return;before=now;requestAnimationFrame(()=>{const page=[...document.querySelectorAll('#app,.planning-space,.meeting-space')].find(e=>!e.hidden&&e.offsetParent);move(page,{opacity:.25},{opacity:1},160);});});
}
