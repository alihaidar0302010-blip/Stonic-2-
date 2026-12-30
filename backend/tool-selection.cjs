'use strict';
// A compact candidate set keeps useful descriptions available to the tiny model.
// An explicit tool name always has access to the full registered catalog.
const GROUPS=[
 [/\b(?:files?|folders?|directory|document|workspace|website.*(?:build|create)|(?:build|create|make).*website)\b/i,['list_files','read_file','search_files','write_file','open_path','terminal','skill']],
 [/\b(?:browser|web|internet|youtube|google|click|scroll|navigate|cookies?|tabs?)\b/i,['browser','web_research']],
 [/\b(?:terminal|command|powershell|script|npm|python|code execution)\b/i,['terminal','plugin','system_info']],
 [/\bnotes?\b/i,['search_notes','save_note']],
 [/\b(?:memory|memories|remember|forget)\b/i,['search_memory','save_memory','forget_memory']],
 [/\b(?:skills?|plugins?)\b/i,['skill','plugin']],
 [/\b(?:blueprint|diagram|chart|visual)\b/i,['visual']],
 [/\b(?:clipboard|notification|notify|system info|pc specs)\b/i,['clipboard_read','clipboard_write','notification','system_info']],
 [/\b(?:reminder|remind)\b/i,['reminder']],
 [/\b(?:(?:task|agent).*?(?:status|progress)|(?:status|progress).*?(?:task|agent)|(?:stop|cancel|list|show).*?tasks?)\b/i,['task_status','cancel_task']],
 [/\b(?:breed|dog health)\b/i,['breed_health']],
 [/\b(?:api catalog|public api)\b/i,['api_catalog']],
 [/\bwhatsapp\b/i,['whatsapp','integration_status']],
 [/\bdograh\b/i,['dograh','integration_status']]
];
function shortlistTools(request,definitions){
 const names=new Set();for(const [pattern,tools]of GROUPS)if(pattern.test(request))for(const name of tools)names.add(name);
 if(!names.size)return definitions;
 const selected=definitions.filter(d=>names.has(d.function.name));
 // If only the native implementation exists, retain it as a candidate.
 for(const definition of definitions){const name=definition.function.name;if(name.startsWith('hermes_')&&names.has(name.slice(7))&&!definitions.some(d=>d.function.name===name.slice(7)))selected.push(definition);}
 return selected.length?selected:definitions;
}
module.exports={shortlistTools};
