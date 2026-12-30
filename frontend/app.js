const $ = selector => document.querySelector(selector);
const iconPaths={
  play:'<path d="m9 5 10 7-10 7z"/>',message:'<path d="M21 15a3 3 0 0 1-3 3H8l-5 4V5a3 3 0 0 1 3-3h12a3 3 0 0 1 3 3z"/>',
  camera:'<path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z"/><circle cx="12" cy="13" r="3"/>',
  monitor:'<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8m-4-5v5"/>',
  brain:'<path d="M12 18V5a3 3 0 0 0-5.8-1A4 4 0 0 0 3 11a4 4 0 0 0 2 7.5A3.5 3.5 0 0 0 12 18Zm0 0a3.5 3.5 0 0 0 7 .5A4 4 0 0 0 21 11a4 4 0 0 0-3.2-7A3 3 0 0 0 12 5"/><path d="M8 7c-2 0-3 2-2 4m12-4c-2 0-3 2-2 4M7 15c1-2 3-2 5-1m0-5c2-1 4 0 4 2"/>',
  book:'<path d="M12 5v16m0-16C9 2 5 3 2 4v15c3-1 7-1 10 2m0-16c3-3 7-2 10-1v15c-3-1-7-1-10 2"/>',
  ghost:'<path d="M9 3a7 7 0 0 0-5 7v11l4-3 4 3 4-3 4 3V10a8 8 0 0 0-11-7Z"/><path d="M9 10h.01M15 10h.01"/>',
  settings:'<path d="m9 3-1 3-3 1v3l-2 2 2 2v3l3 1 1 3h6l1-3 3-1v-3l2-2-2-2V7l-3-1-1-3z"/><circle cx="12" cy="12" r="3"/>',
  refresh:'<path d="M20 7V2l-4 4a8 8 0 1 0 4 8M20 2h-5"/>',expand:'<path d="M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5"/>',
  globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
  target:'<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
  alert:'<path d="m12 3 10 17H2Z"/><path d="M12 9v5m0 3h.01"/>',more:'<circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/>',
  columns:'<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16m6-16v16"/>',sliders:'<path d="M6 3v4m0 4v10m6-18v10m0 4v4m6-18v4m0 4v10M3 7h6m0 6h6m0-6h6"/>',
  plus:'<path d="M12 4v16M4 12h16"/>',history:'<path d="M3 4v5h5M3 9a9 9 0 1 1 0 6m9-8v6l4 2"/>',terminal:'<path d="m4 5 6 7-6 7m9 0h7"/>',
  mic:'<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-4 0h8"/>',
  paperclip:'<path d="m21 11-9 9a6 6 0 0 1-8-8L14 2a4 4 0 0 1 6 6L10 18a2 2 0 0 1-3-3l9-9"/>',arrow:'<path d="M12 21V3M5 10l7-7 7 7"/>',
  minus:'<path d="M5 12h14"/>',maximize:'<rect x="5" y="5" width="12" height="12" rx="1"/><path d="M9 5V2h12v12h-4"/>',close:'<path d="m5 5 14 14M19 5 5 19"/>'
};
document.querySelectorAll('[data-icon]').forEach(element=>{element.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true">'+(iconPaths[element.dataset.icon] || '')+'</svg>';});
const frameObserver=new ResizeObserver(entries=>{
  for(const {target} of entries){
    const svg=target.querySelector(':scope > .frame-outline'), w=target.clientWidth,h=target.clientHeight,scale=document.body.classList.contains('latest-ui')&&innerWidth>=1000?innerWidth/2557:1,cut=(target.classList.contains('orb-panel')?(document.body.classList.contains('latest-ui')?32:22):(document.body.classList.contains('latest-ui')?22:18))*scale,hex=(document.body.classList.contains('latest-ui')?22:15)*scale;
    if(!svg||!w||!h)continue;
    svg.setAttribute('viewBox','0 0 '+w+' '+h);
    svg.firstElementChild.setAttribute('d',target.classList.contains('start-button')?`M${hex} .5H${w-hex}L${w-.5} ${h/2}L${w-hex} ${h-.5}H${hex}L.5 ${h/2}Z`:`M${cut} .5H${w-cut}L${w-.5} ${cut}V${h-cut}L${w-cut} ${h-.5}H${cut}L.5 ${h-cut}V${cut}Z`);
  }
});
for(const target of document.querySelectorAll('.left-column,.orb-panel,.right-column,.start-button')){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),outline=document.createElementNS('http://www.w3.org/2000/svg','path');
  svg.classList.add('frame-outline');svg.setAttribute('aria-hidden','true');outline.setAttribute('fill','none');outline.setAttribute('stroke','currentColor');outline.setAttribute('stroke-width','1');svg.append(outline);target.append(svg);frameObserver.observe(target);
}
const storage = {
  get(key, fallback) { try { return JSON.parse(localStorage.getItem('stonic-demo-' + key)) ?? fallback; } catch { return fallback; } },
  set(key, value) { try { localStorage.setItem('stonic-demo-' + key, JSON.stringify(value)); } catch { toast('Browser storage is unavailable. Changes will last for this session.'); } },
};
let notes = storage.get('notes', [{id:'welcome', title:'Welcome to your workspace', body:'A space for your thoughts.\n\nThis is an independent UI demo based on the recovered Stonic interface. No account is needed here.\n\nYou can create notes, add local memory entries, change the display name, and switch themes. Your changes stay in this browser.\n\nAI, voice, desktop automation and cloud services are not connected.'}]);
if (!Array.isArray(notes) || !notes.length) notes = [{id:'welcome',title:'My first note',body:''}];
let currentNote = notes[0].id;
let memories = storage.get('memories', []);
if (!Array.isArray(memories)) memories = [];
let preferences = storage.get('preferences', {theme:'cyan', name:'Stonic', motion:!matchMedia('(prefers-reduced-motion: reduce)').matches});
let demoSkills = storage.get('skills', {'Notes':true,'Local memory':true,'Appearance':true,'Scene preview':true});
let toastTimer;
function toast(message) { clearTimeout(toastTimer); $('#toast').textContent=message; $('#toast').hidden=false; toastTimer=setTimeout(()=>$('#toast').hidden=true,3200); }
function updateCounts() { $('#note-count').textContent=notes.length; $('#memory-count').textContent=memories.length; }
function renderNotes() {
  $('#note-list').replaceChildren();
  for(const note of notes) {
    const button=document.createElement('button'); button.textContent=note.title || 'Untitled note'; button.classList.toggle('active', note.id===currentNote);
    button.addEventListener('click',()=>{currentNote=note.id; renderNotes();}); $('#note-list').append(button);
  }
  const note=notes.find(n=>n.id===currentNote) || notes[0];
  currentNote=note?.id||''; $('#note-title').value=note?.title||''; $('#note-body').value=note?.body||''; updateWordCount(); updateCounts();
}
function updateWordCount() { const words=$('#note-body').value.trim(); $('#word-count').textContent=(words?words.split(/\s+/).length:0)+' words'; }
function saveNote() {
  const note=notes.find(n=>n.id===currentNote); note.title=$('#note-title').value; note.body=$('#note-body').value;
  storage.set('notes',notes); updateWordCount(); $('#saved-status').textContent='Saved locally';
  const active=$('#note-list button.active'); if(active) active.textContent=note.title || 'Untitled note';
}
$('#note-title').addEventListener('input',saveNote); $('#note-body').addEventListener('input',saveNote);
function setView(view) {
  for(const button of document.querySelectorAll('[data-view]')) { const active=button.dataset.view===view; button.classList.toggle('active',active); button.setAttribute('aria-selected',String(active)); }
  for(const id of ['notes','agent','voice']) $('#'+id+'-view').hidden=id!==view;
  $('#add-note').hidden=false;
  $('#add-note').setAttribute('aria-label',view==='notes'?'New note':'New conversation');
}
document.querySelectorAll('[data-view]').forEach(button=>button.addEventListener('click',()=>setView(button.dataset.view)));
$('#add-note').addEventListener('click',()=>{const view=$('[data-view].active').dataset.view;if(view==='agent'){$('#transcript').replaceChildren();toast('New local preview conversation.');return;}if(view==='voice'){toast('Voice services are not connected.');return;}const note={id:crypto.randomUUID(),title:'Untitled note',body:''}; notes.unshift(note); currentNote=note.id; storage.set('notes',notes); renderNotes(); $('#note-title').focus(); $('#note-title').select();});
$('#download-note').addEventListener('click',()=>{const note=notes.find(n=>n.id===currentNote); const url=URL.createObjectURL(new Blob([note.title+'\n\n'+note.body],{type:'text/plain'})); const link=document.createElement('a'); link.href=url; link.download=(note.title.replace(/[^a-z0-9 _-]/gi,'').slice(0,70)||'note')+'.txt'; link.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);});
$('#chat-form').addEventListener('submit',event=>{event.preventDefault(); const input=$('#chat-input'); if(!input.value.trim()) return; for(const [text,kind] of [[input.value.trim(),'user'],['No AI provider is connected. This message is shown locally to preview the interface.','status']]) {const item=document.createElement('div'); item.className='message '+kind; item.textContent=text; $('#transcript').append(item);} input.value=''; $('#transcript').scrollTop=$('#transcript').scrollHeight;});
document.querySelectorAll('[data-scene]').forEach(button=>button.addEventListener('click',()=>{
  document.querySelectorAll('[data-scene]').forEach(tab=>{const active=tab===button; tab.classList.toggle('active',active); tab.setAttribute('aria-selected',String(active));});
  const scene=button.dataset.scene; $('#town-scene').hidden=scene!=='agents'; $('#alternate-scene').hidden=scene==='agents';
  if(scene!=='agents') { const heading=document.createElement('h3'); heading.textContent=scene==='hub'?'VISUAL HUB':'GESTURE CONTROL'; const text=document.createElement('p'); text.textContent=scene==='hub'?'A space for visual tools. No external tools are connected in this demo.':'Gesture assets are included in the recovered project. Camera control is not enabled in this demo.'; $('#alternate-scene').replaceChildren(heading,text); }
}));
document.querySelectorAll('[data-agent]').forEach(button=>button.addEventListener('click',()=>{document.querySelectorAll('[data-agent]').forEach(item=>item.classList.toggle('active',item===button)); $('#scene-caption').textContent=button.dataset.agent+' selected · click to walk';}));
$('.scene-refresh').addEventListener('click',()=>{document.querySelector('[data-scene="agents"]').click();document.querySelector('[data-agent="Alice"]').click();toast('Scene selection reset.');});

const dialog=$('#workspace-dialog');
$('#close-dialog').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{if(event.target===dialog) {const r=dialog.getBoundingClientRect(); if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom) dialog.close();}});
function showDialog(kind) {
  $('#dialog-title').textContent=kind==='settings'?'APPEARANCE':kind.toUpperCase(); const body=$('#dialog-body'); body.replaceChildren();
  if(kind==='about') { body.innerHTML='<p>An independent local UI demo based on the recovered Stonic interface.</p><p>Notes, local memory entries, display preferences and theme controls work in this browser. AI replies, voice, desktop automation, live maps and cloud services are not connected.</p><p>No account or Google sign-in is used. The original recovered application remains separate.</p>'; }
  if(kind==='video') {$('#dialog-title').textContent='DEMO VIDEO';body.innerHTML='<p>The original demo video was not included in the recovered video assets.</p><p>You can explore the interface here using the panels, notes, and appearance controls.</p>';}
  if(kind==='feedback') {$('#dialog-title').textContent='FEEDBACK';body.innerHTML='<p>This independent local preview is not connected to Stonic\'s feedback service.</p><p>Share requested changes in this chat.</p>';}
  if(kind==='memory') {
    body.innerHTML='<p>Entries saved here are local demo data. They are not sent to an AI or synced with Stonic.</p><label for="memory-input">Add a memory</label><textarea id="memory-input" rows="3" maxlength="3000" placeholder="Something to remember…"></textarea><button class="primary" id="save-memory">Save locally</button><div id="memory-list"></div>';
    const render=()=>{const list=$('#memory-list'); list.replaceChildren(); for(const text of memories) {const item=document.createElement('div'); item.className='memory-item'; item.textContent=text; list.append(item);}};
    render(); $('#save-memory').addEventListener('click',()=>{const text=$('#memory-input').value.trim(); if(!text) return; memories.unshift(text); storage.set('memories',memories); $('#memory-input').value=''; updateCounts(); render(); toast('Memory saved in this browser.');});
  }
  if(kind==='skills') {
    body.innerHTML='<p>Preview the available local capabilities. These preferences do not enable desktop or cloud tools.</p>';
    for(const name of ['Notes','Local memory','Appearance','Scene preview']) {const label=document.createElement('label'); label.className='check-row'; const input=document.createElement('input'); input.type='checkbox'; input.checked=demoSkills[name]!==false; const text=document.createElement('span'); text.textContent=name; input.addEventListener('change',()=>{demoSkills[name]=input.checked; storage.set('skills',demoSkills); toast('Demo preference saved.');}); label.append(input,text); body.append(label);}
  }
  if(kind==='soul') {
    body.innerHTML='<p>Personalize the visual core. Voice services are not connected.</p><label for="display-name">Display name</label><input id="display-name" maxlength="35"><button class="primary" id="save-name">Save name</button>';
    $('#display-name').value=preferences.name; $('#save-name').addEventListener('click',()=>{preferences.name=$('#display-name').value.trim() || 'Stonic'; storage.set('preferences',preferences); $('#character-label').textContent=preferences.name.toUpperCase(); toast('Display name saved.'); dialog.close();});
  }
  if(kind==='settings') {
    body.innerHTML='<p>Choose the look of your local workspace.</p><label>Accent color</label><div class="theme-options"><button data-theme="cyan">Cyan</button><button data-theme="emerald">Emerald</button><button data-theme="crimson">Crimson</button></div><label class="check-row"><input id="motion-enabled" type="checkbox"><span>Animate the visual core</span></label>';
    body.querySelectorAll('[data-theme]').forEach(button=>{button.classList.toggle('active',button.dataset.theme===preferences.theme); button.addEventListener('click',()=>{preferences.theme=button.dataset.theme; storage.set('preferences',preferences); applyTheme();updateAnimation(); body.querySelectorAll('[data-theme]').forEach(tab=>tab.classList.toggle('active',tab===button));});});
    $('#motion-enabled').checked=preferences.motion; $('#motion-enabled').addEventListener('change',event=>{preferences.motion=event.target.checked; storage.set('preferences',preferences); updateAnimation();});
  }
  dialog.showModal();
}
document.querySelectorAll('[data-dialog]').forEach(button=>button.addEventListener('click',()=>showDialog(button.dataset.dialog)));
let accent=[0,229,255];
function applyTheme() { const colors={cyan:[0,229,255],emerald:[0,255,163],crimson:[245,78,107]}; accent=colors[preferences.theme] || colors.cyan; document.documentElement.style.setProperty('--accent','rgb('+accent.join(',')+')'); document.documentElement.style.setProperty('--rgb',accent.join(',')); }
const canvas=$('#orb'), ctx=canvas.getContext('2d');
let particleSeed=73421;
function particleRandom(){particleSeed=(Math.imul(particleSeed,1664525)+1013904223)>>>0;return particleSeed/4294967296;}
const points=Array.from({length:2500},(_,i)=>{const y=particleRandom()*2-1, r=Math.sqrt(1-y*y),a=particleRandom()*Math.PI*2,s=i%3===0?Math.cbrt(particleRandom()):.78+particleRandom()*.22;return[Math.cos(a)*r*s,y*s,Math.sin(a)*r*s,particleRandom()];});
let frame, angle=0, lastDraw=0;
function draw(time=0) {
  if(document.hidden||document.body.classList.contains('latest-ui')||!canvas.clientWidth||!canvas.clientHeight)return;
  if(time-lastDraw>32 || time===0) {
    lastDraw=time; const dpr=Math.min(devicePixelRatio || 1,2), width=canvas.clientWidth,height=canvas.clientHeight;
    if(canvas.width!==Math.floor(width*dpr)||canvas.height!==Math.floor(height*dpr)){canvas.width=width*dpr;canvas.height=height*dpr;}
    ctx.setTransform(dpr,0,0,dpr,0,0); ctx.clearRect(0,0,width,height); const radius=Math.min(width*.34,height*.34), cy=height*.49;
    const glow=ctx.createRadialGradient(width/2,cy,0,width/2,cy,radius*1.5); glow.addColorStop(0,'rgba('+accent.join(',')+',.08)'); glow.addColorStop(1,'rgba('+accent.join(',')+',0)'); ctx.fillStyle=glow; ctx.fillRect(0,0,width,height);
    const particleColor=preferences.theme==='cyan'?[88,159,192]:accent;
    for(const [x,y,z,brightness] of points) {const xx=x*Math.cos(angle)-z*Math.sin(angle), zz=x*Math.sin(angle)+z*Math.cos(angle); const size=.4+(zz+1)*.2+brightness*.3;ctx.fillStyle='rgba('+particleColor.join(',')+','+(.06+(zz+1)*.13+brightness*.13)+')';ctx.beginPath();ctx.arc(width/2+xx*radius,cy+y*radius,size,0,Math.PI*2);ctx.fill();}
    if(preferences.motion) angle+=.0018;
  }
  if(preferences.motion) frame=requestAnimationFrame(draw);
}
function updateAnimation() {cancelAnimationFrame(frame);window.dispatchEvent(new Event('stonic-motion-change')); $('#core-status').textContent='THINKING'; $('#thinking-toggle').setAttribute('aria-checked',String(preferences.motion));draw(0);}
$('#thinking-toggle').addEventListener('click',()=>{preferences.motion=!preferences.motion;storage.set('preferences',preferences);updateAnimation();});
$('#animate-button').addEventListener('click',()=>{toast('No AI provider is connected in this local preview.');});
addEventListener('resize',()=>{cancelAnimationFrame(frame);draw(0);});
addEventListener('latest-ready',()=>cancelAnimationFrame(frame),{once:true});
addEventListener('visibilitychange',()=>{cancelAnimationFrame(frame);if(!document.hidden)draw(0);});
function tick(){ $('#clock').textContent=new Date().toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'}); }
tick(); setInterval(tick,30000); applyTheme(); $('#character-label').textContent=String(preferences.name || 'Stonic').toUpperCase();renderNotes();setView('agent');updateAnimation();
