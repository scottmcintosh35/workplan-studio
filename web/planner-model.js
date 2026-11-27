// Pure board operations; persistent identity is independent of Gantt row numbers.
const BoardModel=(()=>{
 const uid=()=>crypto.randomUUID();
 const progress=['Not started','In progress','Completed'],priorities=['Urgent','Important','Medium','Low'];
 const bucket=name=>({id:uid(),name});
 function plan(name){return {id:uid(),name,buckets:[bucket('To do')],labels:[],cards:[]}}
 function card(title,bucketId){return {id:uid(),title,bucket:bucketId,notes:'',assignees:[],start:'',due:'',progress:progress[0],priority:'Medium',checklist:[],labels:[],recurrence:'',link:null,audit:[]}}
 function check(title){return {id:uid(),title,done:false}}
 function move(card,to){card.bucket=to.id}
 function copy(t,bucketId){return {...structuredClone(t),id:uid(),bucket:bucketId,link:null,audit:[],checklist:t.checklist.map(c=>({...c,id:uid()}))}}
 function addBucket(b,name){const item=bucket(name);b.buckets.push(item);return item}
 function nextDate(s,rule){if(!s)return '';const d=new Date(s+'T12:00:00Z');
   if(rule==='Monthly'){const n=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(n,last))}
   else d.setUTCDate(d.getUTCDate()+(rule==='Weekly'?7:1));return d.toISOString().slice(0,10)}
 function recurring(b,t,previous){if(previous==='Completed'||t.progress!=='Completed'||!t.recurrence)return;
   const n=copy(t,t.bucket);n.start=nextDate(t.start,t.recurrence);n.due=nextDate(t.due,t.recurrence);n.progress=progress[0];n.checklist.forEach(c=>c.done=false);b.cards.push(n)}
 function template(source,name){
   const b=plan(name),buckets=new Map(),labels=new Map();b.buckets=source.buckets.map(x=>{const n=bucket(x.name);buckets.set(x.id,n.id);return n});
   b.labels=source.labels.map(x=>{const n=bucket(x.name);labels.set(x.id,n.id);return n});
   b.cards=source.cards.map(t=>{const n=copy(t,buckets.get(t.bucket));n.labels=n.labels.map(id=>labels.get(id));n.checklist.forEach(c=>c.done=false);n.progress=progress[0];return n});return b;
 }
 const state=n=>n>=100?progress[2]:n>0?progress[1]:progress[0];
 const percent=status=>({'Not started':0,'In progress':50,'Completed':100})[status];
 function note(t,message,actor){(t.audit??=[]).push({time:new Date().toISOString(),actor,message});t.audit=t.audit.slice(-50)}
 function projectFields(task,slot){return {start:new Date(slot.start*86400000).toISOString().slice(0,10),due:new Date((Math.max(slot.start,slot.end-1))*86400000).toISOString().slice(0,10),progress:state(task.progress)}}
 function send(board,task,slot,key,users){
   const found=board.cards.find(t=>t.link===key);if(found)return found;
   const t=card(task.name,board.buckets[0].id);Object.assign(t,projectFields(task,slot));
   t.link=key;t.notes=task.notes||'';t.assignees=(task.resource||'').split(',').map(x=>x.trim()).filter(Boolean).map(x=>users.find(u=>u.toLowerCase()===x.toLowerCase())||x);board.cards.push(t);return t;
 }
 function applyLinked(project,t,changes,calendar){
   const g=project.tasks.find(g=>(g.key||'original-'+g.id)===t.link);if(!g)return;
   if(changes.includes('progress'))g.progress=percent(t.progress);
   if(changes.includes('start')||changes.includes('due')){
     if(!t.start||!t.due||t.start>t.due)throw Error('Linked tasks need a start and due date in order.');
     const a=Date.parse(t.start)/86400000,b=Date.parse(t.due)/86400000;
     if(g.start!==t.start||changes.includes('due')){
       g.start=t.start;const count=calendar.before(b+1)-calendar.before(a);
       if(g.days!==0||a!==b)g.days=Math.max(1,count);
       if(g.shiftDuration!=null)g.shiftDuration=g.days*(project.shiftPlan?.nominal||8);
     }
   }
 }
 function sync(projects,slotsFor,actor){
   for(const p of projects){if(!p.boards?.some(b=>b.cards.some(t=>t.link)))continue;
     const slots=slotsFor(p,projects);
     for(const b of p.boards)for(const t of [...b.cards]){if(!t.link)continue;
       const g=p.tasks.find(g=>(g.key||'original-'+g.id)===t.link);
       if(!g){t.link=null;note(t,'Project task removed; link cleared.',actor);continue}
       const fields=projectFields(g,slots.get(g.id)),changes=Object.keys(fields).filter(k=>t[k]!==fields[k]);
       if(changes.length){const old=t.progress;Object.assign(t,fields);note(t,'Project schedule updated '+changes.join(', ')+'.',actor);recurring(b,t,old)}
     }
   }
 }
 return {uid,nextDate,plan,bucket,card,check,copy,move,addBucket,template,progress,priorities,send,note,applyLinked,recurring,sync};
})();
if(typeof module!=='undefined'&&module.exports)module.exports=BoardModel;
