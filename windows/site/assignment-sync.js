// Loaded before the scheduler's inline script. Reuse the existing command handlers for mixed edits.
let assignmentSyncOn=false;
async function assignmentRequest(op,fields){
 const options=fields?{method:'POST',headers:{'X-Meridian':'assignment'},body:new URLSearchParams(fields)}:{cache:'no-store'};
 const res=await fetch('assignment-sync.aspx?op='+op,options);
 if(!res.ok){let info={};try{info=await res.json()}catch{}throw Error(info.error||'Assignment request failed ('+res.status+').')}
 return res.json();
}
function assignmentShare(task,name,count){
 const row=assignmentSyncOn&&task.personAssignments?.find(a=>resourceKey(a.name)===resourceKey(name));
 return row?Number(row.units)/100:1/Math.max(1,count);
}
function assignmentDelta(base,draft,fromPlanner){
 if(!assignmentSyncOn||base.length!==draft.length)return null;
 let change=null;
 for(let i=0;i<base.length;i++){
   const old=base[i],next=draft[i];if(JSON.stringify(old)===JSON.stringify(next))continue;
   const copy=structuredClone(next);
   const lists=fromPlanner?(copy.boards||[]).map((b,j)=>[old.boards?.[j]?.cards,b.cards]):[[old.tasks,copy.tasks]];
   for(const [prior,rows] of lists){
    if(!prior||prior.length!==rows.length)return null;
    for(let j=0;j<rows.length;j++){
     const a=prior[j],b=rows[j],k=fromPlanner?'assignees':'resource';
     if(a.id!==b.id)return null;
     if(JSON.stringify(a[k])===JSON.stringify(b[k]))continue;
     if(change)return null;
     change={project:standalone.projectKey(old,i),kind:fromPlanner?'planner':'project',id:fromPlanner?b.id:standalone.taskKey(b),values:JSON.stringify(fromPlanner?b.assignees:namesFor(b))};
     if(Object.hasOwn(a,k))b[k]=a[k];else delete b[k];
    }
   }
   if(JSON.stringify(old)!==JSON.stringify(copy))return null;
 }
 return change;
}
function assignmentMessage(response){
 if(response.headers?.get?.('X-Assignment-Notice')==='unlinked')return 'Saved. A resource or assignee has no account link.';
 if(response.headers?.get?.('X-Assignment-Sync')==='updated')return 'Saved. Linked assignments updated.';
 return 'Saved.';
}
async function assignmentSettings(){
 const opener=document.activeElement===document.body?document.getElementById('assignmentSettings'):document.activeElement;
 let dlg;
 try{
  const state=await assignmentRequest('status');
  if(!state.admin)return;
  const initial=db[idx], project=initial&&standalone.projectKey(initial,idx), taskId=selected;
  dlg=document.createElement('dialog');
  dlg.className='sync-dialog';
  dlg.setAttribute('role','dialog');
  dlg.setAttribute('aria-modal','true');
  dlg.setAttribute('aria-labelledby','sync-title');
  dlg.innerHTML=`
   <div class="sync-head"><div><h2 id="sync-title">Assignment sync</h2><p>Manage how Planner accounts and project resources share assignments.</p></div>
    <button type="button" data-close aria-label="Close Assignment sync">&#x2715;</button></div>
   <div class="sync-body">
    <section><h3>Sync</h3>
     <div class="sync-toggle-row"><label class="sync-check"><input type="checkbox" data-enabled autofocus aria-describedby="sync-description"><span>Sync assignments between Planner and Project Professional</span></label><button data-action="setting">Save setting</button></div>
     <p id="sync-description">When on, assignment changes in either view update the linked task in the other view.</p>
     <p role="status"></p></section>
    <section data-project><h3>Link a work resource</h3><p>Choose the user account that represents this project resource.</p>
     <div class="sync-row sync-link-row"><label>User account<select data-users></select></label><label>Resource<select data-resources></select></label>
      <button data-action="link">Link resource</button></div><p role="status"></p></section>
    <section data-project><h3>Allocation</h3><p>Set the units used for new assignments in this project.</p>
     <div class="sync-row sync-default-row"><label>Project default units (%)<span class="sync-percent"><input data-default type="number" required min="0" max="1000" step="any"><span aria-hidden="true">%</span></span></label>
      <button data-action="default">Save default</button></div><p role="status"></p></section>
    <section data-project><h3>Selected task assignments</h3><p data-task></p>
     <div class="sync-row sync-units-row"><label>Assigned resource<select data-assignments></select></label>
      <label>Units (%)<span class="sync-percent"><input data-units type="number" required min="0" max="1000" step="any"><span aria-hidden="true">%</span></span></label>
      <button data-action="units">Save units</button></div><p role="status"></p></section>
    <section data-project><h3>Reconcile this project</h3><p>Preview missing assignments, then apply the verified preview after backing up this revision.</p>
     <div class="sync-row"><button data-action="preview">Preview additions</button><button class="primary" data-action="reconcile">Apply verified preview</button></div>
     <p role="status"></p><ul data-results hidden></ul></section>
   </div><div class="sync-foot"><button data-close>Close</button></div>`;
  const el=q=>dlg.querySelector(q), all=q=>Array.from(dlg.querySelectorAll(q));
  const enabled=el('[data-enabled]'),users=el('[data-users]'),resources=el('[data-resources]'),
   assignments=el('[data-assignments]'),units=el('[data-units]'),defaultUnits=el('[data-default]'),results=el('[data-results]');
  const action=name=>el('[data-action="'+name+'"]');
  let p,task,preview,busy=false;
  function message(button,text,error=false){
   const status=button.closest('section').querySelector('[role=status]');
   status.textContent=text;status.classList.toggle('sync-error',error);
  }
  function update(){
   action('setting').disabled=busy||enabled.checked===state.enabled;
   action('link').disabled=busy||!users.value||!resources.value;
   action('units').disabled=busy||!assignments.value;
   action('reconcile').disabled=busy||!preview?.changes.length;
   action('default').disabled=action('preview').disabled=busy;
  }
  function syncUnits(){
   units.value=task?.personAssignments?.find(a=>a.id===assignments.value)?.units??'';
   units.disabled=assignments.disabled=!task?.personAssignments?.length;
   update();
  }
  function populate(){
   p=db.find((q,i)=>standalone.projectKey(q,i)===project);
   task=p?.tasks?.find(t=>t.id===taskId);
   enabled.checked=state.enabled;
   for(const section of all('[data-project]'))section.hidden=!p||!state.enabled;
   users.replaceChildren(new Option('Select a user\u2026',''));
   resources.replaceChildren(new Option('Select a resource\u2026',''));
   for(const u of state.users)users.add(new Option(u.account,u.sid));
   for(const r of p?.roster||[])if(!r.accountSid&&(!r.kind||r.kind==='Work')&&r.generic!=='Yes')resources.add(new Option(r.name,r.name));
   if(resources.length===1)resources.options[0].text='No unlinked work resources';
   if(users.length===1)users.options[0].text='No eligible accounts';
   defaultUnits.value=p?.defaultAssignmentUnits??100;
   el('[data-task]').textContent=task?task.name+' \u2014 Edit units for one assignment.':'Select a task in the Gantt chart to edit its units.';
   const previous=assignments.value;
   assignments.replaceChildren();
   for(const a of task?.personAssignments||[])assignments.add(new Option(a.name+' ('+a.units+'%)',a.id));
   if(!assignments.length)assignments.add(new Option('No assignments with units',''));
   else if(Array.from(assignments.options).some(o=>o.value===previous))assignments.value=previous;
   syncUnits();
  }
  function clearPreview(){preview=null;results.replaceChildren();results.hidden=true;message(action('preview'),'');}
  function showPreview(data){
   const lookup=new Map(state.users.map(u=>[u.sid,u.account]));
   const entries=data.changes.map(c=>(p.tasks.find(t=>standalone.taskKey(t)===c.task)?.name||c.task)+' \u2014 '+(lookup.get(c.sid)||c.sid));
   for(const text of entries.concat(data.notices)){const li=document.createElement('li');li.textContent=text;results.append(li);}
   results.hidden=!results.childElementCount;
   const n=entries.length;message(action('preview'),n?n+' assignment'+(n===1?'':'s')+' will be added.':'No additions.');
  }
  dlg.addEventListener('change',e=>{if(e.target===assignments)syncUnits();else update();});
  dlg.addEventListener('input',e=>{if(e.target===units||e.target===defaultUnits){e.target.removeAttribute('aria-invalid');message(e.target===units?action('units'):action('default'),'');}});
  function closeDialog(){
   dlg.close();dlg.remove();
   const target=opener?.isConnected?opener:document.getElementById('assignmentSettings');
   const menu=target?.closest('[popover]');
   if(menu&&!menu.matches(':popover-open')&&menu.isConnected)menu.showPopover();
   target?.focus();
  }
  dlg.addEventListener('cancel',e=>{e.preventDefault();closeDialog();});
  dlg.addEventListener('keydown',e=>{
   if(e.key==='Escape'){e.preventDefault();closeDialog();return;}
   if(e.key!=='Tab')return;
   const controls=all('button:enabled,select:enabled,input:enabled').filter(c=>c.getClientRects().length);
   const first=controls[0],last=controls[controls.length-1];
   if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
   else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
  });
  dlg.addEventListener('click',async e=>{
   if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closeDialog();return;}
   const b=e.target.closest('button');if(!b)return;
   if(b.hasAttribute('data-close')){closeDialog();return;}
   const op=b.dataset.action;if(!op||busy)return;
   const field=op==='units'?units:op==='default'?defaultUnits:null;
   if(field&&!field.validity.valid){field.setAttribute('aria-invalid','true');message(b,'Enter units from 0 to 1000 percent.',true);field.focus();return;}
   if(op==='reconcile'&&!confirm('Apply these additions to the backed-up workspace revision?'))return;
   busy=true;update();message(b,'');
   try{
    if(op==='preview'){clearPreview();preview=await assignmentRequest(op,{project});showPreview(preview);return;}
    const payload={project};
    if(op==='setting'){delete payload.project;payload.enabled=String(enabled.checked);}
    if(op==='link'){payload.name=resources.value;payload.sid=users.value;}
    if(field)payload.units=field.value;
    if(op==='units'){payload.id=standalone.taskKey(task);payload.assignment=assignments.value;}
    if(op==='reconcile'){payload.revision=preview.revision;payload.confirmation=preview.confirmation;}
    await assignmentRequest(op,payload);
    if(op==='setting')state.enabled=payload.enabled==='true';
    clearPreview();await read();populate();
    const text={setting:'Setting saved.',link:'Resource linked.',default:'Project default saved.',units:'Assignment units saved.',reconcile:'Verified preview applied.'}[op];
    message(b,text);$('notice').textContent=text;
   }catch(err){message(b,err.message,true);}
   finally{busy=false;update();}
  });
  populate();document.body.append(dlg);dlg.showModal();enabled.focus({preventScroll:true});el('.sync-body').scrollTop=0;
 }catch(err){dlg?.remove();alert(err.message);}
}
