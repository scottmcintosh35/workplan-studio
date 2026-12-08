'use strict';
(()=>{
 const M=BoardModel,root=$('countyBoard'),html=v=>esc(String(v??''));
 const button=(action,label,extra='')=>'<button type="button" data-action="'+action+'" '+extra+'>'+html(label)+'</button>';
 const options=(pairs,value)=>pairs.map(([id,name])=>'<option value="'+html(id)+'" '+(id===value?'selected':'')+'>'+html(name)+'</option>').join('');
 const optionNames=(names,value)=>options(names.map(x=>[x,x]),value);
 const localDay=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
 const modeNames={board:'Board',grid:'Grid',schedule:'Schedule',charts:'Charts',mine:'My tasks',home:'My plans',alerts:'Notifications'};
 const railIcons={board:'newTask',grid:'taskOps',schedule:'calendar',charts:'reportDesigner',mine:'assign',home:'newProject',alerts:'notifications'};
 const dims=['Bucket','Assignee','Progress','Priority','Due date','Label'];
 const colors=['navy','green','blue','red','link','muted'];
 let settingsReady=false,initialRoute=false;
 function plannerCalendarScope(info){const value=accountScheduleView.planner||'plan';return value==='plan'&&!info?'all':value}
 let current='',mode='board',group='Bucket',filterBy='Bucket',filter='',sort='title',ascending=true,month=localDay().slice(0,7);
 let settings={users:[],assignment:true,due:true,role:'Reader'},lastMessage='',active=false;
 const projects=()=>db.filter(p=>!p.archived);
 const entries=(items=projects())=>items.flatMap(p=>(p.boards||[]).map(b=>({p,b})));
 const chosen=()=>entries().find(x=>x.b.id===current);
 const findCard=id=>{for(const {p,b} of entries()){const t=b.cards.find(t=>t.id===id);if(t)return {p,b,t}}};
 const allCards=()=>entries().flatMap(({p,b})=>b.cards.map(t=>({p,b,t})));
 const account=()=>$('who').textContent.trim();
 const mine=t=>t.assignees.some(n=>personKey(n)===personKey(account()));
 function recent(){try{return JSON.parse(localStorage.getItem('county.recent.'+account())||'[]')}catch{return []}}
 function choose(id,view='board'){const item=entries().find(x=>x.b.id===id);if(!item)return;current=id;idx=db.indexOf(item.p);mode=view;filter='';localStorage.setItem('county.recent.'+account(),JSON.stringify([id,...recent().filter(x=>x!==id)].slice(0,5)));render()}
 function message(text){lastMessage=text;const el=root.querySelector('[role=status]');if(el)el.textContent=text}
 async function request(op,body,query={}){
   const r=await fetch('planner.aspx?'+new URLSearchParams({op,...query}),body?{method:'POST',headers:{'X-Meridian':'board'},body}:{cache:'no-store'});
   if(!r.ok){let e;try{e=await r.json()}catch{}throw Error(e?.error||'Planner request failed ('+r.status+').')}return r.json();
 }
 function route(){const on=location.hash==='#planner';if(on===active)return;active=on;root.hidden=!on;document.body.classList.toggle('board-open',on);
   if(!on){draw();$('boardTab').focus();return}
   initialRoute=!db.length;current=(db[idx]?.boards||[])[0]?.id||'';mode=current?'board':'home';render();
   request('settings').then(s=>{settings=s;settingsReady=true;render()}).catch(e=>message(e.message));
 }
 function goBack(){
  if(location.hash)location.hash='';
  if(location.href.endsWith('#'))history.replaceState(history.state,'',location.pathname+location.search);
 }
 $('boardTab').onclick=()=>{location.hash='planner'};window.addEventListener('hashchange',route);
 window.addEventListener('county-workspace',()=>{if(active)queueMicrotask(render)});
 function resolve(items,planId){for(const p of items){const b=(p.boards||[]).find(b=>b.id===planId);if(b)return {p,b}}throw Error('This plan has been removed.')}
 async function mutate(fn){
   if(!edit||busy)throw Error('Editing is unavailable.');busy=true;
   try{const next=structuredClone(db);fn(next);ensureKeys(next);
     const r=await countySave(next,'planner.aspx?op=plans');if(!r.ok){if(r.status===409){await read();throw Error('A teammate changed this plan. Reopen the task and try again.')}throw Error('Could not save ('+r.status+').')}
     await read();message(assignmentMessage(r));render();
   }finally{busy=false}
 }
 const sel=(name,pairs,val)=>'<select name="'+name+'">'+options(pairs,val)+'</select>';
 const inp=(name,value,len=120,required=true)=>'<input name="'+name+'" maxlength="'+len+'" value="'+html(value)+'" '+(required?'required':'')+'>';
 const field=(name,control,wide=false)=>'<label class="'+(wide?'wide':'')+'">'+html(name)+control+'</label>';
 function modal(title,markup,save,saveName='Save'){
   const d=document.createElement('dialog');d.className='board-dialog';d.setAttribute('aria-label',title);
   d.innerHTML='<h2>'+html(title)+'</h2><form><div class="board-fields">'+markup+'</div><p role="alert"></p><footer><button type="button" class="cancel">Close</button>'+(save?'<button class="primary" type="submit">'+html(saveName)+'</button>':'')+'</footer></form>';
   document.body.append(d);d.querySelector('.cancel').onclick=()=>d.close();d.onclose=()=>d.remove();
   d.querySelector('form').onsubmit=async e=>{e.preventDefault();if(!save)return;const submit=d.querySelector('[type=submit]');submit.disabled=true;
     try{await save(new FormData(e.target),d);d.close()}catch(err){d.querySelector('[role=alert]').textContent=err.message}finally{submit.disabled=false}};
   d.showModal();return d;
 }
 function values({b,t},dim){
   if(!b&&['Bucket','Label','Priority'].includes(dim))return [dim==='Bucket'?'Project schedule':dim==='Label'?'Unlabeled':'Unspecified'];
   if(dim==='Bucket')return [b.buckets.find(x=>x.id===t.bucket)?.name||'Unassigned'];
   if(dim==='Assignee')return t.assignees.length?uniquePeople(t.assignees).map(personKey):['Unassigned'];
   if(dim==='Label')return t.labels.length?t.labels.map(id=>b.labels.find(x=>x.id===id)?.name||'Unlabeled'):['Unlabeled'];
   if(dim==='Due date')return [t.due||'No due date'];
   return [dim==='Priority'?t.priority:t.progress];
 }
 const quantity=(n,noun)=>n+' '+noun+(n===1?'':'s');
 const late=t=>t.progress!=='Completed'&&t.due&&t.due<localDay();
 const tone=value=>({'Completed':'green','Late':'red','In progress':'blue','Important':'navy','Urgent':'red','Low':'muted','Medium':'link'}[value]||'muted');
 function initials(name){
   const words=name.split(/[.\s_-]+/).filter(Boolean);
   return (words.length>1?words[0][0]+words[words.length-1][0]:name.slice(0,2)).toUpperCase();
 }
 // People are matched by account name, ignoring case. An initials match alone cannot identify an account.
 function personKey(name){
   return name.trim().toLowerCase();
 }
 function uniquePeople(names){
   return [...new Map(names.map(name=>[personKey(name),name])).values()];
 }
 function display(name){
   const known=personNames.get(personKey(name))||name;
   return known.includes('\\')?known.split('\\').pop():known;
 }
 const personNames=new Map();
 function personBadge(name,withName){
   const label=display(name),key=personKey(name);
   let hash=0;for(const c of key)hash=(Math.imul(hash,31)+c.charCodeAt(0))>>>0;
   const ink='color-mix(in srgb,var(--county-'+colors[hash%colors.length]+') '+(45+(hash>>>8)%46)+'%,var(--county-'+colors[(hash%colors.length+1+(hash>>>16)%5)%colors.length]+'))';
   return '<span class="planner-person"><span class="avatar" style="--person-color:'+ink+'" title="'+html(label)+'" aria-label="'+html(label)+'">'+html(initials(label))+'</span>'+(withName?html(label):'')+'</span>';
 }
 const avatars=(names,withName=false)=>uniquePeople(names).map(n=>personBadge(n,withName)).join(' ');
 function gridPeople(names){
   const people=uniquePeople(names);
   if(people.length<=2)return avatars(people,true);
   const list=html(people.map(display).join(', '));
   return '<span class="planner-people-stack">'+avatars(people.slice(0,2))+'<span class="planner-more" tabindex="0" title="'+list+'" aria-label="'+list+'">+'+(people.length-2)+'</span></span>';
 }
 const pill=value=>'<span class="planner-pill" style="--tone:var(--county-'+tone(value)+')">'+html(value)+'</span>';
 const menu=(title,body,attrs='')=>'<details class="planner-menu"><summary '+attrs+'>'+(title==='…'?'<svg aria-hidden="true" width="18" height="6" viewBox="0 0 18 6" fill="currentColor"><circle cx="3" cy="3" r="1.5"/><circle cx="9" cy="3" r="1.5"/><circle cx="15" cy="3" r="1.5"/></svg>':html(title))+'</summary><div>'+body+'</div></details>';
 const planColor=p=>scheduleProjectColors().get(standalone.projectKey(p,db.indexOf(p)))||'var(--county-blue)';
 const gridWidths={},columnDefs=[['title','Task',220],['plan','Plan',135],['Bucket','Bucket',120],['Assignee','Assigned to',130],['Progress','Progress',120],['Priority','Priority',100],['Due date','Due date',115]];
 let selectedCard='';
 const gridWidth=columns=>38+columns.reduce((total,[k,,width])=>total+(gridWidths[k]||width),0);
 function taskButton(t){return button('task',t.title,'class="card-name" data-id="'+html(t.id)+'"')}
 function cardHtml(row){const {b,t}=row,n=t.checklist.filter(c=>c.done).length;
   const chips=t.labels.map(id=>{const i=b.labels.findIndex(x=>x.id===id);return i<0?'':'<span class="board-chip" style="--label-color:var(--county-'+colors[i%colors.length]+')">'+html(b.labels[i].name)+'</span>'}).join('');
   return '<article class="board-card" aria-label="'+html(t.title)+'" draggable="'+edit+'" data-card="'+html(t.id)+'">'+taskButton(t)+'<p>'+'<span aria-hidden="true">'+({'Completed':'&#10003;','In progress':'&#9680;'}[t.progress]||'&#9675;')+'</span> '+html(t.progress)+' '+pill(t.priority)+'</p>'+chips+
     (t.assignees.length?'<p>'+avatars(t.assignees)+'</p>':'')+(t.due?'<p class="'+(late(t)?'late':'')+'">Due '+html(t.due)+'</p>':'')+
     (t.checklist.length?'<label>Checklist '+n+' / '+t.checklist.length+'<progress value="'+n+'" max="'+t.checklist.length+'"></progress></label>':'')+
     (t.link?button('linked','Project task','class="project-tag" data-id="'+html(t.id)+'"'):'')+'</article>';
 }
 function lanes(b,rows){
   const sets=group==='Bucket'?b.buckets.map(x=>[x.name,x.id,rows.filter(r=>r.t.bucket===x.id)]):[...new Set(rows.flatMap(r=>values(r,group)))].map(name=>[name,'',rows.filter(r=>values(r,group).includes(name))]);
   return '<p class="board-sr" id="boardMoveHelp">To move a task with the keyboard, open its title, change Bucket, and save.</p><div class="board-lanes" aria-describedby="boardMoveHelp">'+sets.map(([name,id,list])=>'<section class="board-lane" aria-label="'+html(name)+'" data-bucket="'+html(id)+'"><h3>'+html(group==='Assignee'?display(name):name)+' ('+list.length+')</h3>'+(edit?button('newTask','Add task',id?'data-bucket="'+html(id)+'"':'data-group-value="'+html(name)+'"'):'')+list.map(cardHtml).join('')+'</section>').join('')+'</div>';
 }
 function table(rows){
   if(!rows.length)return '<p class="planner-empty">'+(filter?'No tasks match this filter.':mode==='mine'?'No Planner tasks are assigned to you.':'This plan has no tasks yet.')+'</p>';
   const columns=mode==='mine'?columnDefs:columnDefs.filter(([key])=>key!=='plan');
   const value=(r,k)=>k==='title'?r.t.title:k==='plan'?r.b.name:values(r,k).map(x=>k==='Assignee'?display(x):x).join(', ');
   const ordered=[...rows].sort((a,b)=>value(a,sort).localeCompare(value(b,sort))*(ascending?1:-1));
   const today=localDay(),end=new Date(today+'T12:00:00Z');end.setUTCDate(end.getUTCDate()+(7-end.getUTCDay())%7);
   const band=t=>!t.due?'No date':t.due<today?(late(t)?'Late':'Completed earlier'):t.due===today?'Today':t.due<=end.toISOString().slice(0,10)?'This week':'Later';
   const groups=mode==='mine'?['Late','Today','This week','Later','No date','Completed earlier'].map(k=>[k,ordered.filter(r=>band(r.t)===k)]):[['',ordered]];
   function row(r){
     const id=html(r.t.id);
     const complete='<input type="checkbox" data-complete="'+id+'" aria-label="Mark '+html(r.t.title)+' complete" '+(r.t.progress==='Completed'?'checked ':'')+(!edit?'disabled':'')+'>';
     return '<tr data-grid-id="'+id+'" class="'+(selectedCard===r.t.id?'is-selected':'')+'"><td>'+complete+'</td>'+columns.map(([k])=>{
       const v=value(r,k);
       return '<td>'+(k==='title'?taskButton(r.t):k==='Assignee'&&r.t.assignees.length?(mode==='grid'?gridPeople(r.t.assignees):avatars(r.t.assignees,true)):['Priority','Progress'].includes(k)?pill(v):k==='Due date'&&!r.t.due?'<span class="quiet">No due date</span>':html(v))+'</td>';
     }).join('')+'</tr>';
   }
   return '<table class="planner-grid" style="width:'+gridWidth(columns)+'px"><colgroup><col style="width:38px">'+columns.map(([k,,w])=>'<col style="width:'+(gridWidths[k]||w)+'px">').join('')+'</colgroup><thead><tr><th aria-label="Complete"></th>'+columns.map(([k,v])=>'<th aria-sort="'+(k===sort?(ascending?'ascending':'descending'):'none')+'">'+button('sort',v+(k===sort?(ascending?' ▲':' ▼'):''),'data-key="'+k+'"')+'<span data-grip="'+k+'" class="planner-grip"></span></th>').join('')+'</tr></thead><tbody>'+groups.filter(([,list])=>list.length).map(([k,list])=>(k?'<tr><th colspan="'+(columns.length+1)+'">'+k+'</th></tr>':'')+list.map(row).join('')).join('')+'</tbody></table>';
 }
 function planCard({p,b}){
   const count=b.cards.length,done=b.cards.filter(t=>t.progress==='Completed').length;
   const dates=b.cards.map(t=>t.due).filter(Boolean).sort();
   return '<article class="plan-card"><span class="plan-tile" style="--tile:'+planColor(p)+'">'+html(initials(b.name))+'</span><div>'+button('choose',b.name,'data-id="'+html(b.id)+'"')+'<small>'+html(p.name)+'</small></div><p>'+quantity(count,'task')+' · '+done+' complete</p><progress max="'+(count||1)+'" value="'+done+'"></progress><p>'+(dates.length?'Last task due '+html(dates.at(-1)):'No due date')+'</p><div>'+avatars([...new Set(b.cards.flatMap(t=>t.assignees))])+'</div></article>';
 }
 function calendarProjects(scope,colors){
   const selected=new Set(accountScheduleView.plannerProjects||[]);
   return db.flatMap((project,i)=>{
     const key=standalone.projectKey(project,i);
     return project.archived||(scope==='custom'&&!selected.has(key))?[]:[{project,key,color:colors.get(key)}];
   });
 }
 function projectCalendarRows(plans){
   return plans.flatMap(({project:p})=>{
     const rows=(p.boards||[]).flatMap(b=>b.cards.map(t=>({p,b,t})));
     const linked=new Set(rows.map(r=>r.t.link));
     const extra=p.tasks.filter(task=>!task.inactive&&!linked.has(standalone.taskKey(task)));
     if(!extra.length)return rows;
     const slots=schedule(p.tasks,p.calendar,db);
     for(const task of extra){
       const slot=slots.get(task.id);
       rows.push({p,projectTask:task,t:{title:task.name,start:date(slot.start),due:date(Math.max(slot.start,slot.end-1)),
         assignees:namesFor(task),progress:task.progress===100?'Completed':task.progress?'In progress':'Not started'}});
     }
     return rows;
   });
 }
 function calendar(rows,projectColors){
   const palette=projectColors||scheduleProjectColors();
   function entry({p,b,t,projectTask},style='',ends=''){
     const key=standalone.projectKey(p,db.indexOf(p)),path=[p.name,b?.name,t.title].filter(Boolean).join(' / ');
     return button(projectTask?'projectTask':'task',t.title,'class="calendar-entry '+ends+'" title="'+html(path)+'" aria-label="'+html(path)+'" style="--project-color:'+palette.get(key)+';'+style+'" data-id="'+html(projectTask?projectTask.id:t.id)+'" data-project="'+html(key)+'"');
   }
   const first=Date.parse(month+'-01')/86400000,start=first-new Date(first*86400000).getUTCDay();
   const boundary=new Date(first*86400000);boundary.setUTCMonth(boundary.getUTCMonth()+1);
   const end=boundary.getTime()/86400000,iso=d=>new Date(d*86400000).toISOString().slice(0,10);
   const ranges=rows.filter(r=>r.t.due).map(row=>{
     const finish=Date.parse(row.t.due)/86400000;
     return {row,finish,begin:row.t.start?Math.min(Date.parse(row.t.start)/86400000,finish):finish};
   }).sort((a,b)=>a.begin-b.begin||b.finish-a.finish||a.row.t.title.localeCompare(b.row.t.title));
   let weeks='';
   for(let week=start;week<end;week+=7){
     const laneEnds=[];let cells='',bars='';
     for(let i=0;i<7;i++){
       const d=week+i,text=iso(d);
       cells+='<div class="calendar-day '+(i===0||i===6?'weekend ':'')+(d<first||d>=end?'outside-month ':'')+(text===localDay()?'today':'')+'"><time datetime="'+text+'" title="'+text+'" aria-label="'+text+'">'+Number(text.slice(-2))+'</time></div>';
     }
     for(const {row,begin,finish} of ranges){
       const left=Math.max(week,begin),right=Math.min(week+6,finish);
       if(left>right)continue;
       let lane=laneEnds.findIndex(last=>last<left);
       if(lane<0)lane=laneEnds.length;
       laneEnds[lane]=right;
       const style='grid-column:'+(left-week+1)+' / span '+(right-left+1)+';grid-row:'+(lane+1);
       bars+=entry(row,style,(left===begin?'starts ':'')+(right===finish?'ends':''));
     }
     weeks+='<div class="calendar-week"><div class="calendar-days">'+cells+'</div><div class="calendar-bars">'+bars+'</div></div>';
   }
   const undated=rows.filter(r=>!r.t.due);
   return '<div class="planner-calendar"><div class="week-labels">'+['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=>'<b>'+x+'</b>').join('')+'</div>'+weeks+'</div>'+(undated.length?'<h3>No due date</h3>'+undated.map(r=>entry(r)).join(''):'');
 }
 function charts(rows){
   const total=rows.length,statuses=['Not started','In progress','Late','Completed'];
   const count=(dim)=>{const result=new Map();for(const r of rows)for(const key of dim==='Progress'?[late(r.t)?'Late':r.t.progress]:values(r,dim))result.set(key,(result.get(key)||0)+1);return result};
   const states=count('Progress'),pct=n=>total?Math.round(100*n/total):0;
   let offset=0;
   const rings=statuses.map(k=>{const start=offset;offset+=total?(states.get(k)||0)*100/total:0;return 'var(--county-'+tone(k)+') '+start+'% '+offset+'%'}).join(',');
   const tiles=statuses.map(k=>'<div class="'+(k==='Late'&&states.get(k)?'late-tile':'')+'" style="--status-color:var(--county-'+(k==='Late'&&!states.get(k)?'line':tone(k))+')">'+html(k)+'<strong>'+ (states.get(k)||0)+'</strong></div>').join('');
   const panels=['Progress','Priority','Bucket','Assignee'].map(dim=>{
     const segments=count(dim),keys=dim==='Progress'?statuses:dim==='Priority'?M.priorities:[...segments.keys()];
     return '<section><h3>'+dim+'</h3>'+(dim==='Assignee'?'<small>% of tasks</small>':'')+(dim==='Progress'?'<div class="progress-donut" style="background:'+(total?'conic-gradient('+rings+')':'var(--county-line)')+'"><strong>'+quantity(total,'task')+'</strong></div>':'')+keys.map(key=>{
       const n=segments.get(key)||0;
       return '<div class="chart-value"><span>'+(dim==='Assignee'&&key!=='Unassigned'?personBadge(key,true):html(key))+'</span><b>'+n+' · '+pct(n)+'%</b></div><div class="chart-track"><i style="width:'+pct(n)+'%;background:var(--county-'+(dim==='Progress'?tone(key):'blue')+')"></i></div>';
     }).join('')+(!keys.length?'<p>No tasks</p>':'')+'</section>';
   }).join('');
   return '<div class="planner-tiles">'+tiles+'</div><div class="board-charts">'+panels+'</div>';
 }
 function render(){
   if(!active)return;
   if(initialRoute&&db.length){current=db[idx]?.boards?.[0]?.id||'';mode=current?'board':'home';initialRoute=false}
   const focus=document.activeElement,remember=root.contains(focus)?[focus.dataset.action,focus.dataset.id,focus.dataset.key,focus.name]:null;
   const filterOpen=!!root.querySelector('[data-filter-menu]')?.parentElement.open;
   const info=chosen(),calendarScope=plannerCalendarScope(info);
   const combined=mode==='schedule'&&calendarScope!=='plan';
   if(!info&&!['home','mine','alerts','schedule'].includes(mode))mode='home';
   personNames.clear();
   for(const name of [...(settings.users||[]),...allCards().flatMap(r=>r.t.assignees)])personNames.set(personKey(name),name);
   const list=entries(),tabs=Object.entries(modeNames),nav=(key,text)=>'<button type="button" data-action="view" data-key="'+key+'" '+(mode===key?'aria-current="page"':'')+'>'+($(railIcons[key])?.querySelector('.command-icon')?.outerHTML||'')+html(text)+'</button>';
   let legend,shown,projectColors;
   if(combined){
     projectColors=scheduleProjectColors();
     legend=document.createElement('section');
     legend.id='plannerLegend';
     legend.setAttribute('aria-label','Project colors');
     legend.innerHTML='<strong>Project colors</strong><ul></ul>';
     shown=renderProjectLegend(calendarProjects(calendarScope,projectColors),legend,render,message,'planner');
   }
   let rows=combined?projectCalendarRows(shown):mode==='mine'||mode==='alerts'?allCards().filter(r=>mine(r.t)):(info?.b.cards||[]).map(t=>({...info,t}));
   const filters=[...new Set(rows.flatMap(r=>values(r,filterBy)))].sort();if(filter)rows=rows.filter(r=>values(r,filterBy).includes(filter));
   const planPage=info&&['board','grid','schedule','charts'].includes(mode)&&!combined;
   const controls=edit?(mode==='home'?button('newPlan','New plan','class="primary"'):planPage?(mode==='charts'?'':button('newTask','Add task','class="primary"'))+menu('…',button('buckets','Buckets')+button('labels','Labels')+button('template','Save template')+button('send','Send to Planner'),'aria-label="Plan actions"'):''):'';
   const cutoff=M.nextDate(localDay(),'Weekly'),assigned=allCards().filter(r=>mine(r.t)&&r.t.progress!=='Completed');
   const alerts=settingsReady?assigned.flatMap(r=>{
     const notices=[];if(settings.assignment)notices.push([r,'Assigned to you','assigned']);
     if(settings.due&&r.t.due&&r.t.due<=cutoff)notices.push([r,r.t.due<localDay()?'Overdue':'Due within seven days','due:'+r.t.due]);return notices;
   }):[];
   const seenKey='county.alerts.'+account();let seen=[];try{seen=JSON.parse(localStorage.getItem(seenKey)||'[]')}catch{}
   const signature=([r,reason,k])=>r.t.id+'/'+k,unread=alerts.filter(a=>!seen.includes(signature(a))).length;
   let body='';if(mode==='home')body=list.length?'<div class="plan-list">'+list.map(planCard).join('')+'</div>':'<p>No plans yet.</p>';
   else if(mode==='board')body=lanes(info.b,rows);
   else if(mode==='grid'||mode==='mine')body=table(rows);
   else if(mode==='schedule')body=combined&&!legend.hidden&&!shown.length?'<p>'+html(legendEmptyMessage)+'</p>':calendar(rows,projectColors);
   else if(mode==='charts')body=charts(rows);
   else {body=alerts.length?alerts.map(([r,reason])=>'<article class="board-card"><strong>'+html(reason)+'</strong> · '+taskButton(r.t)+'<p>'+html(r.b.name+(r.t.due?' · '+r.t.due:''))+'</p></article>').join(''):'<p>No active notifications.</p>';
     if(settingsReady)localStorage.setItem(seenKey,JSON.stringify(alerts.map(signature)))}
   const breadcrumb=(p,b)=>p.name.trim()===b.name.trim()?b.name:p.name+' / '+b.name;
   const switcher=menu(info?breadcrumb(info.p,info.b):'Choose plan',list.map(({p,b})=>button('choose',breadcrumb(p,b),'data-id="'+html(b.id)+'"')).join('')||'No plans yet','name="plan" aria-label="Switch plan"');
   const filtering=menu(filter?'Filter · '+(filterBy==='Assignee'?display(filter):filter):'Filter',(mode==='board'?field('Group by',sel('group',dims.map(x=>[x,x]),group)):'')+field('Filter by',sel('filterBy',dims.map(x=>[x,x]),filterBy))+field('Value',sel('filter',[['','All'],...filters.map(x=>[x,filterBy==='Assignee'?display(x):x])],filter)),'data-filter-menu');
   const monthNames=Array.from({length:12},(_,i)=>new Intl.DateTimeFormat(undefined,{month:'long'}).format(new Date(2000,i,1)));
   const monthPicker=button('monthPrev','‹','aria-label="Previous month"')+menu(monthNames[Number(month.slice(5))-1]+' '+month.slice(0,4),field('Month',sel('pickMonth',monthNames.map((x,i)=>[String(i+1).padStart(2,'0'),x]),month.slice(5)))+field('Year','<input name="pickYear" type="number" min="1000" max="9999" value="'+month.slice(0,4)+'">'))+button('monthNext','›','aria-label="Next month"')+button('today','Today');
   const scope=field('Show',sel('calendarScope',[...(info?[['plan','Current plan']]:[]),['all','All projects'],['custom','Choose projects…']],calendarScope))+(calendarScope==='custom'?button('changeProjects','Change projects'):'')+(accountScheduleView.groups?.length?button('manageGroups','Manage groups'):'')+(accountScheduleView.groups?.length||accountScheduleView.sharedGroups?.length?button('meeting','Staff meeting'):'');
   root.innerHTML='<div class="board-bar"><strong>Planner</strong>'+switcher+button('prefs','Notification settings')+button('back','Project Professional')+'</div><div class="board-frame"><aside class="board-rail" aria-label="Planner views">'+['mine','home','alerts'].map(k=>nav(k,modeNames[k]+(k==='alerts'&&unread&&mode!=='alerts'?' ('+unread+')':''))).join('')+(info?'<h3>'+html(info.b.name)+'</h3>'+tabs.slice(0,4).map(([k,v])=>nav(k,v)).join(''):'')+'<h3>Recent plans</h3>'+recent().map(id=>list.find(x=>x.b.id===id)).filter(Boolean).map(({p,b})=>button('choose',b.name,'data-id="'+html(b.id)+'" data-recent style="--tile:'+planColor(p)+'" '+(b.id===current?'aria-current="true"':''))).join('')+'</aside><div class="board-main"><div class="board-tools"><h2>'+html(modeNames[mode])+'</h2>'+controls+'</div>'+
   (!['home','alerts'].includes(mode)?'<div class="board-tools">'+(mode==='schedule'?monthPicker+scope:'')+filtering+'</div>':'')+
   '<p class="board-feedback" role="status">'+html(lastMessage)+'</p><div class="board-content">'+body+'</div></div></div>';
   if(mode==='schedule')populateScheduleGroups(root.querySelector('[name=calendarScope]'),calendarScope,'planner');
   if(filterOpen&&root.querySelector('[data-filter-menu]'))root.querySelector('[data-filter-menu]').parentElement.open=true;
   if(legend)root.querySelector('.board-content').prepend(legend);
   if(remember){const [action,id,key,name]=remember;const equivalent=[...root.querySelectorAll('button,select,input')].find(x=>name?x.name===name:action&&x.dataset.action===action&&x.dataset.id===id&&x.dataset.key===key);equivalent?.focus({preventScroll:true})}
 }
 function newPlan(){
   const available=projects(),templates=available.flatMap(p=>p.boardTemplates||[]);
   modal('Create plan',field('Plan name',inp('name',''),true)+field('Project',sel('project',available.map(p=>[standalone.projectKey(p,db.indexOf(p)),p.name]),db[idx]&&standalone.projectKey(db[idx],idx)))+
    field('Template',sel('template',[['','Blank plan'],...templates.map(t=>[t.id,t.name])],'')),async f=>{
      const name=f.get('name').trim();if(!name)throw Error('Enter a plan name.');const src=templates.find(x=>x.id===f.get('template')),b=src?M.template(src,name):M.plan(name);
      await mutate(next=>{const p=next.find((p,i)=>standalone.projectKey(p,i)===f.get('project')&&!p.archived);if(!p)throw Error('Choose an active project.');(p.boards??=[]).push(b)});choose(b.id);
    },'Create plan');
 }
 function manage(kind){
   const {b}=chosen(),id=b.id,isBucket=kind==='buckets',items=b[kind],title=isBucket?'Buckets':'Labels';
   const markup=field(title,sel('item',[['','New '+(isBucket?'bucket':'label')],...items.map(x=>[x.id,x.name])],''),true)+field('Name',inp('name','',isBucket?100:60,false),true)+field('Action',sel('operation',(isBucket?['Save','Move up','Move down','Delete']:['Save','Delete']).map(x=>[x,x]),'Save'));
   const d=modal(title,markup,async f=>{const key=f.get('item'),name=f.get('name').trim(),op=f.get('operation');
     if(op==='Delete'&&!confirm(isBucket?'Delete this bucket and move its tasks to the first remaining bucket?':'Remove this label from all tasks in the plan?'))return;
     await mutate(next=>{const {b}=resolve(next,id),list=b[kind],i=list.findIndex(v=>v.id===key);
       if(key&&i<0)throw Error('Item removed.');
       if(op==='Save'){if(!name)throw Error('Enter a name.');if(list.some((x,j)=>j!==i&&x.name.toLowerCase()===name.toLowerCase()))throw Error('This name already exists.');
         if(i>=0)list[i].name=name;else {if(!isBucket&&list.length>=25)throw Error('A plan supports 25 labels.');list.push(M.bucket(name))}}
       else{if(i<0)throw Error('Choose an existing item.');if(op==='Delete'){if(isBucket&&list.length===1)throw Error('Keep at least one bucket.');list.splice(i,1);
         for(const t of b.cards){if(isBucket&&t.bucket===key)t.bucket=list[0].id;if(!isBucket)t.labels=t.labels.filter(x=>x!==key)}}
         else{const j=i+(op==='Move up'?-1:1);if(j>=0&&j<list.length)[list[i],list[j]]=[list[j],list[i]]}}
     });
   });d.querySelector('[name=item]').onchange=e=>d.querySelector('[name=name]').value=items.find(x=>x.id===e.target.value)?.name||'';
 }
 function checkboxes(name,pairs,selected){return '<div class="checks">'+pairs.map(([id,text])=>'<label><input type="checkbox" name="'+name+'" value="'+html(id)+'" '+(selected.includes(id)?'checked':'')+'>'+html(text)+'</label>').join('')+'</div>'}
 function linked(id){const row=findCard(id);if(!row)return;const g=row.p.tasks.find(t=>standalone.taskKey(t)===row.t.link);if(!g)return message('Linked project task is unavailable.');
   idx=db.indexOf(row.p);selected=g.id;view('gantt');goBack();draw();requestAnimationFrame(()=>$('rows').querySelector('[data-id="'+g.id+'"]')?.scrollIntoView({block:'nearest'}));}
 async function thread(id,host){
   const load=async()=>{const rows=await request('thread',null,{task:id});if(!host.isConnected)return;
     host.querySelector('div').innerHTML=rows.map(r=>'<article><strong>'+html(display(r.author))+'</strong> · '+html(displayTimestamp(r.time))+'<br>'+
       (r.kind==='comment'?html(r.body):r.kind==='link'?'<a target="_blank" rel="noopener noreferrer" href="'+html(r.body)+'">'+html(r.body)+'</a>':'<a href="planner.aspx?op=download&amp;task='+encodeURIComponent(id)+'&amp;id='+r.id+'">'+html(r.body)+'</a>')+'</article>').join('')||'No entries yet.'};
   host.innerHTML='<h3>Comments and attachments</h3><div aria-live="polite"></div>';
   if(settings.role!=='Reader'){
     const tools=document.createElement('section');tools.innerHTML='<label>Comment or web link<input maxlength="2000"></label><button type="button" data-kind="comment">Post comment</button> <button type="button" data-kind="link">Attach link</button><label>File (up to 1 MB)<input type="file"></label><button type="button" data-kind="file">Upload file</button><p role="status"></p>';
     host.append(tools);tools.onclick=async e=>{const k=e.target.dataset.kind;if(!k)return;const control=e.target;control.disabled=true;
       try{const form=new FormData();form.set('kind',k);if(k==='file'){const f=tools.querySelector('[type=file]').files[0];if(!f||f.size>1048576)throw Error('Choose a file up to 1 MB.');form.set('file',f)}else form.set('body',tools.querySelector('input').value);
         await request('thread',form,{task:id});tools.querySelector('input').value='';tools.querySelector('[type=file]').value='';await load();tools.querySelector('p').textContent='Saved.'}
       catch(err){tools.querySelector('p').textContent=err.message}finally{control.disabled=false}};
   }
   try{await load()}catch(e){host.querySelector('div').textContent=e.message}
 }
 async function saveFields(boardId,t,existing,inputs,changed){
     const apply=next=>{const {p,b}=resolve(next,boardId);let item=b.cards.find(x=>x.id===t.id);
       if(existing&&!item)throw Error('Task was moved or deleted.');if(!existing){item=M.card('',inputs.bucket);item.id=t.id;b.cards.push(item)}
       const previous=item.progress;for(const k of changed)item[k]=structuredClone(inputs[k]);
       if(item.link){const g=p.tasks.find(x=>standalone.taskKey(x)===item.link);
         if(!g||b.cards.some(x=>x!==item&&x.link===item.link))throw Error('Choose an available project task.');
         if(changed.includes('link')){const slot=schedule(p.tasks,p.calendar,next).get(g.id);const ref=M.send(M.plan('projection'),g,slot,item.link,[]);Object.assign(item,{start:ref.start,due:ref.due,progress:ref.progress});M.note(item,'Linked to '+g.name+'.',account())}
         else{const fields=changed.filter(k=>['progress','start','due'].includes(k));if(fields.length){M.applyLinked(p,item,fields,schedule(p.tasks,p.calendar,next).get(g.id)?.calendar||workingCalendar(p.calendar));M.note(item,'Planner updated '+fields.join(', ')+'.',account())}}
       }
       M.recurring(b,item,previous);
     };
     try{await mutate(apply)}catch(e){
       if(!existing||!t.link||!changed.length||changed.some(k=>!['start','due','progress'].includes(k))||!e.message.startsWith('A teammate'))throw e;
       await mutate(next=>{const {b}=resolve(next,boardId),item=b.cards.find(c=>c.id===t.id);if(item?.link!==t.link)throw Error('Task link changed.');apply(next);M.note(item,'Concurrent linked edit: latest Planner save applied.',account())});
     }
 }
 function detail(row,bucketId,groupValue){
   const {b,p}=row,existing=row.t,t=existing||M.card('',bucketId||b.buckets[0].id),boardId=b.id;
   if(!existing&&groupValue){
     if(group==='Assignee'&&groupValue!=='Unassigned')t.assignees=[settings.users.find(n=>personKey(n)===groupValue)||personNames.get(groupValue)||groupValue];
     if(group==='Priority')t.priority=groupValue;
     if(group==='Progress')t.progress=groupValue;
     if(group==='Due date'&&groupValue!=='No due date')t.due=groupValue;
     if(group==='Label')t.labels=b.labels.filter(l=>l.name===groupValue).map(l=>l.id);
   }
   const assignmentKey=assignmentSyncOn?n=>String(n).toLowerCase():personKey;
   const choices=[...(settings.users||[]),...t.assignees];
   const accounts=assignmentSyncOn?[...new Map(choices.map(n=>[assignmentKey(n),n])).values()]:uniquePeople(choices);
   const markup=field('Title',inp('title',t.title,200),true)+field('Bucket',sel('bucket',b.buckets.map(x=>[x.id,x.name]),t.bucket))+field('Progress',sel('progress',M.progress.map(x=>[x,x]),t.progress))+
     field('Start','<input type="date" name="start" value="'+html(t.start)+'">')+field('Due','<input type="date" name="due" value="'+html(t.due)+'">')+
     field('Priority',sel('priority',M.priorities.map(x=>[x,x]),t.priority))+field('Repeat',sel('recurrence',[['','Never'],...['Daily','Weekly','Monthly'].map(x=>[x,x])],t.recurrence))+
     field('Description','<textarea name="notes" maxlength="8000">'+html(t.notes)+'</textarea>',true)+
     '<fieldset><legend>Assigned to</legend>'+checkboxes('assignees',accounts.map(x=>[x,display(x)]),accounts.filter(n=>t.assignees.some(a=>assignmentKey(a)===assignmentKey(n))))+'</fieldset><fieldset><legend>Labels</legend>'+checkboxes('labels',b.labels.map(x=>[x.id,x.name]),t.labels)+'</fieldset>'+
     '<fieldset class="wide"><legend>Checklist</legend>'+checkboxes('done',t.checklist.map(x=>[x.id,x.title]),t.checklist.filter(x=>x.done).map(x=>x.id))+field('Add items, one per line','<textarea name="newChecks"></textarea>')+'</fieldset>'+
     field('Linked Project Professional task',sel('link',[['','Unlinked'],...p.tasks.filter(x=>!x.inactive).map(x=>[standalone.taskKey(x),x.id+' · '+x.name])],t.link||''),true)+
     (existing?'<div class="wide" data-extras></div>':'');
   const d=modal(existing?'Task details':'Add task',markup,edit?async f=>{
     const inputs=Object.fromEntries(['title','notes','bucket','start','due','priority','progress','recurrence','link'].map(k=>[k,f.get(k).trim()]));
     if(!inputs.title||inputs.due&&inputs.start>inputs.due)throw Error('Enter a title and a due date on or after the start.');
     inputs.link=inputs.link||null;inputs.labels=f.getAll('labels');const picked=f.getAll('assignees');
     const before=new Set(t.assignees.map(assignmentKey));
     inputs.assignees=picked.length===before.size&&picked.every(n=>before.has(assignmentKey(n)))?t.assignees:picked;
     inputs.checklist=t.checklist.map(c=>({...c,done:f.getAll('done').includes(c.id)}));for(const title of f.get('newChecks').split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){if(title.length>200)throw Error('Checklist titles may contain up to 200 characters.');inputs.checklist.push(M.check(title))}
     const changed=Object.keys(inputs).filter(k=>!existing||JSON.stringify(inputs[k])!==JSON.stringify(t[k]));
     await saveFields(boardId,t,!!existing,inputs,changed);
   }:null);
   if(!edit)d.querySelectorAll('input,select,textarea').forEach(x=>x.disabled=true);
   if(!existing)return;
   const extra=d.querySelector('[data-extras]');
   extra.innerHTML=(t.link?button('linked','Open linked project task'):'')+(edit?button('copy','Copy task')+button('move','Move to plan')+button('delete','Delete task'):'')+
    ((t.audit||[]).length?'<details><summary>Link history</summary>'+t.audit.map(n=>'<p>'+html(displayTimestamp(n.time)+' · '+display(n.actor)+' · '+n.message)+'</p>').join('')+'</details>':'')+'<section></section>';
   extra.onclick=async e=>{const a=e.target.dataset.action;if(!a)return;
     try{if(a==='linked'){d.close();linked(t.id);return}
       if(a==='delete'){if(!confirm('Delete "'+t.title+'"?'))return;await mutate(next=>{const {b}=resolve(next,boardId);b.cards=b.cards.filter(x=>x.id!==t.id)});d.close();return}
       const targets=entries().filter(x=>a==='copy'||x.b.id!==boardId);if(!targets.length)throw Error('Create another plan first.');
       modal(a==='copy'?'Copy task':'Move task',field('Destination plan',sel('destination',targets.map(x=>[x.b.id,x.p.name+' / '+x.b.name]),targets[0].b.id),true),async f=>{
         await mutate(next=>{const src=resolve(next,boardId),dest=resolve(next,f.get('destination')),original=src.b.cards.find(c=>c.id===t.id);
           if(!original)throw Error('Task no longer available.');
           const item=a==='copy'?M.copy(original,dest.b.buckets[0].id):original;
           if(a==='move'){src.b.cards=src.b.cards.filter(x=>x.id!==item.id);if(src.p!==dest.p||dest.b.cards.some(c=>c.link===item.link)){if(item.link)M.note(item,'Link cleared on move.',account());item.link=null}}
           if(src.b!==dest.b){item.labels=item.labels.map(id=>src.b.labels.find(l=>l.id===id)).filter(Boolean).map(l=>{let other=dest.b.labels.find(k=>k.name===l.name);if(!other){if(dest.b.labels.length>=25)throw Error('Destination label limit reached.');other=M.bucket(l.name);dest.b.labels.push(other)}return other.id})}
           M.move(item,dest.b.buckets[0]);dest.b.cards.push(item);
         });d.close();choose(f.get('destination'));
       },a==='copy'?'Copy':'Move');
     }catch(err){d.querySelector('[role=alert]').textContent=err.message}};
   thread(t.id,extra.querySelector('section'));
 }
 function sendDialog(){
   const p=db[idx];if(!edit||!p)return;
   const candidates=p.tasks.filter(t=>!t.inactive);if(!candidates.length){alert('Add a project task first.');return}
   const projectKey=standalone.projectKey(p,idx),available=p.boards||[];
   const d=modal('Send to Planner',field('Destination plan',sel('plan',[...available.map(b=>[b.id,b.name]),['','Create a team plan']],chosen()?.p===p?current:available[0]?.id||''),true)+
    '<fieldset class="wide"><legend>Gantt tasks</legend>'+checkboxes('ids',candidates.map(t=>[String(t.id),t.id+' · '+t.name]),selected?[String(selected)]:[])+'</fieldset>',async f=>{
      const ids=f.getAll('ids').map(Number);if(!ids.length)throw Error('Choose at least one task.');let destination=f.get('plan');
      await mutate(next=>{const project=next.find((q,i)=>standalone.projectKey(q,i)===projectKey);if(!project)throw Error('Project no longer available.');
        let b;if(destination)b=resolve(next,destination).b;else{b=M.plan(project.name+' team');(project.boards??=[]).push(b);destination=b.id}
        const slots=schedule(project.tasks,project.calendar,next);for(const id of ids){const g=project.tasks.find(g=>g.id===id);if(!g)throw Error('Task no longer available.');M.send(b,g,slots.get(id),standalone.taskKey(g),settings.users)}
      });if(!active){location.hash='planner';route()}choose(destination);
    },'Send to Planner');return d;
 }
 $('rows').addEventListener('county-send-to-planner',sendDialog);
 root.onchange=async e=>{const {name,value}=e.target;if(e.target.dataset.complete){
     const row=findCard(e.target.dataset.complete);if(!edit||!row)return;
     e.target.disabled=true;
     try{await saveFields(row.b.id,row.t,true,{progress:e.target.checked?'Completed':'Not started'},['progress'])}
     catch(err){render();message(err.message)}return;
   }
   if(name==='pickMonth')month=month.slice(0,5)+value;
   if(name==='pickYear'&&e.target.validity.valid&&value.length===4)month=value+month.slice(4);
   if(name==='plan'){if(value)choose(value);return}
   if(name==='calendarScope'){
     populateScheduleGroups(e.target,plannerCalendarScope(chosen()),'planner');
     if(value.startsWith('group:')||value.startsWith('shared:')){
       filter='';
       if(!await applyScheduleGroup('planner',value))message('Could not apply the saved project group. Please try again.');
       return;
     }
     if(value==='custom'){chooseScheduleProjects('planner');return}
     filter='';
     if(!await saveScheduleView({planner:value}))message('Could not save the Planner calendar setting. Please try again.');
     return;
   }if(name==='group')group=value;if(name==='filterBy'){filterBy=value;filter=''}if(name==='filter')filter=value;if(name==='month'&&value)month=value;render()};
 root.onclick=async e=>{const el=e.target.closest('[data-action]');if(!el)return;const {action,id,key}=el.dataset;
   try{switch(action){
     case 'monthPrev':case 'monthNext':{
       const d=new Date(month+'-01T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+(action==='monthPrev'?-1:1));month=d.toISOString().slice(0,7);render();break;
     }
     case 'today':month=localDay().slice(0,7);render();break;
     case 'back':goBack();break;
     case 'view':mode=key;filter='';render();break;
     case 'choose':choose(id);break;
     case 'meeting':openStaffMeeting(root.querySelector('[name=calendarScope]').value);break;
     case 'manageGroups':manageProjectGroups('planner');break;
     case 'changeProjects':chooseScheduleProjects('planner');break;
     case 'newPlan':newPlan();break;
     case 'task':{const row=findCard(id);if(row)detail(row);break}
     case 'projectTask':{
       const owner=db.findIndex((p,i)=>!p.archived&&standalone.projectKey(p,i)===el.dataset.project);
       if(owner>=0&&db[owner].tasks.some(t=>t.id===Number(id))){idx=owner;selected=Number(id);view('inspector');goBack();draw()}
       break;
     }
     case 'linked':linked(id);break;
     case 'newTask':detail(chosen(),el.dataset.bucket,el.dataset.groupValue);break;
     case 'buckets':case 'labels':manage(action);break;
     case 'send':sendDialog();break;
     case 'sort':ascending=sort===key?!ascending:true;sort=key;render();break;
     case 'template':{const {b}=chosen();modal('Save plan template',field('Template name',inp('title',b.name),true),async f=>{await mutate(next=>{const src=resolve(next,b.id);(src.p.boardTemplates??=[]).push(M.template(src.b,f.get('title').trim()))})});break}
     case 'prefs':modal('Notification settings',checkboxes('prefs',[['assignment','Show assignments'],['due','Show upcoming and overdue tasks']],['assignment','due'].filter(k=>settings[k])),async f=>{const checked=f.getAll('prefs');settings=await request('settings',new URLSearchParams({assignment:checked.includes('assignment'),due:checked.includes('due')}));render()});break;
   }}catch(err){message(err.message)}};
 root.addEventListener('click',e=>{
   const row=e.target.closest('[data-grid-id]');
   if(row){selectedCard=row.dataset.gridId;root.querySelectorAll('[data-grid-id]').forEach(r=>r.classList.toggle('is-selected',r===row))}
   for(const d of root.querySelectorAll('.planner-menu[open]'))if(!d.contains(e.target))d.open=false;
 });
 root.addEventListener('keydown',e=>{
   const d=e.target.closest('.planner-menu[open]');if(e.key==='Escape'&&d){d.open=false;d.querySelector('summary').focus()}
 });
 root.addEventListener('pointerdown',e=>{
   const grip=e.target.closest('[data-grip]');if(!grip||e.button!==0)return;
   e.preventDefault();grip.setPointerCapture(e.pointerId);
   const th=grip.closest('th'),col=th.closest('table').querySelectorAll('col')[th.cellIndex],width=th.offsetWidth,x=e.clientX;
   grip.onpointermove=move=>{gridWidths[grip.dataset.grip]=Math.max(75,width+move.clientX-x);col.style.width=gridWidths[grip.dataset.grip]+'px';th.closest('table').style.width=gridWidth(columnDefs.filter(([k])=>th.parentElement.querySelector('[data-grip="'+k+'"]')))+'px'};
   grip.onlostpointercapture=()=>{grip.onpointermove=null};
 });
 root.ondragstart=e=>{const c=e.target.closest('[data-card]');if(c&&edit)e.dataTransfer.setData('application/x-county-card',c.dataset.card)};
 root.ondragover=e=>{if(edit&&e.target.closest('.board-lane[data-bucket]:not([data-bucket=""])'))e.preventDefault()};
 root.ondrop=async e=>{const lane=e.target.closest('.board-lane[data-bucket]');if(!lane||!lane.dataset.bucket||!edit)return;e.preventDefault();
   const row=findCard(e.dataTransfer.getData('application/x-county-card'));if(!row||row.b.id!==current)return;
   try{await mutate(next=>{const {b}=resolve(next,row.b.id),t=b.cards.find(c=>c.id===row.t.id),dest=b.buckets.find(x=>x.id===lane.dataset.bucket);if(!t||!dest)throw Error('Task or bucket removed.');M.move(t,dest)})}catch(err){message(err.message)}};
 window.addEventListener('county-meeting-card',e=>{
   const row=findCard(e.detail);if(!row)return;
   location.hash='planner';route();choose(row.b.id);detail(row);
 });
 route();
})();
