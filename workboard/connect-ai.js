// One button to connect my own AI, and one to hand it my tasks. Nothing is sent to an AI from here: Claude opens with the text typed in, and I press send.
import {teamApi} from './team-api.js';
import {escapeProfile as esc} from './profiles.js';
import {ASK as ask} from './task-state.js';
// claude:// opens the installed app. A browser says nothing useful when the app is missing, so every app link sits next to a web one.
export const claude=text=>'claude://claude.ai/new?q='+encodeURIComponent(text);
export const claudeWeb=text=>'https://claude.ai/new?q='+encodeURIComponent(text);
export const askAbout=item=>`스터디메타 워크스페이스에서 내 할 일 "${item.title}"(id: ${item.id})을 같이 하자. 왜 하는지와 끝의 기준을 먼저 읽고 시작해줘. 끝나면 기준에 맞는지 같이 확인한 뒤 결과를 워크스페이스에 올려줘.`;
let linked=null,address='',shown='';
export const aiLinked=()=>linked===true;
const install=()=>'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName='+encodeURIComponent('스터디메타 워크스페이스')+'&connectorUrl='+encodeURIComponent(address);
const others=()=>`<details><summary>${linked?'다시 연결하거나 다른 AI 쓰기':'다른 AI나 Claude Code를 쓰나요?'}</summary>${linked?`<a href="${esc(install())}" target="_blank" rel="noopener noreferrer">Claude에 다시 연결하기 ↗</a>`:''}<p>AI 앱의 MCP(커넥터) 추가 화면에 이 주소를 넣어주세요.</p><code>${esc(address)}</code><button type="button" data-ai-copy="${esc(address)}">주소 복사</button><p>Claude Code는 터미널에 이 명령을 넣은 뒤, Claude Code에서 /mcp를 열어 로그인해요.</p><code>${esc(command())}</code><button type="button" data-ai-copy="${esc(command())}">명령 복사</button><a href="/account.html">연결 관리 →</a></details>`;
const command=()=>`claude mcp add --transport http studymeta-workboard ${address}`;
function draw(card){
 const html=linked?`<h2>내 AI <span class="ai-on">연결됨</span></h2><p>내 할 일을 읽고 함께 진행한 뒤, 확인을 받아 결과를 여기에 올려요.</p><a class="primary-button" href="${esc(claude(ask))}">Claude 앱에서 내 할 일 시작하기 ↗</a><a class="ai-web" href="${esc(claudeWeb(ask))}" target="_blank" rel="noopener noreferrer">앱이 없으면 웹에서 열기 ↗</a><button type="button" data-ai-copy="${esc(ask)}">다른 AI에 붙여넣을 요청문 복사</button>${others()}<p role="status"></p>`
  :`<h2>내 AI 연결하기</h2><p>연결하면 내 AI가 할 일을 알려주고, 함께 끝낸 결과를 여기에 올려줘요.</p><a class="primary-button" href="${esc(install())}" target="_blank" rel="noopener noreferrer">Claude에 연결하기 ↗</a><ol><li>열린 Claude 창에서 추가를 눌러요.</li><li>워크스페이스 계정으로 로그인하고 접근을 승인해요.</li><li>여기로 돌아오면 연결됨으로 바뀌어요.</li></ol>${others()}<p role="status"></p>`;
 if(card.childElementCount&&html===shown)return;shown=html;card.innerHTML=html;
}
export async function refreshAi(card){
 if(!address)address=(await (await fetch('/api/config')).json()).mcpUrl||location.origin+'/mcp';
 linked=(await teamApi('tokens')).connections.length>0;draw(card);
}
export function aiCard(card){
 card.addEventListener('click',async e=>{const b=e.target.closest('[data-ai-copy]');if(!b)return;const say=card.querySelector('[role=status]');try{await navigator.clipboard.writeText(b.dataset.aiCopy);say.textContent='복사했어요.';}catch{say.textContent='복사하지 못했어요. 위 내용을 직접 선택해 주세요.';}});
 // Coming back from Claude is the moment the connection has changed.
 const back=()=>{if(card.isConnected&&!document.hidden)refreshAi(card).catch(()=>{});};document.addEventListener('visibilitychange',back);addEventListener('focus',back);
}
