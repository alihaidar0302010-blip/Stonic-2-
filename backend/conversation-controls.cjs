'use strict';
const {normalizeCommand}=require('./command-intent.cjs');
const words={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,fifteen:15,twenty:20,thirty:30,sixty:60};
function parseQuietCommand(input){
 const text=normalizeCommand(input).trim().replace(/[.!?]+$/,'').replace(/^(?:hey\s+)?stonic[,\s]+/i,'').replace(/^(?:please\s+)?(?:just\s+)?/i,'');
 if(/^(?:resume (?:speaking|talking|voice)|(?:you can |please )?(?:speak|talk) (?:now|again)|start (?:speaking|talking)(?: again)?|end quiet mode|unmute(?: yourself| voice)?)$/i.test(text))return{action:'resume'};
 const match=text.match(/^(?:(?:keep|stay|be|remain) (?:quiet|silent)|stop (?:talking|speaking)|pause (?:your )?(?:voice|talking|speaking))(?:\s+for\s+(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|sixty)\s*(seconds?|secs?|minutes?|mins?|hours?|hrs?))?$/i);
 if(!match)return null;
 if(!match[1])return{action:'quiet',seconds:null};
 const count=words[match[1].toLowerCase()]??Number(match[1]),seconds=count*(/^h/i.test(match[2])?3600:/^m/i.test(match[2])?60:1);
 return seconds>=1&&seconds<=86400?{action:'quiet',seconds}:null;
}
function createConversationControls({now=Date.now,emit=()=>{}}={}){
 let active=false,until=null,timer;
 function publish(){const status={active,until};emit('assistant.quiet',status);return status;}
 function status(){if(active&&until!==null&&until<=now()){active=false;until=null;clearTimeout(timer);publish();}return{active,until};}
 function apply(text){
  const command=parseQuietCommand(text);if(!command)return null;clearTimeout(timer);
  active=command.action==='quiet';until=active&&command.seconds!==null?now()+command.seconds*1000:null;
  if(until!==null){timer=setTimeout(()=>{active=false;until=null;publish();},command.seconds*1000);timer.unref?.();}
  const quiet=publish(),count=command.seconds,unit=count%3600===0?'hour':count%60===0?'minute':'second',amount=unit==='hour'?count/3600:unit==='minute'?count/60:count;
  const content=active?'I’ll stay quiet '+(count===null?'until you say “resume speaking.”':'for '+amount+' '+unit+(amount===1?'':'s')+'. Say “resume speaking” to end quiet mode early.'):'Voice replies are back on.';
  return{message:{role:'assistant',content},content,quiet};
 }
 return{status,apply,close(){clearTimeout(timer);active=false;until=null;}};
}
module.exports={parseQuietCommand,createConversationControls};
