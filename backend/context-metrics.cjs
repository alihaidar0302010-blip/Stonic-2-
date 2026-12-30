'use strict';
const finite=value=>Number.isFinite(value)&&value>=0?Math.round(value):null;
function usageMetrics(usage,extra={}){
 const inputTokens=finite(usage?.prompt_tokens??usage?.input_tokens),outputTokens=finite(usage?.completion_tokens??usage?.output_tokens);
 const totalTokens=finite(usage?.total_tokens)??(inputTokens!=null&&outputTokens!=null?inputTokens+outputTokens:null);
 return{inputTokens,outputTokens,totalTokens,cachedTokens:finite(usage?.prompt_tokens_details?.cached_tokens??usage?.input_tokens_details?.cached_tokens),contextLimit:finite(extra.contextLimit)||null,model:String(extra.model||''),reported:totalTokens!=null,at:new Date().toISOString()};
}
function conversationMetrics(chat){const messages=(chat?.messages||[]).filter(m=>!m.error&&['user','assistant'].includes(m.role));const latest=[...messages].reverse().find(m=>m.usage);return{...usageMetrics(latest?.usage,{model:latest?.model||chat?.metrics?.model,contextLimit:chat?.metrics?.contextLimit}),turns:messages.length,summaryThrough:chat?.continuity?.coveredMessages||0,summaryPresent:!!chat?.continuity?.summary};}
module.exports={usageMetrics,conversationMetrics};
