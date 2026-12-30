'use strict';
const {normalizeCommand}=require('./command-intent.cjs');

const numberWords={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,fifteen:15,twenty:20,thirty:30,forty:40,sixty:60};
const duration='(\\d+(?:\\.\\d+)?|'+Object.keys(numberWords).join('|')+')\\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?|days?)';
function parseReminderCommand(value){
  const text=normalizeCommand(value).trim().replace(/[.!]$/,'');
  if(/^(?:please\s+)?(?:list|show)(?:\s+me)?\s+(?:my\s+)?reminders$/i.test(text)||/^(?:what are my reminders|what reminders do I have)\??$/i.test(text))return{action:'list'};
  const cancel=text.match(/^(?:please\s+)?(?:cancel|remove|delete)\s+(?:my\s+)?reminder\s+#?(\d+)$/i);if(cancel)return{action:'cancel',id:Number(cancel[1])};
  const simple=text.match(new RegExp('^(?:please\\s+)?(?:set|add|create|start)\\s+(?:me\\s+)?(?:a\\s+)?(?:reminder|timer)\\s+(?:for|in)\\s+'+duration+'(?:\\s+to\\s+(.+))?$','i'));
  const remind=text.match(new RegExp('^(?:please\\s+)?remind\\s+me(?:\\s+(?:to|for|about)\\s+(.+?))?\\s+(?:in|after)\\s+'+duration+'$','i'));
  if(!simple&&!remind)return null;
  const amount=simple?.[1]||remind[2],unit=simple?.[2]||remind[3],label=simple?.[3]||remind?.[1]||'Your reminder is due.';
  const count=numberWords[amount.toLowerCase()]??Number(amount),factor=/^(?:s)/i.test(unit)?1:/^(?:m)/i.test(unit)?60:/^(?:h)/i.test(unit)?3600:86400;
  return{action:'create',afterSeconds:count*factor,text:label};
}

function createReminders({core,now=Date.now,getTimeZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone,isLocked=()=>false,emit=()=>{}}){
  function clock(){let timeZone=getTimeZone();try{new Intl.DateTimeFormat('en',{timeZone}).format();}catch{timeZone='UTC';}return{now:new Date(now()).toISOString(),timeZone};}
  function rows(){const result=core.listIntentions({limit:1000});if(!result?.ok)throw new Error('Stonic’s reminder storage is unavailable.');return(result.items||[]).filter(item=>item.scope==='user'&&Number.isFinite(item.due_ts));}
  const facts=item=>({id:Number(item.id),text:String(item.what_original||item.what_en||item.what||'Reminder'),dueAt:new Date(item.due_ts).toISOString()});
  function list(){return{ok:true,items:rows().map(facts).slice(0,100),...clock()};}
  function create(input){
    if(isLocked())throw new Error('Unlock Stonic before setting a reminder.');
    const text=typeof input?.text==='string'?input.text.trim():'';
    if(!text||text.length>300||/[\x00-\x1f\x7f]/.test(text))throw new Error('Give the reminder a short description, up to 300 characters.');
    if((input.afterSeconds!=null)===(input.dueAt!=null))throw new Error('Choose either a delay or one exact reminder time.');
    if(input.afterSeconds!=null&&(!Number.isFinite(input.afterSeconds)||input.afterSeconds<1))throw new Error('Choose a reminder delay of at least one second.');
    if(input.dueAt!=null&&(typeof input.dueAt!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/.test(input.dueAt)))throw new Error('Choose an exact reminder time with a timezone offset.');
    const instant=now(),due=input.afterSeconds!=null?instant+Math.round(input.afterSeconds*1000):Date.parse(input.dueAt);
    if(!Number.isFinite(due)||due<=instant||due-instant>366*86400000)throw new Error('Choose a future reminder within the next year.');
    const result=core.addIntention({what:text,whatEn:text,cueType:'time',dueTs:due,scope:'user',createdBy:'user'});
    if(!result?.ok||!Number.isSafeInteger(Number(result.id))||Number(result.id)<1)throw new Error('The reminder could not be saved.');
    const stored=rows().find(item=>Number(item.id)===Number(result.id));
    if(!stored||stored.due_ts!==due)throw new Error('The saved reminder time could not be confirmed.');
    return{ok:true,reminder:facts(stored),...(input.afterSeconds!=null?{afterSeconds:input.afterSeconds}:{}),...clock()};
  }
  function cancel(id){if(isLocked())throw new Error('Unlock Stonic before cancelling a reminder.');if(!Number.isSafeInteger(Number(id))||Number(id)<1||!rows().some(item=>Number(item.id)===Number(id)))throw new Error('That active reminder was not found.');const result=core.resolveIntention(Number(id),'dismissed');if(!result?.ok)throw new Error('The reminder could not be cancelled.');return{ok:true,id:Number(id),cancelled:true};}
  function acknowledgement(action,result){
    if(action==='cancel')return'Reminder '+result.id+' cancelled.';
    if(action==='list')return result.items.length?result.items.map(item=>'Reminder '+item.id+': '+item.text+' — '+new Intl.DateTimeFormat('en',{timeZone:result.timeZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(item.dueAt))).join('\n'):'You have no active timed reminders.';
    const seconds=result.afterSeconds,unit=seconds!=null?(seconds%3600===0?'hour':seconds%60===0?'minute':'second'):null,count=unit==='hour'?seconds/3600:unit==='minute'?seconds/60:seconds;
    const when=unit?'in '+count+' '+unit+(count===1?'':'s'):'for '+new Intl.DateTimeFormat('en',{timeZone:result.timeZone,dateStyle:'medium',timeStyle:'short'}).format(new Date(result.reminder.dueAt));
    return'Reminder set '+when+(result.reminder.text==='Your reminder is due.'?'':': '+result.reminder.text.replace(/[.!?]+$/,''))+'. Stonic will notify you while it is running.';
  }
  function answer(text){const command=parseReminderCommand(text);if(!command)return null;const result=command.action==='create'?create(command):command.action==='cancel'?cancel(command.id):list(),content=acknowledgement(command.action,result);return{message:{role:'assistant',content},content,reminderResult:result};}
  function tick(){if(isLocked())return;for(const item of rows()){if(item.created_by!=='user'||item.due_ts>now())continue;const result=core.resolveIntention(Number(item.id),'done');if(result?.ok)emit('reminder.due',{id:Number(item.id),text:item.what_original||item.what_en||item.what||'Your reminder is due.'});}}
  return{clock,create,list,cancel,answer,tick,acknowledgement};
}
module.exports={createReminders,parseReminderCommand};
