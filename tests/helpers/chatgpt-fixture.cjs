const fs=require('node:fs');
const {ISSUER,RESOURCE,SCOPES}=require('../../backend/providers/chatgpt.cjs');
const keyPromise=import('jose').then(async jose=>{const keys=await jose.generateKeyPair('RS256');return{...jose,...keys,jwk:{...await jose.exportJWK(keys.publicKey),kid:'fixture-key',alg:'RS256',use:'sig'}};});
const json=value=>new Response(JSON.stringify(value),{headers:{'Content-Type':'application/json'}});
// Deliberately injected test storage; production always uses Windows DPAPI.
const store={encryptionAvailable:()=>true,readObject:file=>JSON.parse(Buffer.from(fs.readFileSync(file,'utf8'),'base64').toString()),writeObject(file,value){fs.writeFileSync(file,Buffer.from(JSON.stringify(value)).toString('base64'));}};
function sse(output=[{type:'message',id:'msg-fixture',role:'assistant',content:[{type:'output_text',text:'Fixture ChatGPT answer'}]}],extra=[]){return new Response([...extra,{type:'response.completed',response:{id:'resp-fixture',status:'completed',output,usage:{input_tokens:3,output_tokens:4,total_tokens:7}}}].map(event=>'data: '+JSON.stringify(event)+'\n\n').join(''),{headers:{'Content-Type':'text/event-stream'}});}
function fixture(){
  const codes=new Map(),requests=[];let counter=0,refreshes=0,refreshScope=SCOPES,mode='answer';const tokens=[];
  async function fetchImpl(address,options={}){
    const url=String(address);requests.push({url,options});
    if(url===ISSUER+'/.well-known/openid-configuration')return json({issuer:ISSUER,jwks_uri:ISSUER+'/fixture/jwks',revocation_endpoint:ISSUER+'/fixture/revoke'});
    if(url===ISSUER+'/fixture/jwks')return json({keys:[(await keyPromise).jwk]});
    if(url===ISSUER+'/fixture/revoke')return new Response('',{status:200});
    if(url===ISSUER+'/api/accounts/oauth/token'){
      const body=new URLSearchParams(options.body);if(body.get('resource')!==RESOURCE||body.has('client_secret'))throw new Error('Wrong public-client exchange');
      if(body.get('grant_type')==='refresh_token'){refreshes++;await new Promise(resolve=>setTimeout(resolve,15));const token='fixture-rotated-access-'+refreshes;tokens.push(token);return json({access_token:token,refresh_token:'fixture-rotated-refresh-'+refreshes,expires_in:3600,token_type:'Bearer',scope:refreshScope});}
      const value=codes.get(body.get('code'));if(!value)throw new Error('Unknown fixture code');if(body.get('client_id')!==value.clientId||body.get('redirect_uri')!==value.redirect)throw new Error('Registration or callback mismatch');
      if(require('node:crypto').createHash('sha256').update(body.get('code_verifier')).digest('base64url')!==value.challenge)throw new Error('Wrong PKCE verifier');
      const access='fixture-access-'+(++counter),refresh='fixture-refresh-'+counter;tokens.push(access,refresh);return json({access_token:access,refresh_token:refresh,expires_in:value.seconds||3600,token_type:'Bearer',scope:value.scope===undefined?SCOPES:value.scope,id_token:value.jwt});
    }
    if(url===RESOURCE+'/models')return json({models:[{slug:'fixture-chatgpt',display_name:'Fixture model',visibility:'list'},{slug:'hidden',visibility:'hidden'}]});
    if(url===RESOURCE+'/responses'){
      if(mode==='quota')return new Response(JSON.stringify({error:{code:'usage_limit',message:'Plan limit reached'}}),{status:429,headers:{'x-request-id':'fixture-request-id'}});
      const request=JSON.parse(options.body);
      if(mode==='agent-review')return sse([{type:'function_call',id:'agent-call',namespace:'stonic',call_id:'agent-call',name:'write_file',arguments:JSON.stringify({path:'should-not-write.txt',content:'Requires approval'})}]);
      if(mode==='proposal'&&!request.input.some(i=>i.type==='function_call_output'))return sse([{type:'reasoning',id:'rs-fixture',encrypted_content:'fixture-encrypted-reasoning',summary:[]},{type:'function_call',id:'fc-fixture',namespace:'stonic',call_id:'fixture-call',name:'propose_note',arguments:JSON.stringify({title:'Approved later',body:'A proposed note'})}]);
      if(mode==='visual')return sse([{type:'message',role:'assistant',content:[{type:'output_text',text:'<!doctype html><h1>Fixture visual</h1>'}]}]);
      return sse();
    }
    throw new Error('Unexpected network address: '+url);
  }
  async function finish(start,overrides={}){
    const authorize=new URL(start.url);
    // Keep callback registration independent of any deliberately invalid JWT audience.
    const issued=overrides.callbackClientId||(authorize.searchParams.get('client_id')==='dynamic_agent_client'?'oaiapp_fixture_'+(counter+1):authorize.searchParams.get('client_id'));
    const code='fixture-code-'+require('node:crypto').randomUUID(),keys=await keyPromise;
    const jwt=await new keys.SignJWT({nonce:overrides.nonce??authorize.searchParams.get('nonce'),email:'fixture@example.test',name:'Fixture User'}).setProtectedHeader({alg:'RS256',kid:'fixture-key'}).setIssuer(ISSUER).setAudience(overrides.audience||issued).setSubject(overrides.subject||'fixture-subject').setIssuedAt().setExpirationTime(overrides.expiration||'1h').sign(keys.privateKey);
    codes.set(code,{jwt,clientId:issued,redirect:authorize.searchParams.get('redirect_uri'),challenge:authorize.searchParams.get('code_challenge'),scope:overrides.scope,seconds:overrides.seconds});
    const callback=new URL(authorize.searchParams.get('redirect_uri'));callback.searchParams.set('state',authorize.searchParams.get('state'));callback.searchParams.set('code',code);if(!overrides.omitClientId)callback.searchParams.set('client_id',issued);
    const response=await fetch(callback);return{status:response.status,html:await response.text(),authorize,callback};
  }
  return{fetchImpl,finish,requests,tokens,get refreshes(){return refreshes;},set refreshScope(v){refreshScope=v;},set mode(v){mode=v;}};
}
module.exports={fixture,store,sse,json};
