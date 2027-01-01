// Where a task stands, read from the notes on it. Shared by the screens and the AI connection so both say the same thing.
export function taskState(item,notes){
 if(['done','cancelled'].includes(item.status))return null;const last=set=>notes.filter(n=>n.item_id===item.id&&set.includes(n.kind)).reduce((a,b)=>!a||b.created_at>a.created_at?b:a,null)?.kind;
 if(last(['blocked','answer'])==='blocked')return 'blocked';const result=last(['result','fix']);return result==='result'?'review':result==='fix'?'fix':null;
}
export const askMeeting=(id,title)=>`스터디메타 워크스페이스에서 회의 "${title}"(id: ${id})의 원문과 채팅을 끝까지 읽고 정리해줘. 확정된 결정, 미정 사항, 후속 할 일을 구분하고, 원문에 없는 담당자나 마감일은 만들지 마. 정리한 내용을 나에게 보여주고 저장해줘. 그다음 후속 할 일마다 왜 하는지, 끝의 기준, 담당자, 마감을 나에게 확인받고, 내가 확정한 것만 할 일로 등록해줘.`;
export const ASK='스터디메타 워크스페이스에서 내 할 일을 확인하고, 무엇부터 하면 좋을지 알려줘. 내가 고르면 시작하고, 끝나면 끝의 기준에 맞는지 같이 확인한 뒤 결과를 워크스페이스에 올려줘.';
