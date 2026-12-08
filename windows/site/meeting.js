'use strict';
function meetingTasks(members){
 const included=new Set(members),rows=[];
 db.forEach((project,index)=>{
   const owner=standalone.projectKey(project,index);
   if(project.archived||!included.has(owner))return;
   const slots=schedule(project.tasks,project.calendar,db);
   const taskKeys=new Set(project.tasks.map(t=>standalone.taskKey(t)));
   for(const t of project.tasks){
     if(t.inactive)continue;
     const slot=slots.get(t.id);
     rows.push({key:JSON.stringify([owner,'task',standalone.taskKey(t)]),owner,taskId:t.id,project:project.name,title:t.name,
       start:date(slot.start),finish:date(Math.max(slot.start,slot.end-1)),deadline:t.deadline||'',assigned:t.resource||'Unassigned',
       progress:(t.progress||0)+'%',complete:t.progress===100,milestone:!t.days});
   }
   for(const plan of project.boards||[])for(const card of plan.cards){
     if(card.link&&taskKeys.has(card.link))continue;
     rows.push({key:JSON.stringify([owner,'card',card.id]),owner,cardId:card.id,project:project.name,title:card.title,
       start:card.start||'',finish:card.due||'',deadline:'',assigned:card.assignees.join(', ')||'Unassigned',
       progress:card.progress,complete:card.progress==='Completed',milestone:false});
   }
 });
 return rows;
}

function meetingChanges(previous,current){
 const old=new Map(previous.map(row=>[row.key,row])),changes=[];
 const fields={project:'Project',title:'Task name',start:'Start',finish:'Finish',deadline:'Deadline',assigned:'Assigned to',progress:'Progress'};
 for(const row of current){
   const prior=old.get(row.key);
   if(!prior){changes.push({row,text:'Added to this group schedule.'});continue}
   old.delete(row.key);
   const details=[];
   for(const [field,label] of Object.entries(fields)){
     if(prior[field]!==row[field])details.push(label+' changed from '+(prior[field]||'none')+' to '+(row[field]||'none')+'.');
   }
   if(prior.milestone!==row.milestone)details.push(row.milestone?'Now a milestone.':'Now a scheduled task.');
   if(details.length)changes.push({row,text:details.join(' ')});
 }
 for(const row of old.values())changes.push({row,text:'Removed from this group schedule.',removed:true});
 return changes;
}

async function meetingRequest(group,workspace,review){
 const params=new URLSearchParams({owner:group.ownerSid||'',name:group.name,workspace});
 if(review)for(const [key,val] of Object.entries(review))params.set(key,val);
 const response=await fetch(review?'meeting.aspx':'meeting.aspx?'+params,review?
   {method:'POST',headers:{'X-Meridian':'meeting'},body:params}:{cache:'no-store'});
 if(!response.ok)throw Error(response.status===409?'The schedule or your review changed. Select Refresh meeting before marking it reviewed.':
   response.status===403?'This group is no longer available to your account.':'Could not access your meeting review. Try refreshing the meeting.');
 return response.json();
}

function openStaffMeeting(selection){
 const groups=[...(accountScheduleView.groups||[]),...(accountScheduleView.sharedGroups||[])];
 if(!groups.length){meetingIntro();return}
 const dialog=document.createElement('dialog');
 dialog.id='staffMeeting';dialog.setAttribute('aria-labelledby','meetingTitle');
 dialog.style.cssText='width:min(940px,92vw);max-height:85vh;overflow:auto';
 dialog.innerHTML='<h2 id="meetingTitle">Staff meeting</h2><label>Project group <select></select></label> <button data-action="refresh">Refresh meeting</button><p role="status"></p><article></article><footer><button data-action="print">Print agenda</button><button data-action="review">Mark reviewed</button><button data-action="close">Close</button></footer>';
 const select=dialog.querySelector('select'),status=dialog.querySelector('[role=status]'),article=dialog.querySelector('article');
 const control=key=>dialog.querySelector('[data-action="'+key+'"]');
 for(const g of groups)select.add(new Option(g.name+(g.owner?' ('+g.owner+')':''),groupOptionValue(g)));
 if(groups.some(g=>groupOptionValue(g)===selection))select.value=selection;
 let current=null,checkpoint=null,workspace=null,serial=0;
 const cell=v=>'<td>'+esc(String(v??''))+'</td>';
 function render(){
   const today=todayIso(),last=date(Date.parse(today)/day+13);
   const due=row=>row.deadline&&(!row.finish||row.deadline<row.finish)?row.deadline:row.finish;
   const open=current.filter(r=>!r.complete&&due(r)).sort((a,b)=>due(a).localeCompare(due(b))||a.title.localeCompare(b.title));
   function task(row){return '<button type="button" data-task="'+esc(row.key)+'">'+esc(row.title)+'</button>'}
   function section(title,rows){
     let out='<h4>'+title+' ('+rows.length+')</h4>';
     if(!rows.length)return out+'<p>None scheduled.</p>';
     return out+'<table><thead><tr><th>Project</th><th>Task</th><th>Assigned to</th><th>Due</th><th>Progress</th></tr></thead><tbody>'+
       rows.map(r=>'<tr>'+cell(r.project)+'<td>'+task(r)+'</td>'+cell(r.assigned)+cell(due(r))+cell(r.progress)+'</tr>').join('')+'</tbody></table>';
   }
   const upcoming=open.filter(r=>due(r)>=today&&due(r)<=last);
   let out='<h2>'+esc(select.selectedOptions[0].text)+'</h2><h3>Weekly look-ahead</h3><p>'+today+' through '+last+'</p>'+
     section('Overdue',open.filter(r=>due(r)<today))+section('Due in the next two weeks',upcoming.filter(r=>!r.milestone))+section('Upcoming milestones',upcoming.filter(r=>r.milestone))+
     '<h3>What changed since I last checked?</h3>';
   if(checkpoint.previous===null)out+='<p>This is your first review. Choose Mark reviewed to start tracking changes.</p>';
   else{
     const changes=meetingChanges(checkpoint.previous,current);
     out+='<p>Compared with your review on '+esc(displayTimestamp(checkpoint.reviewed))+'.</p>';
     out+=changes.length?'<ul>'+changes.map(c=>'<li>'+esc(c.row.project)+' / '+(c.removed?esc(c.row.title):task(c.row))+' — '+esc(c.text)+'</li>').join('')+'</ul>':'<p>No task changes since your review.</p>';
   }
   article.innerHTML=out;
 }
 async function load(){
   const version=++serial,group=groups[select.selectedIndex];
   current=null;article.replaceChildren();control('print').disabled=control('review').disabled=true;status.textContent='Loading meeting…';
   try{
     await read();
     if(version!==serial||!dialog.open)return;
     const stamp=rev,data=await meetingRequest(group,stamp);
     if(version!==serial||!dialog.open)return;
     if(rev!==stamp)throw Error('The schedule changed. Select Refresh meeting.');
     workspace=stamp;checkpoint=data;current=meetingTasks(data.members);render();
     status.textContent='';control('print').disabled=control('review').disabled=false;
   }catch(e){if(version===serial)status.textContent=e.message}
 }
 control('review').onclick=async()=>{
   if(!current)return;
   control('review').disabled=select.disabled=control('refresh').disabled=true;
   try{
     checkpoint=await meetingRequest(groups[select.selectedIndex],workspace,{snapshot:JSON.stringify(current),expected:checkpoint.token||'',groupRevision:checkpoint.revision});
     render();status.textContent='Review saved to your account.';
   }catch(e){status.textContent=e.message}
   finally{select.disabled=control('refresh').disabled=control('review').disabled=false}
 };
 control('print').onclick=()=>{
   const w=window.open('','_blank');if(!w){status.textContent='Allow the print window and try again.';return}
   w.document.title=select.selectedOptions[0].text+' - Staff meeting';
   const copy=article.cloneNode(true);copy.querySelectorAll('button').forEach(b=>b.replaceWith(b.textContent));
   const style=w.document.createElement('style');
   style.textContent='@page{margin:12mm}body{font:10pt Segoe UI,sans-serif}h2,h3,h4{break-after:avoid}table{width:100%;border-collapse:collapse}td,th{padding:3px;text-align:left;border-bottom:1px solid silver}tr,li{break-inside:avoid}';
   w.document.head.append(style);w.document.body.append(copy);w.focus();w.print();
 };
 article.onclick=e=>{
   const button=e.target.closest('[data-task]');if(!button)return;
   const row=current.find(r=>r.key===button.dataset.task);if(!row)return;
   dialog.close();
   if(row.cardId){window.dispatchEvent(new CustomEvent('county-meeting-card',{detail:row.cardId}));return}
   if(location.hash==='#planner'){
     location.hash='';
     history.replaceState(history.state,'',location.pathname+location.search);
   }
   openOwnedTask({dataset:{owner:row.owner,inspect:row.taskId}});
 };
 select.onchange=control('refresh').onclick=load;control('close').onclick=()=>dialog.close();
 dialog.onclose=()=>{serial++;dialog.remove()};
 document.body.append(dialog);dialog.showModal();load();
}
// Without a saved group there is nothing to review yet: explain project groups and offer to create one.
function meetingIntro(){
 const dialog=document.createElement('dialog');
 dialog.id='meetingIntro';dialog.setAttribute('aria-labelledby','meetingIntroTitle');dialog.style.maxWidth='min(520px,92vw)';
 dialog.innerHTML='<h2 id="meetingIntroTitle">Staff meeting</h2><p>A staff meeting reviews a <strong>project group</strong>: the projects you go over together each week. It shows overdue work, the next two weeks, and what changed since your last review.</p><p>You don’t have a project group yet. Create one to start.</p><footer><button type="button" data-action="close">Cancel</button><button type="button" class="primary" data-action="create">Create a project group</button></footer>';
 dialog.querySelector('[data-action=close]').onclick=()=>dialog.close();
 dialog.querySelector('[data-action=create]').onclick=()=>{
   dialog.close();
   if(!['gantt','calendar'].includes(activeMode))view('gantt');
   chooseScheduleProjects(undefined,{requireGroup:true,then:()=>openStaffMeeting($('scheduleScope').value)});
 };
 dialog.onclose=()=>dialog.remove();
 document.body.append(dialog);dialog.showModal();
}
$('meetingOpen').onclick=()=>openStaffMeeting($('scheduleScope').value);
$('meetingCommand').onclick=()=>openStaffMeeting(['gantt','calendar'].includes(activeMode)?$('scheduleScope').value:'');
