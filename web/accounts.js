// Own scope: this file also loads on the workspace page, whose scripts declare globals such as `edit`.
(()=>{
document.addEventListener('click', e => {
  const toggle=e.target.closest('.reveal');
  if(toggle){
    const input=document.getElementById(toggle.getAttribute('aria-controls'));
    input.type=input.type==='password'?'text':'password';
    toggle.textContent=input.type==='password'?'Show':'Hide';
    toggle.setAttribute('aria-label',toggle.textContent+' '+input.labels[0].textContent.trim());
  }
  const menu=document.querySelector('.account-menu[open]');
  if(menu&&!menu.contains(e.target))menu.open=false;
});
document.addEventListener('keydown',e=>{
  const menu=document.querySelector('.account-menu[open]');
  if(menu&&e.key==='Escape'){menu.open=false;menu.querySelector('summary').focus();}
});
for(const key of ['label','subtitle']){
  const input=document.querySelector('[name="'+key+'"]'), preview=document.getElementById('preview-'+key);
  if(input&&preview)input.addEventListener('input',()=>preview.textContent=input.value.trim());
}
const role=document.getElementById('role');
if(role)role.addEventListener('change',()=>{
  for(const label of document.querySelectorAll('[data-grants]'))label.textContent='Inherited: '+(label.dataset.grants.split('|').includes(role.value)?'Allowed':'Denied');
});
const filter=document.getElementById('audit-filter');
if(filter)filter.addEventListener('input',()=>{
  let visible=0;
  for(const row of document.querySelectorAll('#audit-rows tr')){
    row.hidden=!row.textContent.toLowerCase().includes(filter.value.trim().toLowerCase());
    if(!row.hidden)visible++;
  }
  document.getElementById('audit-empty').hidden=visible>0;
});
const edit=document.querySelector('form[data-enabled=true]');
if(edit)edit.addEventListener('submit',e=>{
  if(edit.elements.enabled.checked||edit.dataset.confirmed)return;
  e.preventDefault();
  const dialog=document.createElement('dialog');
  dialog.innerHTML='<h2>Disable this account?</h2><p>The user will be signed out and unable to sign in.</p><button type="button">Cancel</button> <button type="button">Disable account</button>';
  document.body.append(dialog);
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.querySelector('button:last-child').onclick=()=>{edit.dataset.confirmed='1';dialog.close();edit.requestSubmit();};
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
});

const logout=document.querySelector('.account-menu form');
if(logout)logout.addEventListener('submit',e=>{
  if(typeof busy!=='undefined' && busy){e.preventDefault();alert('A save is in progress. Wait for it to finish, then log out.');}
  else if(!confirm('Leave this workspace? Unsaved edits in this tab will be lost.'))e.preventDefault();
});
})();
