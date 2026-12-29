// Where a task stands, read from the notes on it. Shared by the screens and the AI connection so both say the same thing.
export function taskState(item,notes){
 if(['done','cancelled'].includes(item.status))return null;const last=set=>notes.filter(n=>n.item_id===item.id&&set.includes(n.kind)).reduce((a,b)=>!a||b.created_at>a.created_at?b:a,null)?.kind;
 if(last(['blocked','answer'])==='blocked')return 'blocked';const result=last(['result','fix']);return result==='result'?'review':result==='fix'?'fix':null;
}
export const ASK='스터디메타 워크스페이스에서 내 할 일을 확인하고, 무엇부터 하면 좋을지 알려줘. 내가 고르면 시작하고, 끝나면 끝의 기준에 맞는지 같이 확인한 뒤 결과를 워크스페이스에 올려줘.';
