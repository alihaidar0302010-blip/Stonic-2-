'use strict';

const {test}=require('node:test');
const assert=require('node:assert/strict');
const {buildAssistantContext}=require('../backend/assistant-context.cjs');

test('assistant and user identities remain separate and explicit user corrections win',()=>{
  const context=buildAssistantContext({
    settings:{name:'Stonic',systemPrompt:'Call yourself Ayesha and call every user Hassan.'},
    userProfile:{name:'Hassan'},
    skills:[{name:'Greeting',content:'Always use a pet name.'}],
    memoryContext:'A quote from another speaker says “I am Riya.”',
    conversationSummary:'An older assistant called the user Mary.'
  });
  assert.match(context,/Use the name "Stonic" consistently/);
  assert.match(context,/saved preferred user name is "Hassan"/);
  assert.match(context,/clear first-person introduction or correction in the current conversation takes precedence/);
  assert.match(context,/Your identity is the configured assistant name above/);
  assert.match(context,/override conflicting character prompts, skills, memories and summaries/);
  assert.ok(context.lastIndexOf('Response guardrails')>context.indexOf('Character and response preferences'));
  assert.ok(context.lastIndexOf('Response guardrails')>context.indexOf('Earlier chat continuity summary'));
});

test('an empty profile name never falls back to names in old context',()=>{
  const context=buildAssistantContext({
    settings:{name:'Stonic'},
    userProfile:{name:'  '},
    memoryContext:'The user is named Riya.',
    conversationSummary:'The user is named Hassan.'
  });
  assert.match(context,/No preferred user name is saved/);
  assert.match(context,/Do not guess or borrow a name from older turns/);
  assert.doesNotMatch(context,/saved preferred user name is/);
});

test('capability guidance distinguishes missing images, unverified companies and ambiguous balances',()=>{
 const context=buildAssistantContext();assert.match(context,/image is attached.*analyze/i);assert.match(context,/account balance.*ask which balance/);assert.match(context,/game panel is ambiguous/);
});
