// Workspace script, moved out of index.html so the page can run under a strict Content Security Policy.

const $=id=>document.getElementById(id), day=86400000, esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),date=n=>new Date(n*day).toISOString().slice(0,10);
let db=[],rev,edit=false,idx=0,commit,busy=false;
document.getElementById('logout').onclick=()=>{
 if(busy){alert('A save is in progress. Wait for it to finish, then log out.');return}
 if(!confirm('Sign out of this workspace? Unsaved edits in this tab will be lost.'))return;
 fetch('account.aspx?op=signout',{method:'POST',headers:{'X-Meridian':'signout'},credentials:'same-origin'}).catch(()=>{}).finally(()=>location.replace('login.aspx'));
};

const fullWeek = [0,1,2,3,4,5,6];
const standardWeek = [1,2,3,4,5];
const weekNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
function workingCalendar(config){
 const weekdays = new Set(config?.week || fullWeek);
 if (!weekdays.size) throw Error('Select at least one working day.');
 const weekday = d => ((d + 4) % 7 + 7) % 7;
 const holidays = [...new Set(config?.holidays || [])].map(value => Date.parse(value)/day)
   .filter(d => weekdays.has(weekday(d))).sort((a,b)=>a-b);
 function before(d){
   const weeks = Math.floor(d/7);
   let count = weeks * weekdays.size;
   for(let n=weeks*7;n<d;n++) if(weekdays.has(weekday(n))) count++;
   let low=0,high=holidays.length;
   while(low<high){const mid=Math.floor((low+high)/2);if(holidays[mid]<d)low=mid+1;else high=mid;}
   return count-low;
 }
 function dateOf(rank){
   let low=-25567,high=2932896;
   if(rank<before(low)||rank>=before(high+1))throw Error('Schedule exceeds supported dates.');
   while(low<high){const mid=Math.floor((low+high)/2);if(before(mid+1)<=rank)low=mid+1;else high=mid;}
   return low;
 }
 return {before,dateOf,weekdays,holidays};
}
function parseLink(value){
 const match=/^(\d+)\s*(FS|SS|FF|SF)?\s*([+-]\s*\d+)?d?$/i.exec(String(value).trim());
 if(!match)throw Error('Use links such as 2, 2FS+3 or 4SS-1. Offsets are whole working days.');
 const lag=Number((match[3]||'0').replace(/\s/g,''));
 if(!Number.isSafeInteger(lag)||Math.abs(lag)>36500)throw Error('Lead or lag exceeds the supported range.');
 return {id:Number(match[1]),type:(match[2]||'FS').toUpperCase(),lag};
}
function linkOffset(link,prior,task){
 return (link.type[0]==='F'?prior.days:0)-(link.type[1]==='F'?task.days:0)+link.lag;
}
function scheduleActive(tasks,config){
 const calendar=workingCalendar(config),result=new Map(),active=new Set(),reservations=new Map();
 const byId=new Map(tasks.map(t=>[t.id,t])),edges=new Map();
 let finish=-Infinity;
 function visit(t){
   if(result.has(t.id))return result.get(t.id);
   if(active.has(t.id))throw Error('These dependencies form a cycle.');
   active.add(t.id);
   let first=calendar.before(Date.parse(t.start)/day);
   const links=t.deps.map(parseLink),parents=[];
   for(const link of links){
     const prior=byId.get(link.id);if(!prior)throw Error('Unknown predecessor '+link.id);
     const offset=linkOffset(link,prior,t);
     first=Math.max(first,visit(prior).first+offset);
     parents.push({id:prior.id,offset});
   }
   const initial=first;
   if(config?.level&&t.days){
     // Serial priority follows dependency order, then the saved task order.
     for(const name of namesFor(t).map(n=>n.toLowerCase()).filter(n=>!(config.materialNames||[]).includes(n))){
       const prior=reservations.get(name);
       if(prior){first=Math.max(first,result.get(prior.id).after);parents.push({id:prior.id,offset:prior.days});}
       reservations.set(name,t);
     }
   }
   if(config?.capacityMode&&t.days){
     const assigned=namesFor(t).map(resourceKey).filter(n=>!(config.materialNames||[]).includes(n));
     const dailyLoad=hours(t)/t.days/Math.max(1,assigned.length);
     for(const name of assigned){
       if(dailyLoad>(config.caps[name]??8)+1e-8)throw Error(t.name+' exceeds daily capacity for '+name+'. Increase duration or reduce planned work.');
     }
     if(assigned.length&&dailyLoad>0){
       let attempts=0;
       while(true){
         let conflict=null;
         for(let ordinal=first;ordinal<first+t.days&&conflict===null;ordinal++){
           for(const name of assigned){const key=name+'@'+ordinal;const used=(config.booked.get(key)||0)+(config.other.get(key)||0);
             if(used+dailyLoad>(config.caps[name]??8)+1e-8){conflict=ordinal;for(const source of config.owners.get(key)||[]){parents.push({id:source.id,offset:ordinal-source.first+1})}break}
           }
         }
         if(conflict===null)break;
         if(++attempts>50000)throw Error('Capacity schedule exceeds the planning horizon.');
         first=conflict+1;
       }
       for(const name of assigned)for(let ordinal=first;ordinal<first+t.days;ordinal++){const key=name+'@'+ordinal;config.booked.set(key,(config.booked.get(key)||0)+dailyLoad);if(!config.owners.has(key))config.owners.set(key,[]);config.owners.get(key).push({id:t.id,first})}
     }
   }
   const after=first+t.days;
   const slot={first,after,start:calendar.dateOf(first),end:calendar.dateOf(t.days?after-1:first)+1,delay:first-initial};
   active.delete(t.id);edges.set(t.id,parents);result.set(t.id,slot);finish=Math.max(finish,after);return slot;
 }
 [...tasks].sort((a,b)=>(b.priority||0)-(a.priority||0)).forEach(visit);
 for(const [id,slot] of [...result].reverse()){
   const late=Math.min(slot.latest??Infinity,finish-byId.get(id).days);
   slot.slack=late-slot.first;slot.lateStart=calendar.dateOf(late);slot.lateFinish=calendar.dateOf(late+Math.max(0,byId.get(id).days-1));
   slot.free=slot.free??(finish-slot.after);slot.drivers=edges.get(id).filter(e=>result.get(e.id).first+e.offset===slot.first).map(e=>e.id);
   for(const parent of edges.get(id)){
     const prior=result.get(parent.id);
     prior.latest=Math.min(prior.latest??Infinity,late-parent.offset);prior.free=Math.min(prior.free??Infinity,slot.first-parent.offset-prior.first);
   }
 }
 return result;
}

function trackingFields(t,p){
 const logs=(p.time||[]).filter(e=>String(e.task)===String(t.id)),logged=logs.reduce((sum,e)=>sum+e.hours,0);
 const actual=t.actualWork==null||t.actualWork===''?logged:Number(t.actualWork);
 const remaining=t.remainingWork==null||t.remainingWork===''?Math.max(0,hours(t)-actual):Number(t.remainingWork);
 const duration=t.actualDays==null||t.actualDays===''?t.days*t.progress/100:Number(t.actualDays);
 const left=t.remainingDays==null||t.remainingDays===''?Math.max(0,t.days-duration):Number(t.remainingDays);
 return {actual,remaining,duration,left,workPercent:actual+remaining?100*actual/(actual+remaining):0};
}
function rescheduleRemaining(){
 const p=db[idx];command('Reschedule unfinished tasks',[field('date','Resume work on or after','date',p.statusDate||todayIso(),'required')],(v,n)=>{
   const q=n[idx],slots=schedule(q.tasks,q.calendar,n),resume=Date.parse(v.date)/day;
   for(const t of q.tasks){
     if(t.inactive||t.progress===100||t.actualFinish||t.manual)continue;
     const s=slots.get(t.id);if(s.start>=resume)continue;
     if(!t.progress&&!t.actualStart){t.start=v.date;continue}
     if(s.segments?.length){const tracking=trackingFields(t,q),fraction=t.actualDays!=null&&t.actualDays!==''?tracking.duration/Math.max(t.days,1):tracking.actual+tracking.remaining>0&&tracking.actual>0?tracking.actual/(tracking.actual+tracking.remaining):t.progress/100;
       let completed=Math.round(s.duration*Math.max(0,Math.min(1,fraction))),cut=s.finishMinute;
       for(const [a,b] of s.segments){if(completed<b-a){cut=a+completed;break}completed-=b-a}
       if(cut<s.finishMinute&&cut<resume*1440)t.shiftBreaks=[t.shiftBreaks,clockText(cut).replace(' ','T')+'..'+clockText(resume*1440).replace(' ','T')].filter(Boolean).join(';');continue}
     const c=s.calendar||workingCalendar(q.calendar),done=Math.min(t.days,Math.max(0,Math.ceil(trackingFields(t,q).duration)));
     if(done>=t.days)continue;
     const first=c.dateOf(c.before(s.start)+done);
     if(first<resume)t.pauses=[t.pauses,date(first)+'..'+date(resume-1)].filter(Boolean).join(', ');
   }
 });
}
function assignmentDialog(){
 const p=db[idx],t=p?.tasks.find(t=>t.id===selected);if(!t){alert('Select a task row first.');return}
 const names=[...new Set([...pool().values()].map(r=>r.name).concat(namesFor(t)))];
 command('Assign resources: '+t.name,[field('more','Additional names (comma separated)')],(v,n)=>{
   const picked=names.filter((_,i)=>v['r'+i]);for(const name of v.more.split(',').map(x=>x.trim()).filter(Boolean))if(!picked.includes(name))picked.push(name);
   n[idx].tasks.find(x=>x.id===t.id).resource=picked.join(', ');
 });
 const assigned=namesFor(t);for(const [i,name] of names.entries())$('fields').insertAdjacentHTML('beforeend','<label class="check"><input type="checkbox" name="r'+i+'" '+(assigned.includes(name)?'checked':'')+'>'+esc(name)+'</label>');
}
function defineField(){
 const p=db[idx];command('Custom field definition',[field('name','Field name (letters, numbers, spaces)','text','','required maxlength=40'),field('values','Allowed lookup values, comma separated')],(v,n)=>{
   customFields(v.name+'=example');const q=n[idx];const def={name:v.name.trim(),type:v.type,values:v.values.split(',').map(x=>x.trim()).filter(Boolean),scope:v.scope};
   (q.fieldDefs??=[]);q.fieldDefs=q.fieldDefs.filter(x=>x.name!==def.name||x.scope!==def.scope);q.fieldDefs.push(def);validateDefinitions(q);
 },[['scope','Applies to',[['task','Task'],['project','Project'],['resource','Resource']]],['type','Data type',['Text','Number','Date','Flag','Duration','Cost'].map(x=>[x,x])]]);
}
function validateDefinitions(q){
 for(const def of q.fieldDefs||[]){
   const items=def.scope==='project'?[q]:def.scope==='resource'?(q.roster||[]):q.tasks;
   for(const obj of items){const val=customFields(obj.custom)[def.name];if(val==null||val==='')continue;
     if(def.values.length&&!def.values.includes(val))throw Error(def.name+': choose '+def.values.join(', '));
     if(['Number','Cost','Duration'].includes(def.type)&&(!Number.isFinite(Number(val))||(def.type==='Duration'&&Number(val)<0)))throw Error(def.name+' requires a numeric '+def.type.toLowerCase());
     if(def.type==='Date'&&(!/^\d{4}-\d\d-\d\d$/.test(val)||!Number.isFinite(Date.parse(val))||date(Date.parse(val)/day)!==val))throw Error(def.name+' requires a valid date.');
     if(def.type==='Flag'&&!['yes','no','true','false'].includes(val.toLowerCase()))throw Error(def.name+' accepts Yes or No.');
   }
 }
}
function applyFieldControls(q,scope){
 const raw=$('form').elements.custom;if(!raw)return;
 for(const def of q.fieldDefs||[]){if(def.scope!==scope)continue;
   const l=document.createElement('label');l.textContent=def.name;
   const box=document.createElement(def.values.length||def.type==='Flag'?'select':'input');
   if(box.tagName==='SELECT'){for(const v of ['',...(def.values.length?def.values:['Yes','No'])])box.add(new Option(v,v))}
   else box.type=def.type==='Date'?'date':['Number','Cost','Duration'].includes(def.type)?'number':'text';
   if(box.type==='number')box.step='any';box.value=customFields(raw.value)[def.name]||'';
   box.onchange=()=>{const fields=customFields(raw.value);fields[def.name]=box.value;raw.value=Object.entries(fields).map(([k,v])=>k+'='+v).join('; ')};
   l.append(box);$('fields').append(l);
 }
}
function organizer(){
 if(!db.length)return;
 command('Copy reusable elements',[],(v,n)=>{
   const from=db[+v.source],to=n[idx];if(+v.source===idx)throw Error('Select another source project.');
   if(v.kind==='calendar')to.calendar=structuredClone(from.calendar||{week:fullWeek,holidays:[]});
   if(v.kind==='calendar'){if(from.shiftPlan)to.shiftPlan=structuredClone(from.shiftPlan);else delete to.shiftPlan} if(v.kind==='reports')to.designedReports=structuredClone(from.designedReports||[]);if(v.kind==='fields'){to.fieldDefs=structuredClone(from.fieldDefs||[]);to.calculatedIndicators=structuredClone(from.calculatedIndicators||[]);to.scopeFormulas=structuredClone(from.scopeFormulas||[])}if(v.kind==='rules')to.rules=structuredClone(from.rules||[]);
   if(v.kind==='views')to.savedViews={...to.savedViews,...structuredClone(from.savedViews||{})};
   if(v.kind==='team'){const combined=new Map((to.roster||[]).map(r=>[resourceKey(r.name),r]));for(const r of from.roster||[])combined.set(resourceKey(r.name),structuredClone(r));to.roster=[...combined.values()]}
 },[['source','Source project',db.map((x,i)=>[i,x.name]).filter(([i])=>i!==idx)],['kind','Copy into current project',[['rules','Replace automation rules'],['reports','Replace report designs'],['views','Merge named views'],['fields','Replace field definitions'],['calendar','Replace working calendar'],['team','Merge team and rates']]]]);
}
function customizeRibbon(){
 const d=document.createElement('dialog');document.body.append(d);d.innerHTML='<h2>Quick access and ribbon</h2>';
 const controls=[...document.querySelectorAll('.commands button[id]')].filter(b=>!b.hidden);const picks=[];
 for(const b of controls){const l=document.createElement('label');l.className='check';const c=document.createElement('input');c.type='checkbox';c.checked=!(standalone.format.hiddenDashboardCommands||[]).includes(b.id);l.append(c,document.createTextNode(b.textContent));d.append(l);picks.push([b.id,c])}
 const tabs=[...document.querySelectorAll('[data-tab]')].filter(b=>!['file','dashboard'].includes(b.dataset.tab));d.insertAdjacentHTML('beforeend','<h3>Visible ribbon tabs</h3>');
 const tabPicks=tabs.map(b=>{const l=document.createElement('label'),c=document.createElement('input');c.type='checkbox';c.checked=!(standalone.format.hiddenTabs||[]).includes(b.dataset.tab);l.className='check';l.append(c,document.createTextNode(b.textContent));d.append(l);return[b,c]});
 const ok=document.createElement('button');ok.textContent='Save my layout';ok.onclick=()=>{standalone.format.hiddenDashboardCommands=[...(standalone.format.hiddenDashboardCommands||[]).filter(id=>!picks.some(([key])=>key===id)),...picks.filter(([,c])=>!c.checked).map(([id])=>id)];standalone.format.hiddenTabs=tabPicks.filter(([,c])=>!c.checked).map(([b])=>b.dataset.tab);localStorage.setItem('meridian.format',JSON.stringify(standalone.format));quickAccess();ribbon('dashboard');d.close()};d.append(ok);d.onclose=()=>d.remove();d.showModal();
}
const dashboardButtons=new Map();
function setupDashboard(){
 const dashboard=$('quickAccess');
 for(const tab of document.querySelectorAll('#tabs [data-tab]')){
   const panel=$('cmd-'+tab.dataset.tab);
   if(!panel.matches('.commands'))continue;
   const group=document.createElement('section'),heading=document.createElement('h2');
   heading.textContent=tab.textContent;group.append(heading);
   for(const target of panel.querySelectorAll('button[id]')){
     const button=document.createElement('button');button.type='button';
     button.onclick=()=>{if(!target.disabled&&!target.hidden)target.click()};
     group.append(button);dashboardButtons.set(target,button);
   }
   dashboard.append(group);
   // Role checks, task selection and schedule refreshes update the original commands.
   new MutationObserver(syncDashboard).observe(panel,{subtree:true,attributes:true,
     attributeFilter:['hidden','disabled'],childList:true,characterData:true});
 }
 syncDashboard();
}
function syncDashboard(){
 const excluded=new Set(standalone.format.hiddenDashboardCommands||[]);
 for(const [target,button] of dashboardButtons){
   const label=target.textContent.trim();
   setRibbonLabel(button,label);
   const icon=target.querySelector('.icon-well');
   if(icon&&!button.querySelector('.icon-well'))button.prepend(icon.cloneNode(true));
   button.hidden=target.hidden||excluded.has(target.id);
   button.disabled=target.disabled;
 }
}
function quickAccess(){
 syncDashboard();
 for(const tab of document.querySelectorAll('[data-tab]'))tab.hidden=(standalone.format.hiddenTabs||[]).includes(tab.dataset.tab)||(tab.dataset.tab==='format'&&!['gantt','timeline'].includes(activeMode));
}
function taskAlert(){
 const p=db[idx];if(!p)return;const today=todayIso(),due=p.tasks.filter(t=>!t.inactive&&t.progress<100&&t.deadline&&t.deadline<=today);
 $('dueAlert').hidden=!due.length;$('dueAlert').textContent=due.length+' open task'+(due.length===1?'':'s')+' due';
 $('dueAlert').onclick=()=>{selected=due[0].id;view('inspector')};
}
async function copyTable(){
 const source=activeMode==='bench'?$('benchRows'):activeMode==='analysis'?$('analysisRows'):activeMode==='resource'?$('resources').closest('table'):activeMode==='report'?$('reportView'):!$('hub').hidden?$('hubBody'):$('sheet');
 const rows=[...source.querySelectorAll('tr:not([hidden])')];const text=rows.length?rows.map(r=>[...r.cells].map(c=>c.innerText).join('\t')).join('\n'):source.innerText;
 await navigator.clipboard.writeText(text);$('notice').textContent='Copied to clipboard.';
}

async function hoursBoard(){
 const p=db[idx];if(!p||activeMode!=='activity')return;
 const r=await fetch('team.aspx?op=hours',{cache:'no-store'});if(!r.ok)throw Error('Time approvals unavailable ('+r.status+').');
 const feed=await r.json(),table=$('hoursTable');
 if(!feed.rows.length){table.innerHTML='<p class="workspace-empty">No time entries yet.</p>';return}
 table.innerHTML=grid(['ID','Project','Task','Worker','Date','Hours','Note','Status'],feed.rows.map(x=>[x.RequestId,db[x.ProjectNumber-1]?.name,x.TaskID||'Non-project',x.Worker,String(x.WorkDate??'').slice(0,10),x.Hours,x.Note,x.Decision]));
 for(const [i,tr] of [...table.querySelectorAll('tbody tr')].entries()){
   const status=feed.rows[i].Decision||'',badge=document.createElement('span');
   badge.className='workspace-badge';badge.dataset.tone=({Pending:'warning',Approved:'success',Rejected:'danger'})[status]||'neutral';
   badge.textContent=status;tr.cells[7].replaceChildren(badge);
 }
 if(feed.review&&feed.rows.some(row=>row.Decision==='Pending')){
   const heading=document.createElement('th');heading.textContent='Review';table.querySelector('thead tr').append(heading);
   [...table.querySelectorAll('tbody tr')].forEach((tr,i)=>{const req=feed.rows[i];if(req.Decision!=='Pending'){tr.insertCell();return}
     const td=tr.insertCell(),rate=document.createElement('input');rate.type='number';rate.min='0';rate.step='0.01';rate.value=String(pool().get(resourceKey(req.Worker))?.rate||0);rate.setAttribute('aria-label','Hourly cost');td.append('Rate ',rate);
     for(const decision of ['approve','reject']){const b=document.createElement('button');b.textContent=decision==='approve'?'Approve':'Reject';td.append(b);b.onclick=async()=>{try{
       const result=await fetch('team.aspx?op=decide',{method:'POST',headers:{'X-Meridian':'team'},body:new URLSearchParams({id:req.RequestId,decision,rate:rate.value})});
       if(!result.ok)throw Error('Could not review entry ('+result.status+').');await read();await hoursBoard();
     }catch(e){$('teamMsg').textContent=e.message}}}
   });
 }
}
async function submitHours(){
 const date=$('submissionDate'),hours=$('submissionHours'),when=date.value,h=hours.value;
 const invalid=!when?date:(!hours.validity.valid||+h<=0)?hours:null;
 if(invalid){
   invalid.setAttribute('aria-invalid','true');
   $('timeMessage').textContent=invalid===date?'Choose a date.':'Enter 0.25 to 24 hours in quarter-hour increments.';
   invalid.focus();return;
 }
 $('submitHours').disabled=true;
 try{const res=await fetch('team.aspx?op=submit',{method:'POST',headers:{'X-Meridian':'team','X-Revision':rev},body:new URLSearchParams({project:idx+1,task:$('threadTask').value||0,date:when,hours:h,note:$('timeNote').value})});if(!res.ok)throw Error('Could not submit hours ('+res.status+').');
 $('timeMessage').textContent='Time submitted for review.';$('submissionHours').value='';await hoursBoard();
 }finally{$('submitHours').disabled=false}
}

const standalone = {
  archived:false, teamRequest:0, lastEntry:null, watching:false, format:{}, pageTitle:'', pageFooter:'',
  projectKey(p,i){return p.key||'original-'+i},
  taskKey(t){return t?(t.key||'original-'+t.id):''}
};
function ensureKeys(next){
 for(const [i,p] of next.entries()){
   if(i>=db.length)p.key=crypto.randomUUID();else if(!p.key)p.key=i<db.length?standalone.projectKey(db[i],i):crypto.randomUUID();
   for(const t of p.tasks)if(i>=db.length)t.key=crypto.randomUUID();else if(!t.key)t.key=db[i]?.tasks.some(old=>old.id===t.id)?'original-'+t.id:crypto.randomUUID();
 }
}
function freshTask(q,source){
 const id=Math.max(q.lastTaskID||0,0,...q.tasks.map(t=>t.id))+1;q.lastTaskID=id;
 return {...structuredClone(source),id,key:crypto.randomUUID(),progress:0,physical:0,actualStart:'',actualFinish:''};
}
function command(title,defs,apply,extra=[]){
 if(!edit)return;popup(title,defs,apply,extra);
}
function installTaskContextMenu(){
 const menu=document.createElement('div');menu.id='taskContextMenu';menu.popover='auto';menu.setAttribute('role','menu');document.body.append(menu);
 const groups=[
   [['Task information…','editSelected'],['Inspect task','inspector']],
   [['Assign resources…','assign'],['Edit predecessors…','editLinks'],['Update progress…','progressCmd'],['Send to Planner…','sendPlanner']],
   [['Copy task…','taskOps','copy'],['Task actions…','taskOps'],['Delete task…','taskOps','delete']]
 ];
 let opener=null;
 const close=()=>{if(menu.matches(':popover-open'))menu.hidePopover()};
 window.addEventListener('county-workspace',close);
 window.addEventListener('resize',close);
 function open(event,keyboard){
   if(!['gantt','sheet'].includes(activeMode)||event.target.closest('input,select,textarea,[contenteditable=true]'))return;
   const row=event.target.closest('tr');
   if(!row||row.hidden)return;
   const combined=!!row.closest('#multiGantt');
   const button=row.querySelector(combined?'[data-owner][data-inspect]':'[data-id]');
   if(!button)return;
   const key=combined?button.dataset.owner:standalone.projectKey(db[idx],idx);
   const id=Number(combined?button.dataset.inspect:button.dataset.id);
   const ownerIndex=()=>db.findIndex((p,i)=>standalone.projectKey(p,i)===key);
   const owner=db[ownerIndex()],task=owner?.tasks.find(t=>t.id===id);
   if(!task)return;
   event.preventDefault();event.stopPropagation();close();
   opener=event.target.closest('button')||button;
   if(combined){
     overviewSelection={key,id};
     for(const r of $('multiGantt').querySelectorAll('tr[data-task-row]'))r.classList.toggle('selected',r.dataset.plan===key&&Number(r.dataset.taskRow)===id);
     renderTaskForm();
   }else{selected=id;selection()}
   const title=document.createElement('div');title.className='context-heading';title.id='taskMenuTitle';
   title.textContent=(combined?owner.name+' / ':'')+'#'+id+' '+task.name;title.title=title.textContent;
   menu.setAttribute('aria-labelledby',title.id);menu.replaceChildren(title);
   for(const [n,items] of groups.entries()){
     if(n)menu.append(document.createElement('hr'));
     for(const [label,command,preset] of items){
       const item=document.createElement('button');item.type='button';item.tabIndex=-1;item.setAttribute('role','menuitem');
       item.disabled=(command!=='inspector'&&!edit)||(command==='sendPlanner'&&task.inactive);
       item.append(ribbonIcon(preset==='delete'?'deleteCounty':preset==='copy'?'copyRows':command==='inspector'?'about':command==='sendPlanner'?'timelineExport':command),document.createTextNode(label));
       item.onclick=()=>{
         const i=ownerIndex();close();
         if(i<0||!db[i].tasks.some(t=>t.id===id)||(command!=='inspector'&&!edit))return;
         idx=i;selected=id;
         if(command==='inspector'){view('inspector');draw();return}
         // Refresh the ribbon for the owning task, then let its own enabled state and handler decide.
         draw();
         if(command==='sendPlanner'){
           if(!db[i].tasks.find(t=>t.id===id)?.inactive)$('rows').dispatchEvent(new Event('county-send-to-planner'));
           return;
         }
         const original=$(command);if(original.disabled)return;
         original.click();
         if(preset&&$('dlg').open)$('form').elements.action.value=preset;
       };
       menu.append(item);
     }
   }
   menu.showPopover();
   const bounds=opener.getBoundingClientRect(),x=keyboard?bounds.left:event.clientX,y=keyboard?bounds.bottom:event.clientY;
   menu.style.left=Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))+'px';menu.style.top=Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))+'px';
   menu.querySelector('button:enabled').focus({preventScroll:true});
 }
 menu.onkeydown=e=>{
   const items=[...menu.querySelectorAll('button:enabled')],index=items.indexOf(document.activeElement);
   const next={ArrowDown:(index+1)%items.length,ArrowUp:(index-1+items.length)%items.length,Home:0,End:items.length-1};
   if(Object.hasOwn(next,e.key)){e.preventDefault();e.stopPropagation();items[next[e.key]].focus()}
   if(e.key==='Escape'||e.key==='Tab'){if(e.key==='Escape')e.preventDefault();e.stopPropagation();close();opener?.focus({preventScroll:true})}
 };
 for(const host of [$('rows'),$('bars'),$('multiGantt')]){
   host.addEventListener('contextmenu',e=>open(e,false));
   host.addEventListener('keydown',e=>{if(e.key==='ContextMenu'||(e.shiftKey&&e.key==='F10'))open(e,true)});
 }
}
function taskCommands(){
 const p=db[idx],t=p?.tasks.find(t=>t.id===selected);
 if(!t){alert('Select a task row first.');return}
 command(t.name,[field('phase','Outline path for indent or move','text',t.phase||''),field('interval','Recurrence interval (calendar days)','number',7,'min=1 max=366'),field('count','Number of additional occurrences','number',1,'min=1 max=100')],(v,next)=>{
   const q=next[idx],source=q.tasks.find(x=>x.id===t.id),i=q.tasks.indexOf(source);
   if(v.action==='copy'||v.action==='repeat'){
     const count=v.action==='copy'?1:Number(v.count),offset=Number(v.interval);
     for(let j=1;j<=count;j++){
       const row=freshTask(q,source);row.name=source.name+(v.action==='copy'?' (copy)':' ('+(j+1)+')');
       if(v.action==='repeat')row.start=date(Date.parse(source.start)/day+j*offset);
       q.tasks.splice(i+j,0,row);
     }
   }else if(v.action==='delete'){
     const local=q.tasks.some(x=>x.deps.some(l=>parseLink(l).id===t.id)),external=next.some(x=>x.tasks.some(y=>(y.external||'').split(',').map(z=>z.trim()).includes((idx+1)+'#'+t.id)));
     if(local||external||(q.time||[]).some(r=>String(r.task)===String(t.id))||(q.materials||[]).some(r=>String(r.task)===String(t.id)))throw Error('This task has links or time/cost records. Remove the links or mark the task inactive.');
     q.lastTaskID=Math.max(q.lastTaskID||0,t.id);q.tasks.splice(i,1);selected=null;
   }else if(v.action==='up'||v.action==='down'){
     const j=i+(v.action==='up'?-1:1);if(j>=0&&j<q.tasks.length)[q.tasks[i],q.tasks[j]]=[q.tasks[j],q.tasks[i]];
   }else if(v.action==='outdent')source.phase=(source.phase||'').split(' / ').slice(0,-1).join(' / ');
   else source.phase=v.phase.trim();
 },[['action','Action',[['copy','Copy task'],['repeat','Generate recurring tasks'],['phase','Move to outline path'],['outdent','Outdent one level'],['up','Move up in task order'],['down','Move down in task order'],['delete','Delete task']]]]);
}
function bulkProgress(){
 command('Update selected task IDs',[field('ids','Task IDs separated by commas','text',String(selected||''),'required'),field('progress','Completion (%)','number',100,'required min=0 max=100')],(v,next)=>{
   for(const id of new Set(v.ids.split(',').map(Number))){const t=next[idx].tasks.find(t=>t.id===id);if(!t)throw Error('Unknown task '+id);t.progress=+v.progress}
 });
}
function archiveCurrent(){
 const p=db[idx];if(!p)return;
 command(p.archived?'Restore project to active list':'Archive '+p.name,[],(_,next)=>{next[idx].archived=!p.archived;standalone.archived=next[idx].archived});
 $('fields').textContent=p.archived?'Return this project to the active list.':'Keep the project and its records on the server and move it to the archived list.';
}
function saveInterim(){
 const p=db[idx];command('Save interim dates',[field('label','Interim plan name','text','Interim '+((p.interims||[]).length+1),'required maxlength=80')],(v,next)=>{
   const slots=schedule(p.tasks,p.calendar);(next[idx].interims??=[]).push({name:v.label,stamp:todayIso(),dates:Object.fromEntries(p.tasks.map(t=>[t.id,[slots.get(t.id).start,slots.get(t.id).end]]))});
 });
}
function benchRows(p,kind){
 const slots=schedule(p.tasks,p.calendar),base=p.baselines?.[Number($('comparison').value)],status=p.statusDate||todayIso();
 const tasks=p.tasks.filter(t=>!t.inactive),cut=Date.parse(status)/day;
 if(kind==='upcoming'||kind==='slipping'||kind==='milestones'||kind==='paths'){
   const keep=t=>kind==='upcoming'?slots.get(t.id).start>=cut&&slots.get(t.id).start<=cut+30:kind==='slipping'?base?.tasks[t.id]&&slots.get(t.id).end>base.tasks[t.id].end:kind==='milestones'?!t.days:true;
   return grid(['ID','Task','Early start','Early finish','Late start','Late finish','Free slack','Total slack','Driving predecessors'],tasks.filter(keep).map(t=>{const s=slots.get(t.id);return[t.id,t.name,date(s.earlyStart??s.start),date(s.earlyFinish??s.end-1),date(s.lateStart),date(s.lateFinish),s.free,s.slack,s.drivers.join(', ')]}));
 }
 if(kind==='interim'){
   const plan=p.interims?.[+$('interimPick').value];return grid(['Task','Current start','Interim start','Current finish','Interim finish'],tasks.map(t=>{const s=slots.get(t.id),ref=plan?.dates[t.id];return[t.name,date(s.start),ref?date(ref[0]):'—',date(s.end-1),ref?date(ref[1]-1):'—']}));
 }
 const logs=p.time||[],material=p.materials||[];
 if(kind==='tracking')return grid(['Task','Actual hours','Remaining hours','Work complete','Actual duration','Remaining duration','Physical completion'],tasks.map(t=>{const x=trackingFields(t,p);return[t.name,num(x.actual),num(x.remaining),num(x.workPercent)+'%',num(x.duration),num(x.left),num(t.physical)+'%']}));
 if(kind==='costs')return grid(['Task','Planned cost','Actual labor','Actual material','Remaining planned cost','Actual work hours','Remaining planned hours'],tasks.map(t=>{const entries=logs.filter(r=>+r.task===t.id),labor=entries.reduce((v,r)=>v+r.rate*r.hours,0),used=entries.reduce((v,r)=>v+r.hours,0),mat=material.filter(r=>+r.task===t.id).reduce((v,r)=>v+r.price*r.quantity,0);return[t.name,num(t.cost),num(labor),num(mat),num(Math.max(0,t.cost-labor-mat)),num(used),num(Math.max(0,hours(t)-used))]}));
 const monthly=new Map();
 function slice(key){if(!monthly.has(key))monthly.set(key,{planned:0,actual:0,work:0});return monthly.get(key)}
 for(const e of logs){const x=slice(e.date.slice(0,7));x.actual+=e.rate*e.hours;x.work+=e.hours}
 for(const e of material)slice(e.date.slice(0,7)).actual+=e.price*e.quantity;
 const cal=workingCalendar(p.calendar);
 for(const t of tasks){const s=slots.get(t.id);if(!t.days||t.accrual==='start'||t.accrual==='finish'){slice(date(t.accrual==='finish'?s.end-1:s.start).slice(0,7)).planned+=t.cost;continue}
   if(s.segments){for(const [lo,hi] of s.segments)for(let d=Math.floor(lo/1440);d*1440<hi;d++)slice(date(d).slice(0,7)).planned+=t.cost*(Math.min(hi,(d+1)*1440)-Math.max(lo,d*1440))/s.duration;continue}
   if(s.calendar){for(let i=0;i<t.days;i++)slice(date(s.calendar.dateOf(s.ordinal+i)).slice(0,7)).planned+=t.cost/t.days;continue}
   let first=s.first;while(first<s.after){const d=new Date(cal.dateOf(first)*day);const boundary=Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,1)/day;const until=Math.min(s.after,Math.max(first+1,cal.before(boundary)));slice(d.toISOString().slice(0,7)).planned+=t.cost*(until-first)/t.days;first=until}
 }
 return grid(['Month','Planned accrual','Actual cost','Logged hours'],[...monthly].sort(([a],[b])=>a.localeCompare(b)).map(([m,v])=>[m,num(v.planned),num(v.actual),num(v.work)]));
}
function reportsStandalone(){
 const p=db[idx];$('bench').hidden=activeMode!=='bench';if($('bench').hidden||!p)return;
 const picker=$('interimPick'),old=picker.value;picker.innerHTML=(p.interims||[]).map((v,i)=>'<option value="'+i+'">'+esc(v.name)+'</option>').join('');if(old)picker.value=old;
 picker.hidden=$('benchType').value!=='interim';$('benchRows').innerHTML=reportLibrary(p,$('benchType').value);
}
function paintTeam(){
 $('teamPanel').hidden=activeMode!=='activity';if(!$('teamPanel').hidden&&db[idx])loadTeam().catch(e=>$('teamMsg').textContent=e.message);
}
function teamURL(op,taskID){
 const p=db[idx],task=p.tasks.find(x=>x.id===taskID);return 'team.aspx?'+new URLSearchParams({op,project:standalone.projectKey(p,idx),task:standalone.taskKey(task)});
}
async function loadTeam(){
 const version=++standalone.teamRequest,historyRevision=rev,scope=$('threadTask'),chosen=scope.value,p=db[idx];
 scope.innerHTML='<option value="">Entire project</option>'+p.tasks.map(t=>'<option value="'+t.id+'">'+esc(t.name)+'</option>').join('');
 if([...scope.options].some(o=>o.value===chosen))scope.value=chosen;
 const response=await fetch(teamURL('feed',+scope.value),{cache:'no-store'});if(!response.ok)throw Error('Activity service unavailable ('+response.status+').');
 const feed=await response.json();if(version!==standalone.teamRequest)return;
 $('teamMsg').textContent='';$('postTeam').disabled=$('submitHours').disabled=!feed.post;$('submissionDate').value||=todayIso();await hoursBoard();if(version!==standalone.teamRequest)return;$('undoSave').disabled=!feed.undo||!feed.changes.length;
 $('teamEntries').innerHTML=feed.entries.map(x=>'<article><b>'+esc(x.Actor)+'</b> · '+esc(displayTimestamp(x.CreatedUtc))+'<p>'+esc(x.Message)+'</p>'+(x.FileName?'<a href="team.aspx?op=file&amp;id='+Number(x.EntryId)+'">'+esc(x.FileName)+'</a>':'')+'</article>').join('')||'<p class="workspace-empty">No discussion yet.</p>';
 $('undoSave').onclick=()=>undoSave(feed.changes[0],historyRevision,false).catch(err=>$('undoMessage').textContent=err.message);
 $('changeList').innerHTML=grid(['Workspace save','User','Time'],feed.changes.map(x=>[x.ChangeId,x.Actor,displayTimestamp(x.ChangedUtc)]));
 if(feed.undo){const heading=document.createElement('th');heading.textContent='Action';$('changeList').querySelector('thead tr').append(heading);let eligible=true;[...$('changeList').querySelectorAll('tbody tr')].forEach((row,i)=>{const e=feed.changes[i];eligible=eligible&&i<40&&(feed.admin||e.Actor===$('who').textContent);
 const b=document.createElement('button');b.textContent='Undo through this save';b.disabled=!eligible;b.onclick=()=>undoSave(e,historyRevision,true).catch(err=>$('undoMessage').textContent=err.message);row.insertCell().append(b)})}
}
function showAttachment(){
 const name=$('teamFile').files[0]?.name||'';
 $('attachedName').textContent=name;$('removeAttachment').hidden=!name;
}
$('teamFile').onchange=showAttachment;
$('removeAttachment').onclick=()=>{$('teamFile').value='';showAttachment();$('teamFile').focus()};
async function postTeam(){
 const message=$('teamText').value.trim(),file=$('teamFile').files[0];if(!message&&!file)return;
 if(file?.size>3000000)throw Error('Choose a file under 3 MB.');
 const fd=new FormData();fd.append('message',message);if(file)fd.append('attachment',file);
 const b=$('postTeam');b.disabled=true;
 try{const res=await fetch(teamURL('post',+$('threadTask').value),{method:'POST',headers:{'X-Meridian':'team'},body:fd});if(!res.ok)throw Error('Post failed ('+res.status+').');
 $('teamText').value='';$('teamFile').value='';showAttachment();await loadTeam()}finally{b.disabled=false}
}
function confirmActivityUndo(change,range){
 const dlg=document.createElement('dialog');
 dlg.className='sync-dialog activity-undo';dlg.setAttribute('aria-labelledby','activityUndoTitle');
 dlg.setAttribute('aria-describedby','activityUndoDetail');dlg.setAttribute('aria-modal','true');
 dlg.innerHTML='<div class="sync-head"><h2 id="activityUndoTitle">Undo workspace save?</h2></div><div class="sync-body"><p id="activityUndoDetail"></p></div><form class="sync-foot" method="dialog"><button value="cancel" autofocus>Cancel</button><button class="primary" value="confirm">Confirm</button></form>';
 const what=range?'All workspace saves through #'+change.ChangeId:'The latest workspace save (#'+change.ChangeId+')';
 dlg.querySelector('p').textContent=what+' will be undone for everyone. Saved by '+change.Actor+' on '+displayTimestamp(change.ChangedUtc)+'.';
 document.body.append(dlg);
 return new Promise(resolve=>{
   dlg.onclose=()=>{const confirmed=dlg.returnValue==='confirm';dlg.remove();resolve(confirmed)};
   dlg.onclick=e=>{if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dlg.close('cancel')}};
   dlg.showModal();
 });
}
async function undoSave(change,historyRevision,range){
 if(!change||!await confirmActivityUndo(change,range))return;
 const first=range?change.ChangeId:null;
 const r=await fetch('team.aspx?op=undo',{method:'POST',headers:{'X-Meridian':'team','X-Revision':historyRevision},body:first?new URLSearchParams({first}):undefined});
 if(!r.ok)throw Error(r.status===409?'The latest revision changed or belongs to another editor. Refresh to review the history.':'Undo failed ('+r.status+').');
 await read();await loadTeam();
}
async function watchServer(){
 if(!rev||busy||document.hidden||standalone.watching||document.querySelector('dialog[open],input[data-edit-duration]'))return;
 standalone.watching=true;
 try{
   const initial=rev,r=await fetch('team.aspx?op=watch',{cache:'no-store'});if(!r.ok)return;
   const [state]=await r.json();if(!state||busy||document.querySelector('dialog[open],input[data-edit-duration]')||rev!==initial)return;
   if(state.Revision!==rev){
     const res=await fetch('data.aspx',{cache:'no-store'});if(!res.ok)return;const j=await res.json();
     if(busy||document.querySelector('dialog[open],input[data-edit-duration]')||rev!==initial)return;
     acceptWorkspace(j);draw();$('notice').textContent='Updated with a new workspace save.';
   }
   if(standalone.lastEntry!==null&&standalone.lastEntry!==state.LastEntry){$('notice').textContent='New team activity. Open Activity to review.';if(activeMode==='activity')await loadTeam()}
   standalone.lastEntry=state.LastEntry;
 }catch{}finally{standalone.watching=false}
}

function formatSettings(){
 const f=standalone.format||{};commandLocal('Gantt and print settings',[field('color','Task bar color','color',f.color||'#93abd9'),field('critical','Critical bar color','color',f.critical||'#c04b36'),field('header','Print header','text',f.header||''),field('footer','Print footer','text',f.footer||'')],v=>{
   standalone.format={...standalone.format,...v};localStorage.setItem('meridian.format',JSON.stringify(v));applyFormat();
 });
}
function commandLocal(title,defs,fn){
 const d=document.createElement('dialog'),form=document.createElement('form');d.append(form);form.method='dialog';
 const h=document.createElement('h2');h.textContent=title;form.append(h);
 for(const [id,label,type,value] of defs){const l=document.createElement('label'),el=document.createElement('input');l.textContent=label;el.type=type;el.name=id;el.value=value??'';l.append(el);form.append(l)}
 for(const text of ['Apply','Cancel']){const b=document.createElement('button');b.textContent=text;b.value=text;form.append(b)}
 form.onsubmit=e=>{if(e.submitter?.value==='Apply')fn(Object.fromEntries(new FormData(form)))};
 document.body.append(d);d.onclose=()=>d.remove();d.showModal();
}
function applyFormat(){
 const f=standalone.format;document.documentElement.style.setProperty('--meridian-bar',f.color||'#93abd9');document.documentElement.style.setProperty('--meridian-critical',f.critical||'#c04b36');
 $('printHead').textContent=f.header||'';$('printFoot').textContent=f.footer||'';
}
const closedSheetProjects=new Set();
const defaultSheetColumns=['Task Name','Duration','Start','Finish','Predecessors'];
function prepareTaskSheet(project,table=$('sheet').querySelector('table'),lanes=$('bars')){
 const combined=table.closest('#overviewSheet')!==null;
 const header=table.tHead.rows[0],body=table.tBodies[0];
 if(!header)return;
 const prefKey='county.taskColumns.'+$('who').textContent.trim().toLowerCase();
 let prefs={};try{prefs=JSON.parse(localStorage.getItem(prefKey))||{}}catch{}
 const visible=new Set(prefs.visible||defaultSheetColumns);visible.add('Task Name');
 const widths=prefs.widths||{},labels={'Project / task':'Task Name','Task name':'Task Name','Assigned to':'Resource Names','Complete':'% Complete'};
 table.classList.add('task-grid');
 table.querySelector('colgroup')?.remove();
 if(combined)header.insertBefore(document.createElement('th'),header.firstChild).textContent='ID';
 const columns=[...header.cells].map(th=>labels[th.textContent]||th.textContent);
 const order=[...new Set([...(prefs.order||[]),...columns])];
 const ordered=()=>order.filter(k=>columns.includes(k));
 const persist=()=>{
   const settings={visible:[...visible],order,widths};
   localStorage.setItem(prefKey,JSON.stringify(settings));
   for(const other of document.querySelectorAll('table.task-grid'))if(other!==table)other.applyColumnSettings?.(settings);
 };
 table.applyColumnSettings=settings=>{
   visible.clear();for(const k of settings.visible)visible.add(k);
   order.splice(0,order.length,...new Set([...settings.order,...columns]));
   Object.assign(widths,settings.widths);arrange();
 };
 const groupRows=[],rows=[];
 let projectKey=project&&standalone.projectKey(project,idx),number=0;
 function addGroup(row,lane,key,title){
   const cell=row.cells[0];row.replaceChildren(cell);cell.className='project-heading';
   const button=document.createElement('button');button.type='button';
   button.textContent=(closedSheetProjects.has(key)?'▸ ':'▾ ')+title;
   button.setAttribute('aria-expanded',String(!closedSheetProjects.has(key)));
   button.onclick=()=>{if(!closedSheetProjects.delete(key))closedSheetProjects.add(key);draw()};
   cell.replaceChildren(button);row.classList.add('project-group');lane.classList.add('project-band');groupRows.push(cell);
 }
 for(const [i,row] of [...body.rows].entries()){
   const lane=lanes.rows[i];
   if(combined&&row.classList.contains('project-group')){
     projectKey=row.dataset.projectKey;
     addGroup(row,lane,projectKey,[...row.cells].map(c=>c.textContent).join(' · '));continue;
   }
   if(closedSheetProjects.has(projectKey))row.hidden=lane.hidden=true;
   const phase=row.classList.contains('phaseRow');
   if(phase){
     row.lastElementChild.remove();
     while(row.cells.length<columns.length)row.insertCell();
   }
   if(combined){
     const name=row.querySelector('[data-inspect]');
     row.insertCell(0).textContent=name.dataset.inspect;
     name.textContent=name.textContent.replace(/^#\d+ /,'');
   }
   const cells=new Map(columns.map((k,j)=>[k,row.cells[j]]));
   for(const [k,cell] of cells)cell.dataset.column=k;
   const name=cells.get('Task Name');name.classList.remove('owner');
   if(name.firstElementChild)name.firstElementChild.title=name.firstElementChild.textContent;
   name.style.paddingLeft=(12+(parseInt(name.style.paddingLeft)||0))+'px';
   const gutter=row.insertCell(0);gutter.className='number-gutter';gutter.textContent=phase||row.hidden?'':String(++number);
   rows.push({row,cells});
 }
 if(!combined&&project){
   const row=body.insertRow(0),lane=lanes.insertRow(0);row.insertCell();lane.insertCell();
   addGroup(row,lane,projectKey,project.name+' · '+project.tasks.length+' tasks');
 }
 const heads=new Map(columns.map((k,i)=>[k,header.cells[i]]));
 const corner=document.createElement('th');corner.className='number-gutter';corner.setAttribute('aria-label','Row number');header.prepend(corner);
 const cols=document.createElement('colgroup');table.prepend(cols);
 const defaults={'Task Name':235,'ID':56,'Duration':75,'Start':94,'Finish':94,'Predecessors':108,'Resource Names':132};
 const width=k=>{
   const legacyIndex=k==='Task Name'?1:k==='% Complete'?7:k==='Resource Names'?6:columns.indexOf(k);
   const previous=!combined&&standalone.widths?.[legacyIndex];
   return Math.max(36,widths[k]||previous||defaults[k]||110);
 };
 function size(){
   const shown=ordered().filter(k=>visible.has(k));
   const sizes=[32,...shown.map(width)];
   cols.replaceChildren(...sizes.map(n=>{const col=document.createElement('col');col.style.width=n+'px';return col}));
   const total=sizes.reduce((a,b)=>a+b,0)+'px';table.style.width=table.style.minWidth=total;
   for(const cell of groupRows)cell.colSpan=sizes.length;
 }
 function arrange(){
   for(const k of ordered()){
     const th=heads.get(k);header.append(th);th.hidden=!visible.has(k);
     for(const {row,cells} of rows){const c=cells.get(k);row.append(c);c.hidden=th.hidden}
   }
   size();
 }
 function showMenu(x,y,anchor){
   document.getElementById('columnMenu')?.remove();
   const menu=document.createElement('div');menu.id='columnMenu';menu.popover='auto';menu.setAttribute('aria-label','Visible columns');document.body.append(menu);
   for(const k of ordered()){
     const label=document.createElement('label'),box=document.createElement('input');
     box.type='checkbox';box.checked=visible.has(k);box.disabled=k==='Task Name';
     box.onchange=()=>{if(box.checked)visible.add(k);else visible.delete(k);persist();arrange()};
     label.append(box,document.createTextNode(k));menu.append(label);
   }
   menu.addEventListener('toggle',e=>{if(e.newState==='closed'){menu.remove();if(anchor.isConnected)anchor.focus()}});
   menu.showPopover();menu.style.left=Math.max(0,Math.min(x,innerWidth-menu.offsetWidth))+'px';menu.style.top=Math.max(0,Math.min(y,innerHeight-menu.offsetHeight))+'px';
   menu.querySelector('input:not(:disabled)').focus();
 }
 header.oncontextmenu=e=>{e.preventDefault();showMenu(e.clientX,e.clientY,e.target.closest('th')||corner)};
 for(const [k,th] of heads){
   th.textContent=k;th.dataset.column=k;th.draggable=true;th.tabIndex=0;th.classList.remove('owner');
   const sorted={'name':'Task Name','start':'Start','resource':'Resource Names','id':'ID'}[$('sort').value];
   if(!combined&&sorted===k)th.setAttribute('aria-sort','ascending');
   th.ondragstart=e=>e.dataTransfer.setData('application/x-county-column',k);
   th.ondragover=e=>{if(e.dataTransfer.types.includes('application/x-county-column'))e.preventDefault()};
   th.ondrop=e=>{
     e.preventDefault();const from=e.dataTransfer.getData('application/x-county-column');
     if(from===k||!heads.has(from))return;
     const target=order.indexOf(k);order.splice(order.indexOf(from),1);order.splice(target,0,from);persist();arrange();
   };
   const grip=document.createElement('span');grip.className='colGrip';th.append(grip);
   grip.onpointerdown=e=>{
     if(e.button!==0)return;e.preventDefault();e.stopPropagation();th.draggable=false;
     const start=e.clientX,w=width(k);grip.setPointerCapture(e.pointerId);
     grip.onpointermove=m=>{widths[k]=Math.max(36,w+m.clientX-start);size()};
     grip.onlostpointercapture=()=>{grip.onpointermove=null;th.draggable=true;persist()};
   };
   grip.ondblclick=()=>{
     const measure=document.createElement('span');measure.className='column-measure';document.body.append(measure);
     let w=36;for(const cell of [th,...rows.map(r=>r.cells.get(k))]){
       const style=getComputedStyle(cell);measure.style.font=style.font;measure.textContent=cell.textContent;
       w=Math.max(w,Math.ceil(measure.getBoundingClientRect().width)+parseFloat(style.paddingLeft)+parseFloat(style.paddingRight)+12);
     }
     measure.remove();widths[k]=w;size();persist();
   };
 }
 arrange();
}
function layoutExtras(p,slots,a,span){
 if(!p)return;
 const showPath=$('pathMode').value,t=p.tasks.find(t=>t.id===selected),linked=new Set();
 if(t&&showPath!=='none'){
   if(showPath==='driving')slots.get(t.id).drivers?.forEach(id=>linked.add(id));
   if(['predecessors','successors'].includes(showPath))relatedTasks(p,t.id,showPath).forEach(id=>linked.add(id));
   
 }
 for(const b of $('bars').querySelectorAll('.bar')){
   const id=+b.dataset.id,q=p.tasks.find(t=>t.id===id),s=slots.get(id),lane=b.parentElement;
   if(linked.has(id))b.classList.add('pathHit');
   if(standalone.format.height)b.style.height=Number(standalone.format.height)+'px';
   const mode=standalone.format.label;
   if(mode&&mode!=='resource'){let label=lane.querySelector('.assignee');if(!label){label=document.createElement('span');label.className='assignee';lane.append(label)}label.style.left=100*(s.end-a)/span+'%';label.textContent=({name:q.name,finish:date(s.end-1),progress:q.progress+'%'})[mode]||'';}
   if(activeMode==='timeline'&&$('pinnedOnly').checked&&!q.pinned)b.closest('tr').hidden=true;
   if(q.constraintDate){const at=Date.parse(q.constraintDate)/day;if(at>=a&&at<a+span){const m=document.createElement('span');m.textContent='◆';m.title=q.constraint+' '+q.constraintDate;m.style.cssText='position:absolute;top:0;color:#833c88;left:'+100*(at-a)/span+'%';lane.append(m)}}
   if(s.startMinute!=null)b.title=q.name+' · '+clockText(s.startMinute)+' to '+clockText(s.finishMinute);
   if(q.deadline){const due=Date.parse(q.deadline)/day;if(due>=a&&due<a+span){const marker=document.createElement('span');marker.title='Deadline '+q.deadline;marker.className='dueMarker';marker.style.left=100*(due-a)/span+'%';lane.append(marker)}}
   if(activeMode==='gantt'||($('zoom').value==='1'&&span<=500))
     lane.insertAdjacentHTML('afterbegin',calendarShade(s.calendar||workingCalendar(p.calendar),a,span,activeMode==='gantt'));
   if(q.pauses){for(const text of listDates(q.pauses)){const d=Date.parse(text)/day;if(d<s.start||d>=s.end)continue;const gap=document.createElement('span');gap.className='pauseGap';gap.style.left=100*(d-a)/span+'%';gap.style.width=100/span+'%';lane.append(gap)}}
   if(edit)b.draggable=true;
   b.ondragstart=e=>{e.dataTransfer.setData('application/meridian-task',String(id));e.dataTransfer.effectAllowed='move'};
   lane.ondragover=e=>{if(edit)e.preventDefault()};
   lane.ondrop=e=>{e.preventDefault();const moved=p.tasks.find(x=>x.id===Number(e.dataTransfer.getData('application/meridian-task')));if(!edit||!moved)return;
     const box=lane.getBoundingClientRect(),newDate=date(Math.floor(a+Math.max(0,Math.min(.9999,(e.clientX-box.left)/box.width))*span));
     command('Move '+moved.name,[field('date','New earliest start','date',newDate,'required')],(v,n)=>{n[idx].tasks.find(x=>x.id===moved.id).start=v.date});
   };
 }

}
function downloadTimeline(){
 const p=db[idx];if(!p)return;const s=schedule(p.tasks,p.calendar),ts=p.tasks.filter(t=>!t.inactive&&(!$('pinnedOnly').checked||t.pinned));if(!ts.length)return;
 const a=Math.min(...ts.map(t=>s.get(t.id).start)),b=Math.max(...ts.map(t=>s.get(t.id).end)),w=900;
 let body='<text x="16" y="26" font-size="18">'+esc(p.name)+'</text>';
 ts.forEach((t,i)=>{const v=s.get(t.id),y=48+i*28;body+='<text x="16" y="'+(y+9)+'">'+esc(t.name.slice(0,32))+'</text><rect x="'+(260+600*(v.start-a)/(b-a))+'" y="'+y+'" width="'+Math.max(4,600*(v.end-v.start)/(b-a))+'" height="12" fill="'+(!v.slack?'#ab553a':'#357187')+'"/>'});
 const blob=new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="'+w+'" height="'+(70+ts.length*28)+'" font-family="Arial" font-size="12">'+body+'</svg>'],{type:'image/svg+xml'});
 const el=document.createElement('a');el.download='Meridian timeline.svg';el.href=URL.createObjectURL(blob);el.click();setTimeout(()=>URL.revokeObjectURL(el.href),3000);
}
function ratesFor(r,when){
 const entries=String(r.rates||'').split(';').filter(x=>x.trim()).map(x=>{
   const [date,rate,overtime,perUse]=x.split('|').map(v=>v.trim());
   if(!/^\d{4}-\d\d-\d\d$/.test(date)||[rate,overtime,perUse].some(v=>v==null||v===''||!Number.isFinite(+v)||+v<0))throw Error('Rate rows use YYYY-MM-DD|standard|overtime|per use.');
   return {date,rate:+rate,overtime:+overtime,perUse:+perUse};
 }).filter(row=>row.date<=when).sort((a,b)=>b.date.localeCompare(a.date));
 return entries[0]||{rate:Number(r.rate||0),overtime:Number(r.overtime||0),perUse:Number(r.perUse||0)};
}
function reportLibrary(p,kind){
 const slots=schedule(p.tasks,p.calendar),ts=p.tasks.filter(t=>!t.inactive),cal=workingCalendar(p.calendar);
 if(kind==='formulaFields')return formulaReport(p);if(kind==='costledger'||kind==='taskledger')return ledgerTable(p,kind==='taskledger');if(kind==='snapshots'||kind==='burnhistory')return statusReport(p,kind==='burnhistory');if(kind==='funds')return grid(['Resource','Task','Date','Amount','Description'],[...(p.funding||[]).map(e=>[e.name,'Project allocation',e.date,e.amount,e.note]),...p.tasks.flatMap(t=>(t.expenses||[]).map(e=>[e.resource,t.name,e.date,e.amount,e.note]))]);if(kind==='chains')return criticalBranches(p);if(kind==='burndown'){
   const total=ts.reduce((a,t)=>a+hours(t),0),days=new Map();
   for(const t of ts){const s=slots.get(t.id);if(s.segments){for(const [lo,hi] of s.segments)for(let d=Math.floor(lo/1440);d*1440<hi;d++){const k=date(d);days.set(k,(days.get(k)||0)+hours(t)*(Math.min(hi,(d+1)*1440)-Math.max(lo,d*1440))/s.duration)}}else if(t.days)for(let i=0;i<t.days;i++){const k=date(s.calendar?s.calendar.dateOf(s.ordinal+i):cal.dateOf(s.first+i));days.set(k,(days.get(k)||0)+hours(t)/t.days)}}
   const logged=new Map();for(const e of p.time||[]){if(e.task)logged.set(e.date,(logged.get(e.date)||0)+e.hours)}
   let planned=total,actual=total;const end=p.statusDate||todayIso();return grid(['Date','Planned work remaining (h)','Planned hours less cumulative time logged (h)'],[...new Set([...days.keys(),...logged.keys()])].sort().map(d=>{planned-=days.get(d)||0;actual-=logged.get(d)||0;return [d,num(Math.max(0,planned)),d<=end?num(Math.max(0,actual)):'—']}));
 }
 if(kind==='resources'){
   const people=pool();return grid(['Resource','Planned hours','Estimated labor and use cost','Reported hours','Actual labor cost','Capacity h/day'],[...people.values()].map(r=>{const jobs=ts.filter(t=>namesFor(t).some(n=>resourceKey(n)===resourceKey(r.name))),logs=(p.time||[]).filter(e=>resourceKey(e.person)===resourceKey(r.name));
     const planned=jobs.reduce((n,t)=>n+hours(t)*assignmentShare(t,r.name,namesFor(t).length),0);return[r.name,num(planned),num(jobs.reduce((n,t)=>{const rate=ratesFor(r,date(slots.get(t.id).start));return n+hours(t)*assignmentShare(t,r.name,namesFor(t).length)*rate.rate+rate.perUse},0)),num(logs.reduce((a,l)=>a+l.hours,0)),num(logs.reduce((a,l)=>a+l.hours*l.rate,0)),r.capacity??8]}));
 }
 if(kind==='utilization'){
   const people=pool(),start=Date.parse(p.statusDate||todayIso())/day;
   return [...people.values()].filter(r=>!['Cost','Material','Budget'].includes(r.kind)).map(r=>{
     let load=0,capacity=0;for(let d=start;d<start+7;d++){
       if(cal.before(d+1)===cal.before(d)||listDates(r.leave).includes(date(d)))continue;capacity+=Number(r.capacity??8);
       for(const t of ts){const s=slots.get(t.id),nc=s.calendar||cal;if(t.days&&s.start<=d&&s.end>d&&nc.before(d+1)>nc.before(d)&&namesFor(t).some(n=>resourceKey(n)===resourceKey(r.name)))load+=hours(t)*assignmentShare(t,r.name,namesFor(t).length)/t.days}
       load+=(p.time||[]).filter(e=>!e.task&&e.date===date(d)&&resourceKey(e.person)===resourceKey(r.name)).reduce((v,e)=>v+e.hours,0);
     }
     const pct=capacity?100*load/capacity:0;return '<p>'+esc(r.name)+' · '+num(load)+' / '+num(capacity)+' hours · '+(load>capacity?'Overallocated':load<capacity?'Available capacity':'At capacity')+'</p><progress max="100" value="'+Math.min(100,pct)+'"></progress>';
   }).join('');
 }
 return benchRows(p,kind);
}

function relatedTasks(project,seed,direction){
 const todo=[seed],found=new Set(),edges=new Map();
 for(const t of project.tasks)for(const raw of t.deps){
   const parent=parseLink(raw).id,from=direction==='successors'?parent:t.id,to=direction==='successors'?t.id:parent;
   if(!edges.has(from))edges.set(from,[]);edges.get(from).push(to);
 }
 while(todo.length){const id=todo.pop();for(const to of edges.get(id)||[])if(!found.has(to)){found.add(to);todo.push(to)}}
 return found;
}
function editLinks(projectIndex=idx,taskId=selected){
 if(!Number.isInteger(projectIndex))projectIndex=idx;
 const p=db[projectIndex],t=p?.tasks.find(x=>x.id===taskId);if(!edit||!t){alert('Select a task to edit its predecessors.');return}
 command('Predecessors for '+t.name,[],(_,next)=>{
   const row=next[projectIndex].tasks.find(x=>x.id===t.id);row.deps=[];row.external='';
   for(const line of $('fields').querySelectorAll('[data-link-row]')){
     const [target,type,lag]=line.querySelectorAll('select,input');
     if(!target.value)continue;
     const [pn,id]=target.value.split('#'),n=Number(lag.value);
     if(!Number.isSafeInteger(n)||Math.abs(n)>36500)throw Error('Use a whole number of working days for lag.');
     const link=id+type.value+(n>0?'+'+n:n<0?String(n):'');
     if(+pn===projectIndex+1)row.deps.push(link);else row.external+=(row.external?',':'')+pn+'#'+link;
   }
 });
 function add(pn,id,type,lag){
   const line=document.createElement('div');line.dataset.linkRow='';const targets=document.createElement('select'),kinds=document.createElement('select'),offset=document.createElement('input'),remove=document.createElement('button');
   targets.ariaLabel='Predecessor';targets.add(new Option('Choose task',''));
   db.forEach((q,i)=>{for(const x of q.tasks)if(!q.archived&&!(p===q&&x.id===t.id)||i+1===pn&&x.id===id)targets.add(new Option(q.name+' / '+x.name,(i+1)+'#'+x.id))});
   targets.value=id?pn+'#'+id:'';kinds.ariaLabel='Relationship';for(const k of ['FS','SS','FF','SF'])kinds.add(new Option(k,k));kinds.value=type;
   offset.ariaLabel='Lead or lag in working days';offset.type='number';offset.value=lag;remove.type='button';remove.textContent='Remove';remove.onclick=()=>line.remove();
   line.append(targets,kinds,offset,remove);$('fields').insertBefore(line,more);
 }
 const more=document.createElement('button');more.type='button';more.textContent='Add predecessor';more.onclick=()=>add(projectIndex+1,0,'FS',0);$('fields').append(more);
 for(const l of t.deps.map(parseLink))add(projectIndex+1,l.id,l.type,l.lag);
 for(const raw of String(t.external||'').split(',').filter(x=>x.trim())){const [pn,link]=raw.trim().split('#'),l=parseLink(link);add(+pn,l.id,l.type,l.lag)}
 if(!t.deps.length&&!t.external)add(projectIndex+1,0,'FS',0);
}
function numberedBaseline(){
 const p=db[idx];if(!p||!edit)return;
 const choices=Array.from({length:11},(_,n)=>{const b=p.baselines?.find(v=>v.number===n);return [String(n),(n?'Baseline '+n:'Baseline')+(b?' — replace '+b.created.slice(0,10):' — empty')]});
 command('Capture numbered baseline',[],(v,next)=>{
   const q=next[idx],slots=schedule(q.tasks,q.calendar,next),number=+v.number,tasks={};
   for(const t of q.tasks){const s=slots.get(t.id);tasks[t.id]={start:s.start,end:s.end,days:t.days,cost:t.cost,progress:t.progress,work:hours(t),inactive:!!t.inactive}}
   const b={name:number?'Baseline '+number:'Baseline',number,created:new Date().toISOString(),tasks,budget:q.budget,calendar:structuredClone(q.calendar)};
   const list=q.baselines??=[],where=list.findIndex(x=>x.number===number);if(where<0)list.push(b);else list[where]=b;
   baselineChoice.set(idx,where<0?list.length-1:where);
 },[['number','Save to',choices]]);
}
function saveArtifact(name,data,type){
 const a=document.createElement('a'),url=URL.createObjectURL(new Blob([data],{type}));a.href=url;a.download=name.replace(/[<>:"/\\|?*]/g,'_');a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
}
function usageData(workspace,from,to){
 const rows=[];
 for(const p of workspace.filter(p=>!p.archived)){
   const slots=schedule(p.tasks,p.calendar,workspace),c=workingCalendar(p.calendar);
   for(const t of p.tasks.filter(t=>!t.inactive&&t.days)){
     const s=slots.get(t.id),cal=s.calendar||c,names=namesFor(t),first=Math.max(from,s.start),end=Math.min(to+1,s.end);
     if(!names.length)names.push('Unassigned');
     if(s.segments){for(const [lo,hi] of s.segments)for(let d=Math.max(first,Math.floor(lo/1440));d<end&&d*1440<hi;d++){const minutes=Math.min(hi,(d+1)*1440)-Math.max(lo,d*1440);for(const name of names)rows.push({project:p,task:t,day:d,name,work:hours(t)*minutes/s.duration*assignmentShare(t,name,names.length)})}continue}
     for(let d=first;d<end;d++)if(cal.before(d+1)>cal.before(d)){
       for(const name of names)rows.push({project:p,task:t,day:d,name,work:hours(t)/t.days*assignmentShare(t,name,names.length)});
     }
   }
 }
 return rows;
}
function levelPortfolio(workspace,split){
 const priority=(p,t)=>[t.manual?1:0,Number(p.priority??500),Number(t.priority??0),-workspace.indexOf(p),-t.id];
 const order=(a,b)=>{const x=priority(a.project,a.task),y=priority(b.project,b.task);for(let i=0;i<x.length;i++)if(x[i]!==y[i])return y[i]-x[i];return 0};
 const capacities=new Map(),reserved=new Map(),changed=new Set();
 for(const p of workspace.filter(p=>!p.archived)){
   for(const r of p.roster||[])capacities.set(resourceKey(r.name),r);
   for(const e of p.time||[])if(!e.task){const k=resourceKey(e.person)+'@'+e.date;reserved.set(k,(reserved.get(k)||0)+Number(e.hours))}
 }
 for(let pass=0;pass<2000;pass++){
   const clockConflict=firstClockConflict(workspace);
   if(clockConflict){const loser=clockConflict.items.sort(order).at(-1);applyClockLevel(loser,clockConflict,split);changed.add(loser.task);continue}
   const loads=new Map();let conflict;
   for(const entry of usageData(workspace,-Infinity,Infinity)){
     if(entry.name==='Unassigned')continue;const key=resourceKey(entry.name),r=capacities.get(key);
     if(['Cost','Budget','Material'].includes(r?.kind))continue;
     const capacity=Number(r?.capacity??8),k=key+'@'+date(entry.day);
     if(entry.work>capacity+1e-8)throw Error(entry.task.name+' needs more than '+entry.name+' can supply per day. Adjust work or duration.');
     if(!loads.has(k))loads.set(k,{used:reserved.get(k)||0,capacity,items:[]});
     const b=loads.get(k);b.items.push(entry);b.used+=entry.work;
     if(b.used>capacity+1e-8&&(!conflict||entry.day<conflict.day))conflict={bucket:b,day:entry.day};
   }
   if(!conflict)return changed.size;
   const item=conflict.bucket.items.sort(order).at(-1),t=item.task;
   if(t.manual||item.project.finishTarget||['startOn','finishOn'].includes(t.constraint))throw Error('A fixed task conflicts on '+date(conflict.day)+': '+t.name+'. Review its assignment or constraint.');
   if(split)t.pauses=[...new Set([...listDates(t.pauses),date(conflict.day)])].sort().join(', ');
   else t.start=date(Math.max(Date.parse(t.start)/day+1,conflict.day+1));
   if(split&&t.elapsed)throw Error('Elapsed task '+t.name+' needs a whole-task delay.');
   changed.add(t);
 }
 throw Error('Leveling requires more than 2,000 adjustments. Narrow the planning horizon or revise assignments.');
}
function levelCommand(){
 if(!edit)return;
 command('Level shared resources across active projects',[],(v,next)=>{
   levelPortfolio(next,v.mode==='split');
 },[['mode','Resolve conflicts by',[['delay','Delay lower-priority tasks'],['split','Split lower-priority work around conflicts']]]]);
 $('fields').append(document.createTextNode('Saving recalculates all active projects. Higher project and task priorities keep their dates.'));
}
const reportDefinitions={
 tasks:['Project','Task','Resource','Phase','Start','Finish','Progress','Work','ActualHours','RemainingHours','PlannedCost','ActualCost','RemainingCost','Variance','Status'],
 usage:['Project','Task','Resource','Date','Work','ActualHours','ActualCost'],
 capacity:['Resource','Date','Capacity','Assigned','Nonproject','Available','Utilization','Status'],
 portfolio:['Project','Tasks','Milestones','Complete','PlannedCost','ActualCost','Budget','BudgetRemaining','Status']
};
function reportRecords(kind,start,end){
 const a=Date.parse(start)/day,b=Date.parse(end)/day;
 if(!Number.isInteger(a)||!Number.isInteger(b)||b<a||b-a>365)throw Error('Use a reporting period of 1 to 366 days.');
 const plans=db.filter(p=>!p.archived),rows=[];
 if(kind==='capacity'||kind==='usage'){
   const load=usageData(db,a,b),alloc=new Map(),non=new Map(),usage=new Map(),people=pool();
   function row(p,t,n,d){const key=JSON.stringify([db.indexOf(p),t?.id||0,resourceKey(n),d]);if(!usage.has(key))usage.set(key,{Project:p.name,Task:t?.name||'Non-project',Resource:n,Date:date(d),Work:0,ActualHours:0,ActualCost:0});return usage.get(key)}
   for(const x of load){row(x.project,x.task,x.name,x.day).Work+=x.work;const key=resourceKey(x.name)+'@'+x.day;alloc.set(key,(alloc.get(key)||0)+x.work)}
   for(const p of plans)for(const e of p.time||[]){const d=Date.parse(e.date)/day;if(d<a||d>b)continue;
     const r=row(p,p.tasks.find(t=>t.id===+e.task),e.person,d);r.ActualHours+=Number(e.hours);r.ActualCost+=e.hours*e.rate;
     if(!e.task){const key=resourceKey(e.person)+'@'+d;non.set(key,(non.get(key)||0)+Number(e.hours))}
   }
   if(kind==='usage')return [...usage.values()].sort((x,y)=>x.Date.localeCompare(y.Date));
   for(const [key,r] of people){if(['Budget','Cost','Material'].includes(r.kind))continue;
     const owner=plans.find(p=>(p.roster||[]).some(x=>resourceKey(x.name)===key));
     const cal=workingCalendar({week:r.workweek?String(r.workweek).split(',').map(Number):owner?.calendar?.week||standardWeek,holidays:[...(owner?.calendar?.holidays||[]),...listDates(r.leave)]});
     const clock=owner?.shiftPlan?minuteCalendar(owner,{name:r.name,resource:r.name},people):null;
     for(let d=a;d<=b;d++){const k=key+'@'+d,capacity=clock?Math.min(Number(r.capacity??24),clock.between(d*1440,(d+1)*1440)/60):cal.before(d+1)>cal.before(d)?Number(r.capacity??8):0,assigned=alloc.get(k)||0,other=non.get(k)||0,avail=capacity-assigned-other;
       rows.push({Resource:r.name,Date:date(d),Capacity:capacity,Assigned:assigned,Nonproject:other,Available:avail,Utilization:capacity?100*(assigned+other)/capacity:0,Status:avail<0?'Overallocated':avail>0?'Available':capacity?'Fully allocated':'Nonworking'});
     }
   }return rows;
 }
 for(const p of plans){
   const slots=schedule(p.tasks,p.calendar),tasks=p.tasks.filter(t=>!t.inactive),totalCost=(p.time||[]).reduce((v,e)=>v+e.hours*e.rate,0)+(p.materials||[]).reduce((v,e)=>v+Number(e.quantity??e.qty??0)*Number(e.price??e.rate??0),0);
   if(kind==='portfolio'){const planned=tasks.reduce((v,t)=>v+t.cost,0);rows.push({Project:p.name,Tasks:tasks.length,Milestones:tasks.filter(t=>!t.days).length,Complete:tasks.filter(t=>t.progress===100).length,PlannedCost:planned,ActualCost:totalCost,Budget:p.budget,BudgetRemaining:p.budget-totalCost,Status:totalCost>p.budget?'Over budget':'Within budget'});continue}
   for(const t of tasks){const s=slots.get(t.id);if(s.end<=a||s.start>b)continue;const x=trackingFields(t,p),actual=(p.time||[]).filter(e=>+e.task===t.id).reduce((v,e)=>v+e.hours*e.rate,0)+(p.materials||[]).filter(e=>+e.task===t.id).reduce((v,e)=>v+Number(e.qty??e.quantity??0)*Number(e.price??e.rate??0),0);
     rows.push({Project:p.name,Task:t.name,Resource:t.resource||'Unassigned',Phase:t.phase||'',Start:date(s.start),Finish:date(s.end-1),Progress:t.progress,Work:hours(t),ActualHours:x.actual,RemainingHours:x.remaining,PlannedCost:t.cost,ActualCost:actual,RemainingCost:Math.max(0,t.cost-actual),Variance:t.cost-actual,Status:deadlineStatus(t,s)});
   }
 }return rows;
}
function reportDesigner(){
 const p=db[idx];if(!p)return;
 const dlg=document.createElement('dialog');dlg.className='designer';document.body.append(dlg);
 dlg.innerHTML='<h2>Reporting workspace</h2><div class="report-controls"></div><p role="status"></p><section class="report-preview"></section><div class="report-actions"></div>';
 const controls=dlg.querySelector('.report-controls'),preview=dlg.querySelector('section'),notice=dlg.querySelector('[role=status]'),action=dlg.lastElementChild;
 function select(label,opts){const l=document.createElement('label'),s=document.createElement('select');l.append(label,s);controls.append(l);for(const opt of opts)s.add(new Option(opt[1],opt[0]));return s}
 function input(label,type,value){const l=document.createElement('label'),s=document.createElement('input');s.type=type;s.value=value;l.append(label,s);controls.append(l);return s}
 const preset=select('Saved report',[['','New report'],...(p.designedReports||[]).map((r,i)=>[i,r.name])]),kind=select('Data',[['tasks','Task costs and work'],['usage','Time-phased task and resource usage'],['capacity','Capacity and overallocations'],['portfolio','Portfolio dashboard']]),name=input('Report title','text','Task status'),from=input('From','date',p.statusDate||todayIso()),to=input('Through','date',date(Date.parse(from.value)/day+6)),columns=input('Visible columns','text',''),filter=input('Contains','search',''),group=select('Chart category',[]),metric=select('Sum for chart',[]),color=input('Chart color','color','#247189');
 function fields(){columns.value=reportDefinitions[kind.value].join(', ');for(const s of [group,metric]){s.replaceChildren(new Option('None',''));for(const k of reportDefinitions[kind.value])s.add(new Option(k,k))}}
 function spec(){return {name:name.value.trim()||'Report',kind:kind.value,from:from.value,to:to.value,columns:columns.value,filter:filter.value,group:group.value,metric:metric.value,color:color.value}}
 let tableData=[];
 function render(){try{const r=spec(),keys=r.columns.split(',').map(k=>k.trim()).filter(Boolean);
   if(!keys.length||keys.some(k=>!reportDefinitions[r.kind].includes(k)))throw Error('Choose column names from '+reportDefinitions[r.kind].join(', '));
   const data=reportRecords(r.kind,r.from,r.to).filter(row=>Object.values(row).some(x=>String(x).toLowerCase().includes(r.filter.toLowerCase())));
   tableData=[keys,...data.map(row=>keys.map(k=>typeof row[k]==='number'?Math.round(row[k]*100)/100:row[k]))];
   preview.replaceChildren();const title=document.createElement('h2');title.textContent=r.name;preview.append(title);
   if(r.group&&r.metric){const sums=new Map();for(const row of data){if(typeof row[r.metric]!=='number')throw Error('Choose a numeric column for chart totals.');const g=row[r.group];sums.set(g,(sums.get(g)||0)+row[r.metric])}
     const max=Math.max(1,...[...sums.values()].map(Math.abs));for(const [k,v] of sums){const line=document.createElement('div'),bar=document.createElement('div');line.textContent=k+' · '+num(v);bar.style.cssText='height:9px;margin:2px 0 5px';bar.style.width=(Math.abs(v)*100/max)+'%';bar.style.background=color.value;line.append(bar);preview.append(line)}}
   preview.insertAdjacentHTML('beforeend',grid(keys,tableData.slice(1,2001)));notice.textContent=data.length+' rows'+(data.length>2000?' · preview shows 2,000. CSV and clipboard include all rows.':'');return true;
 }catch(e){notice.textContent=e.message;preview.replaceChildren();tableData=[];return false}}
 function button(label,cb){const b=document.createElement('button');b.textContent=label;b.onclick=cb;action.append(b);return b}
 function load(){const r=p.designedReports?.[+preset.value];if(!preset.value||!r)return;kind.value=r.kind;fields();for(const [el,k] of [[name,'name'],[from,'from'],[to,'to'],[columns,'columns'],[filter,'filter'],[group,'group'],[metric,'metric'],[color,'color']])el.value=r[k];render()}
 fields();preset.onchange=load;kind.onchange=()=>{fields();render()};button('Run report',render);
 button('Save report design',()=>{if(!render())return;const r=spec();dlg.close();command('Save shared report design',[field('name','Report name','text',r.name,'required')],(v,next)=>{r.name=v.name.trim();const q=next[idx];q.designedReports=(q.designedReports||[]).filter(x=>x.name!==r.name);q.designedReports.push(r)})}).disabled=!edit;
 button('Download CSV',()=>{if(render())saveArtifact(name.value+'.csv','\uFEFF'+tableData.map(r=>r.map(v=>'"'+String(typeof v==='string'&&/^[=+@\-\t\r]/.test(v)?"'"+v:v).replace(/"/g,'""')+'"').join(',')).join('\r\n'),'text/csv;charset=utf-8')});
 button('Copy table',async()=>{if(render())try{await navigator.clipboard.writeText(tableData.map(r=>r.join('\t')).join('\r\n'));notice.textContent='Table copied.'}catch{notice.textContent='Clipboard unavailable. Use Download CSV.'}});
 button('Print / save PDF',()=>{if(!render())return;const w=window.open('','_blank');if(!w){notice.textContent='Allow the report print window.';return}w.document.title=name.value;
 const style=w.document.createElement('style');style.textContent='body{font:11pt Segoe UI, sans-serif}table{border-collapse:collapse}td,th{border:1px solid #aaa;padding:4px}thead{display:table-header-group}tr{break-inside:avoid}@page{size:landscape}';w.document.head.append(style);
 w.document.body.append(preview.cloneNode(true));if(tableData.length>2001){const body=w.document.querySelector('tbody');for(const r of tableData.slice(2001)){const tr=body.insertRow();for(const v of r)tr.insertCell().textContent=v}}w.focus();w.print()});
 button('Close',()=>dlg.close());dlg.onclose=()=>dlg.remove();render();dlg.showModal();
}
function parsePeriods(text){
 const ranges=[];for(const piece of String(text??'').split(',').map(s=>s.trim()).filter(Boolean)){
   const m=/^(\d\d):(\d\d)-(\d\d):(\d\d)$/.exec(piece);
   if(!m||+m[1]>23||+m[2]>59||+m[3]>24||+m[4]>59||(+m[3]===24&&+m[4]))throw Error('Use times such as 08:00-12:00,13:00-17:00.');
   const begin=+m[1]*60 + +m[2],end=+m[3]*60 + +m[4];if(begin===end)throw Error('For a full day use 00:00-24:00.');
   ranges.push([begin,end>begin?end:end+1440]);
 }return ranges;
}
function minuteCalendar(p,t,people){
 const standard='08:00-12:00,13:00-17:00',plan=p.shiftPlan,holiday=new Set(p.calendar?.holidays||[]),paused=new Set(listDates(t.pauses));
 const resources=namesFor(t).map(n=>people.get(resourceKey(n))).filter(Boolean);
 function policy(pattern,week,off,exceptions,weekPeriods){
   const base=parsePeriods(pattern),days=new Set(week),special=new Map();
   for(const l of String(exceptions||'').split(';').filter(x=>x.trim())){const [when,v]=l.trim().split('=');if(v===undefined||!/^\d{4}-\d\d-\d\d$/.test(when))throw Error('Use date=hours for each exception.');special.set(when,parsePeriods(v.trim()))}
   const weekly=weekPeriods&&Object.fromEntries(Object.entries(weekPeriods).map(([i,v])=>[i,parsePeriods(v)]));return d=>{const k=date(d),i=((d+4)%7+7)%7;return special.has(k)?special.get(k):off.has(k)?[]:weekly?weekly[i]||[]:days.has(i)?base:[]};
 }
 const week=p.calendar?.week||standardWeek;
 const rules=[policy(t.shiftHours||plan.periods||standard,t.workweek?String(t.workweek).split(',').map(Number):(plan.allDays?fullWeek:week),holiday,[plan.exceptions,t.shiftExceptions].filter(Boolean).join(';'),t.weekPeriods||plan.weekPeriods)];
 for(const r of resources)if(r.shiftHours||r.shiftExceptions||r.workweek||r.leave)rules.push(policy(r.shiftHours||'00:00-24:00',r.workweek?String(r.workweek).split(',').map(Number):fullWeek,new Set(listDates(r.leave)),r.shiftExceptions));
 const pauses=splitWindows(t.shiftBreaks),cache=new Map();
 function spans(d){
   if(cache.has(d))return cache.get(d);
   const lo=d*1440,hi=lo+1440;let spans=paused.has(date(d))||(!t.elapsed&&resources.some(r=>listDates(r.leave).includes(date(d))))?[]:[[lo,hi]];
   if(!t.elapsed)for(const rule of rules){const periods=[];for(const k of [d-1,d])for(const [a,b] of rule(k))if(k*1440+b>lo&&k*1440+a<hi)periods.push([Math.max(lo,k*1440+a),Math.min(hi,k*1440+b)]);
     spans=spans.flatMap(([a,b])=>periods.map(([x,y])=>[Math.max(a,x),Math.min(b,y)]).filter(([x,y])=>y>x));}
   for(const [x,y] of pauses){if(y<=lo||x>=hi)continue;spans=spans.flatMap(([a,b])=>y<=a||x>=b?[[a,b]]:[[a,Math.min(b,x)],[Math.max(a,y),b]].filter(([l,h])=>h>l))}
   const merged=[];for(const [a,b] of spans.sort((x,y)=>x[0]-y[0])){const last=merged.at(-1);if(last&&last[1]>=a)last[1]=Math.max(last[1],b);else merged.push([a,b])}
   cache.set(d,merged);return merged;
 }
 function walk(time,minutes,dir,record){let rem=minutes;
   for(let d=Math.floor((time-(dir<0?1:0))/1440),i=0;i<100000;i++,d+=dir){
     const periods=dir===1?spans(d):[...spans(d)].reverse();
     for(const [a,b] of periods){const origin=dir===1?Math.max(time,a):Math.min(time,b),room=dir===1?b-origin:origin-a;if(room<=0)continue;
       const use=Math.min(rem,room),end=origin+dir*use;if(use&&record)record.push([Math.min(origin,end),Math.max(origin,end)]);if(use===rem)return end;rem-=use}
     if(i===730&&rem===minutes)throw Error('No overlapping working periods for '+t.name+' in the next two years.');
   }throw Error('Shift calculation exceeds the scheduling horizon.');
 }
 function between(a,b){if(a>b)return -between(b,a);let n=0;for(let d=Math.floor(a/1440);d*1440<b;d++)for(const [x,y] of spans(d))n+=Math.max(0,Math.min(b,y)-Math.max(a,x));return n}
 return {walk,between,spans};
}
function scheduleShifts(tasks,p,config){
 if(config.level||config.capacityMode)throw Error('Clear automatic daily leveling before enabling shift scheduling.');
 const slots=new Map(),by=new Map(tasks.map(t=>[t.id,t])),visiting=new Set(),successors=new Map(),calmap=new Map();
 const nominal=p.shiftPlan.nominal*60;
 if(!Number.isFinite(nominal)||nominal<=0||nominal>1440)throw Error('Hours per planning day must be between 0 and 24.');
 const projectClock=minuteCalendar(p,{name:p.name},config.people),daycal=workingCalendar(p.calendar);
 function lag(time,n){return n?projectClock.walk(time,Math.round(Math.abs(n)*nominal),Math.sign(n)):time}
 function visit(t){
   if(slots.has(t.id))return slots.get(t.id);if(visiting.has(t.id))throw Error('Dependency cycle at '+t.name);visiting.add(t.id);
   const cal=minuteCalendar(p,t,config.people),duration=Math.round((t.shiftDuration==null?t.days*p.shiftPlan.nominal:t.shiftDuration)*60);calmap.set(t.id,cal);
   if(!Number.isFinite(duration)||duration<0)throw Error('Invalid hours for '+t.name);
   const release=Date.parse(t.start)/60000+(t.clockStart||0),at=t.constraintDate?Date.parse(t.constraintDate)/60000:null;
   let bound=Math.max(release,t.externalMinute??-Infinity),drivers=[];const warnings=[];
   for(const link of t.deps.map(parseLink)){if(!by.has(link.id))throw Error('Missing predecessor '+link.id);
     const prev=visit(by.get(link.id)),anchor=lag(link.type[0]==='F'?prev.finishMinute:prev.startMinute,link.lag),lower=link.type[1]==='S'||!duration?anchor:cal.walk(anchor,duration,-1);
     if(lower>bound){bound=lower;drivers=[link.id]}else if(lower===bound)drivers.push(link.id);
     if(!successors.has(link.id))successors.set(link.id,[]);successors.get(link.id).push({id:t.id,link});}
   if(at!==null){if(['startOn','startAfter'].includes(t.constraint))bound=Math.max(bound,at);if(['finishOn','finishAfter'].includes(t.constraint))bound=Math.max(bound,duration?cal.walk(at+1440,duration,-1):at)}
   const startMinute=cal.walk(t.manual?release:bound,0,1),segments=[],finishMinute=duration?cal.walk(startMinute,duration,1,segments):startMinute;
   if(startMinute<bound)warnings.push('Manual start precedes the dependency or constraint.');
   const start=Math.floor(startMinute/1440),end=Math.floor((finishMinute-(duration?1:0))/1440)+1;
   if(at!==null&&((t.constraint==='startOn'&&start!==at/1440)||(t.constraint==='startBefore'&&start>at/1440)||(t.constraint==='finishOn'&&end-1!==at/1440)||(t.constraint==='finishBefore'&&end-1>at/1440)))warnings.push('Scheduled time conflicts with the constraint.');
   const slot={startMinute,finishMinute,segments,duration,start,end,first:daycal.before(start),after:daycal.before(end),warnings,drivers,delay:0};slots.set(t.id,slot);visiting.delete(t.id);return slot;
 }
 tasks.forEach(visit);const finish=p.finishTarget?(Date.parse(p.finishTarget)/day+1)*1440:Math.max(...[...slots.values()].map(s=>s.finishMinute));
 for(const [id,s] of [...slots].reverse()){
   const t=by.get(id),cal=calmap.get(id);
   let late=cal.walk(finish,s.duration,-1),free=late;
   for(const {id:child,link} of successors.get(id)||[]){const n=slots.get(child);
     const bound=(start,end)=>{const x=lag(link.type[1]==='F'?end:start,-link.lag);return link.type[0]==='F'&&s.duration?cal.walk(x,s.duration,-1):x};
     late=Math.min(late,bound(n.lateMinute,n.lateEndMinute));free=Math.min(free,bound(n.startMinute,n.finishMinute));
   }
   const at=t.constraintDate?Date.parse(t.constraintDate)/60000:null;
   if(at!=null&&['startOn','startBefore'].includes(t.constraint))late=Math.min(late,at+1439);
   if(at!=null&&['finishOn','finishBefore'].includes(t.constraint))late=Math.min(late,cal.walk(at+1440,s.duration,-1));
   if(t.manual)late=Math.min(late,s.startMinute);
   if(t.asLate&&!p.finishTarget&&!t.manual){s.earlyStart=s.start;s.earlyFinish=s.end-1;
     const placed=Math.max(s.startMinute,Math.min(late,free));s.startMinute=s.duration?cal.walk(placed,0,1):placed;
     s.segments=[];s.finishMinute=s.duration?cal.walk(s.startMinute,s.duration,1,s.segments):s.startMinute;
     s.start=Math.floor(s.startMinute/1440);s.end=Math.floor((s.finishMinute-(s.duration?1:0))/1440)+1;s.first=daycal.before(s.start);s.after=daycal.before(s.end);
   }
   s.lateMinute=late;s.lateEndMinute=s.duration?cal.walk(late,s.duration,1):late;s.lateStart=Math.floor(late/1440);s.lateFinish=Math.floor((s.lateEndMinute-(s.duration?1:0))/1440);
   s.slack=cal.between(s.startMinute,late)/nominal;s.free=cal.between(s.startMinute,free)/nominal;
 }
 if(p.finishTarget)for(const [id,s] of slots){if(s.lateMinute<s.startMinute)throw Error('Finish target precedes permitted working time for '+by.get(id).name);
   if(by.get(id).manual)continue;s.segments=[];s.startMinute=s.duration?calmap.get(id).walk(s.lateMinute,0,1):s.lateMinute;s.finishMinute=s.duration?calmap.get(id).walk(s.startMinute,s.duration,1,s.segments):s.startMinute;s.start=Math.floor(s.startMinute/1440);s.end=Math.floor((s.finishMinute-(s.duration?1:0))/1440)+1;s.first=daycal.before(s.start);s.after=daycal.before(s.end);}
 return slots;
}
function shiftEditor(){
 const p=db[idx];if(!p||!edit)return;const t=p.tasks.find(t=>t.id===selected);
 command('Working shifts',[field('periods','Daily periods or overnight shift','text',p.shiftPlan?.periods||'08:00-12:00,13:00-17:00'),field('nominal','Hours per planning day','number',p.shiftPlan?.nominal??8,'min=0.25 max=24 step=0.25 required'),field('exceptions','Exceptions (date=hours; date= for closed)','text',p.shiftPlan?.exceptions||''),...(t?[field('duration','Selected task duration in hours (blank uses days)','number',t.shiftDuration??'','min=0 step=0.25'),field('breaks','Interrupted periods (start..end; …)','text',t.shiftBreaks||''),field('taskExceptions','Selected task date exceptions','text',t.shiftExceptions||''),field('taskPeriods','Selected task working periods','text',t.shiftHours||''),field('clock','Selected task earliest time','time',new Date((t.clockStart||0)*60000).toISOString().slice(11,16))]:[])],(v,next)=>{
   const q=next[idx];if(v.mode==='daily'){delete q.shiftPlan;return}
   parsePeriods(v.periods);q.shiftPlan={periods:v.periods,nominal:+v.nominal,exceptions:v.exceptions,allDays:v.week==='all'};
   if(t){const x=q.tasks.find(x=>x.id===t.id);splitWindows(v.breaks);x.shiftBreaks=v.breaks;x.shiftExceptions=v.taskExceptions;x.shiftHours=v.taskPeriods;parsePeriods(x.shiftHours);x.clockStart=v.clock?Number(v.clock.slice(0,2))*60+Number(v.clock.slice(3)):0;
     if(v.duration==='')delete x.shiftDuration;else{x.shiftDuration=+v.duration;x.days=Math.ceil(x.shiftDuration/q.shiftPlan.nominal)}}
 },[['week','Base working week',[['project','Project weekdays'],['all','All seven days']],p.shiftPlan?.allDays?'all':'project'],['mode','Calculation mode',[['shift','Use clock times'],['daily','Use existing whole-day schedule']],p.shiftPlan?'shift':'daily']]);
 const preset=document.createElement('select');for(const [k,v] of [['','Choose shift preset'],['08:00-12:00,13:00-17:00','Standard'],['00:00-24:00','24 hours'],['22:00-06:00','Night shift']])preset.add(new Option(v,k));preset.ariaLabel='Shift preset';preset.onchange=()=>{if(preset.value){$('form').elements.periods.value=preset.value;$('form').elements.mode.value='shift';$('form').elements.week.value=preset.value==='00:00-24:00'?'all':'project'}};$('fields').prepend(preset);
}
function inspectMaster(){
 const master=idx;if(!db[master])return;
 const d=document.createElement('dialog');d.className='designer';document.body.append(d);
 function render(){d.replaceChildren();const title=document.createElement('h2');title.textContent=db[master].name+' · master schedule';d.append(title);
   const rows=[],projects=[],seen=new Set();
   function visit(i,depth){if(seen.has(i))throw Error('Master project cycle.');seen.add(i);const p=db[i];projects.push(i);
     const slots=schedule(p.tasks,p.calendar);for(const t of p.tasks.filter(t=>!t.inactive)){const s=slots.get(t.id);rows.push([depth,p.name,t.name,date(s.start),date(s.end-1),t.progress+'%',t.cost,i,t.id])}
     db.forEach((q,j)=>{if(!q.archived&&q.master===i)visit(j,depth+1)});
   }visit(master,0);
   const list=document.createElement('p');list.textContent=projects.map(i=>db[i].name).join(' / ')+' · Combined budget '+num(projects.reduce((n,i)=>n+Number(db[i].budget||0),0));d.append(list);
   const wrap=document.createElement('div');wrap.innerHTML=grid(['Level','Project','Task','Start','Finish','Complete','Cost'],rows.map(r=>r.slice(0,7)));d.append(wrap);
   [...wrap.querySelectorAll('tbody tr')].forEach((tr,j)=>{const b=document.createElement('button');b.textContent=edit?'Edit task':'Inspect task';tr.insertCell().append(b);b.onclick=()=>{d.close();idx=rows[j][7];selected=rows[j][8];draw();if(edit)task(selected);else view('inspector')}});
   const add=document.createElement('button');add.textContent='Insert subproject';add.disabled=!edit;add.onclick=()=>{const choices=db.map((p,i)=>[i,p.name]).filter(([i])=>i!==master&&!db[i].archived&&db[i].master!==master);
     d.close();if(!choices.length){alert('Create another project first.');return}command('Insert a subproject',[],(v,next)=>{const child=+v.child;for(let k=master;k!=null&&k>=0;k=next[k].master)if(k===child)throw Error('A project cannot contain its own parent.');next[child].master=master},[['child','Project to insert',choices]])};d.append(add);
   const close=document.createElement('button');close.textContent='Close';close.onclick=()=>d.close();d.append(close);
 }d.onclose=()=>d.remove();render();d.showModal();
}
function criticalBranches(p){
 const slots=schedule(p.tasks,p.calendar),tasks=new Map(p.tasks.filter(t=>!t.inactive).map(t=>[t.id,t])),parents=new Map(),children=new Set();
 for(const [id,t] of tasks){const driver=slots.get(id).drivers||[];parents.set(id,driver.filter(k=>tasks.has(k)));for(const l of t.deps)children.add(parseLink(l).id)}
 const rows=[];function path(id,suffix){if(rows.length>=2000)return;const list=[id,...suffix],prev=parents.get(id);if(!prev.length){const last=list.at(-1);rows.push([tasks.get(last).name,list.map(k=>tasks.get(k).name).join(' → '),slots.get(last).slack]);return}for(const i of prev)path(i,list)}
 for(const id of tasks.keys())if(!children.has(id))path(id,[]);return grid(['Terminal task','Driving chain','Terminal float (working days)'],rows)+(rows.length===2000?'<p>First 2,000 chains shown.</p>':'');
}
function printGantt(){
 const p=db[idx];if(!p)return;
 const d=document.createElement('dialog');document.body.append(d);
 d.innerHTML='<h2>Print Gantt chart</h2><label>Page orientation <select><option>landscape</option><option>portrait</option></select></label><label>Calendar days per page <input type="number" value="28" min="1" max="366"></label><label>Task rows per page <input type="number" value="18" min="1" max="35"></label><label>Header <input type="text"></label><label>Footer <input type="text"></label><button>Print / save PDF</button><button>Cancel</button>';
 const [period,rows,header,footer]=d.querySelectorAll('input');header.value=standalone.format.header||p.name;footer.value=standalone.format.footer||'';
 const [print,cancel]=d.querySelectorAll('button');cancel.onclick=()=>d.close();print.onclick=()=>{
   const span=Number(period.value),count=Number(rows.value);if(![period,rows].every(x=>x.reportValidity())||!Number.isInteger(span)||!Number.isInteger(count))return;
   const ts=p.tasks.filter(t=>!t.inactive),slots=schedule(p.tasks,p.calendar);if(!ts.length)return;
   const begin=Math.min(...ts.map(t=>slots.get(t.id).start)),end=Math.max(...ts.map(t=>slots.get(t.id).end)),pages=Math.ceil((end-begin)/span)*Math.ceil(ts.length/count);
   if(pages>500){alert('This layout needs '+pages+' pages. Increase days or rows per page.');return}
   const w=window.open('','_blank');if(!w){alert('Allow the print window.');return}
   w.document.title=p.name+' Gantt';const style=w.document.createElement('style');
   style.textContent='@page{size:'+d.querySelector('select').value+';margin:12mm}body{font:10pt Segoe UI,sans-serif;color:#183546}article{break-after:page}article:last-child{break-after:auto}table{width:100%;table-layout:fixed;border-collapse:collapse}td,th{padding:3px;border-bottom:1px solid #ccc;text-align:left}td:nth-child(2){position:relative}svg{width:100%;height:12px}';w.document.head.append(style);
   let page=0;for(let start=begin;start<end;start+=span){const stop=Math.min(end,start+span);
     for(let i=0;i<ts.length;i+=count){const art=w.document.createElement('article');art.innerHTML='<h2>'+esc(header.value)+'</h2><p>'+esc(p.name)+' · '+date(start)+' to '+date(stop-1)+'</p><table><thead><tr><th style="width:40%">Task</th><th>Schedule</th></tr></thead><tbody></tbody></table>';
       const visible=ts.slice(i,i+count),index=new Map(visible.map((t,n)=>[t.id,n])),arrows=Array.from({length:visible.length},()=>[]);
       const axis=v=>Math.max(0,Math.min(100,100*(v-start)/span));
       for(const [row,t] of visible.entries())for(const raw of t.deps){const link=parseLink(raw),src=index.get(link.id);if(src==null)continue;
         const a=slots.get(link.id),b=slots.get(t.id),x=axis(link.type[0]==='F'?a.end:a.start),y=axis(link.type[1]==='F'?b.end:b.start),elbow=Math.max(0,Math.min(99,(x+y)/2));
         for(let k=Math.min(row,src);k<=Math.max(row,src);k++){
           const from=src===k?10:src<row?0:20,to=row===k?10:src<row?20:0;
           arrows[k].push('<path d="M'+(src===k?x:elbow)+' '+from+' H'+elbow+' V'+to+' H'+(row===k?y:elbow)+'" fill="none" stroke="#344c61" stroke-width="0.6" vector-effect="non-scaling-stroke"/>');
         }
       }
       const baseline=p.baselines?.[Number($('comparison').value)];
       for(const [row,t] of visible.entries()){const s=slots.get(t.id),tr=art.querySelector('tbody').insertRow();
         tr.insertCell().textContent='#'+t.id+' '+t.name+' · '+t.progress+'%'+(t.deps.length?' · after '+t.deps.join(', '):'');
         const cell=tr.insertCell(),lo=Math.max(start,s.start),hi=Math.min(stop,s.end),items=[...arrows[row]];
         if(hi>lo){const x=axis(lo),width=axis(hi)-x,progress=axis(s.start+(s.end-s.start)*t.progress/100);
           items.push(t.days?'<rect x="'+x+'" y="6" width="'+width+'" height="8" fill="'+(s.slack===0?'#9b443a':'#287892')+'"/>':'<path d="M'+x+' 3 l1.5 7 -1.5 7 -1.5 -7 z" fill="#183546"/>');
           if(t.days&&progress>x)items.push('<rect x="'+x+'" y="9" width="'+Math.min(width,progress-x)+'" height="3" fill="#17323a"/>');}
         const ref=baseline?.tasks[t.id];if(ref&&ref.end>start&&ref.start<stop)items.push('<rect x="'+axis(ref.start)+'" y="16" width="'+(axis(ref.end)-axis(ref.start))+'" height="2" fill="#888"/>');
         if(t.deadline){const due=Date.parse(t.deadline)/day;if(due>=start&&due<stop)items.push('<path d="M'+axis(due)+' 1 v17" stroke="#c44936" stroke-width="1" vector-effect="non-scaling-stroke"/>')}
         cell.innerHTML='<svg style="display:block;height:100%;min-height:20px" viewBox="0 0 100 20" preserveAspectRatio="none"><title>'+esc(t.name)+'</title>'+items.join('')+'</svg>';
       }
       const foot=w.document.createElement('p');foot.textContent=footer.value+' · '+(++page)+' / '+pages;art.append(foot);w.document.body.append(art);
     }
   }d.close();w.focus();w.print();
 };d.onclose=()=>d.remove();d.showModal();
}
async function saveXmlAs(){
 const p=db[idx];if(!p)return;
 if(!window.showSaveFilePicker){await downloadPlan('xml');return}
 try{const handle=await window.showSaveFilePicker({suggestedName:p.name.replace(/[^\w -]/g,'_')+'.xml',types:[{description:'Project XML',accept:{'application/xml':['.xml']}}]});
   const file=await handle.createWritable();try{await file.write(exportPlan(p));await file.close()}catch(e){await file.abort().catch(()=>{});throw e}
 }catch(e){if(e.name!=='AbortError')alert(e.message)}
}
function reassignTeam(){
 if(!edit)return;
 const choices=db.flatMap((p,i)=>p.archived?[]:p.tasks.filter(t=>!t.inactive).map(t=>[i+'#'+t.id,p.name+' / '+t.name+' / '+(t.resource||'Unassigned')]));
 if(!choices.length)return;command('Reassign team work',[field('newResource','Replacement resource or team (comma-separated names)','text','','required')],(v,next)=>{
   const [i,id]=v.task.split('#').map(Number),t=next[i].tasks.find(t=>t.id===id);const names=v.newResource.split(',').map(x=>x.trim()).filter(Boolean);if(!names.length)throw Error('Enter a resource name.');t.resource=[...new Set(names)].join(', ');
 },[['task','Assignment',choices]]);
}
function assignmentCost(p,t,people,workspace){
 const slot=schedule(p.tasks,p.calendar,workspace).get(t.id),entries=[],workers=namesFor(t).map(n=>people.get(resourceKey(n))).filter(r=>r&&!['Budget','Cost','Material'].includes(r.kind));
 const workdays=new Map();
 if(slot.segments){for(const [lo,hi] of slot.segments)for(let d=Math.floor(lo/1440);d*1440<hi;d++)workdays.set(d,(workdays.get(d)||0)+Math.min(hi,(d+1)*1440)-Math.max(lo,d*1440))}
 else{const c=slot.calendar||workingCalendar(p.calendar);for(let n=0;n<t.days;n++)workdays.set(c.dateOf((slot.ordinal??slot.first)+n),1)}
 const weight=[...workdays.values()].reduce((a,b)=>a+b,0);
 for(const r of workers){
   const key=resourceKey(r.name),policy=t.assignmentRates?.[key]||{},table=policy.table||'A',history=table==='A'?r.rates:r.rateTables?.[table];
   if(table!=='A'&&!history)throw Error('Rate table '+table+' is missing for '+r.name);
   const normal=hours(t)*assignmentShare(t,r.name,workers.length),ot=Number(policy.overtime||0);if(ot>normal)throw Error('Overtime exceeds assigned work for '+r.name);
   let perUse=ratesFor({...r,rates:history},date(slot.start)).perUse;
   for(const [d,part] of workdays){const rate=ratesFor({...r,rates:history},date(d));const cost=((normal-ot)*rate.rate+ot*rate.overtime)*part/weight+perUse;perUse=0;entries.push({day:d,resource:r.name,cost})}
 }return entries;
}
function rateEditor(){
 const p=db[idx],people=[...pool().values()].filter(r=>!['Cost','Budget','Material'].includes(r.kind));if(!p||!people.length||!edit)return;
 const t=p.tasks.find(x=>x.id===selected);
 command('Resource rate tables',[field('history','Effective rates (date|standard|overtime|per use; …)','text','','required'),field('ot','Overtime hours for selected assignment','number',0,'min=0 step=0.25')],(v,next)=>{
   const q=next[idx],r=structuredClone(people.find(r=>resourceKey(r.name)===v.person));
   ratesFor({...r,rates:v.history},todayIso());if(v.table==='A')r.rates=v.history;else (r.rateTables??={})[v.table]=v.history;
   for(const plan of next){const match=plan.roster?.find(x=>resourceKey(x.name)===v.person);if(match){match.rateTables=structuredClone(r.rateTables||{});match.rates=r.rates}}
   if(!q.roster?.some(x=>resourceKey(x.name)===v.person))(q.roster??=[]).push(r);
   if(v.use==='assign'){const task=q.tasks.find(x=>x.id===t?.id);if(!task||!namesFor(task).some(n=>resourceKey(n)===v.person))throw Error('Select a task assigned to this resource.');(task.assignmentRates??={})[v.person]={table:v.table,overtime:+v.ot};
     const map=new Map(people.map(x=>[resourceKey(x.name),x]));map.set(v.person,r);task.cost=Math.round(((task.expenses||[]).reduce((n,e)=>n+e.amount,0)+assignmentCost(q,task,map,next).reduce((n,e)=>n+e.cost,0))*100)/100;}
 },[['person','Resource',people.map(r=>[resourceKey(r.name),r.name])],['table','Rate table','ABCDE'.split('').map(x=>[x,x])],['use','Apply',[['rates','Save shared rates'],['assign','Apply to selected task and recalculate its planned labor cost']]]]);
 const f=$('form').elements;function fill(){const r=people.find(r=>resourceKey(r.name)===f.person.value),v=t?.assignmentRates?.[f.person.value];f.history.value=(f.table.value==='A'?r.rates:r.rateTables?.[f.table.value])||todayIso()+'|'+Number(r.rate||0)+'|'+Number(r.overtime||0)+'|'+Number(r.perUse||0);f.ot.value=v?.overtime||0}
 f.table.onchange=f.person.onchange=fill;fill();
}
function financeEntry(){
 const p=db[idx];if(!p||!edit)return;const rs=[...pool().values()].filter(r=>['Budget','Cost'].includes(r.kind));if(!rs.length){alert('Add a Cost or Budget resource in Resource details first.');return}
 command('Record a resource amount',[field('amount','Amount','number',0,'min=0 step=0.01 required'),field('date','Date','date',todayIso(),'required'),field('note','Description','text','')],(v,next)=>{
   const q=next[idx],r=rs.find(r=>r.name===v.person),value=Number(v.amount),t=q.tasks.find(t=>t.id===+v.task);
   if(!value)throw Error('Enter a positive amount.');
   if(r.kind==='Budget'){(q.funding??=[]).push({name:r.name,amount:value,date:v.date,note:v.note});return}
   if(!t)throw Error('Assign this cost to a task.');
   if(v.stage==='planned'){t.cost+=value;(t.expenses??=[]).push({resource:r.name,date:v.date,amount:value,note:v.note})}
   else (q.materials??=[]).push({name:r.name,resource:r.name,date:v.date,task:String(t.id),quantity:1,price:value,note:v.note,kind:'Expense'});
 },[['person','Cost or budget resource',rs.map(r=>[r.name,r.name])],['task','Task',[['','Project budget'],...p.tasks.filter(t=>!t.inactive).map(t=>[t.id,t.name])]],['stage','Cost entry',[['planned','Planned task cost'],['actual','Actual task cost']]]]);
}
function repeatSeries(){
 const p=db[idx],t=p?.tasks.find(x=>x.id===selected);if(!edit||!t){alert('Select the task to repeat.');return}
 command('Generate a recurring series',[field('interval','Every','number',1,'min=1 max=365 required'),field('count','Maximum additional occurrences','number',10,'min=1 max=500 required'),field('until','End by date (optional)','date','')],(v,next)=>{
   const q=next[idx],source=q.tasks.find(x=>x.id===t.id),origin=new Date(source.start+'T00:00:00Z'),series=source.series||crypto.randomUUID();source.series=series;
   for(let j=1;j<=+v.count;j++){
     const d=new Date(origin),n=j*Number(v.interval);
     if(v.unit==='month'){d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+n);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(origin.getUTCDate(),last))}
     else d.setUTCDate(d.getUTCDate()+n*(v.unit==='week'?7:1));
     const when=d.toISOString().slice(0,10);if(v.until&&when>v.until)break;
     if(q.tasks.some(x=>x.series===series&&x.start===when))continue;const row=freshTask(q,source);row.start=when;row.name=source.name+' · '+when;q.tasks.push(row);
   }
 },[['unit','Repeat by',[['day','Day'],['week','Week'],['month','Month']]]]);
}
function exportSheets(wb,p){
 function sheet(name,keys,rows){const ws=wb.addWorksheet(name);ws.addRow(keys);for(const r of rows)ws.addRow(keys.map(k=>r[k]??''))}
 sheet('Project',['Name','Budget','StatusDate','WorkingDays','Holidays','Periods','HoursPerDay','Exceptions','AllDays'],[{Name:p.name,Budget:p.budget,StatusDate:p.statusDate,WorkingDays:(p.calendar?.week||standardWeek).join(','),Holidays:p.calendar?.holidays?.join(','),Periods:p.shiftPlan?.periods,HoursPerDay:p.shiftPlan?.nominal,Exceptions:p.shiftPlan?.exceptions,AllDays:p.shiftPlan?.allDays?1:0}]);
 sheet('Resources',['name','role','kind','capacity','rate','overtime','perUse','rates','leave','workweek','shiftHours','shiftExceptions','custom'],p.roster||[]);
 sheet('RateTables',['Resource','Table','History'],(p.roster||[]).flatMap(r=>Object.entries(r.rateTables||{}).map(([Table,History])=>({Resource:r.name,Table,History}))));
 sheet('Materials',['name','resource','task','date','quantity','price','note','kind'],p.materials||[]);
 sheet('Funding',['name','amount','date','note'],p.funding||[]);
 sheet('Task scheduling',['ID','ClockStart','DurationHours','WorkPeriods','ShiftExceptions','Breaks','Pauses','WorkingDays','Constraint','ConstraintDate','Manual','Elapsed','Physical'],p.tasks.map(t=>({ID:t.id,ClockStart:t.clockStart,DurationHours:t.shiftDuration,WorkPeriods:t.shiftHours,ShiftExceptions:t.shiftExceptions,Breaks:t.shiftBreaks,Pauses:t.pauses,WorkingDays:t.workweek,Constraint:t.constraint,ConstraintDate:t.constraintDate,Manual:t.manual?1:0,Elapsed:t.elapsed?1:0,Physical:t.physical})));
}
function importSheets(wb,p){
 function read(name){const ws=wb.getWorksheet(name);if(!ws)return [];const rows=[],keys=ws.getRow(1).values;
   ws.eachRow((r,i)=>{if(i===1)return;const obj=Object.create(null);keys.forEach((key,c)=>{const raw=r.getCell(c).value;if(raw==null||raw==='')return;
     const v=raw instanceof Date?raw.toISOString().slice(0,10):raw;if(!['string','number','boolean'].includes(typeof v))throw Error('Use values in '+name+' row '+i);obj[key]=v});rows.push(obj)});return rows}
 function numeric(v,label,min=0,max=1e12){const n=Number(v??0);if(!Number.isFinite(n)||n<min||n>max)throw Error('Invalid '+label);return n}
 function validDate(v){if(!/^\d{4}-\d\d-\d\d$/.test(v)||date(Date.parse(v)/day)!==v)throw Error('Invalid date '+v);return v}
 function week(v){const w=String(v).split(',').map(Number);if(w.some(d=>!Number.isInteger(d)||d<0||d>6))throw Error('Invalid working days');return [...new Set(w)]}
 const [info]=read('Project');
 if(info){p.name=String(info.Name||p.name);p.budget=numeric(info.Budget,'budget');if(info.StatusDate)p.statusDate=validDate(info.StatusDate);if(info.WorkingDays)p.calendar.week=week(info.WorkingDays);p.calendar.holidays=listDates(info.Holidays);
   if(info.Periods){parsePeriods(info.Periods);p.shiftPlan={periods:String(info.Periods),nominal:numeric(info.HoursPerDay,'nominal hours',0.25,24),exceptions:String(info.Exceptions||''),allDays:Number(info.AllDays)===1}}}
 p.roster=read('Resources').map(v=>{if(!v.name)throw Error('Missing resource name');if(v.workweek)week(v.workweek);listDates(v.leave);parsePeriods(v.shiftHours);ratesFor(v,todayIso());customFields(v.custom);
   return {name:String(v.name),role:String(v.role||''),kind:String(v.kind||'Work'),capacity:numeric(v.capacity??8,'capacity',0,24),rate:numeric(v.rate,'rate'),overtime:numeric(v.overtime,'overtime'),perUse:numeric(v.perUse,'per use'),rates:String(v.rates||''),leave:String(v.leave||''),workweek:String(v.workweek||''),shiftHours:String(v.shiftHours||''),shiftExceptions:String(v.shiftExceptions||''),custom:String(v.custom||'')}});
 for(const entry of read('RateTables')){const r=p.roster.find(r=>r.name===entry.Resource);if(!r||!['B','C','D','E'].includes(entry.Table))throw Error('Invalid resource rate table');ratesFor({rates:entry.History},todayIso());(r.rateTables??={})[entry.Table]=String(entry.History)}
 function taskRef(id){if(id==null||id==='')return '';if(!p.tasks.some(t=>t.id===+id))throw Error('Unknown task '+id);return String(id)}
 p.time=read('Timesheets').map(v=>({date:validDate(v.Date),person:String(v.Person||''),task:taskRef(v['Task ID']),hours:numeric(v.Hours,'hours',0,24),rate:numeric(v.Rate,'actual rate'),note:String(v.Description||'')}));
 p.materials=read('Materials').map(v=>({name:String(v.name||v.resource||''),resource:String(v.resource||v.name||''),task:taskRef(v.task),date:validDate(v.date),quantity:numeric(v.quantity,'quantity'),price:numeric(v.price,'price'),note:String(v.note||''),kind:String(v.kind||'Material')}));
 p.funding=read('Funding').map(v=>({name:String(v.name||''),amount:numeric(v.amount,'amount'),date:validDate(v.date),note:String(v.note||'')}));
 for(const v of read('Task scheduling')){const t=p.tasks.find(t=>t.id===+v.ID);if(!t)throw Error('Unknown scheduling row');if(v.DurationHours!=null)t.shiftDuration=numeric(v.DurationHours,'duration');if(v.ClockStart!=null)t.clockStart=numeric(v.ClockStart,'clock time',0,1439);
   if(v.Breaks){splitWindows(v.Breaks);t.shiftBreaks=String(v.Breaks)}if(v.ShiftExceptions)t.shiftExceptions=String(v.ShiftExceptions);if(v.WorkPeriods){parsePeriods(v.WorkPeriods);t.shiftHours=String(v.WorkPeriods)}if(v.WorkingDays)t.workweek=week(v.WorkingDays).join(',');t.pauses=listDates(v.Pauses).join(',');
   if(v.Constraint){if(!['startOn','finishOn','startAfter','startBefore','finishAfter','finishBefore'].includes(v.Constraint))throw Error('Unknown constraint');t.constraint=v.Constraint;t.constraintDate=validDate(v.ConstraintDate)}
   t.manual=Number(v.Manual)===1;t.elapsed=Number(v.Elapsed)===1;t.physical=numeric(v.Physical,'physical completion',0,100);}
}
function taskAutomation(){
 const p=db[idx];if(!p||!edit)return;
 command('Task automation rule',[field('name','Rule name','text','Update matching tasks','required'),field('match','Contains text','text','','required'),field('value','Set value','text','','required')],(v,next)=>{
   const q=next[idx],rule={name:v.name,match:v.match,property:v.property,target:v.target,value:v.value};
   if(v.action==='save'){q.rules=(q.rules||[]).filter(x=>x.name!==rule.name);q.rules.push(rule)}
   else runMeridianRule(q,rule);
 },[['property','Find in',['name','phase','resource','notes'].map(x=>[x,x])],['target','Update field',['priority','progress','phase','resource','notes'].map(x=>[x,x])],['action','Action',[['save','Save reusable rule'],['run','Apply to matching tasks']]]]);
 const saved=document.createElement('select');saved.add(new Option('Load saved rule',''));for(const [i,r] of (p.rules||[]).entries())saved.add(new Option(r.name,i));saved.onchange=()=>{const r=p.rules[+saved.value];if(saved.value&&r)for(const k of ['name','match','property','target','value'])$('form').elements[k].value=r[k]};$('fields').prepend(saved);
}
function runMeridianRule(p,r){
 if(!['name','phase','resource','notes'].includes(r.property)||!['priority','progress','phase','resource','notes'].includes(r.target)||!r.match.trim())throw Error('Invalid automation rule');
 let value=r.value;if(['priority','progress'].includes(r.target)){value=Number(value);if(!Number.isInteger(value)||value<0||value>(r.target==='priority'?1000:100))throw Error('Enter a valid '+r.target)}
 let n=0;for(const t of p.tasks)if(String(t[r.property]||'').toLowerCase().includes(r.match.toLowerCase())){t[r.target]=value;n++}
 if(!n)throw Error('No tasks match this rule.');return n;
}
function indicatorEditor(){
 const p=db[idx];if(!p||!edit)return;
 command('Calculated task indicator',[field('name','Column name','text','CostPerHour','required'),field('expr','Formula (numeric fields, + - * /)','text','Cost / Hours','required'),field('amber','Amber at or above','number',50,'step=any required'),field('red','Red at or above','number',100,'step=any required')],(v,next)=>{
   if(!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(v.name)||['constructor','prototype','Progress','Hours','Cost','Days','ID','Name'].includes(v.name))throw Error('Choose a new column name.');
   if(+v.red<+v.amber)throw Error('Red must be at or above amber.');
   const q=next[idx],list=q.calculatedIndicators||[];q.calculatedIndicators=list.filter(i=>i.name!==v.name);q.calculatedIndicators.push({...v,amber:+v.amber,red:+v.red});
   if(q.tasks.length&&!q.tasks.some(t=>{try{formula(v.expr,{...customFields(q.custom),...customFields(t.custom),Days:t.days,Cost:t.cost,Hours:hours(t),Progress:t.progress});return true}catch{return false}}))throw Error('The formula did not produce a number for any task.');
 });
}
function applyIndicators(p,rows){
 for(const r of rows)for(const i of p.calculatedIndicators||[]){try{const x=formula(i.expr,r);r[i.name]=x;r[i.name+'Status']=x>=i.red?'🔴 Red':x>=i.amber?'🟠 Amber':'🟢 Green'}catch{r[i.name]='';r[i.name+'Status']='Unavailable'}}
 return rows;
}
function namedTimeline(){
 const p=db[idx];if(!p||!edit)return;
 command('Save a timeline lane',[field('name','Lane name','text','','required maxlength=120'),field('ids','Task IDs (comma-separated)','text',p.tasks.filter(t=>t.pinned).map(t=>t.id).join(', '),'required')],(v,next)=>{
   const q=next[idx],ids=[...new Set(v.ids.split(',').map(x=>Number(x.trim())))];if(ids.some(id=>!q.tasks.some(t=>id===t.id)))throw Error('Choose existing task IDs.');
   q.timelineLanes=(q.timelineLanes||[]).filter(l=>l.name!==v.name);q.timelineLanes.push({name:v.name,ids});
 });
}
function drawLanes(p,slots,start,span){
 if(!p?.timelineLanes?.length)return;
 for(const l of p.timelineLanes){const box=document.createElement('section'),heading=document.createElement('strong');heading.textContent=l.name;box.append(heading);
   for(const id of l.ids){const t=p.tasks.find(t=>t.id===id&&!t.inactive),s=slots.get(id);if(!t||!s)continue;const track=document.createElement('div'),bar=document.createElement('button');track.className='phaseTrack';bar.className='phaseBand';bar.textContent=t.name;bar.title=t.name+' / '+(t.resource||'Unassigned');bar.style.left=100*(s.start-start)/span+'%';bar.style.width=100*(s.end-s.start)/span+'%';bar.onclick=()=>{selected=id;view('inspector')};track.append(bar);box.append(track)}
   $('phases').append(box);
 }$('phaseOverview').hidden=!$('timelineToggle').checked;
}
function barsEditor(){
 const f=standalone.format,d=document.createElement('dialog');document.body.append(d);
 d.innerHTML='<h2>Bar labels and style</h2><label>Label <select><option value="resource">Resource</option><option value="name">Task name</option><option value="finish">Finish date</option><option value="progress">Completion</option><option value="off">None</option></select></label><label>Height <input type="number" min="4" max="22"></label><button>Apply</button><button>Cancel</button>';
 const select=d.querySelector('select'),height=d.querySelector('input');select.value=f.label||'resource';height.value=f.height||16;d.querySelector('button').onclick=()=>{if(!height.reportValidity())return;Object.assign(f,{label:select.value,height:+height.value});localStorage.setItem('meridian.format',JSON.stringify(f));d.close();draw()};d.lastChild.onclick=()=>d.close();d.onclose=()=>d.remove();d.showModal();
}
function installProjectModel(){
 // Read-only snapshots keep consumers away from the live cache. Writes go through
 // the same confirmation, role permissions and optimistic save as ordinary edits.
 Object.defineProperty(window,'MeridianPlanner',{value:Object.freeze({
   version:1,projects:()=>structuredClone(db),project:i=>structuredClone(db[i]),
   schedule:i=>{const p=db[i];if(!p)throw Error('Unknown project index');return [...schedule(p.tasks,p.calendar)].map(([id,s])=>({id,start:date(s.start),finish:date(s.end-1),slack:s.slack,critical:s.slack===0}))},
   applyRule:(i,name)=>{if(!edit)throw Error('Editor access required.');const r=db[i]?.rules?.find(r=>r.name===name);if(!r)throw Error('Unknown rule');const token=rev;command('Apply '+r.name+' to '+db[i].name,[],(_,next)=>{if(token!==rev)throw Error('Refresh the rule before applying.');runMeridianRule(next[i],r)})}
 })});
}
let overviewSelection=null;
function renderTaskForm(){
 if($('companionChoice').value!=='taskForm')return;
 const panel=$('companionPane'),combined=document.body.hasAttribute('data-schedule-overview');
 const p=combined?db.find((p,i)=>standalone.projectKey(p,i)===overviewSelection?.key):db[idx];
 const selectedRow=combined?$('multiGantt').querySelector('tr[data-task-row].selected:not([hidden])'):null;
 const id=combined?Number(selectedRow?.dataset.taskRow):selected;
 const task=p?.tasks.find(t=>t.id===id);
 panel.querySelector('h2').textContent='Task Form';
 const content=panel.querySelector('details>div');content.onclick=null;
 if(!task){content.innerHTML='<p>Select a task to see its details.</p>';return}
 const s=schedule(p.tasks,p.calendar).get(task.id);
 const key=standalone.projectKey(p,db.indexOf(p));
 const field=(label,value,wide=false)=>'<div class="task-form-field'+(wide?' wide':'')+'"><span>'+label+'</span><span class="field-value">'+value+'</span></div>';
 const command=(label,id)=>edit?'<button type="button" data-task-command="'+id+'">'+label+'</button>':'';
 const identity='<div class="task-form-identity"><strong title="'+esc(task.name)+'">'+esc(task.name)+'</strong>'+
   command('Task information…','editSelected')+'<small>'+esc(p.name)+' · Task '+task.id+'</small></div>';
 content.innerHTML='<div class="task-form-fields">'+identity+
   field('Duration',durationCell(task,key))+field('Start',ganttDateCell(task,key,'start',s,true))+
   field('Finish',ganttDateCell(task,key,'finish',s,true))+field('% Complete',progressCell(task,key))+
   field('Resource names',assigneeCell(task,key),true)+field('Predecessors',predecessorCell(task,key),true)+'</div>';
 content.onclick=e=>{
   const button=e.target.closest('button');if(!button||!edit||busy||$('companionChoice').value!=='taskForm')return;
   if(button.dataset.taskCommand){
     const i=db.findIndex((q,j)=>standalone.projectKey(q,j)===key);
     if(i<0||!db[i].tasks.some(t=>t.id===task.id))return;
     idx=i;selected=task.id;draw();$(button.dataset.taskCommand).click();
   }else if(button.hasAttribute('data-plan'))editGanttCell(button);
 };

}
function companionView(){
 const p=db[idx],panel=$('companionPane'),mode=$('companionChoice').value;panel.hidden=!p||!mode;if(panel.hidden)return;
 panel.toggleAttribute('data-task-form',mode==='taskForm');
 if(mode==='taskForm'){renderTaskForm();return}
 panel.querySelector('details>div').onclick=null;
 const ts=p.tasks.filter(t=>!t.inactive),slots=schedule(p.tasks,p.calendar),title=panel.querySelector('h2'),body=panel.querySelector('div');
 if(mode==='paths'){title.textContent='Driving chains';body.innerHTML=criticalBranches(p)}
 if(mode==='tracking'){title.textContent='Work and progress';body.innerHTML=benchRows(p,'tracking')}
 if(mode==='costs'){title.textContent='Task costs';body.innerHTML=benchRows(p,'costs')}
 if(mode==='milestones'){title.textContent='Milestones';body.innerHTML=grid(['Task','Date','Progress'],ts.filter(t=>!t.days).map(t=>[t.name,date(slots.get(t.id).start),t.progress+'%']))}
}
function notifications(){
 const p=db[idx];if(!p)return;const d=document.createElement('dialog');d.className='designer';document.body.append(d);
 const today=todayIso(),rows=[];for(const q of db.filter(p=>!p.archived)){const s=schedule(q.tasks,q.calendar);
   for(const t of q.tasks.filter(t=>!t.inactive&&t.progress<100)){const slot=s.get(t.id);if(t.deadline&&t.deadline<=today)rows.push([q.name,t.name,'Deadline due',t.deadline]);
     if(t.deadline&&date(slot.end-1)>t.deadline)rows.push([q.name,t.name,'Forecast misses deadline',date(slot.end-1)]);
     for(const msg of slot.warnings||[])rows.push([q.name,t.name,msg,date(slot.start)]);}}
 d.innerHTML='<h2>Task notifications</h2>'+grid(['Project','Task','Reason','Date'],rows);
 const close=document.createElement('button');close.textContent='Close';close.onclick=()=>d.close();d.append(close);d.onclose=()=>d.remove();d.showModal();
}
function saveStatus(){
 const p=db[idx];if(!p||!edit)return;command('Capture status report',[field('date','Reporting date','date',p.statusDate||todayIso(),'required')],(v,next)=>{
   const q=next[idx],items=q.tasks.filter(t=>!t.inactive),snap={date:v.date,budget:q.budget,tasks:items.map(t=>{const x=trackingFields(t,q);return{id:t.id,name:t.name,progress:t.progress,actual:x.actual,remaining:x.remaining,physical:t.physical||0,planned:hours(t),cost:t.cost}})};
   q.statusHistory=(q.statusHistory||[]).filter(s=>s.date!==v.date);q.statusHistory.push(snap);q.statusHistory.sort((a,b)=>a.date.localeCompare(b.date));
 });
}
function statusReport(p,burndown){
 const snaps=p.statusHistory||[];if(!snaps.length)return '<p>Use Capture status on the Report tab to record a reporting date.</p>';
 const historic=snaps.map(s=>{const total=k=>s.tasks.reduce((n,x)=>n+x[k],0);return [s.date,s.tasks.length,total('planned'),total('actual'),total('remaining'),s.budget,total('cost')]});
 if(!burndown)return grid(['Status date','Active tasks','Planned hours','Actual work','Remaining work','Budget','Planned cost'],historic);
 const max=Math.max(1,...historic.map(r=>r[4]));
 return historic.map(r=>'<div>'+esc(r[0])+' · '+num(r[4])+' remaining hours <progress max="'+max+'" value="'+r[4]+'"></progress></div>').join('')+grid(['Date','Planned hours','Recorded actual work','Recorded remaining work'],historic.map(r=>[r[0],r[2],r[3],r[4]]));
}
function showScheduleDetails(){
 const p=db[idx],t=p?.tasks.find(t=>t.id===selected);if(!t)return;
 const s=schedule(p.tasks,p.calendar).get(t.id);const d=document.createElement('dialog');d.className='designer';document.body.append(d);
 d.innerHTML='<h2>'+esc(t.name)+'</h2>'+grid(['Working period begins','Working period ends','Hours'],(s.segments||[]).map(([a,b])=>[clockText(a),clockText(b),num((b-a)/60)]));
 if(!s.segments)d.append(document.createTextNode('This project uses whole working days. Choose Project → Working shifts for hourly periods.'));
 const close=document.createElement('button');close.textContent='Close';close.onclick=()=>d.close();d.append(close);d.onclose=()=>d.remove();d.showModal();
}
async function copyRichView(){
 const source=activeMode==='bench'?$('benchRows'):activeMode==='analysis'?$('analysisRows'):activeMode==='resource'?$('resources').closest('table'):activeMode==='usage'?$('usageView'):activeMode==='report'?$('reportView'):!$('hub').hidden?$('hubBody'):$('sheet');
 const wrapper=document.createElement('div');
 for(const table of source.matches('table')?[source]:source.querySelectorAll('table')){
   const clone=document.createElement('table');for(const tr of table.rows){if(tr.hidden)continue;const row=clone.insertRow();for(const td of tr.cells){const cell=row.insertCell();cell.textContent=td.innerText;cell.style.border='1px solid #bfcbd0';if(td.tagName==='TH')cell.style.fontWeight='bold'}}wrapper.append(clone);
 }
 if(!wrapper.children.length){await navigator.clipboard.writeText(source.innerText);return}
 const plain=[...wrapper.querySelectorAll('tr')].map(tr=>[...tr.cells].map(c=>c.textContent).join('\t')).join('\r\n');
 if(navigator.clipboard.write&&window.ClipboardItem)await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([wrapper.innerHTML],{type:'text/html'}),'text/plain':new Blob([plain],{type:'text/plain'})})]);
 else await navigator.clipboard.writeText(plain);
 $('notice').textContent='Copied view for Office.';
}
function plannerKeys(event){
 if(document.body.classList.contains('board-open')||document.querySelector('dialog[open]'))return;
 const el=event.target;
 if(el.closest('[data-tab]')&&['ArrowLeft','ArrowRight','Home','End'].includes(event.key)){
   const tabs=[...document.querySelectorAll('[data-tab]')].filter(b=>!b.hidden),i=tabs.indexOf(el);
   const pos=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;
   event.preventDefault();tabs[pos].click();tabs[pos].focus();return;
 }
 if(el.closest('input,textarea,select'))return;
 if(event.altKey&&!event.ctrlKey&&event.key.toLowerCase()==='g'){event.preventDefault();view('gantt');const b=$('rows').querySelector('[data-id]');if(b)b.focus();return}
 if(el.closest('#workspace')&&event.key==='F2'&&edit&&selected){event.preventDefault();task(selected);return}
 if(el.closest('#workspace')&&['Home','End'].includes(event.key)){
   const rows=[...$('rows').querySelectorAll('tr:not([hidden]) button[data-id]')],b=event.key==='Home'?rows[0]:rows.at(-1);if(b){event.preventDefault();selected=+b.dataset.id;b.focus();selection();if($('pathMode').value!=='none')draw()}
 }
}
function splitWindows(text){
 const windows=[];for(const line of String(text||'').split(';').map(x=>x.trim()).filter(Boolean)){
   const pair=line.split('..').map(x=>x.trim().replace(' ','T'));
   if(pair.length!==2||pair.some(s=>!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)||!Number.isFinite(Date.parse(s+'Z'))||new Date(Date.parse(s+'Z')).toISOString().slice(0,16)!==s))throw Error('Use a start and end such as 2026-12-01T10:00..2026-12-01T13:00.');
   const [lo,hi]=pair.map(s=>Date.parse(s+'Z')/60000);if(lo>=hi)throw Error('A pause must finish after it starts.');windows.push([lo,hi]);
 }return windows;
}
function firstClockConflict(plans){
 const bookings=new Map();
 for(const p of plans){if(!p.shiftPlan||p.archived)continue;
   const slots=schedule(p.tasks,p.calendar,plans);
   for(const t of p.tasks.filter(t=>!t.inactive&&t.days)){
     const s=slots.get(t.id),names=namesFor(t);if(!s.duration||!names.length)continue;
     const loadFor=name=>hours(t)*60/s.duration*assignmentShare(t,name,names.length);
     for(const name of names){const key=resourceKey(name),r=plans.flatMap(q=>q.roster||[]).find(x=>resourceKey(x.name)===key);if(['Material','Cost','Budget'].includes(r?.kind))continue;
       const load=loadFor(name);if(load>1+1e-8)throw Error(t.name+' requires more than one simultaneous '+name+'. Increase its duration or reduce its effort.');
       if(!bookings.has(key))bookings.set(key,[]);const events=bookings.get(key);
       for(const [a,b] of s.segments){const job={project:p,task:t,load,end:b};events.push({at:a,begin:true,job},{at:b,begin:false,job})}
     }
   }
 }
 let earliest=null;
 for(const events of bookings.values()){events.sort((x,y)=>x.at-y.at||Number(x.begin)-Number(y.begin));const running=new Set();let demand=0;
   for(const e of events){if(e.begin){running.add(e.job);demand+=e.job.load}else{running.delete(e.job);demand-=e.job.load}
     if(demand>1+1e-8&&(!earliest||e.at<earliest.start)){
       const items=[...running];earliest={start:e.at,end:Math.min(...items.map(j=>j.end)),items};break;
     }
   }
 }return earliest;
}
function applyClockLevel(item,collision,split){
 const t=item.task;if(t.manual||item.project.finishTarget||['startOn','finishOn'].includes(t.constraint))throw Error('Fixed clock-time conflict at '+t.name);
 if(split){const pause=clockText(collision.start).replace(' ','T')+'..'+clockText(collision.end).replace(' ','T');t.shiftBreaks=[t.shiftBreaks,pause].filter(Boolean).join(';')}
 else{t.start=date(Math.floor(collision.end/1440));t.clockStart=collision.end%1440}
}
async function saveNativePlan(){
 const projectNumber=idx+1,p=db[idx];if(!p)return;
 let handle;const name=p.name.replace(/[^\w -]/g,'_')+'.meridian';
 try{
   if(window.showSaveFilePicker)handle=await window.showSaveFilePicker({suggestedName:name,types:[{description:'Meridian project',accept:{'application/octet-stream':['.meridian']}}]});
   const res=await fetch('archive.aspx?project='+projectNumber+'&key='+encodeURIComponent(standalone.projectKey(p,projectNumber-1)),{cache:'no-store'});if(!res.ok)throw Error('Project export failed ('+res.status+').');
   const blob=await res.blob();if(handle){const file=await handle.createWritable();try{await file.write(blob);await file.close()}catch(e){await file.abort().catch(()=>{});throw e}}
   else saveArtifact(name,blob,'application/octet-stream');
 }catch(e){if(e.name!=='AbortError')alert(e.message)}
}
function remapProjectFile(envelope,plans,name){
 const q=structuredClone(envelope.project);delete q.key;delete q.archived;q.name=name;if(q.boards)q.boards=q.boards.map(b=>BoardModel.template(b,b.name));
 function resolve(number){if(+number===envelope.source)return plans.length;
   const id=envelope.references[number],index=plans.findIndex((p,i)=>standalone.projectKey(p,i)===id);if(index<0)throw Error('A linked project from this file is missing. Restore its source project first.');return index}
 if(q.master!=null&&q.master>=0)q.master=resolve(Number(q.master)+1);
 for(const t of q.tasks){delete t.key;if(t.external)t.external=t.external.split(',').map(x=>{const [pn,link]=x.trim().split('#');return (resolve(pn)+1)+'#'+link}).join(', ')}
 return q;
}
async function openNativePlan(file){
 if(!edit||!file)return;if(file.size>4000000)throw Error('File exceeds 4 MB.');
 const res=await fetch('archive.aspx',{method:'POST',headers:{'X-Meridian':'archive'},body:file});
 if(!res.ok)throw Error('This file could not be verified against the Meridian database ('+res.status+').');
 const envelope=await res.json();command('Open saved Meridian project',[field('name','Name for new project','text',envelope.project.name+' (copy)','required maxlength=120')],(v,next)=>{next.push(remapProjectFile(envelope,next,v.name));idx=next.length-1});
}
function ledger(p,workspace=db){
 const people=new Map();for(const q of workspace)for(const r of q.roster||[])people.set(resourceKey(r.name),r);
 const accounts=new Map(),tasks=new Map();
 function bucket(map,key,name){if(!map.has(key))map.set(key,{name,planned:0,actual:0,remaining:0});return map.get(key)}
 function post(t,resource,k,value){bucket(accounts,resourceKey(resource),resource)[k]+=value;bucket(tasks,t?.id??0,t?.name||'Non-project')[k]+=value}
 for(const t of p.tasks.filter(t=>!t.inactive)){
   const labor=assignmentCost(p,t,people,workspace),tracking=trackingFields(t,p),work=tracking.actual+tracking.remaining;
   const fraction=t.progress===100?0:t.remainingWork!=null&&t.remainingWork!==''&&work>0?tracking.remaining/work:Math.max(0,1-t.progress/100);
   const remaining=t.forecastCost==null||t.forecastCost===''?t.cost*fraction:Number(t.forecastCost);
   const expenses=t.expenses||[],expenseSum=expenses.reduce((a,e)=>a+e.amount,0),available=Math.max(0,t.cost-expenseSum),laborSum=labor.reduce((n,e)=>n+e.cost,0),scale=laborSum>available?available/laborSum:1;
   const shares=new Map();function share(name,v){shares.set(name,(shares.get(name)||0)+v)}
   for(const e of expenses)share(e.resource,e.amount*(expenseSum>t.cost?t.cost/expenseSum:1));
   for(const e of labor)share(e.resource,e.cost*scale);
   const fixed=t.cost-[...shares.values()].reduce((a,b)=>a+b,0);if(fixed>1e-7||!shares.size)share('Other task costs',Math.max(0,fixed));
   for(const [key,v] of shares){post(t,key,'planned',v);post(t,key,'remaining',t.cost?remaining*v/t.cost:0)}
   if(!t.cost&&remaining)post(t,'Other task costs','remaining',remaining);
 }
 for(const e of p.time||[])post(p.tasks.find(t=>t.id===+e.task),e.person||'Unassigned','actual',e.hours*e.rate);
 for(const e of p.materials||[])post(p.tasks.find(t=>t.id===+e.task),e.resource||e.name||'Materials','actual',e.price*e.quantity);
 return {accounts,tasks};
}
function ledgerTable(p,byTask){
 const book=ledger(p),rows=[...(byTask?book.tasks:book.accounts).values()],total=rows.reduce((s,r)=>({name:'Project total',planned:s.planned+r.planned,actual:s.actual+r.actual,remaining:s.remaining+r.remaining}),{name:'Project total',planned:0,actual:0,remaining:0});
 return grid([byTask?'Task':'Resource','Scheduled','Actual','Estimated remaining','Forecast at completion'],[...rows,total].map(r=>[r.name,num(r.planned),num(r.actual),num(r.remaining),num(r.actual+r.remaining)]));
}
function scopeFormulas(){
 const p=db[idx];if(!p||!edit)return;command('Calculated fields',[field('name','Field name','text','','required'),field('expr','Arithmetic formula','text','','required')],(v,next)=>{
   if(!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(v.name)||['constructor','prototype'].includes(v.name))throw Error('Use letters, numbers and underscores in a field name.');
   const context=scopeRows(next[idx],v.scope,next),row=context[0];if(!row)throw Error('Add a record at this scope first.');if(Object.hasOwn(row,v.name))throw Error('Choose a distinct field name.');formula(v.expr,row);
   const q=next[idx];q.scopeFormulas=(q.scopeFormulas||[]).filter(r=>r.name!==v.name||r.scope!==v.scope);q.scopeFormulas.push({name:v.name,scope:v.scope,expr:v.expr});
 },[['scope','Scope',[['task','Task'],['resource','Resource'],['project','Project']]]]);
 $('fields').append(document.createTextNode('Task fields include Cost, Days, Hours and Progress. Resource fields include Capacity, Rate and Overtime. Project fields include Budget, PlannedCost, Work and TaskCount. Numeric custom fields are also available.'));
}
function scopeRows(p,scope,workspace=db){
 if(scope==='project')return [{...customFields(p.custom),Name:p.name,Budget:p.budget,TaskCount:p.tasks.filter(t=>!t.inactive).length,PlannedCost:p.tasks.filter(t=>!t.inactive).reduce((n,t)=>n+t.cost,0),Work:p.tasks.filter(t=>!t.inactive).reduce((n,t)=>n+hours(t),0)}];
 if(scope==='resource')return (p.roster||[]).map(r=>({...customFields(r.custom),Name:r.name,Capacity:+(r.capacity??8),Rate:+(r.rate||0),Overtime:+(r.overtime||0)}));
 return p.tasks.map(t=>({...customFields(p.custom),...customFields(t.custom),Name:t.name,Cost:t.cost,Days:t.days,Hours:hours(t),Progress:t.progress}));
}
function formulaReport(p){
 return ['project','task','resource'].map(k=>{const defs=(p.scopeFormulas||[]).filter(x=>x.scope===k);if(!defs.length)return '';
   return '<h3>'+esc(k)+'</h3>'+grid(['Name',...defs.map(x=>x.name)],scopeRows(p,k).map(r=>[r.Name,...defs.map(x=>{try{return formula(x.expr,r)}catch(e){return e.message}})]));
 }).join('')||'<p>Add a calculated field to see its results.</p>';
}
function xmlWorkingCalendars(p){
 const people=pool(),defs=[];
 function make(t,id,label){
   const clean=structuredClone(t);clean.pauses='';clean.shiftBreaks='';clean.shiftExceptions='';
   const defaults={...p,calendar:{...p.calendar,holidays:[]},shiftPlan:{...p.shiftPlan,exceptions:''}};
   const cleanPeople=new Map([...people].map(([k,r])=>[k,{...r,leave:'',shiftExceptions:''}]));
   const base=minuteCalendar(defaults,clean,cleanPeople),live=minuteCalendar(p,t,people),anchor=Date.parse('2026-11-01')/day;
   const stamp=m=>m===1440?'00:00:00':String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')+':00';
   function periods(c,d){const l=c.spans(d);if(l.length>5)throw Error('Project XML supports five working periods per day. Save this plan as a Meridian file.');return (l.length?'<DayWorking>1</DayWorking><WorkingTimes>'+l.map(([a,b])=>'<WorkingTime><FromTime>'+stamp(a-d*1440)+'</FromTime><ToTime>'+stamp(b-d*1440)+'</ToTime></WorkingTime>').join('')+'</WorkingTimes>':'<DayWorking>0</DayWorking>')}
   const week=fullWeek.map(i=>'<WeekDay><DayType>'+(i+1)+'</DayType>'+periods(base,anchor+i)+'</WeekDay>').join('');
   const dates=new Set();function mark(d){dates.add(d);dates.add(d+1)}
   for(const str of [...(p.calendar?.holidays||[]),...listDates(t.pauses),...namesFor(t).flatMap(n=>listDates(people.get(resourceKey(n))?.leave))])mark(Date.parse(str)/day);
   for(const str of [p.shiftPlan.exceptions,t.shiftExceptions,...namesFor(t).map(n=>people.get(resourceKey(n))?.shiftExceptions)])for(const l of (str||'').split(';').filter(x=>x.trim()))mark(Date.parse(l.split('=')[0].trim())/day);
   for(const [a,b] of splitWindows(t.shiftBreaks))for(let d=Math.floor(a/1440);d*1440<b;d++){if(dates.size>20000)throw Error('Calendar exceeds XML exchange size.');mark(d)}
   const exceptions=[...dates].sort((a,b)=>a-b).filter(d=>periods(base,d)!==periods(live,d)).map(d=>'<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod><FromDate>'+date(d)+'T00:00:00</FromDate><ToDate>'+date(d)+'T23:59:00</ToDate></TimePeriod><Occurrences>1</Occurrences><Name>Working time exception</Name><Type>1</Type>'+periods(live,d)+'</Exception>').join('');
   return '<Calendar><UID>'+id+'</UID><Name>'+esc(label)+'</Name><IsBaseCalendar>1</IsBaseCalendar><BaseCalendarUID>-1</BaseCalendarUID><WeekDays>'+week+'</WeekDays><Exceptions>'+exceptions+'</Exceptions></Calendar>';
 }
 defs.push(make({name:p.name},1,'Meridian clock'));p.tasks.forEach((t,i)=>defs.push(make(t,i+2,'Task '+t.id)));return '<Calendars>'+defs.join('')+'</Calendars>';
}
function readClockCalendar(node){
 if(!node)return null;const weekPeriods={};let exceptions=[];
 const read=n=>[...n.querySelectorAll('WorkingTimes > WorkingTime')].map(x=>{const a=x.querySelector('FromTime')?.textContent.slice(0,5),b=x.querySelector('ToTime')?.textContent.slice(0,5);return a+'-'+(b==='00:00'?'24:00':b)}).join(',');
 for(const d of node.querySelectorAll('WeekDays > WeekDay'))weekPeriods[Number(d.querySelector('DayType')?.textContent)-1]=read(d);
 for(const ex of node.querySelectorAll('Exceptions > Exception')){const a=Date.parse(ex.querySelector('FromDate')?.textContent.slice(0,10))/day,b=Date.parse(ex.querySelector('ToDate')?.textContent.slice(0,10))/day;if(!Number.isFinite(a)||b-a>3660)throw Error('Unsupported XML calendar exception.');for(let d=a;d<=b;d++)exceptions.push(date(d)+'='+read(ex))}
 return {weekPeriods,exceptions:exceptions.join(';')};
}

function clockText(m){return new Date(m*60000).toISOString().slice(0,16).replace('T',' ')}
function listDates(text){
 const dates=new Set();for(const token of String(text||'').split(/[\s,]+/).filter(Boolean)){
   const [from,to=from,...rest]=token.split('..');
   const a=Date.parse(from)/day,b=Date.parse(to)/day;
   if(rest.length||![from,to].every(d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&date(Date.parse(d)/day)===d)||b<a||b-a>3660)throw Error('Use YYYY-MM-DD dates or ranges like 2026-12-24..2026-12-26.');
   for(let d=a;d<=b;d++)dates.add(date(d));
 }return [...dates];
}
function calendarFor(t,config){
 const resources=namesFor(t).map(n=>config.people.get(resourceKey(n))).filter(Boolean);
 if(t.elapsed)return workingCalendar({week:fullWeek,holidays:[]});
 let week=config.week||fullWeek;
 for(const pattern of [t.workweek,...resources.map(r=>r.workweek)].filter(Boolean)){
   const nums=String(pattern).split(',').map(v=>Number(v.trim()));
   if(nums.some(n=>!Number.isInteger(n)||n<0||n>6))throw Error('Working weekdays use 0 (Sunday) through 6 (Saturday).');
   week=week.filter(n=>nums.includes(n));
 }
 return workingCalendar({week,holidays:[...(config.holidays||[]),...listDates(t.pauses),...resources.flatMap(r=>listDates(r.leave))]});
}
function flexibleSchedule(tasks,config){
 const projectCal=workingCalendar(config),result=new Map(),pending=new Set(),byId=new Map(tasks.map(t=>[t.id,t]));
 const calendars=new Map(),alloc=new Map(),succ=new Map(),resourceParents=new Map();
 const cal=t=>{if(!calendars.has(t.id))calendars.set(t.id,calendarFor(t,config));return calendars.get(t.id)};
 const workDay=(c,d)=>c.dateOf(c.before(d));
 const endAt=(c,first,days)=>days?c.dateOf(first+days-1)+1:c.dateOf(first);
 function startFor(t,c,bound,finish){if(!finish)return c.before(bound);if(!t.days)return c.before(bound);return c.before(bound-1)-t.days+1+(workDay(c,bound-1)<bound-1?1:0)}
 function floorFinish(t,c,bound){return t.days?c.before(bound)-t.days:c.before(bound+1)-1}
 function visit(t){
   if(result.has(t.id))return result.get(t.id);
   if(pending.has(t.id))throw Error('Dependency cycle at '+t.name);
   pending.add(t.id);const c=cal(t),release=Date.parse(t.start)/day;let first=c.before(release),drivers=[];
   for(const raw of t.deps){
     const l=parseLink(raw),pred=byId.get(l.id);if(!pred)throw Error('Unknown predecessor '+l.id);
     const prior=visit(pred),anchor=l.type[0]==='F'?prior.boundary:prior.start;
     const d=l.lag?projectCal.dateOf(projectCal.before(anchor)+l.lag):anchor;
     const bound=startFor(t,c,d,l.type[1]==='F');
     if(!succ.has(pred.id))succ.set(pred.id,[]);succ.get(pred.id).push({task:t,link:l});
     if(bound>first){drivers=[pred.id];first=bound}else if(bound===first)drivers.push(pred.id);
   }
   const at=t.constraintDate?Date.parse(t.constraintDate)/day:null,rule=t.constraint||'';
   if(rule&&!Number.isFinite(at))throw Error('Enter a constraint date for '+t.name);
   if(rule==='startOn'||rule==='startAfter')first=Math.max(first,c.before(at));
   if(rule==='finishOn'||rule==='finishAfter')first=Math.max(first,startFor(t,c,at+(t.days?1:0),true));
   const warnings=[];
   if(t.manual){if(c.before(release)<first)warnings.push('Manual date conflicts with a dependency or constraint.');first=c.before(release)}
   const beforeLevel=first,assigned=namesFor(t).map(resourceKey).filter(k=>config.people.get(k)?.kind!=='Material');
   if((config.capacityMode||config.level)&&t.days&&assigned.length){
     let attempts=0;
     while(true){
       let conflict=null;
       for(let i=0;i<t.days&&conflict===null;i++)for(const n of assigned){
         const d=c.dateOf(first+i),key=n+'@'+d,capacity=Number(config.people.get(n)?.capacity??8);
         const demand=config.capacityMode?hours(t)/t.days*assignmentShare(t,n,assigned.length):capacity;
         if(demand>capacity+1e-8)throw Error('Work exceeds daily capacity: '+t.name);
         const occupants=alloc.get(key)||[],used=occupants.reduce((a,x)=>a+x.load,0)+(config.capacityMode?(config.other.get(n+'@'+projectCal.before(d))||0):0);
         if(demand+used>capacity+1e-8){conflict=i;for(const o of occupants){if(!resourceParents.has(t.id))resourceParents.set(t.id,new Set());resourceParents.get(t.id).add(o.id)}break}
       }
       if(conflict===null)break;if(t.manual){warnings.push('Manual assignment overlaps another booking.');break}
       if(++attempts>50000)throw Error('Leveling exceeded horizon.');first+=conflict+1;
     }
     for(let i=0;i<t.days;i++)for(const n of assigned){const key=n+'@'+c.dateOf(first+i);if(!alloc.has(key))alloc.set(key,[]);alloc.get(key).push({id:t.id,load:config.capacityMode?hours(t)/t.days*assignmentShare(t,n,assigned.length):Number(config.people.get(n)?.capacity??8)})}
   }
   const start=c.dateOf(first),boundary=endAt(c,first,t.days),end=t.days?boundary:start+1;
   if((rule==='startOn'&&start!==at)||(rule==='startBefore'&&start>at)||(rule==='finishOn'&&end-1!==at)||(rule==='finishBefore'&&end-1>at))warnings.push('Scheduled date exceeds or conflicts with the specified constraint.');
   const s={start,end,boundary,ordinal:first,first:projectCal.before(start),after:projectCal.before(end),delay:first-beforeLevel,warnings,drivers,calendar:c};
   result.set(t.id,s);pending.delete(t.id);return s;
 }
 [...tasks].sort((a,b)=>(b.priority||0)-(a.priority||0)).forEach(visit);
 const finish=config.finishTarget?Date.parse(config.finishTarget)/day+1:Math.max(...[...result.values()].map(s=>s.boundary));
 for(const [id,s] of [...result].reverse()){
   const t=byId.get(id),c=cal(t);let late=floorFinish(t,c,finish-(config.finishTarget&&!t.days?1:0)),free=late;
   for(const {task,link} of succ.get(id)||[]){
     const next=result.get(task.id);
     function allowed(ordinal){
       const target=link.type[1]==='S'?cal(task).dateOf(ordinal):endAt(cal(task),ordinal,task.days);
       const bound=link.lag?projectCal.dateOf(projectCal.before(target)-link.lag):target;
       return link.type[0]==='F'?floorFinish(t,c,bound):c.before(bound+1)-1;
     }
     late=Math.min(late,allowed(next.latest));free=Math.min(free,allowed(next.ordinal));
   }
   // Keep the actual ordering of leveled bookings when calculating float.
   for(const [child,parents] of resourceParents){if(parents.has(id)){const n=result.get(child);late=Math.min(late,s.ordinal+n.latest-n.ordinal);free=Math.min(free,s.ordinal)}}
   const at=t.constraintDate?Date.parse(t.constraintDate)/day:null;
   if(at!=null&&['startOn','startBefore'].includes(t.constraint))late=Math.min(late,c.before(at+1)-1);
   if(at!=null&&['finishOn','finishBefore'].includes(t.constraint))late=Math.min(late,floorFinish(t,c,at+1));
   if(t.manual)late=Math.min(late,s.ordinal);
   if(t.asLate&&!config.backward&&!t.manual){
     if(config.level||config.capacityMode)throw Error('Apply portfolio leveling after setting late tasks.');
     s.earlyStart=s.start;s.earlyFinish=s.end-1;const placed=Math.max(s.ordinal,Math.min(late,free));
     s.start=c.dateOf(placed);s.end=t.days?c.dateOf(placed+t.days-1)+1:s.start+1;s.boundary=t.days?s.end:s.start;
     s.ordinal=placed;s.first=projectCal.before(s.start);s.after=projectCal.before(s.end);
   }
   s.latest=late;s.slack=late-s.ordinal;s.free=free-s.ordinal;s.lateStart=c.dateOf(late);s.lateFinish=t.days?c.dateOf(late+t.days-1):s.lateStart;
 }
 if(config.backward){
   if(config.level||config.capacityMode)throw Error('Turn off leveling before choosing finish-date scheduling.');
   for(const [id,s] of result){const t=byId.get(id);if(s.latest<s.ordinal)throw Error('The finish target conflicts with the earliest permitted dates.');
     if(t.manual)continue;s.ordinal=s.latest;s.start=s.lateStart;s.end=s.lateFinish+1;s.first=projectCal.before(s.start);s.after=projectCal.before(s.end);s.boundary=t.days?s.end:s.start;
   }
 }
 return result;
}

const baselineChoice=new Map();const hubState={day:new Date().toISOString().slice(0,10),month:true};
function schedule(tasks,config,workspace=db,chain=new Set()){
 const current=workspace.find(p=>p.tasks===tasks);
 const seen=new Set(chain);
 const cached=new Map(),inactive=new Set(tasks.filter(t=>t.inactive).map(t=>t.id));
 const people=new Map();for(const p of workspace)for(const r of p.roster||[])people.set(resourceKey(r.name),r);
 const adjusted=tasks.filter(t=>!t.inactive).map(t=>{
   let start=t.start,externalMinute=-Infinity;
   for(const raw of String(t.external||'').split(',').map(v=>v.trim()).filter(Boolean)){
     const m=/^(\d+)#(.+)$/.exec(raw);
     if(!m)throw Error('Use project number#task ID, for example 2#4.');
     const l=parseLink(m[2]),owner=workspace[Number(m[1])-1],p=owner?.dependencySource||owner,dep=p?.tasks.find(d=>d.id===l.id);
     if(!dep||owner===current)throw Error('Unknown external task or same-project link '+raw);
     if(dep.inactive)continue;
     const edge=m[1]+'#'+dep.id;
     if(seen.has(edge))throw Error('Cross-project dependency loop at '+edge);
     if(!cached.has(edge)){
       const trace=new Set(seen);trace.add(edge);let source=p,plans=workspace.map(q=>q===owner?p:q);
       if(!p.finishTarget&&!p.calendar?.level&&!p.calendar?.capacityMode){
         const inputs=new Map(p.tasks.map(x=>[x.id,x])),needed=new Set(),todo=[dep.id];
         while(todo.length){const id=todo.pop();if(needed.has(id))continue;needed.add(id);const x=inputs.get(id);if(!x)throw Error('Missing predecessor '+id);
           if(!x.inactive)for(const raw of x.deps)todo.push(parseLink(raw).id)}
         source={...p,dependencySource:p,tasks:p.tasks.filter(x=>needed.has(x.id))};plans=workspace.map(q=>q===owner?source:q);
       }
       cached.set(edge,schedule(source.tasks,source.calendar,plans,trace).get(dep.id));
     }
     const slot=cached.get(edge);
     const anchor=l.type[0]==='F'?(slot.finishMinute??((dep.days?slot.end:slot.start)*1440)):(slot.startMinute??slot.start*1440);
     if(current?.shiftPlan){const clock=minuteCalendar(current,t,people),projectClock=minuteCalendar(current,{name:current.name},people),nominal=current.shiftPlan.nominal*60;
       const point=l.lag?projectClock.walk(anchor,Math.abs(l.lag)*nominal,Math.sign(l.lag)):anchor;
       const duration=Math.round((t.shiftDuration??t.days*current.shiftPlan.nominal)*60);
       externalMinute=Math.max(externalMinute,l.type[1]==='F'&&duration?clock.walk(point,duration,-1):point);
     }else{const c=calendarFor(t,{...config,people}),pc=workingCalendar(config),dayBound=Math.ceil(anchor/1440),point=l.lag?pc.dateOf(pc.before(dayBound)+l.lag):dayBound;
       const n=l.type[1]==='F'&&t.days?c.before(point-1)-t.days+1:c.before(point);const limit=date(c.dateOf(n));if(limit>start)start=limit;}
   }
   return {...t,start,externalMinute,deps:t.deps.filter(raw=>!inactive.has(parseLink(raw).id))};
 });
 const capMode=!!config?.capacityMode,caps=Object.create(null),other=new Map(),calendar=workingCalendar(config);
 if(capMode){
   for(const q of workspace){
     for(const r of q.roster||[])if(r.capacity!=null)caps[resourceKey(r.name)]=Number(r.capacity);
     for(const e of q.time||[])if(!e.task){const d=Date.parse(e.date)/day;const ordinal=calendar.before(d);if(calendar.before(d+1)>ordinal){const k=resourceKey(e.person)+'@'+ordinal;other.set(k,(other.get(k)||0)+e.hours)}}
   }
 }
 const complex=current?.finishTarget||adjusted.some(t=>t.asLate||t.manual||t.pauses||t.workweek||t.elapsed||t.constraint||namesFor(t).some(n=>{const r=people.get(resourceKey(n));return r?.leave||r?.workweek}));
 const slots=current?.shiftPlan?scheduleShifts(adjusted,current,{...config,people}):(complex?flexibleSchedule:scheduleActive)(adjusted,{people,backward:!!current?.finishTarget,finishTarget:current?.finishTarget,...config,level:!capMode&&config?.level,booked:new Map(),owners:new Map(),caps,other,materialNames:(current?.roster||[]).filter(r=>r.kind==='Material').map(r=>resourceKey(r.name))});
 for(const t of tasks.filter(t=>t.inactive)){
   const cal=workingCalendar(config),first=cal.before(Date.parse(t.start)/day);
   slots.set(t.id,{first,after:first,start:cal.dateOf(first),end:cal.dateOf(first)+1,slack:Infinity,delay:0});
 }
 return slots;
}
function deadlineStatus(t,s){
 if(t.inactive)return 'Inactive';
 if(t.deadline&&date(s.end-1)>t.deadline)return 'Past deadline';
 if(t.progress===100)return 'Complete';
 if(!s.slack)return 'Critical';
 return 'Scheduled';
}
function grid(headers,rows){
 return '<div class="scrollgrid"><table><thead><tr>'+headers.map(x=>'<th>'+esc(x)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+esc(x??'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function num(v){return Number(v||0).toLocaleString(undefined,{maximumFractionDigits:2})}
function field(name,label,type='text',value='',attr=''){return [name,label,type,value,attr]}
function popup(title,defs,save,extras=[]){
 dialog(title,defs,save);
 for(const [key,label,opts,value] of extras){
   const wrap=document.createElement('label');wrap.textContent=label;
   const select=document.createElement('select');select.name=key;
   for(const [id,name] of opts)select.add(new Option(name,id));
   if(value!=null)select.value=value;
   wrap.append(select);$('fields').append(wrap);
 }
}
// Calendar dates keep their saved day. Timestamp dates use the viewer's local clock.
function displayTimestamp(value){
 if(!value)return '';
 if(typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
 const local=new Date(value);
 if(!Number.isFinite(local.getTime()))return String(value);
 const pad=n=>String(n).padStart(2,'0');
 return local.getFullYear()+'-'+pad(local.getMonth()+1)+'-'+pad(local.getDate())+' '+pad(local.getHours())+':'+pad(local.getMinutes())+':'+pad(local.getSeconds());
}
const todayIso=()=>new Date().toLocaleDateString('sv-SE');
function hours(t){return Number(t.workHours??t.shiftDuration??t.days*8)}
function resourceKey(name){return name.trim().toLowerCase()}
function pool(){
 const people=new Map();
 for(const p of db){
   for(const r of p.roster||[]){const key=resourceKey(r.name);people.set(key,{...people.get(key),...r});}
   for(const t of p.tasks)for(const name of namesFor(t)){const key=resourceKey(name);if(!people.has(key))people.set(key,{name})}
 }
 return people;
}
// Both views use the scheduling engine for each project, including cross-project dependencies.
const scopeDefaults={gantt:'selected',calendar:'all'};
let accountScheduleView={};
function scheduleScope(mode){return accountScheduleView[mode]||scopeDefaults[mode]}
function savedScheduleProjects(mode){return accountScheduleView[mode+'Projects']||[]}
async function fetchScheduleView(patch){
 const options=patch?{method:'POST',headers:{'X-Meridian':'schedule'},body:new URLSearchParams(patch)}:{cache:'no-store'};
 const response=await fetch('schedule-view.aspx',options);
 if(response.status===422)throw Error('A selected account is no longer available. Refresh and choose the recipients again.');
 if(response.status===412)throw Error('This group changed in another session. Refresh the workspace and reopen Manage groups.');
 if(response.status===409)throw Error('That group name is already in use. Choose another name.');
 if(!response.ok)throw Error('Could not access account schedule settings.');
 const prefs=await response.json();
 if(!prefs||typeof prefs!=='object'||Array.isArray(prefs))throw Error('Invalid schedule settings.');
 accountScheduleView=prefs;
}
async function loadScheduleView(){
 const legacy={},consumed=[];
 try{
   for(const mode of ['gantt','calendar']){
     const key='county.scheduleScope.'+mode,value=localStorage.getItem(key);
     if(['custom','selected','all'].includes(value)){legacy[mode]=value;consumed.push(key)}
   }
   const key='county.scheduleProjects',ids=JSON.parse(localStorage.getItem(key));
   if(Array.isArray(ids)&&ids.every(id=>typeof id==='string'&&id.length&&id.length<=240)){
     legacy.projects=JSON.stringify(ids);consumed.push(key);
   }
 }catch{}
 await fetchScheduleView(consumed.length?{...legacy,import:'1'}:null);
 try{for(const key of consumed)localStorage.removeItem(key)}catch{}
}
async function saveScheduleView(patch,report){
 try{await queueLegend(()=>fetchScheduleView(patch));draw();return true}
 catch(err){draw();const text=err.message||'Could not save your schedule settings. Please try again.';if(report)report(text);else $('notice').textContent=text;return false}
}
// Allocate against the full catalog so changing the visible subset keeps its colors.
function scheduleProjectColors(){
 const palette=['#3365a2','#9a5315','#26715b','#784a91','#995069','#326c7a','#646f22','#65569e','#965135','#39774a','#536687','#826526'];
 const colors=new Map(),used=new Set();
 db.forEach((project,index)=>{
   const key=standalone.projectKey(project,index);
   let hash=0;
   for(const ch of String(key))hash=(Math.imul(hash,31)+ch.charCodeAt(0))>>>0;
   let slot=hash%palette.length;
   if(used.size<palette.length){
     while(used.has(slot))slot=(slot+1)%palette.length;
     used.add(slot);
     colors.set(key,palette[slot]);
   }else{
     const hue=((colors.size-palette.length)*137.508+17)%360;
     colors.set(key,'hsl('+hue.toFixed(3)+' 56% 34%)');
   }
   if(customProjectColor(project))colors.set(key,project.scheduleColor);
 });
 return colors;
}
function customProjectColor(project){
 const value=project?.scheduleColor;
 return typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value:null;
}
$('pickProjectColor').onclick=()=>{
 const project=db[idx];
 if(!edit||!project)return;
 const key=standalone.projectKey(project,idx);
 // Canvas normalizes generated HSL palette entries to hex for the native picker.
 const sample=document.createElement('canvas').getContext('2d');
 sample.fillStyle=scheduleProjectColors().get(key);
 dialog('Project color - '+project.name,[
   field('color','Gantt and calendar color','color',sample.fillStyle),
   field('automatic','Restore automatic project color','checkbox','yes')
 ],(values,next)=>{
   const owner=next.find((p,i)=>standalone.projectKey(p,i)===key);
   if(!owner)throw Error('This project is no longer available.');
   if(values.automatic)delete owner.scheduleColor;
   else if(customProjectColor({scheduleColor:values.color}))owner.scheduleColor=values.color;
   else throw Error('Choose a valid project color.');
 });
};
function visibleSchedules(mode){
 const scope=scheduleScope(mode),chosen=new Set(savedScheduleProjects(mode)),colors=scheduleProjectColors();
 return db.flatMap((project,i)=>{
   if(scope==='selected'?i!==idx:(project.archived&&!standalone.archived))return [];
   if(scope==='custom'&&!chosen.has(standalone.projectKey(project,i)))return [];
   const key=standalone.projectKey(project,i);
   return [{project,key,color:colors.get(key),tasks:project.tasks.filter(t=>!t.inactive),
     slots:schedule(project.tasks,project.calendar,db),calendar:workingCalendar(project.calendar)}];
 });
}
function openOwnedTask(node){
 const owner=db.findIndex((p,i)=>standalone.projectKey(p,i)===node.dataset.owner);
 const id=Number(node.dataset.inspect);
 if(owner<0||!db[owner].tasks.some(t=>t.id===id))return;
 idx=owner;selected=id;view('inspector');draw();
}
function fallsOn(t,s,d,cal){
 if(t.deadline===date(d))return true;
 if(!t.days)return s.start===d;
 if(s.segments)return s.segments.some(([lo,hi])=>lo<(d+1)*1440&&hi>d*1440);
 const work=s.calendar||cal;
 return s.start<=d&&d<s.end&&work.before(d+1)>work.before(d);
}
let accountLegendHidden={gantt:new Set(),calendar:new Set(),planner:new Set()},legendQueue=Promise.resolve();
function queueLegend(work){
 const request=legendQueue.then(work);
 legendQueue=request.catch(()=>{});
 return request;
}
async function requestLegend(project,action,surface='gantt'){
 const options=action?{method:'POST',headers:{'X-Meridian':'legend'},body:new URLSearchParams({project,action})}:{cache:'no-store'};
 const result=await fetch('legend.aspx?surface='+encodeURIComponent(surface),options);
 if(!result.ok)throw Error('Legend request failed.');
 const keys=await result.json();
 if(!Array.isArray(keys))throw Error('Invalid legend response.');
 return new Set(keys);
}
async function restoreLegend(user,projects){
 await queueLegend(async()=>{
   let hidden=await requestLegend(),calendarHidden=await requestLegend(null,null,'calendar');
   for(const [i,p] of projects.entries()){
     const key=standalone.projectKey(p,i);
     const legacy='county.hiddenLegend.'+JSON.stringify([user.trim().toLowerCase(),key]);
     let migrate=false;
     try{migrate=localStorage.getItem(legacy)==='1'}catch{}
     if(migrate){
       hidden=await requestLegend(key,'import');
       calendarHidden=await requestLegend(key,'import','calendar');
       try{localStorage.removeItem(legacy)}catch{}
     }
   }
   accountLegendHidden.gantt=hidden;
   accountLegendHidden.calendar=calendarHidden;
   accountLegendHidden.planner=await requestLegend(null,null,'planner');
 });
}
const legendEmptyMessage='All projects are hidden. Select a project in the legend to show it.';
function refreshProjectLegendView(){
 if(activeMode==='gantt'&&scheduleScope('gantt')!=='selected')renderMultiGantt();
 else if(activeMode==='calendar')scheduleHub();
}
function renderProjectLegend(plans,legend=$('projectLegend'),refresh=refreshProjectLegendView,onError=text=>{$('notice').textContent=text},surface=activeMode){
 const shown=[];
 const focusKey=legend.contains(document.activeElement)?document.activeElement.dataset.key:null;
 legend.querySelector('ul').replaceChildren(...plans.map(plan=>{
   const {project,key,color}=plan;
   const entry=document.createElement('li');
   entry.style.setProperty('--project-color',color);
   const button=document.createElement('button');
   button.type='button';
   button.textContent=project.name;
   button.dataset.key=key;
   button.dataset.action='legendToggle';
   const visible=!accountLegendHidden[surface].has(key);
   if(visible)shown.push(plan);
   button.setAttribute('aria-pressed',String(visible));
   button.title=(visible?'Hide ':'Show ')+project.name;
   button.onclick=async()=>{
     if(button.getAttribute('aria-busy')==='true')return;
     button.setAttribute('aria-busy','true');
     try{
       await queueLegend(async()=>{accountLegendHidden[surface]=await requestLegend(key,visible?'hide':'show',surface)});
       refresh();
     }catch{onError('Could not save your legend choice. Click the project to retry.')}
     finally{button.removeAttribute('aria-busy')}
   };
   entry.append(button);
   return entry;
 }));
 legend.hidden=!plans.length;
 if(focusKey)Array.from(legend.querySelectorAll('button')).find(b=>b.dataset.key===focusKey)?.focus({preventScroll:true});
 return shown;
}
function populateScheduleGroups(select,scope,mode){
 const saved=savedScheduleProjects(mode);
 for(const item of select.querySelectorAll('optgroup'))item.remove();
 let selectedValue=scope;
 for(const [groups,label] of [[accountScheduleView.groups,'Saved project groups'],[accountScheduleView.sharedGroups,'Shared with me']]){
   if(!groups?.length)continue;
   const options=document.createElement('optgroup');options.label=label;
   const members=new Set(saved);
   for(const group of groups){
     const value=groupOptionValue(group);
     options.append(new Option(group.ownerSid?group.name+' ('+group.owner+')':group.name,value));
     if(scope==='custom'&&selectedValue===scope&&group.projects.length===members.size&&group.projects.every(key=>members.has(key)))selectedValue=value;
   }
   select.append(options);
 }
 select.value=selectedValue;
}
function groupOptionValue(group){
 return group.ownerSid?'shared:'+JSON.stringify([group.ownerSid,group.name]):'group:'+group.name;
}
function applyScheduleGroup(mode,value){
 const groups=value.startsWith('shared:')?accountScheduleView.sharedGroups:accountScheduleView.groups;
 const group=(groups||[]).find(g=>groupOptionValue(g)===value);
 return group&&saveScheduleView({[mode]:'custom',[mode+'Projects']:JSON.stringify(group.projects)});
}
function scopeControls(){
 const supported=['gantt','calendar'].includes(activeMode),combined=activeMode==='gantt'&&scheduleScope('gantt')!=='selected';
 $('scopeLabel').hidden=!supported;
 $('meetingOpen').hidden=!supported;
 $('manageProjectGroups').hidden=!supported||!accountScheduleView.groups?.length;
 $('pickProjectColor').hidden=!supported||!edit||!db[idx];
 const color=customProjectColor(db[idx]);
 $('chart').toggleAttribute('data-project-color',!!color);
 $('chart').style.setProperty('--project-color',color||'');
 $('changeScheduleProjects').hidden=!supported||scheduleScope(activeMode)!=='custom';
 if(supported)populateScheduleGroups($('scheduleScope'),scheduleScope(activeMode),activeMode);
 document.body.toggleAttribute('data-multi-schedule',supported&&scheduleScope(activeMode)!=='selected');document.body.toggleAttribute('data-schedule-overview',combined);$('multiGantt').hidden=!combined;
 if(!supported||!db[idx]||scheduleScope(activeMode)==='selected')$('projectLegend').hidden=true;
 if(combined)renderMultiGantt();
 renderTaskForm();
}
function durationText(value,unit){
 return value+' '+unit+(Number(value)===1?'':'s');
}
function taskDurationText(task){
 if(!task.days)return '0 days';
 if(task.shiftDuration!=null)return durationText(task.shiftDuration,'hour');
 return durationText(task.days,task.elapsed?'elapsed day':'day');
}
function durationCell(task,key){
 const label=esc(taskDurationText(task));
 if(!edit)return label;
 return '<button type="button" data-duration="'+task.id+'" data-plan="'+esc(key)+'" title="Edit duration for '+esc(task.name)+'">'+label+'</button>';
}
function predecessorText(task){
 return [...task.deps,...String(task.external||'').split(',').map(x=>x.trim()).filter(Boolean)].join(', ');
}
function projectCompletion(tasks){
 let days=0,weightedProgress=0;
 for(const t of tasks){
   if(t.inactive)continue;
   days+=t.days;
   weightedProgress+=t.days*t.progress;
 }
 return days?Math.round(weightedProgress/days):0;
}
function progressCell(task,key){
 const label=esc(task.progress)+'%';
 if(!edit)return label;
 return '<button type="button" data-progress data-task="'+task.id+'" data-plan="'+esc(key)+'" title="Edit percent complete for '+esc(task.name)+'">'+label+'</button>';
}
function assigneeCell(task,key){
 const label=esc(task.resource||'Unassigned');
 if(!edit)return label;
 return '<button type="button" data-assignment data-task="'+task.id+'" data-plan="'+esc(key)+'" title="Edit assignments for '+esc(task.name)+'">'+label+'</button>';
}
function setupAssigneeInput(input,project){
 const people=pool();
 for(const resource of project.roster||[])people.set(resourceKey(resource.name),resource);
 const list=$('ganttAssigneeOptions');
 input.setAttribute('list',list.id);
 input.placeholder='Names, separated by commas';
 input.setAttribute('aria-label','Assigned to, comma-separated names');
 function suggest(){
   const prefix=input.value.slice(0,input.value.lastIndexOf(',')+1).trim();
   const selected=new Set(namesFor({resource:prefix}).map(resourceKey));
   list.replaceChildren();
   for(const [key,person] of people){
     if(!selected.has(key))list.append(new Option('',(prefix?prefix+' ':'')+person.name));
   }
 }
 input.oninput=suggest;
 suggest();
 return value=>{
   const assigned=new Map();
   for(const name of namesFor({resource:value})){
     const key=resourceKey(name);
     if(!assigned.has(key))assigned.set(key,people.get(key)?.name||name);
   }
   return [...assigned.values()].join(', ');
 };
}
function predecessorCell(task,key){
 const links=esc(predecessorText(task));
 if(!edit)return links;
 return '<button type="button" data-predecessors data-task="'+task.id+'" data-plan="'+esc(key)+'" title="Edit predecessors for '+esc(task.name)+'">'+links+'</button>';
}
function setGanttPredecessors(plans,owner,task,text){
 const local=[],external=[];
 for(const raw of text.trim()?text.split(','):[]){
   const token=raw.trim(),qualified=/^(\d+)#(.+)$/.exec(token);
   const source=qualified?plans[Number(qualified[1])-1]:owner;
   const link=parseLink(qualified?qualified[2]:token);
   if(!source?.tasks.some(t=>t.id===link.id))throw Error('Unknown predecessor: '+token);
   if(source===owner&&task.id===link.id)throw Error('A task cannot be its own predecessor.');
   const formatted=link.id+link.type+(link.lag>0?'+'+link.lag:link.lag<0?String(link.lag):'');
   if(source===owner)local.push(formatted);
   else external.push(Number(qualified[1])+'#'+formatted);
 }
 task.deps=local;task.external=external.join(',');
}
function ganttDateCell(task,key,field,slot,showTime){
 const minute=field==='start'?slot.startMinute:slot.finishMinute;
 const label=showTime&&minute!=null?clockText(minute):date(field==='start'?slot.start:slot.end-1);
 if(!edit||task.inactive)return label;
 return '<button type="button" data-date-field="'+field+'" data-task="'+task.id+'" data-plan="'+esc(key)+'" title="Edit '+field+' for '+esc(task.name)+'">'+label+'</button>';
}
function applyGanttDate(plans,project,task,field,value,slot){
 const [dayText,time]=value.split('T');
 const target=Date.parse(dayText)/day;
 const minute=time?target*1440+Number(time.slice(0,2))*60+Number(time.slice(3,5)):null;
 if(field==='start'||!task.days){
   task.start=dayText;
   if(time)task.clockStart=minute-target*1440;
 }else{
   const people=new Map(plans.flatMap(p=>(p.roster||[]).map(r=>[resourceKey(r.name),r])));
   if(time){
     if(minute<=slot.startMinute)throw Error('Choose a finish time after the scheduled start.');
     const hours=minuteCalendar(project,task,people).between(slot.startMinute,minute)/60;
     task.shiftDuration=hours;task.days=Math.ceil(hours/project.shiftPlan.nominal);
   }else{
     const cal=calendarFor(task,{...project.calendar,people});
     task.days=cal.before(target+1)-cal.before(slot.start);
   }
   if(task.days<1||task.days>36500)throw Error('Choose a finish within 36,500 working days, on or after the scheduled start.');
 }
 const result=schedule(project.tasks,project.calendar,plans).get(task.id);
 const actual=time?(field==='start'?result.startMinute:result.finishMinute):(field==='start'?result.start:result.end-1);
 if(actual!==(time?minute:target))throw Error('The working calendar, task links, or scheduling constraints prevent this date. Choose another date or review Task inspector.');
}
function startGridEdit(event){
 if(event.target.hasAttribute('data-predecessors')){
   if(!event.detail)openGridLinkPicker(event);
   return;
 }
 editGanttCell(event.target);
}
function openGridLinkPicker(e){
 const cell=e.target.closest('td[data-column="Predecessors"]');
 if(!cell||!edit)return;
 const b=cell.querySelector('[data-predecessors]')||cell.querySelector('input');
 if(!b)return;
 const pi=db.findIndex((p,i)=>standalone.projectKey(p,i)===b.dataset.plan);
 if(pi>=0)editLinks(pi,Number(b.dataset.task));
}
$('rows').addEventListener('dblclick',openGridLinkPicker);
$('multiGantt').addEventListener('dblclick',openGridLinkPicker);
function editGanttCell(button){
 if(!edit||busy)return;
 const key=button.dataset.plan,id=Number(button.dataset.task||button.dataset.duration);
 const field=button.hasAttribute('data-progress')?'progress':button.hasAttribute('data-assignment')?'assignment':button.hasAttribute('data-predecessors')?'predecessors':button.dataset.dateField;
 const project=db.find((p,i)=>standalone.projectKey(p,i)===key);
 const task=project?.tasks.find(t=>t.id===id);
 if(!task)return;
 const hourly=task.days>0&&task.shiftDuration!=null&&!!project.shiftPlan;
 const slot=schedule(project.tasks,project.calendar).get(id);
 const minute=field==='start'?slot.startMinute:slot.finishMinute;
 const label=field==='progress'?'Percent complete':field==='assignment'?'Assignment':field==='predecessors'?'Predecessors':field==='start'?'Start':field==='finish'?'Finish':'Duration';
 const input=document.createElement('input');
 input.dataset.plan=key;input.dataset.task=id;
 const inForm=!!button.closest('.task-form-fields');
 const host=inForm?button.closest('.task-form-fields'):button.closest('tbody');
 const focusHost=()=>inForm?$('companionPane'):scheduleScope('gantt')==='selected'?$('rows'):$('multiGantt');
 const peers=[...host.querySelectorAll('button[data-plan]')].filter(b=>b.offsetWidth||b===button);
 const position=peers.indexOf(button);
 function advance(next){
   const table=focusHost();
   const dest=next&&Array.from(table.querySelectorAll('button[data-plan]')).find(b=>Object.keys(next.dataset).every(k=>next.dataset[k]===b.dataset[k]));
   if(dest){dest.focus();editGanttCell(dest)}else button.focus();
 }
 let original,assignmentValue;
 if(field==='progress'){
   original=task.progress;
   input.type='number';input.min='0';input.max='100';input.step='1';
   input.style.width='7ch';
   input.setAttribute('aria-label','Percent complete for '+task.name);
 }else if(field==='assignment'){
   original=task.resource||'';
   input.type='text';input.size=20;
   input.value=original;
   assignmentValue=setupAssigneeInput(input,project);
 }else if(field==='predecessors'){
   original=predecessorText(task);
   input.type='text';input.placeholder='1FS+2, 3SS-1';input.size=16;
   input.setAttribute('aria-label','Predecessors for '+task.name);
 }else if(field){
   input.type=minute==null?'date':'datetime-local';
   input.min=minute==null?'1900-01-01':'1900-01-01T00:00';
   input.max=minute==null?'9999-12-31':'9999-12-31T23:59';
   original=minute==null?date(field==='start'?slot.start:slot.end-1):clockText(minute).replace(' ','T');
   input.setAttribute('aria-label',label+' for '+task.name);
 }else{
   original=hourly?task.shiftDuration:task.days;
   input.type='number';input.min='0';input.step=hourly?'any':'1';
   input.max=String(36500*(hourly?project.shiftPlan.nominal:1));
   input.style.width='8ch';
   input.setAttribute('aria-label','Duration in '+(hourly?'hours':'days')+' for '+task.name);
 }
 input.dataset.editDuration='';input.required=input.type!=='text';input.value=String(original);
 input.title='Enter to save, Escape to cancel';
 button.replaceWith(input);input.focus();if(input.type==='number'||input.type==='text')input.select();
 let saving=false;
 const cancel=()=>{input.onblur=null;input.replaceWith(button)};
 input.onblur=()=>{if(!saving)cancel()};
 input.onclick=e=>e.stopPropagation();
 input.onkeydown=async e=>{
   if(e.key==='Escape'){e.preventDefault();cancel();button.focus();return}
   if(e.key!=='Enter'&&e.key!=='Tab')return;
   const tab=e.key==='Tab',nextCell=tab&&peers[position+(e.shiftKey?-1:1)];
   const all=tab&&!nextCell?[...document.querySelectorAll('button,input,select,[tabindex="0"]')].filter(el=>el.offsetWidth&&!el.disabled):[];
   const outside=all[all.indexOf(input)+(e.shiftKey?-1:1)];
   e.preventDefault();e.stopPropagation();
   if(saving||busy||!edit||!input.reportValidity())return;
   const value=input.type==='number'?input.valueAsNumber:input.value;
   if(value===original){cancel();if(nextCell)advance(nextCell);else (outside||button).focus();return}
   saving=true;busy=true;input.readOnly=true;
   try{
     const next=structuredClone(db),owner=next.find((p,i)=>standalone.projectKey(p,i)===key);
     const updated=owner.tasks.find(t=>t.id===id);
     if(field==='progress')updated.progress=value;
     else if(field==='assignment')updated.resource=assignmentValue(value);
     else if(field==='predecessors')setGanttPredecessors(next,owner,updated,value);
     else if(field)applyGanttDate(next,owner,updated,field,value,slot);
     else{
       updated.days=hourly?Math.ceil(value/owner.shiftPlan.nominal):value;
       if(hourly)updated.shiftDuration=value;else delete updated.shiftDuration;
     }
     ensureKeys(next);
     for(const p of next){validateDefinitions(p);schedule(p.tasks,p.calendar,next)}
     const response=await countySave(next);
     if(response.status===409){await read();showCountyConflict(task.name,[[label,field?value:durationText(value,hourly?'hour':'day')]]);return}
     if(!response.ok)throw Error('Save failed ('+response.status+').');
     await read();$('notice').textContent=label+' saved.';
     const host=focusHost();
     const controls=host.querySelectorAll('button[data-plan]');
     if(tab&&nextCell){busy=false;advance(nextCell)}else if(outside?.isConnected)outside.focus();else Array.from(controls).find(b=>Object.keys(button.dataset).every(k=>button.dataset[k]===b.dataset[k]))?.focus();
   }catch(err){$('notice').textContent=err.message;input.readOnly=false;input.focus()}
   finally{saving=false;busy=false}
 };
}
// Both chart layouts use the same exclusive finish and date-to-pixel scale.
function ganttAxis(first,last,zoom){
 const length=Math.max(1,last-first),padding=zoom==='fit'?Math.max(1,Math.ceil(length*.025)):0;
 const weekly=zoom==='7'||(zoom==='fit'&&length>=21);
 let start=first-padding;
 if(weekly)start-=(new Date(start*day).getUTCDay()+6)%7;
 const range=first+length+padding-start;
 const step=zoom==='fit'?(weekly?7*Math.max(1,Math.round(range/49)):Math.max(1,Math.ceil(range/7))):Number(zoom)*Math.max(1,Math.ceil(range/(500*Number(zoom))));
 const ticks=Math.ceil(range/step);
 return {start,step,ticks,span:zoom==='fit'?range:ticks*step};
}
function projectBracket(slots,start,span){
 if(!slots.length)return '';
 const left=Math.min(...slots.map(s=>s.start)),right=Math.max(...slots.map(s=>s.end));
 return '<div class="project-track"><span class="project-bracket" style="left:'+100*(left-start)/span+'%;width:'+100*(right-left)/span+'%"></span></div>';
}
function calendarShade(cal,start,span,shadeWeekend=true){
 const days=cal.weekdays||new Set(fullWeek);
 const stops=[];
 for(let i=0;i<7;i++){
   const dow=new Date((start+i)*day).getUTCDay();
   const tone=!days.has(dow)?'var(--grid-nonwork)':shadeWeekend&&(dow===6||dow===0)?'var(--grid-weekend)':'transparent';
   stops.push(tone+' '+100*i/7+'% '+100*(i+1)/7+'%');
 }
 const holidays=(cal.holidays||[]).filter(d=>d>=start&&d<start+span).map(d=>'<i style="left:'+100*(d-start)/span+'%;width:'+100/span+'%"></i>').join('');
 return '<span aria-hidden="true" class="calendar-shade" style="background-image:linear-gradient(to right,'+stops.join(',')+');background-size:'+700/span+'% 100%">'+holidays+'</span>';
}
function setTodayMarker(table,start,span){
 const pos=(Date.parse(todayIso())/day-start)/span;
 table.toggleAttribute('data-today',pos>=0&&pos<1);
 table.style.setProperty('--today-offset',100*pos+'%');
}
function renderMultiGantt(forPrint=false){
 const included=visibleSchedules('gantt'),plans=renderProjectLegend(included),host=$('multiGantt');let first=Infinity,last=-Infinity,total=0;
 if(included.length&&!plans.length){host.textContent=legendEmptyMessage;return}
 for(const {tasks,slots} of plans)for(const t of tasks){const s=slots.get(t.id);first=Math.min(first,s.start);last=Math.max(last,s.end,s.start+1);total++}
 if(!total){host.textContent='No scheduled tasks across these projects.';return}
 const zoom=$('zoom').value,{step,ticks,span,start:axisStart}=ganttAxis(first,last,zoom);
 let rows='';
 for(const {project,key,color,tasks,slots} of plans){
   rows+='<tr class="project-group" data-project-key="'+esc(key)+'" style="--project-color:'+color+'"><th class="owner" scope="row">'+esc(project.name)+' (#'+(db.indexOf(project)+1)+')</th><th colspan="6">'+tasks.length+' tasks · '+projectCompletion(tasks)+'% complete</th><td>'+projectBracket(tasks.map(t=>slots.get(t.id)),axisStart,span)+'</td></tr>';
   for(const t of tasks){const s=slots.get(t.id),left=(s.start-axisStart)/span*100,width=(s.end-s.start)/span*100;
     const attr=' data-owner="'+esc(key)+'" data-inspect="'+t.id+'"',name=esc(t.name),caption=esc(project.name+' / '+t.name+($('critical').checked&&!s.slack&&t.days?' (critical)':''));
     rows+='<tr style="--project-color:'+color+'"><td class="owner"><button'+attr+' title="'+caption+'">#'+t.id+' '+name+'</button></td><td>'+durationCell(t,key)+'</td><td>'+ganttDateCell(t,key,'start',s,false)+'</td><td>'+ganttDateCell(t,key,'finish',s,false)+'</td><td>'+predecessorCell(t,key)+'</td><td>'+assigneeCell(t,key)+'</td><td>'+progressCell(t,key)+'</td><td class="axis-cell"><div class="multi-lane">'+calendarShade(s.calendar||workingCalendar(project.calendar),axisStart,span)+'<button'+attr+' class="multi-bar '+(!t.days?'milestone':$('critical').checked&&!s.slack?'critical':'')+'" title="'+caption+'" aria-label="'+caption+'" style="left:'+left+'%;'+(t.days?'width:'+width+'%;':'')+'">'+(t.days?'<i style="width:'+t.progress+'%"></i>':'')+'</button>'+(!t.days?'<span class="milestone-date" style="left:'+left+'%">'+date(s.start)+'</span>':'')+'</div></td></tr>';
   }
 }
 host.style.setProperty('--tick',100*step/span+'%');
 host.innerHTML='<table style="min-width:'+(zoom==='fit'?1074:814+ticks*88)+'px"><caption>'+(scheduleScope('gantt')==='custom'?'Chosen projects':'All projects')+' · '+plans.length+' projects · '+total+' tasks</caption><colgroup><col style="width:195px"><col style="width:88px"><col style="width:88px"><col style="width:88px"><col style="width:112px"><col style="width:148px"><col style="width:76px"><col></colgroup><thead><tr><th class="owner">Project / task</th><th>Duration</th><th>Start</th><th>Finish</th><th>Predecessors</th><th>Assigned to</th><th>Complete</th><th class="axis-cell"><div class="scale" id="multiScale"></div></th></tr></thead><tbody>'+rows+'</tbody></table>';
 renderRuler(axisStart,span,step,ticks,total,$('multiScale'));
 if(!forPrint)splitOverview(host,zoom==='fit'?0:ticks*88,axisStart,span);
}
// The existing print layout uses one table so each task prints beside its bar.
window.addEventListener('beforeprint',()=>{if(document.body.hasAttribute('data-schedule-overview'))renderMultiGantt(true)});
window.addEventListener('afterprint',()=>{if(document.body.hasAttribute('data-schedule-overview'))renderMultiGantt()});
function syncGridScroll(left,right){
 for(const [from,to] of [[left,right],[right,left]])from.addEventListener('scroll',()=>{
   if(to.clientHeight&&from.clientHeight&&to.scrollTop!==from.scrollTop)to.scrollTop=from.scrollTop;
 },{passive:true});
}
function splitOverview(host,timeWidth,axisStart,span){
 const table=host.querySelector('table'),caption=table.caption;
 const heading=document.createElement('div');heading.className='combined-caption';heading.textContent=caption.textContent;caption.remove();
 const split=document.createElement('div');split.className='combined-split';
 const sheet=document.createElement('div'),chart=document.createElement('div');
 sheet.className='combined-pane combined-sheet';chart.className='combined-pane combined-chart';
 sheet.id='overviewSheet';chart.id='overviewChart';
 const divider=$('paneDivider').cloneNode(false);divider.id='overviewDivider';divider.hidden=false;
 divider.setAttribute('aria-controls','overviewSheet overviewChart');
 const timeline=document.createElement('table');
 timeline.createTHead().insertRow().append(table.tHead.rows[0].lastElementChild);
 setTodayMarker(timeline,axisStart,span);
 const bars=timeline.createTBody();
 for(const row of table.tBodies[0].rows){
   const lane=bars.insertRow(),task=row.querySelector('[data-inspect]');
   lane.style.setProperty('--project-color',row.style.getPropertyValue('--project-color'));
   if(task){
     lane.append(row.lastElementChild);
     for(const r of [row,lane]){
       r.dataset.taskRow=task.dataset.inspect;r.dataset.plan=task.dataset.owner;
       r.classList.toggle('selected',overviewSelection?.key===task.dataset.owner&&overviewSelection.id===Number(task.dataset.inspect));
     }
   }else{
     row.cells[1].colSpan=6;lane.append(row.lastElementChild);
   }
 }
 table.querySelector('colgroup').lastElementChild.remove();
 table.style.minWidth='800px';timeline.style.minWidth=timeWidth+'px';
 const plot=document.createElement('div');plot.className='overview-plot';
 plot.style.width=timeWidth?timeWidth+'px':'100%';
 const overlay=document.createElementNS('http://www.w3.org/2000/svg','svg');overlay.id='overviewLinks';overlay.setAttribute('aria-hidden','true');
 plot.append(timeline,overlay);sheet.append(table);chart.append(plot);split.append(sheet,divider,chart);host.replaceChildren(heading,split);
 if(!sheet.querySelector('.selected'))overviewSelection=null;
 prepareTaskSheet(null,table,bars);
 syncGridScroll(sheet,chart);installGanttDivider(divider,split);overviewResize.disconnect();overviewResize.observe(timeline);queueArrows();
}
function chooseScheduleProjects(surface,options={}){
 const planner=surface==='planner';
 const mode=planner?'planner':activeMode;
 const previous=new Set(savedScheduleProjects(mode)),dialog=document.createElement('dialog');
 dialog.id='scheduleProjectPicker';dialog.setAttribute('aria-labelledby','schedulePickerTitle');
 dialog.innerHTML='<h2 id="schedulePickerTitle">Choose projects</h2><form><fieldset><legend>'+ (planner?'Show on the Planner calendar':mode==='gantt'?'Show on the Gantt chart':'Show on the Project calendar') +'</legend></fieldset><footer><button type="button">Cancel</button><button class="primary" type="submit">Apply</button></footer></form>';
 const field=dialog.querySelector('fieldset'),form=dialog.querySelector('form'),apply=form.querySelector('[type=submit]');
 db.forEach((p,i)=>{
   if(p.archived&&(planner||!standalone.archived))return;
   const label=document.createElement('label'),box=document.createElement('input');
   label.className='check';label.style.display='flex';box.type='checkbox';box.name='project';box.value=standalone.projectKey(p,i);
   box.checked=previous.size?previous.has(box.value):i===idx;
   label.append(box,document.createTextNode(p.name+(p.archived?' (archived)':'')));field.append(label);
 });
 const label=document.createElement('label');label.textContent=options.requireGroup?'Group name':'Save as a named group (optional)';
 const groupName=document.createElement('input');groupName.name='groupName';groupName.maxLength=80;groupName.required=!!options.requireGroup;
 label.append(groupName);field.after(label);
 const error=document.createElement('p');error.setAttribute('role','alert');label.after(error);
 const validate=()=>{apply.disabled=!form.querySelector('input:checked')};validate();form.onchange=validate;
 if(!field.querySelector('input'))field.append(document.createTextNode('No projects available.'));
 form.querySelector('[type=button]').onclick=()=>dialog.close();
 form.onsubmit=async e=>{e.preventDefault();const ids=new FormData(form).getAll('project');if(!ids.length||apply.disabled)return;
   apply.disabled=true;
   const patch={[mode]:'custom',[mode+'Projects']:JSON.stringify(ids)};
   if(groupName.value.trim())patch.groupName=groupName.value.trim();
   if(await saveScheduleView(patch,text=>{error.textContent=text})){dialog.close();options.then?.()}
   else validate();
 };
 dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
function manageProjectGroups(mode){
 const groups=accountScheduleView.groups||[];
 if(!groups.length)return;
 const dialog=document.createElement('dialog');
 dialog.setAttribute('aria-label','Manage saved project groups');
 dialog.innerHTML='<h2>Manage saved project groups</h2><form><label>Saved group<select name="group"></select></label><label>Group name<input name="title" required maxlength="80"></label><fieldset><legend>Projects</legend></fieldset><fieldset class="group-sharing"><legend>Share with users</legend></fieldset><p role="alert"></p><footer><button type="button" name="remove">Delete group</button><button type="button" name="cancel">Cancel</button><button type="submit" class="primary">Save and apply</button></footer></form>';
 const form=dialog.querySelector('form'),fields=form.elements,list=fields.group,box=form.querySelector('fieldset'),error=form.querySelector('[role=alert]');
 const selected=mode==='planner'?document.querySelector('#countyBoard [name=calendarScope]'):$('scheduleScope');
 for(const group of groups)list.add(new Option(group.name,group.name));
 if(selected?.value.startsWith('group:'))list.value=selected.value.slice(6);
 function load(){
   const group=groups[list.selectedIndex],members=new Set(group.projects);
   fields.title.value=group.name;error.textContent='';box.replaceChildren();
   const heading=document.createElement('legend');heading.textContent='Projects';box.append(heading);
   function checkbox(key,text){
     const label=document.createElement('label'),input=document.createElement('input');
     label.className='check';input.type='checkbox';input.name='project';input.value=key;input.checked=members.has(key);
     label.append(input,document.createTextNode(text));box.append(label);members.delete(key);
   }
   db.forEach((p,i)=>{const key=standalone.projectKey(p,i);if(!p.archived||members.has(key))checkbox(key,p.name+(p.archived?' (archived)':''))});
   for(const key of members)checkbox(key,'Unavailable project ('+key+')');
   const sharing=form.querySelector('.group-sharing');
   sharing.replaceChildren();const caption=document.createElement('legend');caption.textContent='Share with users';sharing.append(caption);
   const users=accountScheduleView.groupUsers||[];
   if(!users.length)sharing.append('No other eligible accounts are available.');
   for(const user of users){
     const label=document.createElement('label'),input=document.createElement('input');
     label.className='check';input.type='checkbox';input.name='recipient';input.value=user.sid;input.checked=(group.sharedWith||[]).includes(user.sid);
     label.append(input,document.createTextNode(user.name));sharing.append(label);
   }
 }
 list.onchange=load;load();
 let pending=false;
 async function submit(remove){
   if(pending)return;
   const group=groups[list.selectedIndex],patch={oldName:group.name,expected:group.revision,groupAction:remove?'delete':'edit'};
   if(remove){
     if(!confirm('Delete the saved group "'+group.name+'" from your account? Its projects will remain available.'))return;
   }else{
     const ids=new FormData(form).getAll('project'),name=fields.title.value.trim();
     if(!name||!ids.length){error.textContent='Enter a group name and select at least one project.';return}
     Object.assign(patch,{sharedWith:JSON.stringify(new FormData(form).getAll('recipient')),groupName:name,[mode]:'custom',[mode+'Projects']:JSON.stringify(ids)});
   }
   pending=true;dialog.inert=true;
   try{if(await saveScheduleView(patch,text=>{error.textContent=text}))dialog.close()}
   finally{dialog.inert=false;pending=false}
 }
 form.onsubmit=e=>{e.preventDefault();return submit(false)};
 fields.remove.onclick=()=>submit(true);fields.cancel.onclick=()=>dialog.close();
 dialog.onclose=()=>dialog.remove();document.body.append(dialog);dialog.showModal();
}
$('manageProjectGroups').onclick=()=>manageProjectGroups(activeMode);
$('changeScheduleProjects').onclick=chooseScheduleProjects;
$('scheduleScope').onchange=e=>{
 if(e.target.value.startsWith('group:')||e.target.value.startsWith('shared:')){
   return applyScheduleGroup(activeMode,e.target.value);
 }
 if(e.target.value==='custom'){scopeControls();chooseScheduleProjects();return}
 return saveScheduleView({[activeMode]:e.target.value});
};
$('multiGantt').addEventListener('click',e=>{
 const row=e.target.closest('tr[data-task-row]');if(!row)return;
 overviewSelection={key:row.dataset.plan,id:Number(row.dataset.taskRow)};
 for(const r of $('multiGantt').querySelectorAll('[data-task-row]'))r.classList.toggle('selected',r.dataset.plan===row.dataset.plan&&r.dataset.taskRow===row.dataset.taskRow);
 // Make the clicked task the Task ribbon's selection too (as the row's right-click menu does), so Task information,
 // Task actions, Assign resources and Update progress act on it. No redraw here: this click may be starting an inline edit.
 const owner=db.findIndex((p,i)=>standalone.projectKey(p,i)===row.dataset.plan);
 if(owner>=0&&db[owner].tasks.some(t=>t.id===overviewSelection.id)){
   if(owner!==idx){idx=owner;$('projects').value=idx;$('heading').textContent=db[idx].name}
   selected=overviewSelection.id;selection();
 }else renderTaskForm();
},true);
$('multiGantt').onclick=e=>{if(e.target.matches('[data-duration],[data-date-field],[data-predecessors],[data-assignment],[data-progress]')){startGridEdit(e);return}const node=e.target.closest('[data-owner]');if(node)openOwnedTask(node)};
function renderTaskInspector(body,project,slots){
 const tasks=project.tasks;
 if(!tasks.length){selected=null;selection();body.innerHTML='<p class="workspace-empty">No tasks in this project.</p>';return}
 const taskIndex=Math.max(0,tasks.findIndex(item=>item.id===selected));
 const current=tasks[taskIndex],slot=slots.get(current.id),status=deadlineStatus(current,slot);
 selected=current.id;selection();
 const tone=({'Critical':'danger','Past deadline':'danger','Complete':'success','Scheduled':'info'})[status]||'neutral';
 const start=date(slot.start),finish=date(slot.end-1);
 const account=$('who').textContent.trim().toLowerCase();
 const pref=account?'meridian.inspector.hideEmpty.'+account:null;
 let hideEmpty=false;
 try{hideEmpty=pref&&localStorage.getItem(pref)==='true'}catch{}
 body.innerHTML='<div class="workspace-content inspector-content"><section class="workspace-card">'+
   '<div class="workspace-card-heading"><h3>#'+esc(current.id)+' '+esc(current.name)+'</h3><span class="workspace-badge" data-tone="'+tone+'">'+esc(status)+'</span></div>'+
   '<p class="inspector-summary">Scheduled '+esc(start)+' to '+esc(finish)+' &middot; '+esc(current.progress??0)+'% complete</p>'+
   '<label for="inspectorPicker">Task</label><div class="inspector-picker"><select id="inspectorPicker"></select>'+
   '<button id="inspectorPrevious" aria-label="Previous task" title="Previous task">&#8592;</button><button id="inspectorNext" aria-label="Next task" title="Next task">&#8594;</button>'+
   '<button id="inspectorEdit" class="primary">Edit task</button><button id="inspectorPeriods">Working periods</button></div></section>'+
   '<section class="workspace-card"><div class="workspace-card-heading"><h3>Scheduling factors</h3><label class="inspector-filter"><input type="checkbox" id="inspectorHide"> Hide empty fields</label></div><div id="inspectorGroups"></div></section></div>';
 const picker=$('inspectorPicker');
 for(const item of tasks)picker.add(new Option('#'+item.id+' '+item.name,item.id));
 picker.selectedIndex=taskIndex;
 function choose(index,focus){
   selected=tasks[index].id;scheduleHub();
   const target=$(focus);(target.disabled?$('inspectorPicker'):target).focus();
 }
 picker.onchange=()=>choose(picker.selectedIndex,'inspectorPicker');
 for(const [id,step] of [['inspectorPrevious',-1],['inspectorNext',1]]){
   const button=$(id),index=taskIndex+step;
   button.disabled=index<0||index>=tasks.length;button.onclick=()=>choose(index,id);
 }
 $('inspectorEdit').disabled=!edit;$('inspectorEdit').onclick=()=>task(current.id);
 $('inspectorPeriods').onclick=()=>{selected=current.id;showScheduleDetails()};
 function group(name){
   const table=document.createElement('table'),caption=table.createCaption();caption.textContent=name;
   const columns=document.createElement('colgroup');columns.append(document.createElement('col'),document.createElement('col'));table.append(columns);
   $('inspectorGroups').append(table);return table.createTBody();
 }
 function row(group,label,value,empty=false,muted=false){
   const tr=group.insertRow(),th=document.createElement('th');th.scope='row';th.textContent=label;tr.append(th);
   const cell=tr.insertCell();if(value instanceof Node)cell.append(value);else cell.textContent=value;
   if(empty)tr.dataset.empty='true';if(empty||muted)cell.classList.add('workspace-muted');
   return cell;
 }
 function dependencies(withDates){
   const fragment=document.createDocumentFragment();
   const types={FS:'Finish-to-Start',SS:'Start-to-Start',FF:'Finish-to-Finish',SF:'Start-to-Finish'};
   for(const raw of current.deps){
     const link=parseLink(raw),item=tasks.find(t=>t.id===link.id),prior=slots.get(link.id),line=document.createElement('div');
     const lag=link.lag?', '+(link.lag>0?'+':'')+link.lag+' workday'+(Math.abs(link.lag)===1?'':'s'):'';
     line.title=String(raw);line.textContent=item?'#'+item.id+' '+item.name+' ('+types[link.type]+lag+')':String(raw);
     if(withDates&&prior)line.textContent+=': '+date(prior.start)+' to '+date(prior.end-1);
     fragment.append(line);
   }
   return fragment;
 }
 const scheduleRows=group('Schedule');
 const warnings=slot.warnings?.join(' ');
 row(scheduleRows,'Schedule messages',warnings||'None',!warnings);
 row(scheduleRows,'Status',status);
 row(scheduleRows,'Earliest permitted start',current.start);
 row(scheduleRows,'Scheduled start / finish',start+' / '+finish);
 const effort=hours(current);
 row(scheduleRows,'Working days / effort hours',current.days+(current.days===1?' day':' days')+' \u00b7 '+effort+(effort===1?' hour':' hours'));
 row(scheduleRows,'Deadline',current.deadline||'None',!current.deadline);
 row(scheduleRows,'Slack',current.inactive?'Inactive':slot.slack+' workdays',false,!current.inactive&&slot.slack===0);
 const links=group('Dependencies'),hasLinks=current.deps.length>0;
 row(links,'Predecessors',hasLinks?dependencies(false):'None',!hasLinks);
 const drivers=(slot.drivers||[]).map(id=>{const item=tasks.find(t=>t.id===id);return item?'#'+id+' '+item.name:String(id)});
 row(links,'Driving predecessors',drivers.join(', ')||'None',!drivers.length);
 row(links,'Dependency dates',hasLinks?dependencies(true):'None',!hasLinks);
 row(links,'External predecessor links',current.external||'None',!current.external);
 row(links,'Resource leveling delay',slot.delay+' workdays',false,slot.delay===0);
 const people=group('People'),names=namesFor(current),chips=document.createElement('div');chips.className='inspector-people';
 if(!names.length){const text=document.createElement('span');text.className='workspace-muted';text.textContent='Unassigned';chips.append(text)}
 for(const name of names){
   const units=current.personAssignments?.find(a=>resourceKey(a.name)===resourceKey(name))?.units;
   const chip=document.createElement('span');chip.className='workspace-badge';
   chip.textContent=name+(units==null?'':' \u00b7 '+units+'%');chips.append(chip);
 }
 const assign=document.createElement('button');assign.className='inspector-assign';assign.textContent='Assign resources';assign.disabled=!edit;
 assign.onclick=()=>{selected=current.id;assignmentDialog()};chips.append(assign);row(people,'Assigned to',chips);
 const filter=$('inspectorHide');filter.checked=Boolean(hideEmpty);
 function applyFilter(){for(const tr of body.querySelectorAll('tr[data-empty]'))tr.hidden=filter.checked}
 applyFilter();filter.onchange=()=>{applyFilter();try{if(pref)localStorage.setItem(pref,String(filter.checked))}catch{}};
}
function scheduleHub(){
 const p=db[idx],root=$('hub');
 const modes=['calendar','network','inspector','portfolio','team','time','risk','performance','pool'];
 root.hidden=!modes.includes(activeMode);
 if(root.hidden)return;
 const body=$('hubBody'),tools=$('hubTools');tools.replaceChildren();body.replaceChildren();
 $('hubTitle').textContent=({calendar:'Schedule calendar',network:'Dependency network',inspector:'Task inspector',portfolio:'Project portfolio',team:'Team planner',time:'Timesheet',risk:'Issue and risk register',performance:'Cost performance',pool:'Resource pool'})[activeMode];
 if(!p){body.textContent='Create a project to begin.';return}
 const slots=activeMode==='calendar'?null:schedule(p.tasks,p.calendar),tasks=p.tasks.filter(t=>!t.inactive);if(activeMode==='team')action('Reassign work',reassignTeam,true);
 function action(text,fn,write=false){const b=document.createElement('button');b.textContent=text;b.disabled=write&&!edit;b.onclick=fn;tools.append(b);return b}
 function input(type,value,change){const el=document.createElement('input');el.type=type;el.value=value;el.onchange=()=>{if(el.value)change(el.value)};tools.append(el)}
 const dayNo=s=>Math.round(Date.parse(s)/day);
 if(activeMode==='calendar'){
   const cursor=dayNo(hubState.day),dt=new Date(cursor*day),monthly=hubState.month;
   const monthStart=Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth(),1)/day;
   const initial=monthly?monthStart:cursor,begin=initial-((new Date(initial*day).getUTCDay()+6)%7);
   const monthEnd=Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+1,0)/day;
   const count=monthly?Math.ceil((monthEnd-begin+1)/7)*7:7;
   function move(n){hubState.day=date(monthly?Date.UTC(dt.getUTCFullYear(),dt.getUTCMonth()+n,1)/day:cursor+n*7);scheduleHub()}
   action('Previous',()=>move(-1));input('date',hubState.day,v=>{hubState.day=v;scheduleHub()});action('Next',()=>move(1));action(monthly?'Week view':'Month view',()=>{hubState.month=!monthly;scheduleHub()});
   const included=visibleSchedules('calendar'),combined=scheduleScope('calendar')!=='selected';
   const plans=combined?renderProjectLegend(included):included;$('hubTitle').textContent='Schedule calendar · '+(combined?(scheduleScope('calendar')==='custom'?'Chosen projects ('+plans.length+')':'All projects'):p.name);
   if(included.length&&!plans.length){body.className='';body.textContent=legendEmptyMessage;return}
   body.className='calGrid';body.innerHTML=['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(x=>'<strong>'+x+'</strong>').join('')+Array.from({length:count},(_,i)=>{
     const d=begin+i,working=plans.some(plan=>plan.calendar.before(d+1)>plan.calendar.before(d));
     const buttons=plans.flatMap(({project,key,color,tasks,slots,calendar})=>tasks.filter(t=>fallsOn(t,slots.get(t.id),d,calendar)).map(t=>'<button '+(combined||customProjectColor(project)?'class="project-event" style="--project-color:'+color+'" ':'')+'data-owner="'+esc(key)+'" data-inspect="'+t.id+'">'+(t.deadline===date(d)?'Due: ':'')+esc((combined?project.name+' / ':'')+t.name)+'</button>'));
     return '<div class="'+(working?'':'offday')+'"><b>'+date(d)+'</b>'+buttons.join('')+'</div>';
   }).join('');return;
 }
 body.className='';
 if(activeMode==='network'){
   const terminal=tasks.filter(t=>!tasks.some(x=>x.deps.some(l=>parseLink(l).id===t.id)));
   const pathSelect=document.createElement('select');pathSelect.ariaLabel='Critical paths';
   pathSelect.add(new Option('Project critical path','project'));pathSelect.add(new Option('All terminal driving paths','all'));
   for(const t of terminal)pathSelect.add(new Option('Path to '+t.name,t.id));pathSelect.value=hubState['networkPath'+idx]||'project';
   if(!pathSelect.value)pathSelect.value='project';pathSelect.onchange=()=>{hubState['networkPath'+idx]=pathSelect.value;scheduleHub()};tools.append(pathSelect);
   const highlighted=new Set(),edges=new Set(),todo=terminal.filter(t=>pathSelect.value==='all'||String(t.id)===pathSelect.value).map(t=>t.id);
   while(todo.length){const id=todo.pop();if(highlighted.has(id))continue;highlighted.add(id);for(const driver of slots.get(id).drivers||[]){edges.add(driver+'#'+id);todo.push(driver)}}

   const ranks=new Map(),counts=new Map(),nodes=new Map();
   function rank(t){if(ranks.has(t.id))return ranks.get(t.id);const parents=t.deps.map(l=>p.tasks.find(x=>x.id===parseLink(l).id)).filter(x=>x&&!x.inactive);const r=parents.length?1+Math.max(...parents.map(rank)):0;ranks.set(t.id,r);return r}
   for(const t of tasks){const col=rank(t),row=counts.get(col)||0;counts.set(col,row+1);nodes.set(t.id,{x:12+col*210,y:12+row*80})}
   const w=Math.max(1,counts.size)*210,h=Math.max(1,...counts.values())*80+20;
   let lines='',boxes='';for(const t of tasks){const {x,y}=nodes.get(t.id),critical=pathSelect.value==='project'?slots.get(t.id).slack===0:highlighted.has(t.id);
     for(const raw of t.deps){const from=nodes.get(parseLink(raw).id);if(from)lines+='<path d="M'+(from.x+155)+' '+(from.y+20)+' H'+(x-25)+' V'+(y+20)+' H'+x+'" fill="none" stroke="'+(edges.has(parseLink(raw).id+'#'+t.id)?'#b14735':'#60798a')+'" marker-end="url(#arr)"/>'}
     boxes+='<g data-inspect="'+t.id+'" tabindex="0" role="button"><title>'+esc(t.name)+'</title><rect x="'+x+'" y="'+y+'" width="155" height="48" rx="5" fill="'+(critical?'#fce2d4':'#e2edf3')+'"/><text x="'+(x+8)+'" y="'+(y+18)+'">'+esc(t.name.slice(0,19))+'</text><text x="'+(x+8)+'" y="'+(y+37)+'">#'+t.id+' · '+(critical?'Critical':slots.get(t.id).slack+'d slack')+'</text></g>';
   }
   body.innerHTML='<div class="scrollgrid"><svg width="'+w+'" height="'+h+'"><defs><marker id="arr" markerWidth="6" markerHeight="6" refX="6" refY="3" orient="auto"><path d="M0 0 L6 3 L0 6" fill="#60798a"/></marker></defs>'+lines+boxes+'</svg></div>';return;
 }
 if(activeMode==='inspector'){renderTaskInspector(body,p,slots);return}
 if(activeMode==='time'){
   function logEntry(i){
     const old=p.time?.[i]||{},user=old.person||$('who').textContent;
     const people=pool(),rate=old.rate??ratesFor(people.get(resourceKey(user))||{},old.date||todayIso()).rate;
     popup(i<0?'Record time':'Edit time entry',[field('person','Person','text',user,'required maxlength=100'),field('date','Work date','date',old.date||todayIso(),'required'),field('hours','Hours','number',old.hours??1,'required min=0.01 max=24 step=0.01'),field('rate','Actual cost per hour','number',rate,'required min=0 step=0.01'),field('note','Description','text',old.note,'maxlength=200')],(v,next)=>{
       const entries=next[idx].time??=[];const row={...v,hours:+v.hours,rate:+v.rate,enteredBy:old.enteredBy||$('who').textContent};
       if(i<0)entries.push(row);else entries[i]=row;
     },[['task','Task',[['','Non-project work'],...p.tasks.filter(t=>!t.inactive||String(t.id)===String(old.task)).map(t=>[t.id,t.name])],old.task]]);
     $('form').elements.person.onchange=e=>{const r=people.get(resourceKey(e.target.value));if(r)$('form').elements.rate.value=ratesFor(r,$('form').elements.date.value).rate};
   }
   action('Add time entry',()=>logEntry(-1),true);
   body.innerHTML=grid(['Work date','Person','Task','Hours','Actual cost','Description'],(p.time||[]).map(e=>[e.date,e.person,p.tasks.find(t=>t.id===+e.task)?.name||'Non-project',e.hours,num(e.hours*e.rate),e.note]));
   if(edit)[...body.querySelectorAll('tbody tr')].forEach((r,i)=>r.onclick=()=>logEntry(i));return;
 }
 if(activeMode==='risk'){
   function issue(i){const r=p.register?.[i]||{};popup('Issue or risk',[field('name','Description','text',r.name,'required maxlength=200'),field('owner','Owner','text',r.owner),field('due','Review date','date',r.due),field('response','Response / mitigation','text',r.response)],(v,next)=>{const list=next[idx].register??=[];if(i<0)list.push(v);else list[i]=v},[['kind','Record type',[['Risk','Risk'],['Issue','Issue']],r.kind],['status','Status',[['Open','Open'],['Monitoring','Monitoring'],['Closed','Closed']],r.status]])}
   action('Add record',()=>issue(-1),true);body.innerHTML=grid(['Type','Description','Owner','Review','Status','Response'],(p.register||[]).map(r=>[r.kind,r.name,r.owner,r.due,r.status,r.response]));[...body.querySelectorAll('tbody tr')].forEach((row,i)=>{if(edit)row.onclick=()=>issue(i)});return;
 }
 if(activeMode==='portfolio'){
   action('Set master project',()=>popup('Group under a master project',[],(v,next)=>{let k=+v.master;const seen=new Set([idx]);while(k>=0){if(seen.has(k))throw Error('Master project cycle.');seen.add(k);k=next[k]?.master??-1}next[idx].master=+v.master},[['master','Master project',[[-1,'Independent project'],...db.map((x,i)=>[i,x.name]).filter(([i])=>i!==idx)],p.master??-1]]),true);
   const totals=(q)=>{const ts=q.tasks.filter(t=>!t.inactive);return {budget:q.budget,cost:ts.reduce((s,t)=>s+t.cost,0),work:ts.reduce((s,t)=>s+hours(t),0),actual:(q.time||[]).reduce((s,t)=>s+t.hours*t.rate,0)}};
   function roll(i){const v=totals(db[i]);db.forEach((x,j)=>{if(x.master===i){const child=roll(j);for(const k of Object.keys(v))v[k]+=child[k]}});return v}
   body.innerHTML=grid(['Project #','Project','Master','Group budget','Group planned cost','Group actual labor cost','Group work hours'],db.map((q,i)=>{const v=roll(i);return [i+1,q.name,db[q.master]?.name||'—',num(v.budget),num(v.cost),num(v.actual),num(v.work)]}));return;
 }
 if(activeMode==='performance'){
   const baseline=p.baselines?.[+$('comparison').value],cutoff=dayNo(hubState.day),actual=(p.time||[]).filter(e=>e.task&&e.date<=hubState.day);
   input('date',hubState.day,v=>{hubState.day=v;scheduleHub()});
   const bac=Object.values(baseline?.tasks||{}).filter(b=>!b.inactive).reduce((total,b)=>total+b.cost,0);let ev=0,pv=0;const workCal=workingCalendar(baseline?.calendar||p.calendar);
   for(const t of tasks){const b=baseline?.tasks[t.id];if(!b||b.inactive)continue;ev+=b.cost*(p.evMethod==='physical'?Number(t.physical||0):t.progress)/100;const duration=Math.max(1,workCal.before(b.end)-workCal.before(b.start));pv+=b.cost*Math.min(1,Math.max(0,(workCal.before(cutoff+1)-workCal.before(b.start))/duration))}
   const materials=(p.materials||[]).filter(e=>e.date<=hubState.day),labor=actual.reduce((s,e)=>s+e.hours*e.rate,0),materialCost=materials.reduce((s,e)=>s+e.quantity*e.price,0),ac=labor+materialCost;
   action('Record material cost',()=>{const resources=[...pool().values()].filter(r=>r.kind==='Material');if(!resources.length){alert('Add a material in Resource > Add or update resource first.');return}
     popup('Record material cost',[field('date','Date','date',todayIso(),'required'),field('quantity','Quantity used','number',1,'required min=0.001 step=0.001'),field('price','Actual unit price','number',resources[0].rate||0,'required min=0 step=0.01')],(v,next)=>{(next[idx].materials??=[]).push({...v,quantity:+v.quantity,price:+v.price})},[['resource','Material',resources.map(r=>[r.name,r.name])],['task','Task',tasks.map(t=>[t.id,t.name])]]);
     $('form').elements.resource.onchange=e=>{$('form').elements.price.value=resources.find(r=>r.name===e.target.value).rate||0};
   },true);
   body.innerHTML='<p>Earned value uses current progress and the selected baseline. Select the physical or percent-complete method in Project information. Planned value spreads baseline cost over working days through the selected date. Actual cost includes task timesheets and recorded material usage through that date.</p>'+grid(['Measure','Value'],[['Project budget',num(p.budget)],['Planned effort (hours)',num(tasks.reduce((s,t)=>s+hours(t),0))],['Actual hours',num(actual.reduce((s,e)=>s+e.hours,0))],['Actual labor cost',num(labor)],['Actual material cost',num(materialCost)],['Actual cost',num(ac)],['Baseline',baseline?.name||'Select a baseline under View'],['Planned value',baseline?num(pv):'—'],['Earned value',baseline?num(ev):'—'],['Earned value method',p.evMethod==='physical'?'Physical percent complete':'Percent complete'],['Schedule variance (EV - PV)',baseline?num(ev-pv):'—'],['Budget at completion',baseline?num(bac):'—'],['Estimate at completion (BAC / CPI)',baseline&&ev>0&&ac>0?num(bac*ac/ev):'—'],['Variance at completion (BAC - EAC)',baseline&&ev>0&&ac>0?num(bac-bac*ac/ev):'—'],['Cost variance (EV - AC)',baseline?num(ev-ac):'—'],['Budget variance (budget - actual)',num(p.budget-ac)],['Cost performance index (EV / AC)',baseline&&ac?num(ev/ac):'—'],['Schedule performance index (EV / PV)',baseline&&pv?num(ev/pv):'—']]);return;
 }
 const people=pool();
 if(activeMode==='pool'){
   body.innerHTML=grid(['Resource','Type','Generic','Hourly / unit rate','Capacity hours/day','Custom fields','Projects'],[...people].map(([key,r])=>[r.name,r.kind||'Work',r.generic||'No',num(r.rate),r.capacity??8,r.custom||'',db.filter(q=>q.tasks.some(t=>namesFor(t).some(n=>resourceKey(n)===key))).map(q=>q.name).join(', ')]));return;
 }
 input('date',hubState.day,v=>{hubState.day=v;scheduleHub()});
 const start=dayNo(hubState.day);
 const capacityRows=reportRecords('capacity',date(start),date(start+6)),matrix=new Map();
 for(const r of capacityRows){if(!matrix.has(r.Resource))matrix.set(r.Resource,[]);matrix.get(r.Resource).push(num(r.Assigned+r.Nonproject)+' / '+num(r.Capacity)+' h · '+r.Status)}
 body.innerHTML=grid(['Resource',...Array.from({length:7},(_,i)=>date(start+i))],[...matrix].map(([resource,cells])=>[resource,...cells]));

}

function customFields(raw){
 const fields={};
 for(const line of String(raw||'').split(';').filter(x=>x.trim())){
   const at=line.indexOf('=');if(at<1)throw Error('Use Field=Value; Other=Value.');
   const key=line.slice(0,at).trim();if(!/^[a-zA-Z][\w ]{0,39}$/.test(key)||['constructor','prototype','__proto__'].includes(key))throw Error('Invalid custom field name.');
   fields[key]=line.slice(at+1).trim();
 }return fields;
}
function formula(text,values){
 if(!text.trim())return '';
 const tokens=text.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|[()+*/-]/g)||[];
 if(tokens.join('')!==text.replace(/\s/g,''))throw Error('Invalid formula.');
 let i=0;
 function atom(){const t=tokens[i++];if(t==='-')return -atom();if(t==='('){const v=sum();if(tokens[i++]!==')')throw Error('Missing ).');return v}
 if(/^\d/.test(t||''))return Number(t);if(!Object.hasOwn(values,t)||!Number.isFinite(Number(values[t])))throw Error('Unknown numeric field '+t);return Number(values[t])}
 function product(){let v=atom();while(['*','/'].includes(tokens[i])){const op=tokens[i++],b=atom();v=op==='*'?v*b:v/b}return v}
 function sum(){let v=product();while(['+','-'].includes(tokens[i])){const op=tokens[i++],b=product();v=op==='+'?v+b:v-b}return v}
 const v=sum();if(i!==tokens.length||!Number.isFinite(v))throw Error('Invalid arithmetic result.');return Math.round(v*100)/100;
}
function analysisRows(p){
 const slots=schedule(p.tasks,p.calendar);
 return applyIndicators(p,p.tasks.map(t=>({...customFields(p.custom),...customFields(t.custom),Links:t.deps.join(', '),External:t.external||'',Notes:t.notes||'',ID:t.id,Name:t.name,Resource:t.resource,Phase:t.phase,Days:t.days,Hours:hours(t),Cost:t.cost,Progress:t.progress,Start:date(slots.get(t.id).start),Finish:date(slots.get(t.id).end-1),Deadline:t.deadline||'',Status:deadlineStatus(t,slots.get(t.id))})));
}
function analysisView(){
 const p=db[idx];if(!p)return;
 const presets=p.savedViews||{},select=$('savedAnalysis');select.innerHTML='<option value="">Current configuration</option>'+Object.keys(presets).map(k=>'<option value="'+esc(k)+'">'+esc(k)+'</option>').join('');
 const sessionKey='analysis-'+idx,chosen=hubState[sessionKey];select.value=presets[chosen]?chosen:'';
 select.onchange=()=>{hubState[sessionKey]=select.value;analysisView()};
 const settings=presets[select.value]||p.analysis||{},data=settings.source==='portfolio'?db.flatMap((q,i)=>analysisRows(q).map(r=>({...r,Project:q.name,ProjectID:i+1}))):analysisRows(p),keys=[...new Set(data.flatMap(Object.keys))];
 const cols=(settings.cols||'ID,Name,Resource,Start,Finish,Status').split(',').map(x=>x.trim()).filter(Boolean),group=settings.group||'';
 const rows=data.filter(r=>Object.values(r).some(x=>String(x).toLowerCase().includes((settings.query||'').toLowerCase())));
 const groups=new Map();for(const r of rows){const k=String(r[group]??'');if(!groups.has(k))groups.set(k,[]);groups.get(k).push(r)}
 $('analysisRows').innerHTML=[...groups].map(([k,list])=>(group?'<h3>'+esc(group)+' · '+esc(k||'Unassigned')+' · '+num(list.reduce((s,r)=>s+r.Cost,0))+' planned cost</h3>':'')+grid([...cols,...(settings.expr?['Calculated']:[])],list.map(r=>{let calc='';try{calc=formula(settings.expr||'',r)}catch(e){calc=e.message}return [...cols.map(c=>r[c]),...(settings.expr?[calc]:[])]}))).join('');
 $('configureView').disabled=!edit;
 $('configureView').onclick=()=>popup('Configure shared analysis view',[field('title','Shared view name','text',chosen||'Task analysis','required maxlength=60'),field('cols','Columns (comma-separated)','text',cols.join(','),'required'),field('query','Filter by any displayed or source value','text',settings.query),field('expr','Calculation, e.g. Cost / Hours','text',settings.expr)],(v,next)=>{if(v.cols.split(',').some(x=>!keys.includes(x.trim())&&!(v.source==='portfolio'&&['Project','ProjectID'].includes(x.trim()))))throw Error('Available columns: '+keys.join(', '));if(['prototype','constructor','__proto__'].includes(v.title))throw Error('Choose another name.');next[idx].analysis=v;(next[idx].savedViews??={})[v.title]=v;hubState[sessionKey]=v.title},[['source','Scope',[['project','Current project'],['portfolio','All projects']],settings.source||'project'],['group','Group and total by',[['','None'],...keys.map(k=>[k,k])],group]]);
}
function resourceEditor(){
 const p=db[idx];popup('Resource details',[field('name','Resource name','text','','required maxlength=100'),field('role','Role / material unit'),field('rate','Cost per hour or material unit','number',0,'min=0 step=0.01'),field('overtime','Overtime rate','number',0,'min=0 step=0.01'),field('perUse','Cost per use','number',0,'min=0 step=0.01'),field('rates','Rate history: date|standard|overtime|use; …'),field('shiftExceptions','Shift date exceptions'),field('shiftHours','Working periods for shift scheduling'),field('leave','Vacation / leave dates or ranges'),field('workweek','Available weekdays (0=Sun … 6=Sat, comma-separated)'),field('capacity','Capacity in hours per working day','number',8,'min=0 max=24 step=0.25'),field('custom','Custom fields (Field=Value; ...)')],(v,next)=>{
   const name=v.name.trim();if(!name||name.includes(','))throw Error('Enter one name.');customFields(v.custom);listDates(v.leave);ratesFor(v,todayIso());
   const q=next[idx];const inheritedResource={...pool().get(resourceKey(name))};delete inheritedResource.accountSid;delete inheritedResource.resourceId;const localResource=q.roster?.find(r=>resourceKey(r.name)===resourceKey(name));q.roster=(q.roster||[]).filter(r=>resourceKey(r.name)!==resourceKey(name));q.roster.push({...inheritedResource,...localResource,...v,name,rate:+v.rate,capacity:+v.capacity});const latest=q.roster.at(-1);for(const other of next){if(other===q)continue;const member=other.roster?.find(r=>resourceKey(r.name)===resourceKey(name));if(member){const shared=structuredClone(latest);delete shared.resourceId;delete shared.accountSid;Object.assign(member,shared)}}
 },[['kind','Resource type',[['Work','Work'],['Material','Material'],['Cost','Cost resource'],['Budget','Budget resource']]],['generic','Generic role',[['No','Named resource'],['Yes','Generic resource']]]]);
 applyFieldControls(p,'resource');const input=$('form').elements.name;input.onchange=()=>{const r=(p.roster||[]).find(r=>resourceKey(r.name)===resourceKey(input.value));if(r)for(const key of ['role','rate','capacity','custom','kind','generic','shiftExceptions','shiftHours','workweek','leave','perUse','overtime','rates'])if(r[key]!=null)$('form').elements[key].value=r[key]};
}
function templateProject(source,name){
 const q=structuredClone(source);delete q.key;delete q.archived;q.name=name;if(q.boards)q.boards=q.boards.map(b=>BoardModel.template(b,b.name));
 for(const k of ['baselines','time','materials','master','register','templates','statusHistory','interims'])delete q[k];
 q.tasks.forEach(t=>{delete t.key;t.progress=0;t.external=''});return q;
}
function projectSettings(){
 const p=db[idx];popup('Project information',[field('name','Project name','text',p.name,'required maxlength=120'),field('finishTarget','Schedule backward from finish (optional)','date',p.finishTarget),field('priority','Project priority (0–1000)','number',p.priority??500,'min=0 max=1000'),field('statusDate','Status date','date',p.statusDate||todayIso(),'required'),field('custom','Custom fields (Field=Value; ...)','text',p.custom)],(v,next)=>{customFields(v.custom);const name=v.name.trim();if(!name)throw Error('Enter a project name.');Object.assign(next[idx],v,{name});hubState.day=v.statusDate},[['evMethod','Earned value method',[['progress','Percent complete'],['physical','Physical percent complete']],p.evMethod||'progress']]);applyFieldControls(p,'project');
}
async function excelDownload(){
 const p=db[idx],wb=new ExcelJS.Workbook(),ws=wb.addWorksheet('Tasks');
 const columns=['ID','Name','Phase','Resource','Start','Days','Hours','Links','Cost','Progress','Deadline','Inactive','Notes','Custom'];
 ws.addRow(columns);p.tasks.forEach(t=>ws.addRow([t.id,t.name,t.phase,t.resource,t.start,t.days,hours(t),t.deps.join(','),t.cost,t.progress,t.deadline,t.inactive?'Yes':'No',t.notes,t.custom]));
 const add=(name,header,rows)=>{const sheet=wb.addWorksheet(name);sheet.addRow(header);rows.forEach(r=>sheet.addRow(r))};
 add('Timesheets',['Date','Person','Task ID','Hours','Rate','Actual cost','Description'],(p.time||[]).map(e=>[e.date,e.person,e.task,e.hours,e.rate,e.hours*e.rate,e.note]));
 add('Portfolio',['Project','Budget','Planned cost','Actual labor cost'],db.map(q=>[q.name,q.budget,q.tasks.filter(t=>!t.inactive).reduce((s,t)=>s+t.cost,0),(q.time||[]).reduce((s,e)=>s+e.hours*e.rate,0)]));
 exportSheets(wb,p);wb.eachSheet(sh=>{sh.getRow(1).font={bold:true};sh.columns.forEach(c=>c.width=22);sh.views=[{state:'frozen',ySplit:1}]});
 const blob=new Blob([await wb.xlsx.writeBuffer()]);const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=p.name.replace(/[^\w -]/g,'_')+'.xlsx';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
}
async function excelImport(file){
 const wb=new ExcelJS.Workbook();await wb.xlsx.load(await file.arrayBuffer());
 const ws=wb.getWorksheet('Tasks')||wb.worksheets[0],head=ws.getRow(1).values.map(v=>String(v).trim());
 if(!head.includes('Name'))throw Error('Use a Tasks worksheet with a Name column. Export a workbook for the full layout.');
 const q={name:file.name.replace(/\.xlsx$/i,''),budget:0,tasks:[],calendar:{week:standardWeek,holidays:[]}},ids=new Set();
 ws.eachRow((row,i)=>{if(i===1)return;const v=Object.fromEntries(head.flatMap((k,j)=>k?[[k,row.getCell(j).value]]:[]));if(!v.Name)return;
 const iso=v=>v instanceof Date?v.toISOString().slice(0,10):String(v||'');
 const t={id:Number(v.ID||i-1),name:String(v.Name),start:iso(v.Start)||todayIso(),days:Number(v.Days??1),phase:String(v.Phase||''),resource:String(v.Resource||''),deps:String(v.Links||'').split(',').map(v=>v.trim()).filter(Boolean),cost:Number(v.Cost||0),progress:Number(v.Progress||0),deadline:iso(v.Deadline),inactive:String(v.Inactive).toLowerCase()==='yes',notes:String(v.Notes||''),custom:String(v.Custom||'')};
 if(v.Hours!=null)t.workHours=Number(v.Hours);
 if(!Number.isSafeInteger(t.id)||t.id<1||ids.has(t.id)||!Number.isInteger(t.days)||t.days<0||t.days>36500||!Number.isFinite(Date.parse(t.start))||!Number.isFinite(t.cost)||t.cost<0||!Number.isFinite(t.progress)||t.progress<0||t.progress>100||!Number.isFinite(hours(t))||hours(t)<0)throw Error('Invalid value in Excel row '+i);
 ids.add(t.id);customFields(t.custom);q.tasks.push(t)});
 importSheets(wb,q);schedule(q.tasks,q.calendar,[q]);dialog('Import '+q.tasks.length+' tasks from Excel',[field('name','New project name','text',q.name,'required')],(v,next)=>{q.name=v.name;next.push(q);idx=next.length-1});
}

function renderRuler(start,span,step,ticks,count,ruler=$('scale')){
 ruler.replaceChildren();
 if(!count||!span){ruler.textContent='Timeline';return}
 const upper=document.createElement('div'),lower=document.createElement('div');
 const daily=step===1&&activeMode==='gantt'&&$('zoom').value==='1';
 const years=span>730;
 for(let pos=start;pos<start+span;){
   const d=new Date(pos*day),year=d.getUTCFullYear(),month=d.getUTCMonth();
   const monday=pos-(d.getUTCDay()+6)%7;
   const boundary=daily?monday+7:years?Date.UTC(year+1,0,1)/day:Date.UTC(year,month+1,1)/day;
   const end=Math.min(start+span,boundary),cell=document.createElement('span');
   cell.textContent=cell.title=daily?date(monday):date(pos).slice(0,years?4:7);cell.style.flexBasis=((end-pos)/span*100)+'%';upper.append(cell);pos=end;
 }
 for(let i=0;i<ticks;i++){
   const pos=start+i*step,cell=document.createElement('span');const tick=new Date(pos*day);
   cell.textContent=date(pos);
   if(daily&&(tick.getUTCDay()===0||tick.getUTCDay()===6))cell.className='weekend';
   cell.title=date(pos);cell.style.flex='0 0 '+100*Math.min(step,start+span-pos)/span+'%';lower.append(cell);
 }
 ruler.append(upper,lower);
}
function setupWorkspace(){
 const picker=$('workspaceView'),buttons=new Map();
 for(const b of [...document.querySelectorAll('.viewbar [data-mode],nav [data-mode]')]){
   if(buttons.has(b.dataset.mode))continue;
   buttons.set(b.dataset.mode,b);picker.add(new Option(b.textContent.trim(),b.dataset.mode));
 }
 picker.value=activeMode;picker.onchange=()=>buttons.get(picker.value)?.click();
 $('rulerZoom').onchange=e=>{$('zoom').value=e.target.value;draw()};
 installGanttDivider($('paneDivider'),$('workspace'));
 syncGridScroll($('sheet'),$('chart'));
}
function installGanttDivider(divider,workspace){
 function setWidth(value,save){
   const width=Math.min(75,Math.max(25,Math.round(value)));
   document.documentElement.style.setProperty('--sheet-width',width+'%');
   for(const handle of document.querySelectorAll('#paneDivider,#overviewDivider')){
     handle.setAttribute('aria-valuenow',width);handle.setAttribute('aria-valuetext',width+' percent');
   }
   if(save)localStorage.setItem('county.sheetWidth',width);queueArrows();
 }
 setWidth(Number(localStorage.getItem('county.sheetWidth'))||52,false);
 divider.onpointerdown=e=>{if(e.button===0){e.preventDefault();divider.focus();divider.setPointerCapture(e.pointerId)}};
 divider.onpointermove=e=>{if(divider.hasPointerCapture(e.pointerId)){
   const box=workspace.getBoundingClientRect();setWidth((e.clientX-box.left)/box.width*100,false);
 }};
 divider.onlostpointercapture=()=>setWidth(+divider.getAttribute('aria-valuenow'),true);
 divider.ondblclick=()=>setWidth(52,true);
 divider.onkeydown=e=>{
   const width=+divider.getAttribute('aria-valuenow');
   const values={ArrowLeft:width-2,ArrowRight:width+2,Home:25,End:75};
   if(Object.hasOwn(values,e.key)){e.preventDefault();setWidth(values[e.key],true)}
 };
}
function draw(){window.dispatchEvent(new Event('county-workspace'));let p=db[idx],ts=p?.tasks||[],slots=schedule(ts,p?.calendar),snapshots=p?.baselines||[],choice=baselineChoice.get(idx)??(snapshots.length-1),baseline=snapshots[choice],showCritical=$('critical').checked,all=[...slots.values(),...Object.values(baseline?.tasks||{})],a=all.length?Math.min(...all.map(x=>x.start)):0,b=all.length?Math.max(...all.map(x=>x.end)):1,range=b-a;
 $('comparison').innerHTML='<option value="-1">No baseline</option>'+snapshots.map((b,i)=>'<option value="'+i+'">'+esc(b.name)+'</option>').join('');
 $('comparison').value=choice;
 $('capacityLevel').disabled=$('level').disabled=!edit||!p;setRibbonLabel($('capacityLevel'),p?.calendar?.capacityMode?'Clear capacity leveling':'Level by capacity');setRibbonLabel($('level'),p?.calendar?.level?'Resource leveling: on':'Resource leveling: off');$('calendar').disabled=!p||!edit;$('capture').disabled=!ts.length||!edit;
 $('projects').innerHTML=db.map((x,i)=>x.archived&&!standalone.archived&&i!==idx?'':'<option value="'+i+'">'+esc(x.name)+'</option>').join('');$('projects').value=idx;$('heading').textContent=p?.name||'Create your first project';$('newTask').disabled=$('budget').disabled=!edit||!p;$('newProject').disabled=!edit;
 document.getElementById('openPlan').disabled=!edit;document.getElementById('saveMPP').disabled=document.getElementById('saveXML').disabled=!p;let cost=0,people=new Map();$('rows').innerHTML=ts.map(t=>{let s=slots.get(t.id);if(!t.inactive)cost+=t.cost;let r=t.resource||'Unassigned';people.set(r,(people.get(r)||0)+t.days);
 const saved=baseline?.tasks[t.id];
 const key=standalone.projectKey(p,idx);
 const columns=[t.wbs||'',deadlineStatus(t,s),t.deadline||'—',t.cost.toLocaleString(),t.inactive?'—':s.slack,s.delay];
 if(baseline)columns.push(...(saved?[date(saved.start),date(saved.end-1),s.end-saved.end,saved.days,saved.cost,t.cost-saved.cost,saved.progress==null?'—':saved.progress+'%']:Array(7).fill('—')));
 return '<tr class="'+(showCritical&&!s.slack?'critical-row':'')+'"><td>'+t.id+'</td><td><button data-id="'+t.id+'">'+esc(t.name)+'</button></td><td>'+durationCell(t,key)+'</td><td>'+ganttDateCell(t,key,'start',s,true)+'</td><td>'+ganttDateCell(t,key,'finish',s,true)+'</td><td>'+predecessorCell(t,key)+'</td><td>'+assigneeCell(t,key)+'</td><td>'+progressCell(t,key)+'</td>'+columns.map(x=>'<td>'+esc(x)+'</td>').join('')+'</tr>'}).join('');
 $('head').innerHTML='<tr>'+['ID','Task name','Duration','Start','Finish','Predecessors','Assigned to','Complete','WBS','Status','Deadline','Cost','Slack (workdays)','Leveling delay',...(baseline?['Baseline start','Baseline finish','Finish variance (calendar days)','Baseline duration','Baseline cost','Cost variance','Baseline complete']:[])].map(x=>'<th>'+x+'</th>').join('')+'</tr>';
 let zoom=$('zoom').value,step,ticks,span;
 if(activeMode==='gantt'){
   const axis=ganttAxis(a,b,zoom);
   ({start:a,step,ticks,span}=axis);
 }else{
   step=zoom==='fit'?Math.max(1,Math.ceil(range/6)):Math.max(+zoom,Math.ceil(range/500));
   ticks=Math.max(1,Math.ceil(range/step));span=ticks*step;
 }
 setTodayMarker($('chartTable'),a,span);
 $('chartTable').style.minWidth=(zoom==='fit'?0:ticks*88)+'px';
 renderRuler(a,span,step,ticks,ts.length);
 $('rulerZoom').value=zoom;
 $('bars').innerHTML=ts.map(t=>{let slot=slots.get(t.id),saved=baseline?.tasks[t.id];const reference=saved?'<span class="reference" title="Baseline '+date(saved.start)+' to '+date(saved.end-1)+'" style="left:'+100*(saved.start-a)/span+'%;width:'+100*(saved.end-saved.start)/span+'%"></span>':'';return '<tr><td><div class="lane" style="--step:'+100*step/span+'%">'+reference+'<button class="bar '+(showCritical&&!slot.slack?'critical':'')+'" aria-label="'+esc(t.name)+'" title="'+esc(t.name)+'" data-id="'+t.id+'" style="border:0;padding:0;left:'+100*(slot.start-a)/span+'%;width:'+100*(slot.end-slot.start)/span+'%"><i style="width:'+t.progress+'%"></i></button></div></td></tr>'}).join('');
 $('stats').textContent=p?ts.length+' tasks   ·   '+projectCompletion(ts)+'% complete   ·   Planned cost '+cost.toLocaleString()+'   /   Budget '+p.budget.toLocaleString():'';$('resources').innerHTML=[...people].map(([r,d])=>'<tr><td>'+esc(r)+'</td><td>'+d+'</td></tr>').join('')||'<tr><td colspan="2">No assignments yet.</td></tr>';outline(p,ts,slots,a,span);extraViews(p,ts.filter(t=>!t.inactive),slots,cost);selection();scheduleHub();if(activeMode==='analysis')analysisView();reportsStandalone();paintTeam();layoutExtras(p,slots,a,span);prepareTaskSheet(p);
 const groupCell=$('bars').querySelector('.project-band td');
 if(groupCell)groupCell.innerHTML=projectBracket([...slots.values()],a,span);
 updatePlanStatus(p,ts,slots,a,span);taskAlert();quickAccess();companionView();$('organize').disabled=!edit||db.length<2;$('defineFields').disabled=$('resumeWork').disabled=!edit||!p;$('archiveProject').disabled=$('interimSave').disabled=$('bulkProgress').disabled=!edit||!p;$('archived').checked=standalone.archived;for(const id of ['shiftEditor','numberedBaseline','levelCommand','editLinks','fieldsProject','templateSave'])$(id).disabled=!p||!edit;$('templateNew').disabled=!edit||!db.some(q=>q.templates?.length);$('xlsxSave').disabled=!p;scopeControls()}
function ribbon(tab){for(const b of document.querySelectorAll('[data-tab]')){let on=b.dataset.tab===tab;b.setAttribute('aria-pressed',on);$('cmd-'+b.dataset.tab).hidden=!on}}
let arrowFrame;let activeMode='gantt',selected=null;
function view(mode){activeMode=mode;const formatTab=document.querySelector('[data-tab=format]');formatTab.hidden=!['gantt','timeline'].includes(mode);if(formatTab.hidden&&formatTab.getAttribute('aria-pressed')==='true')ribbon('view');$('projectSummary').hidden=!db[idx]?.tasks.some(t=>!t.inactive)||!$('projectRollup').checked||!['gantt','sheet'].includes(mode);reportsStandalone();paintTeam();document.body.dataset.currentMode=mode;scheduleHub();$('analysis').hidden=mode!=='analysis';if(mode==='analysis')analysisView();
 for(const b of document.querySelectorAll('[data-mode]'))b.setAttribute('aria-pressed',b.dataset.mode===mode);
 $('reportView').hidden=mode!=='report';$('usageView').hidden=mode!=='usage';$('workspace').hidden=!['gantt','sheet','timeline'].includes(mode);$('resourceView').hidden=mode!=='resource';$('sheet').hidden=mode==='timeline';$('chart').hidden=!['gantt','timeline'].includes(mode);queueArrows();$('workspaceView').value=mode;$('sheet').style.width=mode==='sheet'?'100%':'var(--sheet-width,52%)';$('paneDivider').hidden=mode!=='gantt';$('rulerControl').hidden=!['gantt','timeline'].includes(mode);$('zoom').disabled=!['gantt','timeline'].includes(mode);scopeControls();}
for(const b of document.querySelectorAll('[data-tab]'))b.onclick=()=>ribbon(b.dataset.tab);
for(const b of document.querySelectorAll('[data-mode]'))b.onclick=()=>{if(b.dataset.mode==='performance'&&db[idx]?.statusDate)hubState.day=db[idx].statusDate;if(['team','calendar','performance'].includes(b.dataset.mode)&&hubState.day===todayIso()&&b.dataset.mode==='calendar'&&scheduleScope('calendar')==='selected'){const starts=visibleSchedules('calendar').flatMap(p=>p.tasks.map(t=>p.slots.get(t.id).start));if(starts.length)hubState.day=date(starts.reduce((a,b)=>Math.min(a,b),Infinity))}view(b.dataset.mode)};
$('zoom').onchange=draw;$('bars').onclick=e=>{const row=e.target.closest('tr'),b=row?.querySelector('[data-id]');if(b){selected=+b.dataset.id;selection();if(e.target.closest('[data-id]'))task(selected)}};
ribbon('dashboard');view('gantt');
function acceptWorkspace(j){
 assignmentSyncOn=Boolean(j.assignmentSync);
 const previous=db[idx],key=previous&&standalone.projectKey(previous,idx);
 const prior=db.map((p,i)=>standalone.projectKey(p,i));db=j.projects;rev=j.revision;edit=j.edit;
 const moved=key?db.findIndex((p,i)=>standalone.projectKey(p,i)===key):-1;
 if(prior.some((k,i)=>!db[i]||standalone.projectKey(db[i],i)!==k)){baselineChoice.clear();folded.clear();selected=null}
 idx=moved>=0?moved:Math.min(idx,Math.max(0,db.length-1));
}
async function read(){let res=await fetch('data.aspx',{cache:'no-store'});if(!res.ok)throw Error('Access or connection error ('+res.status+').');let j=await res.json();acceptWorkspace(j);
 if($('who').textContent!==j.user){accountLegendHidden={gantt:new Set(),calendar:new Set(),planner:new Set()};accountScheduleView={}}
 $('who').textContent=j.user;
 try{await queueLegend(loadScheduleView)}catch{$('notice').textContent='Could not load your account schedule settings. Refresh to retry.'}
 try{await restoreLegend(j.user,j.projects)}catch{$('notice').textContent='Could not load your account legend. Refresh to retry.'}
 draw()}
function dialog(title,defs,fn){$('dlg').setAttribute('aria-labelledby','dt');$('dt').textContent=title;$('fields').innerHTML=defs.map(([k,label,type,v,attrs])=>'<label>'+label+'<input name="'+k+'" type="'+type+'" value="'+esc(v)+'" '+(attrs||'')+'></label>').join('');commit=fn;$('dlg').showModal()}
$('form').onsubmit=async e=>{e.preventDefault();if(busy||!edit)return;busy=true;let next=structuredClone(db),old=idx;try{commit(Object.fromEntries(new FormData(e.target)),next);ensureKeys(next);next.forEach(validateDefinitions);next.forEach(q=>schedule(q.tasks,q.calendar,next));let res=await countySave(next);if(res.status===409){const fields=[...new FormData(e.target)],title=$('dt').textContent;idx=old;$('dlg').close();await read();showCountyConflict(title,fields);return}if(!res.ok)throw Error('Save failed ('+res.status+').');$('dlg').close();await read();$('notice').textContent=assignmentMessage(res)}catch(err){idx=old;alert(err.message)}finally{busy=false}};
$('cancel').onclick=()=>$('dlg').close();$('newProject').onclick=()=>dialog('New project',[['name','Project name','text','','required maxlength=120']],(v,n)=>{n.push({name:v.name,budget:0,tasks:[],calendar:{week:standardWeek,holidays:[]}});idx=n.length-1});
$('budget').onclick=()=>dialog('Project budget',[['amount','Budget','number',db[idx].budget,'required min=0 step=0.01']],(v,n)=>n[idx].budget=+v.amount);
$('calendar').onclick=()=>{
 const c=db[idx].calendar||{week:fullWeek,holidays:[]};
 dialog('Project working calendar',[],(values,next)=>{
   const week=fullWeek.filter(i=>values['weekday'+i]);
   const holidays=values.holidays.trim().split(/[\s,]+/).filter(Boolean);
   for(const value of holidays){
     const stamp=Date.parse(value);
     if(!/^\d{4}-\d{2}-\d{2}$/.test(value)||!Number.isFinite(stamp)||date(stamp/day)!==value)
       throw Error('Use a valid YYYY-MM-DD for each holiday.');
   }
   const config={week,holidays:[...new Set(holidays)].sort()};
   config.level=!!c.level;config.capacityMode=!!c.capacityMode;schedule(next[idx].tasks,config);next[idx].calendar=config;
 });
 $('fields').innerHTML='<fieldset><legend>Working days</legend>'+fullWeek.map(i=>'<label class="check"><input type="checkbox" name="weekday'+i+'" '+(c.week.includes(i)?'checked':'')+'>'+weekNames[i]+'</label>').join('')+'</fieldset><label>Nonworking dates (YYYY-MM-DD, one per line)<textarea name="holidays" rows="4">'+esc(c.holidays.join('\n'))+'</textarea></label><small>Saving reschedules this project. Saved baselines keep their original dates.</small>';
};
$('capture').onclick=()=>dialog('Save baseline',[['name','Baseline name','text','Baseline '+((db[idx].baselines||[]).length+1),'required maxlength=120']],(values,next)=>{
 const project=next[idx],slots=schedule(project.tasks,project.calendar,next);
 const tasks=Object.fromEntries(project.tasks.map(t=>{const s=slots.get(t.id);return [t.id,{start:s.start,end:s.end,days:t.days,cost:t.cost,progress:t.progress,work:hours(t),inactive:!!t.inactive}]}));
 (project.baselines??=[]).push({name:values.name,created:new Date().toISOString(),tasks,budget:project.budget,calendar:structuredClone(project.calendar||{week:fullWeek,holidays:[]})});
 baselineChoice.delete(idx);
});
$('comparison').onchange=()=>{baselineChoice.set(idx,Number($('comparison').value));draw()};
$('critical').onchange=draw;

const folded = new Map();

function selection(){
 const ok=edit&&db[idx]?.tasks.some(t=>t.id===selected);
 $('assign').disabled=$('taskOps').disabled=$('editSelected').disabled=$('progressCmd').disabled=!ok;
 for(const body of [$('rows'),$('bars')])for(const row of body.rows){
   const b=row.querySelector('[data-id]');row.classList.toggle('selected',!!b&&Number(b.dataset.id)===selected);
 }
 renderTaskForm();
}
function extraViews(project,tasks,slots,cost){
 $('usageRows').innerHTML=tasks.map(t=>{
   const s=slots.get(t.id),names=namesFor(t);
   const assignments=names.length?names:['Unassigned'];
   return '<tr class="usageTask"><td>'+esc(t.name)+'</td><td>'+date(s.start)+'</td><td>'+date(s.end-1)+'</td><td>'+t.days+'</td></tr>'+assignments.map(r=>'<tr><td class="indent">'+esc(r)+'</td><td></td><td></td><td>'+(t.days/assignments.length).toLocaleString(undefined,{maximumFractionDigits:2})+'</td></tr>').join('');
 }).join('');
 const figures=[['Budget',project?.budget||0],['Planned cost',cost],['Budget remaining',(project?.budget||0)-cost],['Completed tasks',tasks.filter(t=>t.progress===100).length],['Milestones',tasks.filter(t=>!t.days).length]];
 $('metrics').innerHTML=figures.map(([k,v])=>'<div><small>'+k+'</small><strong>'+v.toLocaleString()+'</strong></div>').join('');
 $('criticalList').textContent=tasks.filter(t=>slots.get(t.id).slack===0).map(t=>t.name).join(' · ')||'None';
}
$('editSelected').onclick=()=>task(selected);
$('progressCmd').onclick=()=>{
 const t=db[idx].tasks.find(t=>t.id===selected);
 dialog('Progress for '+t.name,[['progress','Complete (%)','number',t.progress,'required min=0 max=100']],(v,next)=>{next[idx].tasks.find(item=>item.id===t.id).progress=Number(v.progress)});
};
$('printReport').onclick=()=>{view('report');window.print()};
$('level').onclick=()=>{
 const project=db[idx],enable=!project.calendar?.level,config={week:fullWeek,holidays:[],...project.calendar,capacityMode:false,level:enable};
 const before=schedule(project.tasks,project.calendar),after=schedule(project.tasks,config);
 const moved=project.tasks.filter(t=>before.get(t.id).start!==after.get(t.id).start).length;
 dialog(enable?'Enable resource leveling':'Clear resource leveling',[],(_,next)=>{next[idx].calendar=config});
 $('fields').textContent=(enable?'Schedule each named person on one task at a time, in dependency and task order. ':'Restore dependency-only scheduling. ')+moved+' task start dates will change.';
};
const mspNS='http://schemas.microsoft.com/project';
const types=['FF','FS','SF','SS'];
function exportPlan(p){
 const slots=schedule(p.tasks,p.calendar),cal=p.calendar||{week:fullWeek,holidays:[]};
 const element=(name,value)=>'<'+name+'>'+esc(value)+'</'+name+'>';
 const fields=obj=>Object.entries(obj).map(([k,v])=>element(k,v)).join('');
 const root={children:new Map(),tasks:[]},resources=new Map(),assignments=[];
 for(const t of p.tasks){
   let parent=root;
   for(const name of (t.phase||'').split(' / ').filter(Boolean)){
     if(!parent.children.has(name))parent.children.set(name,{children:new Map(),tasks:[]});
     parent=parent.children.get(name);
   }
   parent.tasks.push(t);
 }
 let seq=0,uid=Math.max(0,...p.tasks.map(t=>t.id)),rows=[];
 function walk(node,level){
   for(const t of node.tasks){
     const s=slots.get(t.id),names=namesFor(t);
     for(const name of names){
       if(!resources.has(name))resources.set(name,resources.size+1);
       assignments.push('<Assignment>'+fields({UID:assignments.length+1,TaskUID:t.id,ResourceUID:resources.get(name),Units:assignmentShare(t,name,names.length)})+'</Assignment>');
     }
     const links=t.deps.map(raw=>{const l=parseLink(raw);return '<PredecessorLink>'+fields({PredecessorUID:l.id,Type:types.indexOf(l.type),LinkLag:l.lag*(p.shiftPlan?.nominal||8)*600,LagFormat:7})+'</PredecessorLink>'}).join('');
     rows.push('<Task>'+fields({UID:t.id,ID:++seq,Name:t.name,OutlineLevel:level,Start:s.startMinute!=null?clockText(s.startMinute).replace(' ','T')+':00':date(s.start)+'T08:00:00',Finish:s.finishMinute!=null?clockText(s.finishMinute).replace(' ','T')+':00':date(s.end-1)+(t.days?'T17:00:00':'T08:00:00'),Duration:'PT'+(s.duration!=null?s.duration:t.days*480)+'M0S',Work:'PT'+Math.round(hours(t)*60)+'M0S',PhysicalPercentComplete:t.physical||0,Active:t.inactive?0:1,...(t.deadline?{Deadline:t.deadline+'T17:00:00'}:{}),DurationFormat:7,...(p.shiftPlan?{CalendarUID:p.tasks.indexOf(t)+2}:{}),Milestone:t.days?0:1,Summary:0,PercentComplete:t.progress,FixedCost:t.cost,ConstraintType:4,ConstraintDate:date(s.start)+'T08:00:00',Notes:t.notes||''})+links+'</Task>');
   }
   for(const [name,child] of node.children){
     rows.push('<Task>'+fields({UID:++uid,ID:++seq,Name:name,OutlineLevel:level,Summary:1})+'</Task>');walk(child,level+1);
   }
 }
 walk(root,1);
 const times='<WorkingTimes><WorkingTime><FromTime>08:00:00</FromTime><ToTime>12:00:00</ToTime></WorkingTime><WorkingTime><FromTime>13:00:00</FromTime><ToTime>17:00:00</ToTime></WorkingTime></WorkingTimes>';
 const weekdays=fullWeek.map(i=>'<WeekDay>'+fields({DayType:i+1,DayWorking:cal.week.includes(i)?1:0})+(cal.week.includes(i)?times:'')+'</WeekDay>').join('');
 const exceptions=(cal.holidays||[]).map(h=>'<Exception><EnteredByOccurrences>0</EnteredByOccurrences><TimePeriod>'+fields({FromDate:h+'T00:00:00',ToDate:h+'T23:59:00'})+'</TimePeriod><Occurrences>1</Occurrences><Name>Nonworking date</Name><Type>1</Type><DayWorking>0</DayWorking></Exception>').join('');
 return '<?xml version="1.0" encoding="UTF-8"?><Project xmlns="'+mspNS+'">'+fields({SaveVersion:14,Name:p.name,ScheduleFromStart:1,StartDate:(slots.size?date(Math.min(...[...slots.values()].map(s=>s.start))):new Date().toISOString().slice(0,10))+'T08:00:00',CalendarUID:1,MinutesPerDay:(p.shiftPlan?.nominal||8)*60,MinutesPerWeek:(p.shiftPlan?.nominal||8)*60*(p.shiftPlan?.allDays?7:cal.week.length)})+(p.shiftPlan?xmlWorkingCalendars(p):'<Calendars><Calendar>'+fields({UID:1,Name:'Meridian calendar',IsBaseCalendar:1,BaseCalendarUID:-1})+'<WeekDays>'+weekdays+'</WeekDays><Exceptions>'+exceptions+'</Exceptions></Calendar></Calendars>')+'<Tasks>'+rows.join('')+'</Tasks><Resources>'+[...resources].map(([name,id])=>'<Resource>'+fields({UID:id,ID:id,Name:name,Type:1})+'</Resource>').join('')+'</Resources><Assignments>'+assignments.join('')+'</Assignments></Project>';
}
function importPlan(xml){
 const root=new DOMParser().parseFromString(xml,'application/xml').documentElement;
 if(root.localName!=='Project'||root.namespaceURI!==mspNS)throw Error('Expected a Microsoft Project XML document.');
 const val=(node,key,otherwise='')=>node?.querySelector(':scope > '+key)?.textContent??otherwise;
 const minutes=Number(val(root,'MinutesPerDay',480));
 if(!(minutes>0))throw Error('Invalid project working day.');
 const p={name:val(root,'Name','Imported project'),budget:0,tasks:[],calendar:{week:standardWeek,holidays:[]}};
 const cal=[...root.querySelectorAll('Calendars > Calendar')].find(c=>val(c,'UID')===val(root,'CalendarUID'));
 const clockMode=val(cal,'Name')==='Meridian clock';if(clockMode)p.shiftPlan={...readClockCalendar(cal),nominal:minutes/60,periods:'08:00-12:00,13:00-17:00'};
 if(cal){
   const days=[...cal.querySelectorAll('WeekDays > WeekDay')].filter(d=>val(d,'DayWorking')==='1').map(d=>Number(val(d,'DayType'))-1).filter(d=>fullWeek.includes(d));
   if(days.length)p.calendar.week=days;
   for(const e of cal.querySelectorAll('Exceptions > Exception')){
     const lo=e.querySelector('FromDate')?.textContent.slice(0,10),hi=e.querySelector('ToDate')?.textContent.slice(0,10);
     if(lo&&lo===hi&&val(e,'DayWorking')==='0')p.calendar.holidays.push(lo);
   }
 }
 const names=new Map([...root.querySelectorAll('Resources > Resource')].map(r=>[val(r,'UID'),val(r,'Name')]));
 const assignments=new Map();
 for(const a of root.querySelectorAll('Assignments > Assignment')){
   const id=val(a,'TaskUID'),name=names.get(val(a,'ResourceUID'));
   if(name){if(!assignments.has(id))assignments.set(id,new Set());assignments.get(id).add(name)}
 }
 const outline=[],ids=new Set();
 for(const node of root.querySelectorAll('Tasks > Task')){
   const uid=val(node,'UID'),id=Number(uid),level=Number(val(node,'OutlineLevel',1)),name=val(node,'Name');
   if(!id||!name)continue;
   if(!Number.isSafeInteger(id)||id<=0||ids.has(id)||!Number.isInteger(level)||level<1||level>100)throw Error('Invalid task identifier or outline.');
   ids.add(id);outline.length=Math.min(outline.length,level-1);
   if(val(node,'Summary')==='1'){outline[level-1]=name;continue}
   const duration=/^P(?:(\d+)D)?(?:T(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(val(node,'Duration','PT0H'));
   if(!duration)throw Error('Unsupported duration on '+name);
   const durationMinutes=Number(duration[1]||0)*1440+Number(duration[2]||0)*60+Number(duration[3]||0)+Number(duration[4]||0)/60;const days=Math.ceil(durationMinutes/minutes);
   const deps=[...node.querySelectorAll('PredecessorLink')].map(l=>{
     const type=types[Number(val(l,'Type',1))],lag=Number(val(l,'LinkLag',0))/(10*minutes);
     if(!type||!Number.isInteger(lag)||val(l,'CrossProject')==='1')throw Error('External links and fractional-day lags need conversion on '+name);
     return val(l,'PredecessorUID')+type+(lag>0?'+'+lag:lag||'');
   });
   const start=val(node,'Start').slice(0,10);
   if(!Number.isFinite(Date.parse(start))||days>36500)throw Error('Unsupported dates on '+name);
   const clock=clockMode?readClockCalendar([...root.querySelectorAll('Calendars > Calendar')].find(c=>val(c,'UID')===val(node,'CalendarUID'))):null;
   const xmlStart=val(node,'Start').slice(11,16).split(':').map(Number);
   const work=/^PT(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(val(node,'Work'));
   p.tasks.push({id,name,...(clockMode?{weekPeriods:clock?.weekPeriods,shiftExceptions:clock?.exceptions,clockStart:(xmlStart[0]||0)*60+(xmlStart[1]||0),shiftDuration:durationMinutes/60}:{}),...(work?{workHours:Number(work[1]||0)+Number(work[2]||0)/60+Number(work[3]||0)/3600}:{}),deadline:val(node,'Deadline').slice(0,10),physical:Number(val(node,'PhysicalPercentComplete',0)),inactive:val(node,'Active','1')==='0',phase:outline.filter(Boolean).join(' / '),resource:[...(assignments.get(uid)||[])].join(', '),start,days,deps,progress:Number(val(node,'PercentComplete',0)),cost:Number(val(node,'Cost',val(node,'FixedCost',0))),notes:val(node,'Notes')});
 }
 schedule(p.tasks,p.calendar,[p]);return p;
}
async function convertFile(blob,mode){
 const response=await fetch(mode==='open'?'open-mpp.aspx':'convert.aspx?mode=save',{method:'POST',headers:{'X-Meridian':'convert','Content-Type':'application/octet-stream'},body:blob});
 if(!response.ok&&mode==='open'){
     const reasons={403:'Opening .mpp files needs an Editor, Manager or Administrator account.',413:'MPP files must be under 3 MB.',415:'This file is not a supported binary MPP.',422:'The reader could not open this schedule. Protected or unsupported files may fail.',429:'Two other imports are running. Please try again shortly.',503:'The optional MPP reader is not installed on the server. Ask your administrator (see mpp-reader in the installation package).'};
     throw Error(reasons[response.status]||'Server import failed ('+response.status+').');
   }
   if(!response.ok)throw Error(response.status===503||response.status===501?'Saving .mpp files is not available. Save as XML and open that file in Microsoft Project.':'File conversion failed ('+response.status+'). Check the file format and 3 MB limit.');
 return response.blob();
}
$('importFile').onchange=async e=>{
 const f=e.target.files[0];e.target.value='';if(!f)return;
 try{
   if(f.size>3000000)throw Error('Choose a file smaller than 3 MB.');
   if(/\.xlsx$/i.test(f.name)){await excelImport(f);return}const blob=/\.mpp$/i.test(f.name)?await convertFile(f,'open'):f;
   const p=importPlan(await blob.text());if(/\.mpp$/i.test(f.name))p.name=f.name.replace(/\.mpp$/i,'');
   dialog('Import schedule as a new project',[['name','Project name','text',p.name,'required maxlength=120']],(v,next)=>{p.name=v.name;next.push(p);idx=next.length-1});
   $('fields').insertAdjacentHTML('beforeend','<small>'+p.tasks.length+' tasks. Import retains whole-day schedule fields. Baselines, custom fields, rates and advanced calendars are omitted.</small>');
 }catch(err){alert(err.message)}
};
$('openPlan').onclick=()=>$('importFile').click();
async function downloadPlan(format){
 try{
   const p=db[idx];if(!p)return;
   let file=new Blob([exportPlan(p)],{type:'application/xml'});
   if(format==='mpp')file=await convertFile(file,'save');
   const a=document.createElement('a');a.href=URL.createObjectURL(file);a.download=p.name.replace(/[^\w -]/g,'_')+'.'+format;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
 }catch(err){alert(err.message)}
}
$('saveMPP').onclick=()=>downloadPlan('mpp');$('saveXML').onclick=()=>downloadPlan('xml');

function namesFor(task){
 return [...new Set((task.resource||'').split(',').map(n=>n.trim()).filter(Boolean))];
}
function resourceSheet(project,tasks,slots){
 const roster=new Map((project?.roster||[]).map(r=>[r.name,{...r,jobs:[],work:0}]));
 for(const task of tasks){
   const names=namesFor(task).filter(n=>roster.get(n)?.kind!=='Material');
   for(const name of names){
     if(!roster.has(name))roster.set(name,{name,role:'',jobs:[],work:0});
     const row=roster.get(name);row.jobs.push(task);row.work+=task.days*assignmentShare(task,name,names.length);
   }
 }
 $('resources').innerHTML=[...roster.values()].map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.role||'—')+'</td><td>'+r.work.toLocaleString(undefined,{maximumFractionDigits:2})+'</td><td>'+r.jobs.map(t=>'<button data-id="'+t.id+'">'+esc(t.name)+'</button>').join(', ')+'</td></tr>').join('')||'<tr><td colspan="4">No resources yet.</td></tr>';
}
function outline(project,tasks,slots,a,span){
 const groups=new Map();
 const closed=folded.get(idx)||new Set();folded.set(idx,closed);
 const sheets=[...$('rows').rows],charts=[...$('bars').rows];
 tasks.forEach((task,i)=>{
   const filter=$('filter').value;
   if((filter==='open'&&task.progress===100)||(filter==='critical'&&slots.get(task.id).slack!==0)||(filter==='milestone'&&task.days!==0)){sheets[i].remove();charts[i].remove();return;}
   const phase=(task.phase||'').trim();
   const parts=phase.split(/\s+\/\s+/).filter(Boolean);
   for(let depth=1;depth<=parts.length;depth++){
     const prefix=parts.slice(0,depth).join(' / ');if(!groups.has(prefix))groups.set(prefix,[]);
   }
   sheets[i].cells[1].style.paddingLeft=(8+Math.min(parts.length,12)*12)+'px';
   const path=parts.join(' / ');
   if(!groups.has(path))groups.set(path,[]);
   groups.get(path).push({task,left:sheets[i],right:charts[i]});
   const bar=charts[i].querySelector('.bar');
   if(task.inactive){bar.hidden=true;sheets[i].classList.add('inactive')}if(!task.days){
     bar.classList.add('diamond');
     const caption=document.createElement('span');caption.className='milestone-date';
     caption.style.left=bar.style.left;caption.textContent=date(slots.get(task.id).start);bar.parentElement.append(caption);
   }
   bar.title=task.name+' · '+(task.resource||'Unassigned');const title=document.createElement('span');title.className='timelineTitle';title.textContent=task.name;bar.append(title);
   if(task.resource){
     let label=document.createElement('span');label.className='assignee';label.textContent=task.resource;
     label.style.left='min('+100*(slots.get(task.id).end-a)/span+'%, calc(100% - 60px))';
     bar.parentElement.append(label);
   }
 });
 const timeline=$('phases');timeline.replaceChildren();
 for(const [phase,items] of [...groups].sort(([a],[b])=>a.localeCompare(b,'en',{numeric:true}))){
   const parts=phase.split(' / '),depth=parts.length-1;
   const ancestorClosed=parts.some((_,i)=>i>0&&closed.has(parts.slice(0,i).join(' / ')));
   const sort=$('sort').value;
   items.sort(({task:a},{task:b})=>sort==='resource'?(a.resource||'').localeCompare(b.resource||''):sort==='name'?a.name.localeCompare(b.name):sort==='start'?slots.get(a.id).start-slots.get(b.id).start:a.id-b.id);
   if(phase){
     const family=[...groups].filter(([key])=>key===phase||key.startsWith(phase+' / ')).flatMap(([,rows])=>rows);
     const starts=family.map(i=>slots.get(i.task.id).start),ends=family.map(i=>slots.get(i.task.id).end);
     const begin=Math.min(...starts),end=Math.max(...ends);
     const left=document.createElement('tr'),right=document.createElement('tr');
     left.className=right.className='phaseRow';
     left.insertCell();
     const cell=left.insertCell();
     const calendar=workingCalendar(project.calendar);
     const finish=Math.max(...family.map(({task})=>{const slot=slots.get(task.id);return task.days?slot.end:slot.start}));
     const duration=left.insertCell();
     duration.textContent=durationText(calendar.before(finish)-calendar.before(begin),'day');
     duration.title='Phase span in project working days';
     left.insertCell().colSpan=$('head').rows[0].cells.length-3;
     const toggle=document.createElement('button');
     const togglePhase=()=>{if(closed.has(phase))closed.delete(phase);else closed.add(phase);draw()};
     toggle.textContent=(closed.has(phase)?'▸ ':'▾ ')+parts.at(-1)+'  ·  '+family.length+' tasks';
     toggle.setAttribute('aria-expanded',!closed.has(phase));toggle.onclick=togglePhase;cell.append(toggle);cell.style.paddingLeft=(8+depth*16)+'px';left.hidden=right.hidden=ancestorClosed;
     right.insertCell().innerHTML='<div class="lane"><span class="summaryBar" style="left:'+100*(begin-a)/span+'%;width:'+100*(end-begin)/span+'%"></span></div>';
     $('rows').append(left);$('bars').append(right);
     const track=document.createElement('div');track.className='phaseTrack';
     const band=document.createElement('button');band.className='phaseBand';band.textContent=phase;band.title=phase+' · '+date(begin)+' — '+date(end-1);
     band.style.left=100*(begin-a)/span+'%';band.style.width=100*(end-begin)/span+'%';band.onclick=togglePhase;
     track.append(band);if(!depth)timeline.append(track);
   }
   for(const {left,right} of items){left.hidden=right.hidden=ancestorClosed||(!!phase&&closed.has(phase));$('rows').append(left);$('bars').append(right);}
 }
 $('phaseOverview').hidden=!timeline.children.length||!$('timelineToggle').checked;
 $('milestone').disabled=$('newTask').disabled;$('addResource').disabled=!edit||!project;
 resourceSheet(project,tasks.filter(t=>!t.inactive),slots);drawLanes(project,slots,a,span);
 queueArrows();
}
function queueArrows(){cancelAnimationFrame(arrowFrame);arrowFrame=requestAnimationFrame(drawArrows)}
function updatePlanStatus(p,tasks,slots,start,span){
 const active=tasks.filter(t=>!t.inactive), periods=active.map(t=>slots.get(t.id));
 const summary=$('projectSummary'), status=$('planStatus'), mode=localStorage.getItem('meridian.status')||'full';
 $('statusLayout').value=mode;status.hidden=mode==='off';status.textContent=[mode==='full'&&p?p.name:'',mode==='full'?active.length+' active tasks':'',edit?'Can edit plans':'View plans'].filter(Boolean).join(' | ');
 summary.hidden=!p||!periods.length||!$('projectRollup').checked||!['gantt','sheet'].includes(activeMode);
 if(p&&periods.length){
 summary.textContent='Project summary · '+p.name+' · '+date(Math.min(...periods.map(s=>s.start)))+' to '+date(Math.max(...periods.map(s=>s.end))-1)+' · '+projectCompletion(active)+'% complete · Planned task cost '+active.reduce((n,t)=>n+t.cost,0).toLocaleString();}
 const chart=$('chartTable');chart.dataset.start=start;chart.dataset.span=span;
}
$('projectRollup').onchange=draw;$('statusLayout').onchange=e=>{localStorage.setItem('meridian.status',e.target.value);draw()};$('plotProgress').onchange=queueArrows;
function drawGanttLinks(svg,table,combined){
 svg.setAttribute('width',table.offsetWidth);svg.setAttribute('height',table.offsetHeight);
 if(!$('linkToggle').checked||!table.offsetWidth)return;
 const origin=table.getBoundingClientRect(),rects=new Map(),visible=new Set();
 const key=(owner,id)=>JSON.stringify([owner,id]);
 for(const bar of table.querySelectorAll(combined?'.multi-bar':'.bar')){
   if(!bar.offsetWidth)continue;
   const owner=combined?bar.dataset.owner:standalone.projectKey(db[idx],idx);
   const id=Number(combined?bar.dataset.inspect:bar.dataset.id);
   rects.set(key(owner,id),bar.getBoundingClientRect());visible.add(owner);
 }
 const ns=svg.namespaceURI,markerId=svg.id+'-arrow';
 const defs=document.createElementNS(ns,'defs'),marker=document.createElementNS(ns,'marker');
 marker.id=markerId;marker.setAttribute('viewBox','0 0 5 6');marker.setAttribute('markerWidth','5');marker.setAttribute('markerHeight','6');
 marker.setAttribute('refX','5');marker.setAttribute('refY','3');marker.setAttribute('orient','auto');
 const head=document.createElementNS(ns,'polygon');head.setAttribute('points','0,0 5,3 0,6');marker.append(head);defs.append(marker);svg.prepend(defs);
 function connect(source,dest,type){
   if(!source)return;
   const right=type[0]==='F',intoStart=type[1]==='S';
   const x=(right?source.right:source.left)-origin.left,end=(intoStart?dest.left:dest.right)-origin.left;
   const y=(source.top+source.bottom)/2-origin.top,ey=(dest.top+dest.bottom)/2-origin.top;
   const bend=x+(right?6:-6),approach=end+(intoStart?-7:7),mid=y+Math.sign(ey-y)*12;
   const path=document.createElementNS(ns,'path');path.classList.add('gantt-link');path.dataset.type=type;
   const clear=right===intoStart&&(right?bend<=approach:bend>=approach);
   path.setAttribute('d',clear?'M'+x+' '+y+' H'+approach+' V'+ey+' H'+end:
     'M'+x+' '+y+' H'+bend+' V'+mid+' H'+approach+' V'+ey+' H'+end);
   // At a timescale boundary the usual horizontal arrowhead would be clipped.
   if(approach<1||approach>table.offsetWidth-1){
     const dir=Math.sign(ey-y)||1,tx=(dest.left+dest.right)/2-origin.left;
     const localX=intoStart?Math.min(end+4,tx):Math.max(end-4,tx);
     const ty=(dir>0?dest.top:dest.bottom)-origin.top;
     path.setAttribute('d','M'+x+' '+y+' V'+mid+' H'+localX+' V'+ty);
   }
   path.setAttribute('marker-end','url(#'+markerId+')');svg.append(path);
 }
 for(const [i,p] of db.entries()){
   const owner=standalone.projectKey(p,i);if(!visible.has(owner))continue;
   for(const task of p.tasks){
     const dest=rects.get(key(owner,task.id));if(!dest)continue;
     for(const raw of task.deps){const link=parseLink(raw);connect(rects.get(key(owner,link.id)),dest,link.type)}
     if(combined)for(const raw of String(task.external||'').split(',').filter(v=>v.trim())){
       const [number,spec]=raw.trim().split('#'),n=Number(number)-1;
       if(!db[n]||!spec)continue;
       const link=parseLink(spec);connect(rects.get(key(standalone.projectKey(db[n],n),link.id)),dest,link.type);
     }
   }
 }
}
function drawArrows(){
 if(activeMode==='gantt'&&$('overviewLinks')&&!$('multiGantt').hidden){
   const table=$('overviewChart').querySelector('table'),svg=$('overviewLinks');svg.replaceChildren();
   drawGanttLinks(svg,table,true);
 }
 const svg=$('links'),table=$('chartTable');svg.replaceChildren();
 if(!table.offsetWidth)return;
 if(activeMode==='gantt'&&!$('plotProgress').checked){drawGanttLinks(svg,table,false);return}
 const origin=table.getBoundingClientRect(),bars=new Map();
 for(const button of table.querySelectorAll('.bar')){
   if(button.offsetWidth)bars.set(+button.dataset.id,button.getBoundingClientRect());
 }
 svg.setAttribute('width',table.offsetWidth);svg.setAttribute('height',table.offsetHeight);
 if($('plotProgress').checked && bars.size){
   const p=db[idx],asOf=Date.parse(p.statusDate||todayIso())/day+1,points=[];
   const lane=table.querySelector('.lane')?.getBoundingClientRect();
   if(lane&&+table.dataset.span>0){
     const cutoff=lane.left-origin.left+lane.width*Math.max(0,Math.min(1,(asOf-table.dataset.start)/table.dataset.span));
     for(const [id,rect] of bars){const t=p.tasks.find(t=>t.id===id);if(!t||t.inactive)continue;
       const y=(rect.top+rect.bottom)/2-origin.top,actual=rect.left-origin.left+rect.width*t.progress/100;
       const x=(rect.right-origin.left<=cutoff&&t.progress>=100)||(rect.left-origin.left>=cutoff&&t.progress===0)?cutoff:actual;
       points.push(cutoff+','+(y-8),x+','+y,cutoff+','+(y+8));}
     const line=document.createElementNS('http://www.w3.org/2000/svg','polyline');
     line.setAttribute('points',points.join(' '));line.style.cssText='fill:none;stroke:#ad3a5a;stroke-width:2';svg.append(line);
   }
 }
 if(activeMode==='gantt'){drawGanttLinks(svg,table,false);return}
 if(!$('linkToggle').checked)return;
 for(const task of db[idx]?.tasks||[]){
   const dest=bars.get(task.id);if(!dest)continue;
   for(const raw of task.deps){
     const link=parseLink(raw);const src=bars.get(link.id);if(!src)continue;
     const x=(link.type[0]==='F'?src.right:src.left)-origin.left,y=(src.top+src.bottom)/2-origin.top;
     const end=(link.type[1]==='F'?dest.right:dest.left)-origin.left,ey=(dest.top+dest.bottom)/2-origin.top,elbow=Math.max(2,end-6);
     const mid=y+(ey>y?13:-13);
     const line=document.createElementNS('http://www.w3.org/2000/svg','path');
     line.setAttribute('d','M'+x+' '+y+' V'+mid+' H'+elbow+' V'+ey+' H'+end+' m-4 -3 l4 3 -4 3');
     svg.append(line);
   }
 }
}
$('addResource').onclick=()=>dialog('Resource sheet entry',[['name','Resource name','text','','required maxlength=100'],['role','Role','text','','maxlength=100']],(v,next)=>{
 const name=v.name.trim();
 if(!name||name.includes(','))throw Error('Enter one resource name without commas.');
 const p=next[idx];p.roster=(p.roster||[]).filter(r=>r.name!==name);p.roster.push({name,role:v.role.trim()});
});
$('resources').onclick=e=>{if(e.target.dataset.id)task(+e.target.dataset.id)};
$('milestone').onclick=()=>task(null,true);
$('filter').onchange=$('sort').onchange=$('timelineToggle').onchange=draw;$('linkToggle').onchange=queueArrows;
const overviewResize=new ResizeObserver(queueArrows);
new ResizeObserver(queueArrows).observe($('chartTable'));

function task(id,milestone=false){if(!edit)return;if(id){selected=id;selection()}let t=db[idx].tasks.find(x=>x.id===id)||{};dialog(id?'Edit task #'+id:(milestone?'Add milestone':'Add task'),[['name','Task name','text',t.name||'','required maxlength=200'],['phase','Outline path (e.g. Design / Electrical)','text',t.phase||'','maxlength=120'],['resource','Assigned to (comma-separated names)','text',t.resource||'','maxlength=100'],['start','Earliest start','date',t.start||new Date().toISOString().slice(0,10),'required min=1900-01-01 max=9999-12-31'],['days','Working days (0 for milestone)','number',t.days??(milestone?0:1),'required min=0 max=36500'],['deps','Links: 2FS+3, 4SS-1 (working days)','text',(t.deps||[]).join(', ')],['progress','Complete (%)','number',t.progress||0,'required min=0 max=100'],['physical','Physical completion (%)','number',t.physical??0,'required min=0 max=100'],['actualStart','Actual start','date',t.actualStart||''],['actualFinish','Actual finish','date',t.actualFinish||''],['cost','Planned cost','number',t.cost||0,'required min=0 step=0.01'],['forecastCost','Remaining cost override (blank to estimate)','number',t.forecastCost??'','min=0 step=0.01'],['deadline','Deadline (optional)','date',t.deadline||''],['targetFinish','Optional finish date (sets duration from earliest start)','date',''],['wbs','Custom WBS code','text',t.wbs||''],['priority','Leveling priority (0–1000)','number',t.priority??0,'min=0 max=1000'],['workweek','Task working weekdays (0=Sun … 6=Sat)','text',t.workweek||''],['pauses','Split / pause dates (YYYY-MM-DD or from..to)','text',t.pauses||''],['constraintDate','Constraint date','date',t.constraintDate||''],['actualWork','Actual hours override (blank uses timesheets)','number',t.actualWork??'','min=0 step=0.01'],['remainingWork','Remaining work hours','number',t.remainingWork??'','min=0 step=0.01'],['actualDays','Actual duration (workdays)','number',t.actualDays??'','min=0 step=0.01'],['remainingDays','Remaining duration (workdays)','number',t.remainingDays??'','min=0 step=0.01'],['hyperlink','Task link (https://…)','url',t.hyperlink||''],['external','External predecessors: project#task, comma separated','text',t.external||''],['workHours','Planned effort in hours (optional)','number',t.workHours??'','min=0 step=0.01'],['custom','Custom fields (Field=Value; ...)','text',t.custom||''],['notes','Task notes','text',t.notes||'','maxlength=2000']],(v,n)=>{let ts=n[idx].tasks,obj={...t,...v,manual:v.manual==='on',asLate:v.asLate==='on',elapsed:v.elapsed==='on',pinned:v.pinned==='on',id:id||Math.max(n[idx].lastTaskID||0,0,...ts.map(x=>x.id))+1,inactive:v.inactive==='on',workHours:v.workHours===''?undefined:+v.workHours,days:+v.days,progress:+v.progress,cost:+v.cost,deps:v.deps.trim()?v.deps.split(',').map(x=>{parseLink(x);return x.trim().toUpperCase()}):[]};if(v.hyperlink&&!/^https?:\/\//i.test(v.hyperlink))throw Error('Use an HTTP or HTTPS link.');if(v.actualFinish&&(!v.actualStart||v.actualStart>v.actualFinish))throw Error('Actual finish requires an actual start on or before it.');if(id)ts[ts.findIndex(x=>x.id===id)]=obj;else ts.push(obj);if(v.targetFinish){const cal=workingCalendar(n[idx].calendar),duration=cal.before(Date.parse(v.targetFinish)/day+1)-cal.before(Date.parse(v.start)/day);if(duration<1||duration>36500)throw Error('Enter a finish on or after a working start date.');obj.days=duration}delete obj.targetFinish;
   const workers=namesFor(obj).map(n=>pool().get(resourceKey(n))||{capacity:8,rate:0}).filter(r=>r.kind!=='Material');
   if(obj.shiftDuration!=null&&+v.days!==t.days)delete obj.shiftDuration;if(v.effortDriven==='on'){delete obj.shiftDuration;if(!workers.length||!(obj.workHours>0))throw Error('Enter planned effort and assign at least one work resource.');const cap=Math.min(...workers.map(r=>Number(r.capacity??8)));if(!cap)throw Error('Assigned resource has zero capacity.');obj.days=Math.ceil(obj.workHours/(cap*workers.length))}
   if(v.rateCost==='on'){if(!workers.length||workers.some(r=>r.rate==null))throw Error('Set hourly rates on all assigned work resources first.');obj.cost=Math.round(workers.reduce((sum,r)=>{const rate=ratesFor(r,v.start);return sum+hours(obj)*assignmentShare(obj,r.name,workers.length)*rate.rate+rate.perUse},0)*100)/100}
   delete obj.rateCost;delete obj.effortDriven;customFields(v.custom);schedule(ts,n[idx].calendar,n)});$('fields').insertAdjacentHTML('beforeend','<label class="check"><input name="inactive" type="checkbox" '+(t.inactive?'checked':'')+'> Inactive task</label><label class="check"><input name="effortDriven" type="checkbox"> Calculate duration from effort and capacity on save</label><label class="check"><input name="rateCost" type="checkbox"> Calculate planned cost from effort and rates on save</label>');
 for(const [k,opts] of [['constraint',[['','Earliest start only'],['startOn','Must start on'],['finishOn','Must finish on'],['startAfter','Start no earlier than'],['startBefore','Start no later than'],['finishAfter','Finish no earlier than'],['finishBefore','Finish no later than']]],['accrual',[['prorated','Prorated'],['start','At start'],['finish','At finish']]]]){
 const l=document.createElement('label');l.textContent=k==='constraint'?'Schedule constraint':'Cost accrual';const sel=document.createElement('select');sel.name=k;for(const [v,label] of opts)sel.add(new Option(label,v));sel.value=t[k]||opts[0][0];l.append(sel);$('fields').append(l)}
 for(const [k,label] of [['asLate','Schedule as late as possible'],['manual','Manually pin to earliest start'],['elapsed','Elapsed calendar days'],['pinned','Include on selected timeline']])$('fields').insertAdjacentHTML('beforeend','<label class="check"><input type="checkbox" name="'+k+'" '+(t[k]?'checked':'')+'>'+label+'</label>');
 applyFieldControls(db[idx],'task');if(t.hyperlink&&/^https?:\/\//i.test(t.hyperlink)){const a=document.createElement('a');a.href=t.hyperlink;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Open task link';$('fields').append(a)}
}
$('rows').onclick=e=>{if(e.target.matches('[data-duration],[data-date-field],[data-predecessors],[data-assignment],[data-progress]')){startGridEdit(e);return}if(e.target.dataset.id){task(+e.target.dataset.id);return}const b=e.target.closest('tr')?.querySelector('[data-id]');if(b){selected=Number(b.dataset.id);selection();if($('pathMode').value!=='none')draw()}};$('newTask').onclick=()=>task();$('projects').onchange=e=>{idx=+e.target.value;selected=null;draw()};$('refresh').onclick=()=>read().catch(e=>$('notice').textContent=e.message);
$('capacityLevel').onclick=()=>{const p=db[idx],config={week:fullWeek,holidays:[],...p.calendar,level:false,capacityMode:!p.calendar?.capacityMode};try{
 const old=schedule(p.tasks,p.calendar),planned=schedule(p.tasks,config),moved=p.tasks.filter(t=>old.get(t.id).start!==planned.get(t.id).start).length;
 dialog(config.capacityMode?'Level task assignments against daily capacity':'Clear capacity leveling',[],(_,next)=>{next[idx].calendar=config});$('fields').textContent=moved+' task starts will move. Uses project assignments, shared resource capacities and non-project hours. Review other projects in Team planner.';
 }catch(e){alert(e.message)}};
$('addResource').onclick=resourceEditor;$('fieldsProject').onclick=projectSettings;
$('printView').onclick=()=>window.print();$('xlsxSave').onclick=()=>excelDownload().catch(e=>alert(e.message));
$('templateSave').onclick=()=>dialog('Save project template',[field('name','Template name','text',db[idx].name,'required')],(v,next)=>{const q=next[idx],copy=templateProject(q,v.name);(q.templates??=[]).push(copy)});
$('templateNew').onclick=()=>{const list=db.flatMap(q=>q.templates||[]);popup('New project from template',[field('name','New project name','text','','required')],(v,next)=>{next.push(templateProject(list[+v.template],v.name));idx=next.length-1},[['template','Template',list.map((t,i)=>[i,t.name])]])};
$('hubBody').onclick=e=>{const node=e.target.closest('[data-inspect]');if(node?.hasAttribute('data-owner'))openOwnedTask(node);else if(node){selected=+node.dataset.inspect;view('inspector')}};
$('hubBody').onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName.toLowerCase()!=='button')e.target.closest('[data-inspect]')?.dispatchEvent(new MouseEvent('click',{bubbles:true}))};
$('activityTime').onsubmit=e=>{e.preventDefault();if(!$('submitHours').disabled)submitHours().catch(err=>$('timeMessage').textContent=err.message)};
 $('activityTime').oninput=e=>{e.target.removeAttribute('aria-invalid');$('timeMessage').textContent=''};
 $('fileOpen').onclick=()=>$('openPlan').click();$('fileSave').onclick=()=>$('saveXML').click();$('filePrint').onclick=()=>window.print();
 $('archived').onchange=e=>{standalone.archived=e.target.checked;if(!standalone.archived&&db[idx]?.archived){const live=db.findIndex(p=>!p.archived);if(live>=0)idx=live}draw()};
 $('assign').onclick=assignmentDialog;$('resumeWork').onclick=rescheduleRemaining;$('defineFields').onclick=defineField;$('organize').onclick=organizer;
 $('copyRows').onclick=()=>copyRichView().catch(e=>alert(e.message));$('layoutPrefs').onclick=customizeRibbon;
 $('archiveProject').onclick=archiveCurrent;$('taskOps').onclick=taskCommands;$('interimSave').onclick=saveInterim;$('bulkProgress').onclick=bulkProgress;
 $('benchType').onchange=$('interimPick').onchange=reportsStandalone;$('threadTask').onchange=()=>loadTeam().catch(e=>$('teamMsg').textContent=e.message);
 $('postTeam').onclick=()=>postTeam().catch(e=>$('teamMsg').textContent=e.message);
 $('pathMode').onchange=$('pinnedOnly').onchange=draw;$('formatPlan').onclick=formatSettings;$('timelineExport').onclick=downloadTimeline;
 try{standalone.format=JSON.parse(localStorage.getItem('meridian.format')||'{}');standalone.widths=JSON.parse(localStorage.getItem('meridian.widths')||'{}')}catch{}applyFormat();
 installTaskContextMenu();
 document.addEventListener('keydown',e=>{if(document.querySelector('dialog[open]')||e.target.closest('input,textarea,select'))return;
 if(e.altKey&&e.key.toLowerCase()==='n'&&edit&&db[idx]){e.preventDefault();task()}
 if(e.altKey&&e.key.toLowerCase()==='i'){e.preventDefault();view('inspector')}
 if(['ArrowDown','ArrowUp'].includes(e.key)&&e.target.closest('#workspace')){e.preventDefault();const list=[...$('rows').querySelectorAll('tr:not([hidden]) button[data-id]')];if(list.length){const i=list.findIndex(b=>+b.dataset.id===selected);const b=list[Math.max(0,Math.min(list.length-1,i+(e.key==='ArrowDown'?1:-1)))];selected=+b.dataset.id;b.focus();selection();if($('pathMode').value!=='none')draw()}}});
 $('shiftEditor').onclick=shiftEditor;$('editLinks').onclick=editLinks;$('numberedBaseline').onclick=numberedBaseline;$('reportDesigner').onclick=reportDesigner;$('levelCommand').onclick=levelCommand;
 $('inspectMaster').onclick=inspectMaster;$('printGantt').onclick=printGantt;$('saveXmlAs').onclick=saveXmlAs;$('reassignTeam').onclick=reassignTeam;$('rateEditor').onclick=rateEditor;$('financeEntry').onclick=financeEntry;$('repeatSeries').onclick=repeatSeries;$('taskAutomation').onclick=taskAutomation;$('indicatorEditor').onclick=indicatorEditor;$('namedTimeline').onclick=namedTimeline;$('barsEditor').onclick=barsEditor;installProjectModel();$('companionChoice').onchange=companionView;$('notifications').onclick=notifications;$('formatLabels').onclick=barsEditor;$('formatColors').onclick=formatSettings;$('formatPages').onclick=printGantt;$('saveStatus').onclick=saveStatus;document.addEventListener('keydown',plannerKeys);$('saveNative').onclick=saveNativePlan;$('openNative').onclick=()=>{if(edit)$('nativeFile').click()};$('nativeFile').onchange=async e=>{try{await openNativePlan(e.target.files[0])}catch(err){alert(err.message)}finally{e.target.value=''}};$('scopeFormulas').onclick=scopeFormulas;const ribbonGroups = {
 task: [
   ['Insert','newTask milestone repeatSeries'],['Task','editSelected taskOps assign'],['Scheduling','editLinks resumeWork refresh'],['Tracking','progressCmd bulkProgress'],['Tools','formatPlan taskAutomation']
 ],
 resource:[['Team','addResource @resource reassignTeam'],['Capacity','capacityLevel level levelCommand'],['Costs','rateEditor financeEntry']],
 file:[['Project files','openNative saveNative'],['Exchange','fileOpen saveXmlAs fileSave'],['Output','printGantt filePrint copyRows'],['Preferences','layoutPrefs']],
 manage:[['Portfolio','@portfolio fieldsProject @performance'],['Team','@team @pool @time'],['Tracking','@risk'],['Templates','templateSave templateNew']],
 report:[['Explore','@report @bench @analysis reportDesigner'],['Status','saveStatus'],['Publish','printView printReport xlsxSave']],
 project:[['Projects','newProject inspectMaster archiveProject deleteCounty renameCounty userPermissions assignmentSettings'],['Calendar','calendar shiftEditor'],['Baseline','capture numberedBaseline interimSave'],['Settings','budget defineFields scopeFormulas organize'],['Exchange','openPlan saveXML !details']],
 view:[['Task views','@gantt @sheet @resource'],['Display','companionChoice statusLayout projectRollup plotProgress'],['Timescale','zoom comparison critical'],['Timeline','timelineToggle linkToggle pinnedOnly timelineExport'],['Analysis','filter sort pathMode'],['Meetings','meetingCommand'],['Customize','namedTimeline barsEditor indicatorEditor notifications']],
 format:[['Gantt chart','formatLabels formatColors'],['Page','formatPages']]
};
// Original two-stroke drawings share a 24-unit grid at both ribbon sizes.
const ribbonArt={
 task:['M3 4h14v15H3z M6 8h7 M6 12h5','M17 11v10m-5-5h10','green'],
 milestone:['m12 2 9 10-9 10-9-10z','m8 12 4-5'],
 repeat:['M4 10a8 8 0 0 1 14-4l2 2 M20 14a8 8 0 0 1-14 4l-2-2','M20 3v5h-5 M4 21v-5h5','green'],
 info:['M3 3h13l4 4v14H3z M15 3v5h5','M10 10h.1 M9 13h2v5m-2 0h4'],
 sheet:['M2 4h20v16H2z M2 9h20 M8 9v11 M2 14h20','M4 6.5h15'],
 gantt:['M2 3h20v18H2z M2 8h20 M8 8v13','M10 11h6m-3 4h6m-3 3h4'],
 link:['m8 14-1 1a3 3 0 0 1-4-4l4-4a3 3 0 0 1 5 1 M12 16a3 3 0 0 0 5 1l4-4a3 3 0 0 0-4-4l-1 1','m8 15 8-7'],
 people:['M10 7a3 3 0 1 0-6 0 3 3 0 0 0 6 0 M2 19v-2a5 5 0 0 1 10 0v2z','M15 5a3 3 0 1 1 0 6 M15 13q6 0 6 6h-6','green'],
 progress:['M2 7h20v10H2z','M5 10h9v4H5z','green'],
 check:['M3 4h17v16H3z','m6 12 4 4 8-9','green'],
 clock:['M12 3a9 9 0 1 1-.1 0z','M12 6v6l4 3'],
 calendar:['M3 5h18v16H3z M3 10h18 M7 3v4m10-4v4','M7 14h3m4 0h3m-10 4h3'],
 chart:['M3 3v17h18','M7 16v-5m5 5V6m5 10V9'],
 sliders:['M3 6h18M3 12h18M3 18h18','M8 4v4m8 2v4m-6 2v4'],
 folder:['M2 18V5h7l2 3h9v3','M2 19l3-8h17l-3 8z'],
 save:['M3 3h15l3 3v15H3z M7 3v6h10V3','M7 20v-7h10v7'],
 print:['M6 9V3h12v6 M6 17H3V9h18v8h-3','M6 14h12v7H6z M17 11h1'],
 copy:['M8 3h12v15h-3','M4 7h12v14H4z M7 11h6m-6 4h6'],
 archive:['M3 5h18v4H3z M5 9v12h14V9','M9 13h6'],
 delete:['M4 6h16 M9 6V3h6v3 M6 6l1 15h10l1-15','M10 10v7m4-7v7','red'],
 baseline:['M2 3v18h20 M5 18h12','M6 7h8m-4 5h10'],
 export:['M3 3h11v4 M3 3v18h13v-4','M10 12h12m-5-5 5 5-5 5','green'],
 help:['M12 2a10 10 0 1 1-.1 0z','M9 9a3 3 0 1 1 5 2c-2 1-2 2-2 3 M12 17h.1'],
 keyboard:['M2 6h20v13H2z','M5 10h1m3 0h1m3 0h1m3 0h1 M7 15h10'],
 flag:['M5 3v19','M6 4h14l-3 4 3 4H6z','green'],
 formula:['M3 3h18v18H3z','M15 6h-2l-3 12H8m1-8h7'],
 label:['M3 4h9l9 9-8 8L3 11z','M7 8h1'],
};
const ribbonGlyphs={
 task:'newTask newProject',milestone:'milestone',repeat:'repeatSeries refresh',info:'editSelected fieldsProject renameCounty about whats-new',
 gantt:'@gantt formatPlan inspectMaster namedTimeline @portfolio',sheet:'@sheet @resource taskOps defineFields templateNew',
 people:'assign addResource reassignTeam userPermissions @team @pool',link:'editLinks',progress:'progressCmd',
 check:'bulkProgress',clock:'resumeWork shiftEditor @time',calendar:'calendar meetingCommand',chart:'@report @bench @analysis @performance rateEditor financeEntry budget reportDesigner',
 sliders:'taskAutomation level capacityLevel levelCommand layoutPrefs formatColors organize barsEditor',folder:'openNative fileOpen openPlan',
 save:'saveNative templateSave saveStatus',print:'filePrint printGantt printView printReport formatPages',copy:'copyRows',
 archive:'archiveProject',delete:'deleteCounty',baseline:'capture numberedBaseline interimSave',
 export:'xlsxSave saveXmlAs fileSave saveXML saveMPP timelineExport',help:'center tour',keyboard:'shortcuts',
 flag:'@risk notifications indicatorEditor',formula:'scopeFormulas',label:'formatLabels'
};
const ribbonGlyphByKey=new Map(Object.entries(ribbonGlyphs).flatMap(([kind,keys])=>keys.split(' ').map(key=>[key,kind])));
function ribbonIcon(key){
 const [outline,detail,tone]=ribbonArt[ribbonGlyphByKey.get(key)||'sheet'];
 const well=document.createElement('span');well.className='icon-well';well.setAttribute('aria-hidden','true');
 well.innerHTML='<svg class="command-icon" viewBox="0 0 24 24" focusable="false" data-tone="'+(tone||'blue')+'"><path d="'+outline+'"/><path class="icon-detail" d="'+detail+'"/></svg>';
 return well;
}
function setRibbonLabel(button,label){
 if(button.textContent===label)return;
 const icon=button.querySelector('.icon-well');
 if(icon)button.replaceChildren(icon,label);else button.textContent=label;
}
function setupRibbonWidths(){
 const dashboard=$('quickAccess'), panels=[], who=$('who');
 const reset=document.createElement('button');
 reset.type='button';reset.append(ribbonIcon('layoutPrefs'),'Reset ribbon layout');
 $('cmd-help').querySelector('.ribbon-group:last-child .ribbon-items').append(reset);
 const key=()=>who.textContent.trim()?'planner.ribbonWidths.v1.'+who.textContent.trim().toLowerCase():null;
 function load(){
   try{const value=JSON.parse(localStorage.getItem(key()));return value&&typeof value==='object'&&!Array.isArray(value)?value:{}}catch{return {}}
 }
 function persist(tab,value){
   if(!key())return;
   try{const settings=load();settings[tab]=value;localStorage.setItem(key(),JSON.stringify(settings))}catch{}
 }
 for(const section of dashboard.querySelectorAll('section')){
   const heading=section.querySelector('h2'),items=document.createElement('div');
   if(!section.querySelector('button')){section.hidden=true;continue}
   section.classList.add('ribbon-group');items.className='ribbon-items';heading.classList.add('ribbon-caption');
   items.append(...section.querySelectorAll('button'));section.replaceChildren(items,heading);
 }
 for(const panel of [...document.querySelectorAll('nav>.commands'),dashboard]){
   const tab=panel===dashboard?'dashboard':panel.id.slice(4);
   const groups=[...panel.querySelectorAll(':scope>.ribbon-group')];
   if(!groups.length)continue;
   panel.classList.add('width-panel');
   const parts=groups.map((g,i)=>{
     const items=g.querySelector('.ribbon-items'),caption=g.querySelector('.ribbon-caption'),name=caption.textContent;
     const toggle=document.createElement('button');toggle.type='button';toggle.className='width-menu group-toggle';toggle.hidden=true;
     toggle.append(items.querySelector('.icon-well')?.cloneNode(true)||ribbonIcon('layoutPrefs'),name);
     items.id ||= 'width-items-'+tab+'-'+i;g.prepend(toggle);
     // A group with one command folds to that command itself rather than a menu holding a single item.
     const only=items.children.length===1&&items.firstElementChild.matches('button')?items.firstElementChild:null;
     if(only){toggle.replaceChildren(items.querySelector('.icon-well')?.cloneNode(true)||ribbonIcon('layoutPrefs'),only.textContent.trim());toggle.onclick=()=>only.click()}
     else toggle.setAttribute('popovertarget',items.id);
     items.addEventListener('toggle',()=>{
       if(!items.matches(':popover-open'))return;
       const r=toggle.getBoundingClientRect();items.style.left=Math.max(0,Math.min(r.left,innerWidth-items.offsetWidth))+'px';items.style.top=r.bottom+'px';
     });
     const handle=document.createElement('span');handle.className='width-divider';handle.tabIndex=0;
     handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
     handle.setAttribute('aria-label','Resize '+name);handle.title='Drag or use arrow keys to resize. Double-click for automatic width.';
     g.append(handle);return {g,items,caption,name,label:only?only.textContent.trim():name,toggle,handle};
   });
   let frame=0,drag=null,visible=[];
   function widths(){const value=load()[tab];return value && typeof value==='object' && !Array.isArray(value)?value:{}}
   function arrange(){
     frame=0;if(!panel.clientWidth||drag)return;
     const saved=widths();
     visible=parts.filter(p=>{
       const empty=![...p.items.children].some(el=>!el.hidden);
       p.g.hidden=empty;return !empty;
     });
     if(!visible.length)return;
     const css=getComputedStyle(panel);
     let budget=panel.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight);
     for(const child of panel.children)if(!child.classList.contains('ribbon-group'))budget-=child.getBoundingClientRect().width;
     for(const p of visible){
       if(p.items.matches(':popover-open'))p.items.hidePopover();
       p.items.removeAttribute('popover');p.toggle.hidden=true;p.caption.hidden=false;
       p.g.removeAttribute('data-density');p.g.style.width='max-content';
       p.auto=Math.ceil(p.g.getBoundingClientRect().width);
       p.min=Math.min(96,Math.max(64,p.label.length*6+16));
       p.handle.hidden=p===visible.at(-1);
     }
     // When minimum widths cannot share one row, keep complete groups on a second ribbon line.
     const lines=[[]];let occupied=0;
     for(const p of visible){
       if(occupied && occupied+p.min>budget){lines.push([]);occupied=0}
       lines.at(-1).push(p);occupied+=p.min;
     }
     panel.classList.toggle('width-wrapped',lines.length>1);
     for(const line of lines){
       const extra=Math.max(0,budget-line.reduce((n,p)=>n+p.min,0));
       const wishes=line.map(p=>{
         const wanted=saved[p.name];
         return Math.max(0,(Number.isFinite(wanted)&&wanted>=p.min&&wanted<=10000?wanted:p.auto)-p.min);
       });
       const total=wishes.reduce((sum,width)=>sum+width,0);
       const scale=total>extra?extra/total:1;
       line.forEach((p,i)=>{p.handle.hidden=i===line.length-1;size(p,p.min+wishes[i]*scale)});

     }
     limits();
   }
   function size(p,width){
     p.width=width;p.g.style.width=width+'px';
     p.items.removeAttribute('popover');p.toggle.hidden=true;p.caption.hidden=false;
     delete p.g.dataset.density;
     if(width+1>=p.auto && p.items.scrollWidth<=p.items.clientWidth+1 && p.items.scrollHeight<=p.items.clientHeight+1)return;
     p.g.dataset.density='compact';
     if(p.items.scrollWidth<=p.items.clientWidth+1&&p.items.scrollHeight<=p.items.clientHeight+1)return;
     p.g.dataset.density='menu';p.items.setAttribute('popover','auto');p.toggle.hidden=false;p.caption.hidden=true;
   }
   function limits(){
     visible.slice(0,-1).forEach((p,i)=>{
       const next=visible[i+1];for(const [attr,v] of Object.entries({min:p.min,max:p.width+next.width-next.min,now:p.width}))p.handle.setAttribute('aria-value'+attr,Math.round(v));
     });
   }
   function pair(p,delta){
     const right=visible[visible.indexOf(p)+1];if(!right)return;
     delta=Math.max(p.min-p.width,Math.min(delta,right.width-right.min));
     size(right,right.width-delta);size(p,p.width+delta);limits();
   }
   function save(){persist(tab,Object.fromEntries(visible.map(p=>[p.name,p.width])))}
   function queue(){if(!frame)frame=requestAnimationFrame(arrange)}
   for(const p of parts){
     const h=p.handle;
     h.onpointerdown=e=>{
       if(e.button!==0)return;e.preventDefault();h.focus();h.setPointerCapture(e.pointerId);
       drag={id:e.pointerId,x:e.clientX,width:p.width};document.body.classList.add('resizing-ribbon');
     };
     h.onpointermove=e=>{if(drag?.id===e.pointerId)pair(p,drag.width+e.clientX-drag.x-p.width)};
     h.onlostpointercapture=()=>{if(drag){save();drag=null;document.body.classList.remove('resizing-ribbon');queue()}};
     h.onkeydown=e=>{
       if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
       e.preventDefault();e.stopPropagation();pair(p,(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?32:8));save();
     };
     h.ondblclick=e=>{e.preventDefault();const stored=widths();delete stored[p.name];const next=visible[visible.indexOf(p)+1];if(next)delete stored[next.name];persist(tab,stored);queue()};
     new MutationObserver(queue).observe(p.items,{attributes:true,attributeFilter:['hidden'],subtree:true});
   }
   new ResizeObserver(queue).observe(panel);panels.push(queue);queue();
 }
 reset.onclick=()=>{try{if(key())localStorage.removeItem(key())}catch{}panels.forEach(f=>f())};
 let account=key();
 new MutationObserver(()=>{if(key()!==account){account=key();panels.forEach(f=>f())}}).observe(who,{childList:true,characterData:true,subtree:true});
}
function arrangeRibbon(){
 for(const [tab,groups] of Object.entries(ribbonGroups)){
   const ribbon=document.getElementById('cmd-'+tab);
   for(const [label,keys] of groups){
     const group=document.createElement('div'),items=document.createElement('div'),caption=document.createElement('div');
     group.className='ribbon-group';group.setAttribute('role','group');group.setAttribute('aria-label',label);
     items.className='ribbon-items';caption.className='ribbon-caption';caption.textContent=label;
     for(const key of keys.split(' ')){
       let el=key[0]==='@'?ribbon.querySelector('[data-mode="'+key.slice(1)+'"]'):key==='!details'?ribbon.querySelector('details'):document.getElementById(key);
       if(!el||!ribbon.contains(el))continue;
       if(el.matches('input,select'))el=el.closest('label')||el;
       if(el.tagName==='BUTTON'){
         el.prepend(ribbonIcon(key));
       }
       items.append(el);
     }
     if(items.children.length){group.append(items,caption);ribbon.append(group)}
   }
 }
 for(const button of document.querySelectorAll('#cmd-help [data-help-action]'))button.prepend(ribbonIcon(button.dataset.helpAction));
 for(const items of document.querySelectorAll('nav .ribbon-items')){
   items.classList.toggle('button-stack',items.children.length>=3&&[...items.children].every(el=>el.tagName==='BUTTON'));
 }


}

$('assignmentSettings').onclick=assignmentSettings;$('userPermissions').onclick=()=>location.assign('users.aspx');let countyState=null;
async function countyVisit(){
 if(document.hidden)return;
 const response=await fetch('county.aspx',{cache:'no-store'});if(response.status===403){document.title='Planner access';document.body.replaceChildren();const message=document.createElement('p');message.textContent='Your account does not currently have planner access. Contact a planner administrator.';document.body.append(message);return}if(!response.ok)return;
 const state=await response.json();if(!state.title)return;
 if(countyState&&countyState.role!==state.role){location.reload();return}
 countyState=state;document.getElementById('siteTitle').textContent=state.title;document.title=state.title+' | Project planner';
 const status=document.getElementById('countyStatus');status.textContent=state.role+' · '+state.online+' online';
 for(const name of ['renameCounty','deleteCounty','userPermissions','assignmentSettings'])document.getElementById(name).hidden=state.role!=='Administrator';
}
function countyEditor(deleting){
 const p=db[idx],index=idx;if(!countyState||countyState.role!=='Administrator'||(deleting&&!p))return;
 const snapshot=deleting?rev:countyState.revision,oldName=deleting?p.name:countyState.title;
 const d=document.createElement('dialog'),f=document.createElement('form'),title=document.createElement('h2'),label=document.createElement('label'),box=document.createElement('input'),msg=document.createElement('p'),actions=document.createElement('footer');
 title.textContent=deleting?'Delete project':'Site title';label.textContent=deleting?'Type the project name exactly: '+oldName:'Name shown to all users';box.required=true;if(!deleting){box.maxLength=80;box.value=oldName}
 label.append(box);msg.textContent=deleting?'Deleting removes its tasks, discussions, files and time requests. Recovery requires a backup.':'Shown in the header and browser tab.';
 const cancel=document.createElement('button'),ok=document.createElement('button');cancel.type='button';cancel.textContent='Cancel';cancel.onclick=()=>d.close();ok.textContent=deleting?'Delete project':'Save title';actions.append(cancel,ok);f.append(title,label,msg,actions);d.append(f);document.body.append(d);d.onclose=()=>d.remove();
 f.onsubmit=async e=>{e.preventDefault();if(deleting&&box.value!==oldName){msg.textContent='Enter the exact project name to confirm.';return}
   ok.disabled=true;try{const body=new URLSearchParams({name:box.value});if(deleting){body.set('number',index+1);body.set('key',standalone.projectKey(p,index))}
   const r=await fetch('county.aspx?op='+(deleting?'delete':'rename'),{method:'POST',headers:{'X-Meridian':'county','X-Revision':snapshot},body});if(!r.ok){const detail=await r.json();throw Error(detail.error||'Unable to save.')}
   d.close();if(deleting){selected=null;idx=0;baselineChoice.clear();folded.clear();await read()}await countyVisit();
   }catch(err){msg.textContent=err.message}finally{ok.disabled=false}};
 d.showModal();box.focus();
}
function canonicalPlan(value){
 return JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
}
function mergeTaskEdits(before,mine,theirs){
 // Task identity and order must agree in all three versions before combining records.
 const ids=p=>p.tasks.map(t=>[t.id,t.key]);
 if(canonicalPlan(ids(before))!==canonicalPlan(ids(mine))||canonicalPlan(ids(before))!==canonicalPlan(ids(theirs)))return null;
 const meta=p=>{const x={...p};delete x.tasks;return canonicalPlan(x)};
 // Calendar, team, baseline and other project-wide changes can affect a task edit.
 if(meta(before)!==meta(mine)||meta(before)!==meta(theirs))return null;
 const merged=structuredClone(theirs);
 for(let i=0;i<before.tasks.length;i++){
   const base=canonicalPlan(before.tasks[i]),draft=canonicalPlan(mine.tasks[i]),live=canonicalPlan(theirs.tasks[i]);
   if(draft!==base){if(live!==base&&live!==draft)return null;merged.tasks[i]=mine.tasks[i]}
 }
 return merged;
}
function showCountyConflict(title,fields){
 const d=document.createElement('dialog'),h=document.createElement('h2'),msg=document.createElement('p'),draft=document.createElement('textarea'),close=document.createElement('button');
 h.textContent='A teammate saved a conflicting change';msg.textContent='The current plan has been reloaded. Copy any values you need, then reopen the item to review and reapply your edit.';
 draft.readOnly=true;draft.rows=9;draft.style.width='100%';draft.setAttribute('aria-label','Your unsaved values');draft.value=title+'\n'+fields.map(([k,v])=>k+' = '+v).join('\n');close.textContent='Close';close.onclick=()=>d.close();
 d.append(h,msg,draft,close);document.body.append(d);d.onclose=()=>d.remove();d.showModal();
}
function mergeIndependentProjects(base,draft,live){
 if(base.length!==live.length||draft.length!==base.length)return null;
 const result=structuredClone(live);
 for(let i=0;i<base.length;i++){
   const b=structuredClone(base[i]),d=structuredClone(draft[i]),l=structuredClone(live[i]);
   function normalize(p){p.key??='original-'+i;for(const t of p.tasks)t.key??='original-'+t.id;return canonicalPlan(p)}
   const before=normalize(b),after=normalize(d),latest=normalize(l);
   if(b.key!==d.key||b.key!==l.key)return null;
   if(after!==before){if(before!==latest){const combined=mergeTaskEdits(b,d,l);if(!combined)return null;result[i]=combined}else result[i]=draft[i]}
   else result[i]=l;
 }
 return result;
}
// A stale schedule-only edit may replay its changed fields onto the live linked
// task. All other concurrent edits continue through the shared conflict workflow.
function replayLinkedSchedule(base,draft,live){
 if(base.length!==draft.length||base.length!==live.length)return null;
 const out=structuredClone(live),changes=[];
 for(let i=0;i<base.length;i++){
   const before=base[i],after=draft[i],latest=out[i];
   if(standalone.projectKey(before,i)!==standalone.projectKey(latest,i))return null;
   if(canonicalPlan(before)===canonicalPlan(after))continue;
   const omit=(obj,keys)=>Object.fromEntries(Object.entries(obj).filter(([k])=>!keys.includes(k)));
   if(canonicalPlan(omit(before,['tasks','boards','key']))!==canonicalPlan(omit(after,['tasks','boards','key']))||before.tasks.length!==after.tasks.length)return null;
   // Planner card edits retry from their own changed-field list in Planner.
   const boardShape=p=>(p.boards||[]).map(b=>({...b,cards:b.cards.map(t=>omit(t,['progress','due','start','audit']))}));
   if(canonicalPlan(boardShape(before))!==canonicalPlan(boardShape(after)))return null;
   for(let j=0;j<before.tasks.length;j++){
     const a=before.tasks[j],b=after.tasks[j],key=standalone.taskKey(a);
     if(key!==standalone.taskKey(b))return null;
     const keys=[...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>k!=='key'&&canonicalPlan(a[k])!==canonicalPlan(b[k]));
     if(!keys.length)continue;
     const target=latest.tasks.find(t=>standalone.taskKey(t)===key),cards=(latest.boards||[]).flatMap(board=>board.cards.filter(t=>t.link===key));
     if(!target||!cards.length||keys.some(k=>!['start','days','progress','shiftDuration'].includes(k)))return null;
     for(const k of keys)target[k]=b[k];
     for(const card of cards)BoardModel.note(card,'Concurrent linked edit: latest schedule save applied '+keys.join(', ')+'.',$('who').textContent);
     changes.push(key);
   }
 }
 return changes.length?out:null;
}
async function countySave(draft,endpoint='data.aspx'){
 const delta=assignmentDelta(db,draft,endpoint.startsWith('planner.aspx'));
 if(delta){
   const call=()=>fetch('assignment-sync.aspx?op=edit',{method:'POST',headers:{'X-Meridian':'assignment'},body:new URLSearchParams(delta)});
   let response=await call();if(response.status===409)response=await call();return response;
 }
 BoardModel.sync(draft,(p,all)=>schedule(p.tasks,p.calendar,all),$('who').textContent);
 const base=db,initial=rev;
 const send=(items,revision)=>fetch(endpoint,{method:'POST',headers:{'X-Meridian':'save','X-Client-Version':'county-boards-1','X-Revision':revision},body:JSON.stringify(items)});
 const first=await send(draft,initial);if(first.status!==409)return first;
 const r=await fetch('data.aspx',{cache:'no-store'});if(!r.ok)return first;const latest=await r.json();
 const merged=mergeIndependentProjects(base,draft,latest.projects)||(endpoint==='data.aspx'?replayLinkedSchedule(base,draft,latest.projects):null);if(!merged)return first;
 for(const q of merged){validateDefinitions(q);schedule(q.tasks,q.calendar,merged)}
 BoardModel.sync(merged,(p,all)=>schedule(p.tasks,p.calendar,all),$('who').textContent);return send(merged,latest.revision);
}

$('renameCounty').onclick=()=>countyEditor(false);$('deleteCounty').onclick=()=>countyEditor(true);countyVisit().catch(()=>{});setInterval(()=>countyVisit().catch(()=>{}),30000);setupWorkspace();arrangeRibbon();setupDashboard();setupRibbonWidths();setInterval(watchServer,20000);$('refresh').click();
