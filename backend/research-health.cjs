'use strict';
function researchFailure(error){
 const httpStatus=Number(error?.upstreamStatus||error?.status)||null,code=String(error?.code||'web_research_failed');
 let message='The web lookup failed. Try again, or share the company’s official website so I can help from a specific source.';
 if(httpStatus===429)message='Google Search reached your Gemini usage limit. Check your Gemini quota and retry when it is available.';
 else if(httpStatus===401||httpStatus===403)message='Google Search rejected the saved Gemini key or its permissions. Check the Gemini connection in AI Engine.';
 else if(httpStatus===404)message='The selected Gemini model is unavailable for web research. Check the model in AI Engine.';
 else if(httpStatus===400&&/not supported|unsupported|grounding|google.search|tool.*support/i.test(String(error?.message||'')))message='The selected Gemini model rejected Google Search. Choose a search-capable Gemini model in AI Engine.';
 else if(code==='gemini_timeout'||httpStatus===408)message='The web lookup timed out. Retry, or share the company’s official website.';
 else if(code==='gemini_request_failed')message='Stonic could not reach Google Search. Check the internet connection and retry.';
 else if([500,502,503,504].includes(httpStatus))message='Google Search is temporarily unavailable. Retry shortly, or share the company’s official website.';
 else if(code==='gemini_research_empty'||code==='web_research_unverified')message='The lookup returned no verifiable source links. Try a more specific company name or share its official website.';
 return{ok:false,code:'web_research_failed',reason:code,httpStatus,message,noTaskStarted:true};
}
function safeSources(items){
 const seen=new Set();return(Array.isArray(items)?items:[]).flatMap(item=>{
  if(!item||typeof item.url!=='string')return[];let url;try{url=new URL(item.url);}catch{return[];}
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.href.length>2000||seen.has(url.href))return[];
  seen.add(url.href);return[{title:String(item.title||url.hostname).slice(0,240),url:url.href}];
 }).slice(0,8);
}
module.exports={researchFailure,safeSources};
