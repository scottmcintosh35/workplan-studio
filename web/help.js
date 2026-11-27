/* Built-in product help. Content is a local, validated Markdown bundle. */
(()=>{
'use strict';
const catalog=window.CountyHelpContent;
if(!Array.isArray(catalog)||!catalog.length)return;
const settings=window.CountyHelpSettings||{},version='Project planner 2026.11.23-schedule.1',build='2026-11-23';
const topics=new Map(catalog.map(a=>[a.id,a])),byCommand=new Map();
for(const a of catalog)for(const key of a.commands)byCommand.set(key,a.id);
const full=document.body.classList.contains('help-full');
const categories=['Getting Started','Tasks and Scheduling','Resources','Views and Reports','Planner','Sharing and Permissions','Troubleshooting and FAQ','Keyboard Shortcuts'];
const order=[...catalog].sort((a,b)=>(categories.indexOf(a.category)-categories.indexOf(b.category))||a.title.localeCompare(b.title));
const q=(s,n=document)=>n.querySelector(s),qa=(s,n=document)=>[...n.querySelectorAll(s)];
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const norm=s=>s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'');
const words=s=>[...new Set(norm(s.trim()).split(/\s+/).filter(Boolean))].slice(0,12);
function search(query){
 const terms=words(query);
 return order.map(a=>{const fields=[a.title,a.tags.join(' '),a.category,a.body].map(norm);
   const score=terms.reduce((total,term)=>{const i=fields.findIndex(f=>f.includes(term));return i<0?-Infinity:total+[12,8,3,1][i]},0);
   return {a,score:score+(query.trim()&&norm(a.title).includes(norm(query.trim()))?16:0)};
 }).filter(r=>r.score>=0).sort((a,b)=>b.score-a.score).map(r=>r.a);
}
function highlight(text,query){
 const terms=words(query).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).sort((a,b)=>b.length-a.length);
 if(!terms.length)return escape(text);
 const re=new RegExp('('+terms.join('|')+')','gi');return String(text).split(re).map((s,i)=>i%2?'<mark>'+escape(s)+'</mark>':escape(s)).join('');
}
function action(key,label,extra=''){return '<button type="button" data-h-action="'+key+'" '+extra+'>'+escape(label)+'</button>'}
const topicLink=(id,query='')=>'<button type="button" data-topic="'+escape(id)+'">'+highlight(topics.get(id).title,query)+'</button>';
function inline(text,term){
 let result='',end=0;const pattern=/\[([^\]]+)\]\((?:\.\/)?([a-z0-9-]+)\.md\)|\*\*([^*]+)\*\*|`([^`]+)`/g;
 for(const m of text.matchAll(pattern)){result+=highlight(text.slice(end,m.index),term);
   result+=m[1]?'<button type="button" data-topic="'+escape(m[2])+'">'+highlight(m[1],term)+'</button>':m[3]?'<strong>'+highlight(m[3],term)+'</strong>':'<code>'+highlight(m[4],term)+'</code>';end=m.index+m[0].length}
 return result+highlight(text.slice(end),term);
}
function markdown(body,term){
 const lines=body.replace(/\r/g,'').split('\n'),out=[];let i=0;
 while(i<lines.length){const line=lines[i++].trim();if(!line)continue;
  if(line.startsWith('|')){const cells=s=>s.trim().slice(1,-1).split('|').map(x=>x.trim());const header=cells(line);let rows='';
    while(i<lines.length&&lines[i].trim().startsWith('|')){const row=cells(lines[i++]);if(row.every(x=>/^:?-+:?$/.test(x)))continue;rows+='<tr>'+row.map(s=>'<td>'+inline(s,term)+'</td>').join('')+'</tr>'}
    out.push('<table><thead><tr>'+header.map(s=>'<th scope="col">'+inline(s,term)+'</th>').join('')+'</tr></thead><tbody>'+rows+'</tbody></table>');continue}
  const heading=/^#{1,3}\s+(.+)/.exec(line);if(heading){out.push('<h2>'+inline(heading[1],term)+'</h2>');continue}
  const number=/^\d+\.\s+/,bullet=/^[-*]\s+/,p=number.test(line)?number:bullet.test(line)?bullet:null;
  if(p){const tag=p===number?'ol':'ul';let items='<li>'+inline(line.replace(p,''),term)+'</li>';
    while(i<lines.length&&p.test(lines[i].trim()))items+='<li>'+inline(lines[i++].trim().replace(p,''),term)+'</li>';out.push('<'+tag+'>'+items+'</'+tag+'>');continue}
  out.push('<p>'+inline(line,term)+'</p>');
 }return out.join('');
}
const views={gantt:'gantt',sheet:'tasks',timeline:'timeline-lanes',calendar:'views',network:'network',resource:'resources',usage:'views',inspector:'constraints',report:'reporting',bench:'reporting',analysis:'custom-fields',portfolio:'master',time:'timesheets',team:'leveling',pool:'leveling',risk:'risks',performance:'budgets',activity:'collaboration'};
const boardViews={board:'planner-board',grid:'planner-views',schedule:'planner-views',charts:'planner-views',mine:'planner-views',home:'planner-plans',alerts:'planner-team'};
const fields={constraint:'constraints',constraintDate:'constraints',deadline:'constraints',deps:'dependencies',days:'duration',workHours:'duration',actualWork:'progress',phase:'outlines',external:'master'};
const tabTopics={file:'save-open',task:'tasks',resource:'resources',project:'first-project',report:'reporting',manage:'master',view:'views',format:'gantt',dashboard:'workspace',help:'welcome'};
let lastCommand='',origin=null,current='welcome',query='',drawId=0,contextTopic='welcome';
function context(el=document.activeElement){
 if(full)return current;
 const field=fields[el?.name];if(field)return field;
 const dlg=el?.closest('dialog[open]')||qa('dialog[open]').filter(d=>d.id!=='helpTour'&&d.id!=='helpShell').at(-1);
 if(dlg){const name=(dlg.getAttribute('aria-label')||q('h2',dlg)?.textContent||'').toLowerCase();
   if(dlg.classList.contains('board-dialog'))return /send|link/.test(name)?'planner-link':/bucket|label/.test(name)?'planner-board':/notification/.test(name)?'planner-team':/plan|template/.test(name)?'planner-plans':'planner-cards';
   if(/edit task|add task/.test(name))return 'tasks';if(byCommand.has(lastCommand))return byCommand.get(lastCommand)}
 if(document.body.classList.contains('board-open'))return boardViews[q('#countyBoard [aria-current=page]')?.dataset.key]||'planner-plans';
 const controlTopics={critical:'critical',comparison:'baselines',zoom:'gantt',filter:'views',sort:'views',pathMode:'critical',companionChoice:'reporting',projects:'save-open',archived:'administration',workspaceView:'views'};
 if(controlTopics[el?.id])return controlTopics[el.id];
 const cmd=el?.closest('.commands button[id]');if(cmd&&byCommand.has(cmd.id))return byCommand.get(cmd.id);
 if(el?.closest('#rows,#chart'))return 'gantt';
 if(el?.matches('[data-tab]'))return tabTopics[el.dataset.tab]||'welcome';
 if(el?.matches('[data-mode]'))return views[el.dataset.mode]||'views';
 const picked=q('#rows tr.selected');if(picked&&document.body.dataset.currentMode==='gantt'&&el===document.body)return 'tasks';
 return views[document.body.dataset.currentMode]||'welcome';
}
const shell=document.createElement(full?'section':'dialog');shell.id='helpShell';shell.setAttribute('aria-labelledby','helpTitle');
shell.innerHTML='<div class="help-top"><strong id="helpTitle">Help Center</strong>'+(!full?'<a class="help-pop" target="_blank" rel="noopener" href="help.html">Pop out to full page</a>':'')+(!full?action('tour','Quick Start'):'')+action('close','Back to where I was')+'</div><div class="help-body"><nav class="help-nav" aria-label="Help topics"><label>Search Help<input type="search" autocomplete="off" id="helpQuery"></label><p class="help-sr" role="status" id="helpCount"></p><div id="helpTree"></div></nav><article class="help-reading" aria-labelledby="articleTitle"></article></div>';
document.body.append(shell);const searchInput=q('#helpQuery',shell),tree=q('#helpTree',shell),article=q('article',shell);
function navigation(){
 const hits=search(query);let content='';
 if(query.trim()){content=hits.length?hits.map(a=>topicLink(a.id,query)).join(''):'<p>No results. Try a shorter word such as “task” or “date”.</p><strong>Related topics</strong>'+[...new Set([contextTopic,'welcome','troubleshooting'])].map(id=>topicLink(id)).join('')}
 else{for(const category of [...new Set(order.map(a=>a.category))]){content+='<details '+(category===topics.get(current).category?'open':'')+'><summary>'+escape(category)+'</summary>'+order.filter(a=>a.category===category).map(a=>topicLink(a.id)).join('')+'</details>'}}
 tree.innerHTML=content;const selected=q('[data-topic="'+current+'"]',tree);if(selected)selected.setAttribute('aria-current','page');
 q('#helpCount',shell).textContent=query?hits.length+' matching topics':'';
}
function support(){return /^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(settings.supportEmail||'')&&!settings.supportEmail.endsWith('.invalid')?'<a href="mailto:'+escape(encodeURI(settings.supportEmail))+'">Contact support</a>':'<span>Contact support through your county help desk. A support email address has not been configured.</span>'}
function systemInfo(){return [document.getElementById('siteTitle')?.textContent || 'Project planner',version,'Build date '+build,'Site '+location.host,'Browser '+navigator.userAgent].join('\n')}
function paint(focus=false){
 const a=topics.get(current),i=order.indexOf(a),serial=++drawId;
 if(full){document.title=a.title+' | Help Center';history.replaceState(null,'','#'+current)}
 else q('.help-pop',shell).href='help.html'+(document.body.classList.contains('board-open')?'?from=planner':'')+'#'+current;
 const extra=current==='about'?'<h2>Installation</h2><p>'+escape(version)+' · Built '+build+'</p>'+action('copy','Copy system info','class="help-no-print"'):'';
 article.innerHTML='<div class="help-crumb" aria-label="Breadcrumb">Help Center / '+escape(a.category)+'</div><h1 id="articleTitle" tabindex="-1">'+highlight(a.title,query)+'</h1>'+markdown(a.body,query)+extra+
 '<h2>Related topics</h2><div class="help-related">'+a.related.map(id=>topicLink(id)).join('')+'</div><div class="help-pagination">'+(i?action('previous','Previous · '+order[i-1].title):'')+(i<order.length-1?action('next','Next · '+order[i+1].title):'')+'</div>'+
 '<div class="help-actions"><span>Was this helpful?</span>'+action('yes','Yes','class="help-vote"')+action('no','No','class="help-vote"')+action('print','Print article')+'</div><p class="help-no-print" role="status" id="helpMessage"></p><div class="help-no-print" id="helpAdmin"></div><p class="help-no-print">'+support()+'</p>';
 if(current==='shortcuts'){const table=q('table',article),filter=document.createElement('label');filter.className='help-no-print';filter.innerHTML='Filter shortcuts<input type="search" aria-label="Filter shortcuts">';table.before(filter);q('input',filter).oninput=e=>{for(const row of table.tBodies[0].rows)row.hidden=!norm(row.textContent).includes(norm(e.target.value))}}
 article.scrollTop=0;navigation();if(focus)q('h1',article).focus({preventScroll:true});
 readVote(serial);
}
function open(id,term=''){
 if(!full&&!shell.open){origin=document.activeElement;contextTopic=context(origin);stopTour(false);hideTell();shell.showModal()}
 current=topics.has(id)?id:'welcome';query=term;searchInput.value=query;document.body.classList.add('help-print');paint(true);
}
function close(){
 if(full){window.close();if(!window.closed)location.href='index.html'+(new URLSearchParams(location.search).get('from')==='planner'?'#planner':'');return}
 shell.close();
}
if(!full)shell.addEventListener('close',()=>{if(shell.open)return;document.body.classList.remove('help-print');drawId++;if(!tour&&origin?.isConnected)origin.focus({preventScroll:true})});
searchInput.oninput=()=>{
 query=searchInput.value;navigation();
 for(const mark of qa('mark',article))mark.replaceWith(document.createTextNode(mark.textContent));
 article.normalize();if(!query.trim())return;
 const walk=document.createTreeWalker(article,NodeFilter.SHOW_TEXT),nodes=[];let node;
 while((node=walk.nextNode()))if(!node.parentElement.closest('button,input,textarea,select,.help-actions,.help-pagination,.help-no-print'))nodes.push(node);
 for(const text of nodes){const marked=highlight(text.textContent,query);if(!marked.includes('<mark>'))continue;
   const template=document.createElement('template');template.innerHTML=marked;text.replaceWith(template.content)}
};
async function feedback(op,method='GET',vote=''){
 const r=await fetch('help-feedback.aspx?op='+op+'&topic='+encodeURIComponent(current),method==='POST'?{method,headers:{'X-Meridian':'help'},body:new URLSearchParams({vote})}:{cache:'no-store'});
 if(!r.ok)throw Error(r.status===403?'Access to feedback is unavailable for this account.':'Feedback service unavailable. You can still read all articles.');return r.json();
}
function showVote(state){for(const b of qa('.help-vote',article))b.setAttribute('aria-pressed',String(state.vote===b.dataset.hAction))}
async function readVote(serial){try{const state=await feedback('rating');if(serial!==drawId)return;showVote(state);if(state.admin)q('#helpAdmin',article).innerHTML=action('ratings','Review article ratings')}catch{/* Articles remain usable offline. */}}
shell.addEventListener('click',async e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.dataset.topic){current=b.dataset.topic;paint(true);return}
 const act=b.dataset.hAction,serial=drawId;
 try{if(act==='tour'){shell.close();startTour()}else if(act==='close')close();else if(act==='previous'||act==='next'){current=order[order.indexOf(topics.get(current))+(act==='next'?1:-1)].id;paint(true)}
 else if(act==='print'){window.print()}else if(act==='copy'){const text=systemInfo();try{await navigator.clipboard.writeText(text);q('#helpMessage',article).textContent='System info copied.'}catch{const box=document.createElement('textarea');box.readOnly=true;box.setAttribute('aria-label','System info to copy');box.value=text;b.after(box);box.focus();box.select()}}
 else if(act==='yes'||act==='no'){const state=await feedback('rating','POST',act);if(serial===drawId){showVote(state);q('#helpMessage',article).textContent='Thank you. Your rating was saved.'}}
 else if(act==='ratings'){const rows=await feedback('summary');if(serial!==drawId)return;q('#helpAdmin',article).innerHTML='<h2>Article ratings</h2><table><thead><tr><th>Topic</th><th>Yes</th><th>No</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+escape(topics.get(r.topic)?.title||r.topic)+'</td><td>'+Number(r.yes)+'</td><td>'+Number(r.no)+'</td></tr>').join('')+'</tbody></table>'+(rows.length?'':'<p>No ratings yet.</p>')}
 }catch(err){if(serial===drawId)q('#helpMessage',article).textContent=err.message}
});
const tell=q('#helpTell'),results=q('#helpTellResults');
function hideTell(){if(results){results.hidden=true;tell.setAttribute('aria-expanded','false')}}
function commandInfo(){
 const keys=new Set();return qa('.commands button,.commands select,.commands input[type=checkbox],#saveNative,#boardTab').flatMap(el=>{
  if(el.matches(".width-menu")||el.hidden||el.disabled||el.closest('[hidden]:not(.commands)'))return [];
  const tab=el.closest('.commands')?.id.slice(4),tabButton=tab&&q('#tabs [data-tab="'+tab+'"]');if(tabButton?.hidden)return [];
  const text=(el.tagName==='BUTTON'?el.textContent:el.closest('label')?.childNodes[0]?.textContent||el.id).trim();
  if(!text)return [];const key=tab+' / '+text;if(keys.has(key))return [];keys.add(key);return [{text,tab,el}];
 });
}
let hits=[];
function tellResults(){
 const term=tell.value.trim();if(!term){hideTell();return}
 const ts=words(term),commands=commandInfo().filter(c=>ts.every(w=>norm(c.text+' '+(c.tab||'')).includes(w))).slice(0,8);
 hits=[...commands.map(c=>({cmd:c})),...search(term).slice(0,8).map(a=>({a}))];
 results.innerHTML=hits.map(({cmd,a},i)=>'<button type="button" data-result="'+i+'">'+(cmd?'Command · '+highlight(cmd.text,term):'Help · '+highlight(a.title,term))+'</button>').join('')||
 '<p>No results. Try “baseline”, “bucket” or “print”.</p>'+action('browse','Browse Help Center');
 results.hidden=false;tell.setAttribute('aria-expanded','true');
}
function chooseResult(i){const hit=hits[i];if(!hit)return;
 if(hit.a){open(hit.a.id,tell.value);return}const {cmd}=hit;hideTell();if(cmd.tab)q('#tabs [data-tab="'+cmd.tab+'"]').click();
 const reveal=()=>{const menu=cmd.el.closest('[popover]');if(menu&&!menu.matches(':popover-open'))menu.showPopover();
 const details=cmd.el.closest('details');if(details)details.open=true;cmd.el.scrollIntoView({block:'nearest'});cmd.el.focus()};reveal();requestAnimationFrame(()=>{if(document.activeElement===document.body||cmd.el.closest('[popover]'))reveal()});
}
if(tell){
 tell.oninput=tellResults;tell.onfocus=()=>{if(tell.value)tellResults()};
 results.onclick=e=>{const b=e.target.closest('button');if(b?.dataset.result!=null)chooseResult(+b.dataset.result);else if(b)open('welcome')};
 q('.help-tell').addEventListener('keydown',e=>{const buttons=qa('button',results),i=buttons.indexOf(document.activeElement);
  if(e.key==='Escape'){e.preventDefault();tell.focus();hideTell()}
  else if(!results.hidden&&['ArrowDown','ArrowUp'].includes(e.key)&&buttons.length){e.preventDefault();buttons[(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length].focus()}
  else if(e.key==='Enter'&&document.activeElement===tell&&hits.length&&!results.hidden){e.preventDefault();chooseResult(0)}
 });q('.help-tell').addEventListener('focusout',e=>{if(!e.currentTarget.contains(e.relatedTarget))hideTell()});
}
const tours={project:[
 ['#projects','Choose a project','This selector sets the project for the task sheet and Gantt chart.'],
 ['#tabs','Find a command','Use Task for scheduling, Resource for assignments, and Project for budgets and baselines.'],
 ['#workspaceView','Choose a view','Switch between the Gantt chart, task sheet, calendar and other views here.'],
 ['#boardTab','Open the team board','Choose Planner to organize cards for this project.'],
 ['#helpTell','Find help again','Type a task or command here, or press F1 for help with the current screen.']
],planner:[
 ['.board-bar [name=plan]','Choose a plan','Select a team board linked to an active project.'],
 ['.board-rail','Find your work','Use My tasks for your assignments and My plans to browse boards.'],
 ['.board-tools','Work with this plan','The command bar changes with the view and your permissions.'],
 ['.board-bar [data-action=back]','Return to the schedule','Scheduler returns to the selected project.']
]};
let tour=null,tourAnchor=null,tourOrigin=null,steps=[],step=0;
function tourKey(){return 'county.help.tour.1.'+(q('#who')?.textContent.trim()||'')}
function rememberTour(){try{localStorage.setItem(tourKey(),'done')}catch{}}
function stopTour(restore=true){if(!tour)return;rememberTour();tourAnchor?.classList.remove('help-spot');tour.remove();tour=null;tourAnchor=null;if(restore&&tourOrigin?.isConnected)tourOrigin.focus({preventScroll:true})}
function placeTour(){if(!tour||!tourAnchor)return;const a=tourAnchor.getBoundingClientRect(),box=tour.getBoundingClientRect();
 tour.style.left=Math.max(6,Math.min(innerWidth-box.width-8,a.left))+'px';tour.style.top=Math.max(6,Math.min(innerHeight-box.height-8,a.bottom+8+box.height>innerHeight?a.top-box.height-8:a.bottom+8))+'px'}
function showStep(){
 tourAnchor?.classList.remove('help-spot');const [sel,title,tip]=steps[step];tourAnchor=q(sel);if(!tourAnchor){stopTour();return}
 tourAnchor.classList.add('help-spot');tourAnchor.scrollIntoView({block:'nearest',inline:'nearest'});
 tour.innerHTML='<small>Quick Start · '+(step+1)+' of '+steps.length+'</small><h2 id="tourTitle">'+escape(title)+'</h2><p>'+escape(tip)+'</p><div class="help-actions">'+action('skip','Skip')+action('back','Back',step?'':'disabled')+action('forward',step===steps.length-1?'Finish':'Next')+'</div>';
 placeTour();q('[data-h-action=forward]',tour).focus({preventScroll:true});
}
function startTour(){
 if(tour)stopTour(false);if(shell.open)shell.close();hideTell();tourOrigin=document.activeElement;
 steps=tours[document.body.classList.contains('board-open')?'planner':'project'].filter(([s])=>q(s)?.getClientRects().length);
 if(!steps.length)return;
 tour=document.createElement('div');tour.id='helpTour';tour.setAttribute('role','dialog');tour.setAttribute('aria-labelledby','tourTitle');document.body.append(tour);step=0;showStep();
 tour.onclick=e=>{const a=e.target.closest('button')?.dataset.hAction;if(a==='skip'||a==='forward'&&step===steps.length-1)stopTour();else if(a==='back'||a==='forward'){step+=a==='back'?-1:1;showStep()}};
}
window.addEventListener('resize',placeTour);
function panelContext(){if(document.body.classList.contains('board-open'))return boardViews[q('#countyBoard [aria-current=page]')?.dataset.key]||'planner-plans';return views[document.body.dataset.currentMode]||'welcome'}
document.addEventListener('keydown',e=>{
 if(e.key==='F1'){e.preventDefault();if(full||shell.open){searchInput.focus();return}open(context(e.target))}
 if(e.key==='Escape'&&tour){e.preventDefault();stopTour()}
},true);
if(full){const id=location.hash.slice(1);open(topics.has(id)?id:'welcome');return}
document.addEventListener('click',e=>{
 const el=e.target.closest('button');if(!el)return;
 if(el.matches('[data-open-help]')){open(panelContext());return}
 if(el.matches('[data-field-topic]')){e.preventDefault();open(el.dataset.fieldTopic);return}
 if(el.dataset.helpAction){if(el.dataset.helpAction==='tour')startTour();else open(el.dataset.helpAction==='center'?'welcome':el.dataset.helpAction);return}
 if(el.closest('.commands'))lastCommand=el.id;
 else if(el.closest('#quickAccess')){lastCommand=qa('.commands button[id]').find(b=>b.textContent.trim()===el.textContent.trim())?.id||''}
},true);
function enrichForm(){
 const form=q('#dlg[open]');if(!form)return;
 for(const name of ['constraint','deps','workHours','days']){
  const input=q('[name="'+name+'"]',form),label=input?.closest('label');if(!label||label.querySelector('[data-field-topic]'))continue;
  const b=document.createElement('button');b.type='button';b.className='help-field';b.textContent='?';b.dataset.fieldTopic=fields[name];
  b.setAttribute('aria-label','Help: '+topics.get(fields[name]).title);label.append(b);
 }
}
new MutationObserver(enrichForm).observe(q('#dlg'),{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
function tips(){for(const b of qa('.commands button,#quickAccess button')){const target=b.id?b:qa('.commands button[id]').find(el=>el.textContent.trim()===b.textContent.trim());
 const key=byCommand.get(target?.id);const shortcuts=target?.id==='editSelected'?' (F2 on the selected row)':b.dataset.mode==='gantt'?' (Alt+G)':'';
 const title=(key?topics.get(key).body.split(/\r?\n/)[0]:b.textContent.trim())+shortcuts;
 if(!b.title)b.title=title;
}}
tips();new MutationObserver(tips).observe(q('#quickAccess'),{childList:true,subtree:true});
const empty=document.createElement('p');empty.id='helpEmpty';empty.hidden=true;q('#workspace').before(empty);
function emptyHint(){const mode=document.body.dataset.currentMode;
 empty.hidden=!q('#projects')?.options.length||!!q('#rows tr')||!['gantt','sheet'].includes(mode);
 empty.textContent=q('#newTask').disabled?'No tasks in this schedule.':'No tasks yet. Choose Task > Add task to get started.';
 // A filtered or collapsed schedule is different from a project with zero tasks.
 if(typeof db!=='undefined'&&db[idx]?.tasks.length)empty.hidden=true;
}
window.addEventListener('county-workspace',()=>queueMicrotask(emptyHint));new MutationObserver(emptyHint).observe(document.body,{attributes:true,attributeFilter:['data-current-mode']});emptyHint();
function firstRun(){if(!q('#who').textContent.trim()||full||shell.open||tour||document.querySelector('dialog[open]'))return;
 try{if(localStorage.getItem(tourKey()))return}catch{return}startTour()}
new MutationObserver(firstRun).observe(q('#who'),{childList:true,subtree:true,characterData:true});firstRun();
})();
