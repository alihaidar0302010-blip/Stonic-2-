(() => {
 let worldViewDialog,worldViewFrame;
 let dialog,frame,workspaceFrame,workspaceHost,activeScreen='',settingsSearchText='';
 const settingsWatchers=new Map();
 function settingsNav(targetFrame=frame){
  const doc=targetFrame?.contentDocument;if(!doc)return null;
  let nav=doc.querySelector('.stonic-settings-nav');
  if(!nav){const ai=[...doc.querySelectorAll('button')].find(button=>button.textContent.trim()==='AI Engine');const candidate=ai?.parentElement;if(!candidate||![...candidate.querySelectorAll('button')].some(button=>button.textContent.trim()==='Profile'))return null;nav=candidate;nav.classList.add('stonic-settings-nav');}
  for(const button of nav.querySelectorAll(':scope > button')){button.classList.add('settings-nav-entry');if(button.textContent.trim()==='Support')button.remove();}
  return nav;
 }
 async function openWorldView(address){
  if(!address){if(window.stonicDesktop?.call)address=(await stonicDesktop.call('world-view/url')).url;else{const token=document.querySelector('meta[name="workspace-token"]').content,result=await fetch('/__world-view-url',{headers:{'x-workspace-token':token},cache:'no-store'});address=(await result.json()).url;}}
  let url;try{url=new URL(address);}catch{throw new Error('God’s Eye View is still starting. Check its status in Settings.');}
  if(url.protocol!=='http:'||url.hostname!=='127.0.0.1'||!Number(url.port))throw new Error('The local God’s Eye address is invalid.');
  url.search='?embed=full';url.hash='';
  if(!worldViewDialog){
   worldViewDialog=document.createElement('dialog');worldViewDialog.id='stonic-world-view';worldViewDialog.setAttribute('aria-label','God’s Eye View');worldViewDialog.style.cssText='padding:0;width:calc(100vw - 24px);height:calc(100vh - 70px);max-width:none;max-height:none;margin:auto;border:1px solid #18444d;border-radius:12px;background:#05090c;color:#a9dce4;overflow:hidden';
   const header=document.createElement('header');header.style.cssText='height:42px;display:flex;align-items:center;justify-content:space-between;padding:0 14px;border-bottom:1px solid #15323a;font:12px Consolas,monospace;letter-spacing:1.4px';
   const title=document.createElement('strong');title.textContent='GOD’S EYE VIEW';const exit=document.createElement('button');exit.type='button';exit.textContent='EXIT';exit.setAttribute('aria-label','Close God’s Eye View');exit.style.cssText='background:#10181d;color:#b9cbd1;border:1px solid #2c3e46;border-radius:6px;padding:5px 13px;cursor:pointer;font:12px Consolas,monospace';exit.onclick=()=>worldViewDialog.close();header.append(title,exit);
   worldViewFrame=document.createElement('iframe');worldViewFrame.title='God’s Eye full console';worldViewFrame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-downloads allow-popups');worldViewFrame.style.cssText='width:100%;height:calc(100% - 43px);border:0;display:block;background:#05090c';worldViewDialog.append(header,worldViewFrame);worldViewDialog.addEventListener('close',()=>{worldViewFrame.src='about:blank';});document.body.append(worldViewDialog);
  }
  if(worldViewFrame.src!==url.href)worldViewFrame.src=url.href;if(!worldViewDialog.open)worldViewDialog.showModal();return{ok:true,embedded:true};
 }
 function close(){settingsWatchers.get(frame)?.();settingsWatchers.delete(frame);if(frame)frame.src='about:blank';dialog?.close();dialog?.remove();frame=null;dialog=null;activeScreen='';settingsSearchText='';}
 function addSettingsSearch(targetFrame=frame){
  const doc=targetFrame?.contentDocument,nav=settingsNav(targetFrame);if(!nav)return;
  let input=nav.querySelector('[data-stonic-settings-search]');
  if(!input){input=doc.createElement('input');input.type='search';input.placeholder='Search settings';input.setAttribute('aria-label','Search settings');input.dataset.stonicSettingsSearch='true';input.value=settingsSearchText;input.style.cssText='box-sizing:border-box;width:calc(100% - 4px);height:37px;margin:6px 2px 10px;padding:8px 11px;border:1px solid rgba(255,255,255,.12);border-radius:10px;background:rgba(0,0,0,.24);color:#e7e9ed;font:12px Inter,Segoe UI,sans-serif;outline:none';nav.prepend(input);input.addEventListener('input',()=>{settingsSearchText=input.value;filterSettingsNav(nav);});}
  let empty=nav.querySelector('[data-stonic-settings-search-empty]');if(!empty){empty=doc.createElement('div');empty.dataset.stonicSettingsSearchEmpty='true';empty.textContent='No matching settings';empty.style.cssText='padding:10px 12px;color:rgba(255,255,255,.48);font:12px Inter,Segoe UI,sans-serif';input.insertAdjacentElement('afterend',empty);}
  filterSettingsNav(nav);
 }
 const advancedSettings=[
  ['ai-brain','AI Brain','AI & VOICE'],['voice-engine','Voice engine'],['hermes','Hermes Agent'],['health','System health'],
  ['wake','Wake word','PREFERENCES'],['awareness','Awareness'],['characters','Characters'],['lock','Face Lock'],['camera','Camera'],
  ['agents','Agents & tools','WORKSPACE & TOOLS'],['memory','Memory'],['visuals','Visual library'],['world','God’s Eye View'],['desktop','Desktop'],['integrations','Integrations'],
  ['profile','Data & backups','DATA & RECOVERY'],['guide','Setup & tutorials','HELP & SETUP']
 ];
 function addAdvancedSettingsEntries(targetFrame=frame){
  const doc=targetFrame?.contentDocument,nav=settingsNav(targetFrame);if(!doc||!nav)return;
  nav.style.overflowY='auto';nav.style.minHeight='0';
  const aiButton=[...nav.querySelectorAll('button')].find(button=>['AI Engine','AI Brain'].includes(button.textContent.trim()));if(!aiButton)return;
  if(aiButton.textContent.trim()==='AI Engine'){const walker=doc.createTreeWalker(aiButton,4);let textNode;while((textNode=walker.nextNode()))if(textNode.nodeValue.includes('AI Engine')){textNode.nodeValue=textNode.nodeValue.replace('AI Engine','AI Brain');break;}}
  const template=aiButton.closest('.settings-nav-entry')||aiButton;
  template.dataset.stonicAdvancedEntry='ai-brain';
  let lastGroup='';
  for(const [id,label,group] of advancedSettings){
   const listed=[...nav.querySelectorAll('button')].find(button=>button.textContent.trim().replace(/\s+/g,' ').toLocaleLowerCase()===label.toLocaleLowerCase());
   const customEntry=nav.querySelector('[data-stonic-advanced-entry="'+id+'"]');
   if(listed&&!listed.closest('[data-stonic-advanced-entry]')){if(id==='voice-engine'){(listed.closest('.settings-nav-entry')||listed).dataset.stonicAdvancedEntry=id;}else{customEntry?.remove();if(group)lastGroup=group;continue;}}
   if(customEntry)continue;
   let entry=template.cloneNode(true);
   if(entry.matches('button')){const wrapper=doc.createElement('div');wrapper.className='settings-nav-entry';wrapper.append(entry);entry=wrapper;}
   entry.querySelector('.settings-nav-group-label')?.remove();
   entry.dataset.stonicAdvancedEntry=id;
   const button=entry.matches('button')?entry:entry.querySelector('button');if(!button)continue;
   const neutral=[...nav.querySelectorAll(':scope > button')].find(value=>value!==aiButton);if(neutral)button.className=neutral.className;
   button.removeAttribute('id');button.removeAttribute('data-stonic-advanced-entry');button.removeAttribute('aria-current');button.removeAttribute('aria-selected');button.classList.remove('active','selected','current','settings-nav-entry');button.type='button';button.setAttribute('aria-label',label);button.title=label;
   const walker=doc.createTreeWalker(button,4);let node,replaced=false;while((node=walker.nextNode()))if(node.nodeValue.trim()&&!replaced){node.nodeValue=node.nodeValue.replace(/AI (?:Engine|Brain)/,label);replaced=true;}
   if(!replaced)button.append(doc.createTextNode(label));
   if(group&&group!==lastGroup){const heading=doc.createElement('div');heading.className='settings-nav-group-label';heading.textContent=group;entry.prepend(heading);lastGroup=group;}
   nav.append(entry);
  }
  if(!nav.dataset.stonicAdvancedHandler){nav.dataset.stonicAdvancedHandler='true';nav.addEventListener('click',event=>{const entry=event.target.closest('[data-stonic-advanced-entry]');if(!entry){const button=event.target.closest('button');if(button?.textContent.trim()==='Stonic Remote'){event.preventDefault();event.stopImmediatePropagation();void renderAdvancedSettings('remote',targetFrame);return;}if(button)removeInlineSettingsHost(targetFrame);return;}if(!event.target.closest('button'))return;event.preventDefault();event.stopImmediatePropagation();void renderAdvancedSettings(entry.dataset.stonicAdvancedEntry,targetFrame);},true);}
 }
 function watchSettings(targetFrame){
  settingsWatchers.get(targetFrame)?.();const doc=targetFrame?.contentDocument;if(!doc?.body)return;
  const footerClick=event=>{const panel=doc.querySelector('[data-stonic-advanced-panel]'),button=event.target.closest?.('button');if(!panel||!button||panel.contains(button))return;const label=button.textContent.trim();if(!/^(?:Save & Apply|Discard)$/.test(label))return;event.preventDefault();event.stopImmediatePropagation();if(label==='Discard'){void renderAdvancedSettings(panel.dataset.stonicSection,targetFrame);return;}if(button.disabled)return;button.disabled=true;Promise.resolve(stonicFeatures.applyInline()).catch(error=>toast(error.message)).finally(()=>{button.disabled=false;});};doc.addEventListener('click',footerClick,true);
  let pending=false,stopped=false;
  const enhance=()=>{pending=false;if(stopped)return;addAdvancedSettingsEntries(targetFrame);addSettingsSearch(targetFrame);};
  const observer=new MutationObserver(()=>{if(!pending){pending=true;queueMicrotask(enhance);}});
  observer.observe(doc.body,{childList:true,subtree:true});settingsWatchers.set(targetFrame,()=>{stopped=true;observer.disconnect();doc.removeEventListener('click',footerClick,true);});enhance();
 }
 async function renderAdvancedSettings(section,targetFrame){const host=inlineSettingsHost(targetFrame);if(!host){toast('Could not find the Settings content panel. Close and reopen Settings, then try again.');return;}try{await stonicFeatures.renderInline(section,host);host.dataset.stonicSection=section;}catch(error){toast(error.message||'Settings could not be loaded.');}}
 function filterSettingsNav(nav){
  const query=settingsSearchText.trim().toLocaleLowerCase();let group='',visible=0;
  for(const entry of nav.querySelectorAll('.settings-nav-entry')){const heading=entry.querySelector('.settings-nav-group-label');if(heading)group=heading.textContent.trim();entry.dataset.settingsGroup=group;const label=(entry.matches('button')?entry:entry.querySelector('button'))?.textContent.trim()||'';const match=!query||label.toLocaleLowerCase().includes(query)||group.toLocaleLowerCase().includes(query);entry.style.display=match?'':'none';if(match)visible++;}
  const empty=nav.querySelector('[data-stonic-settings-search-empty]');if(empty)empty.style.display=query&&!visible?'':'none';
 }
 function inlineSettingsHost(targetFrame=frame){
  const doc=targetFrame?.contentDocument,nav=doc?.querySelector('.stonic-settings-nav');if(!doc||!nav)return null;
  for(const href of ['/__demo/features.css','/__demo/settings.css'])if(!doc.querySelector('link[data-stonic-inline-style="'+href+'"]')){const link=doc.createElement('link');link.rel='stylesheet';link.href=href;link.dataset.stonicInlineStyle=href;doc.head.append(link);}
  let panel=doc.querySelector('[data-stonic-advanced-panel]');if(panel)return panel;
  let right=null;
  for(let ancestor=nav.parentElement;ancestor&&ancestor!==doc.body&&!right;ancestor=ancestor.parentElement){const box=ancestor.getBoundingClientRect();if(box.width<650||box.height<350)continue;const peers=[...ancestor.children].filter(child=>child!==nav&&!child.contains(nav));right=peers.find(child=>{const r=child.getBoundingClientRect();return r.width>260&&r.height>250;})||null;}
  if(!right)return null;if(getComputedStyle(right).position==='static')right.style.position='relative';
  panel=doc.createElement('div');panel.dataset.stonicAdvancedPanel='true';panel.className='feature-dialog';panel.style.cssText='position:absolute;inset:0;z-index:30;overflow:auto;background:#101319;color:#e7e9ed;font-family:Inter,"Segoe UI",sans-serif';panel.innerHTML='<div class="feature-content" tabindex="0" style="box-sizing:border-box;min-height:100%;padding:30px 38px 28px;background:#101319"></div>';right.append(panel);
  for(const type of ['input','change','click'])panel.addEventListener(type,event=>{if(event.type==='click'&&event.target.closest('button'))event.preventDefault();void parent.stonicFeatures?.dispatchInlineEvent(panel,event);});return panel;
 }
 function removeInlineSettingsHost(targetFrame=frame){targetFrame?.contentDocument?.querySelector('[data-stonic-advanced-panel]')?.remove();}
 async function open(screen='settings',tab='engine'){
  close();document.body.classList.remove('original-settings-inline');window.stonicRestoration?.close();document.querySelector('#workspace-dialog')?.close();window.stonicRestoration?.stopCamera();activeScreen=screen;
  dialog=document.createElement('dialog');dialog.className='original-screen-host';dialog.setAttribute('aria-label',screen==='setup'?'Original Stonic 3.1.19 setup':'Original Stonic 3.1.19 settings');
  frame=document.createElement('iframe');frame.title=dialog.getAttribute('aria-label');frame.src='/__original/screen?screen='+encodeURIComponent(screen)+'&tab='+encodeURIComponent(tab);frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox');
  if(screen==='settings')frame.addEventListener('load',event=>watchSettings(event.currentTarget),{once:true});
  dialog.append(frame);dialog.addEventListener('cancel',event=>{event.preventDefault();close();});document.body.append(dialog);dialog.showModal();
 }
 function mountWorkspace(){if(workspaceHost)return;workspaceHost=document.createElement('div');workspaceHost.className='original-workspace-host';workspaceHost.style.visibility='hidden';workspaceFrame=document.createElement('iframe');workspaceFrame.title='Original Stonic 3.1.19 workspace';workspaceFrame.src='/__original/screen?screen=workspace';workspaceFrame.setAttribute('sandbox','allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-downloads');workspaceFrame.addEventListener('load',()=>{watchSettings(workspaceFrame);const started=Date.now();const ready=()=>{if(workspaceFrame?.contentWindow?.__stonicWorkspace){workspaceHost.style.visibility='visible';document.body.classList.add('original-workspace-active');}else if(Date.now()-started<15000)setTimeout(ready,100);else{workspaceHost.remove();workspaceHost=null;workspaceFrame=null;toast('The original workspace could not start. The previous workspace is available.');}};ready();},{once:true});workspaceHost.append(workspaceFrame);document.body.append(workspaceHost);}
 addEventListener('message',event=>{
  if(event.origin!==location.origin||![frame?.contentWindow,workspaceFrame?.contentWindow].includes(event.source))return;
  if(event.data?.type==='stonic-original-zoom'&&event.source===workspaceFrame?.contentWindow){const value=Math.max(.5,Math.min(2,Number(event.data.value)||1));workspaceFrame.style.width=100/value+'%';workspaceFrame.style.height=100/value+'%';workspaceFrame.style.transform='scale('+value+')';workspaceFrame.style.transformOrigin='0 0';return;}
  if(event.data?.type==='stonic-original-screen'&&['settings','setup','characters','voice-settings'].includes(event.data.screen)){open(event.data.screen,event.data.tab);return;}
  if(event.data?.type==='stonic-original-close'){
   if(event.source===workspaceFrame?.contentWindow){stonicFeatures.closeInline();removeInlineSettingsHost(workspaceFrame);return;}
   if(activeScreen==='settings'){stonicFeatures.closeInline();removeInlineSettingsHost(frame);}close();return;
  }
  if(event.data?.type==='stonic-settings-inline-close'){
   const targetFrame=event.source===workspaceFrame?.contentWindow?workspaceFrame:frame;
   if(targetFrame===workspaceFrame||activeScreen==='settings'){stonicFeatures.closeInline();removeInlineSettingsHost(targetFrame);}return;
  }
  if(event.data?.type==='stonic-original-advanced'){
   const section=({smart:'ai-brain',voice:'voice-engine'})[event.data.section]||event.data.section;
   if(!['ai-brain','remote','voice-engine','hermes','health','wake','world','lock','camera','agents','guide','characters','awareness','memory','visuals','desktop','integrations','profile','subscription'].includes(section))return;
   const settingsFrame=event.source===workspaceFrame?.contentWindow&&workspaceFrame?.contentDocument?.querySelector('.stonic-settings-nav')?workspaceFrame:activeScreen==='settings'&&event.source===frame?.contentWindow?frame:null;
   if(settingsFrame){const host=inlineSettingsHost(settingsFrame);if(!host){toast('Could not find the Settings content panel. Close and reopen Settings, then try again.');return;}void stonicFeatures.renderInline(section,host);return;}
   close();void stonicFeatures.open(section);
  }
 });
 function openTown(){const doc=workspaceFrame?.contentDocument,button=[...(doc?.querySelectorAll('button')||[])].find(value=>value.title==='Agents'&&value.getBoundingClientRect().width>0);if(button)button.click();else document.querySelector('[data-scene="agents"]')?.click();}
 async function navigate(command){
  const allowed=['god_eye','settings','voice_engine','memory','characters','agents','logs','visual_hub'];if(!allowed.includes(command))throw new Error('That Stonic screen is not available.');
  if(command==='god_eye')return openWorldView();
  if(command==='settings'||command==='voice_engine'){
   await open('settings','engine');
   if(command==='voice_engine'){
    const target=frame;await new Promise(resolve=>{if(target?.contentDocument?.readyState==='complete')resolve();else target?.addEventListener('load',resolve,{once:true});});
    const button=[...(target?.contentDocument?.querySelectorAll('.stonic-settings-nav button')||[])].find(value=>value.textContent.trim().toLowerCase()==='voice engine');if(button)button.click();else throw new Error('Voice engine is not listed in Settings.');
   }
   return {ok:true};
  }
  const workspace=workspaceFrame?.contentWindow?.__stonicWorkspace;if(!workspace)throw new Error('The Stonic workspace is still opening. Try again in a moment.');
  if(command==='memory')return workspace.openMemory();if(command==='characters')return workspace.openCharacters();if(command==='visual_hub')return workspace.openVisualHub();
  return workspace.openAgents();
 }
 addEventListener('stonic-feature-event',event=>{const value=event.detail;if(value?.type!=='assistant.command')return;void navigate(value.data?.command).catch(error=>toast(error.message||'Stonic could not open that screen.'));});
 addEventListener('stonic-feature-event',event=>{const value=event.detail;if(value?.type!=='assistant.review')return;const workspace=workspaceFrame?.contentWindow?.__stonicWorkspace;if(!workspace?.openTaskReview){toast('The Stonic workspace is still opening. Try the task review again.');return;}void workspace.openTaskReview(value.data?.runId).catch(error=>toast(error.message));});
 addEventListener('click',event=>{const button=event.target.closest?.('button');if(!button||!/^(?:open )?review(?: (?:task|action))?$/i.test(button.textContent.trim()))return;if(!stonicFeatures.tasks().some(run=>run.owner==='stonic'&&run.status==='awaiting_approval'))return;event.preventDefault();event.stopImmediatePropagation();const workspace=workspaceFrame?.contentWindow?.__stonicWorkspace;if(workspace)void workspace.openTaskReview().catch(error=>toast(error.message));},true);
 addEventListener('pagehide',()=>{close();for(const stop of settingsWatchers.values())stop();settingsWatchers.clear();});window.stonicOriginal={openWorldView,reloadWorldView:async address=>{if(worldViewDialog?.open)await openWorldView(address);await workspaceFrame?.contentWindow?.__originalBridge?.reloadWorldViews?.();},closeWorldView:()=>worldViewDialog?.close(),open,close,mountWorkspace,openTown,navigate,workspaceFrame:()=>workspaceFrame,workspaceSnapshot:()=>workspaceFrame?.contentWindow?.__stonicWorkspace?.snapshot?.()||null};
})();
