'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');const {taskDialogue}=require('../backend/task-dialogue.cjs');
const pending={id:'one',owner:'stonic',chatId:'chat-one',prompt:'Sedan blueprint',status:'awaiting_approval',approval:{name:'visual'}};
test('task follow-ups use verified progress in English, Hindi and Urdu without starting new tasks',()=>{
 for(const text of ['Did you complete the task?','What is the task status?','हो जाए मुझे बता देना।','کام مکمل ہوا؟'])assert.match(taskDialogue(text,{runs:[pending],chatId:'chat-one'}).content,/Waiting for your review/);
 assert.match(taskDialogue('Let me know when it is complete',{runs:[pending]}).content,/announce the result/);
 assert.match(taskDialogue('Did you complete the task?',{runs:[{...pending,status:'error',error:'Confirmed fixture error'}]}).content,/Failed: Confirmed fixture error/);
 assert.match(taskDialogue('Did you complete the task?',{runs:[{...pending,status:'done',result:'Saved diagram'}]}).content,/Completed. Saved diagram/);
 assert.match(taskDialogue('Did you complete the task?',{runs:[pending],chatId:'another-chat'}).content,/no Stonic task/);
 assert.equal(taskDialogue('Hello there',{runs:[pending]}),null);
});
test('opening review only reveals its card and never approves it; other agents report actual runs',()=>{
 const events=[];for(const text of ['Open the review.','I am clicking on the review but that is not opening.'])assert.match(taskDialogue(text,{runs:[pending],emit:(type,data)=>events.push({type,data})}).content,/Nothing is approved automatically/);
 assert.equal(events.length,2);assert.equal(events[0].type,'assistant.review');assert.equal(events[0].data.runId,pending.id);assert.equal(pending.status,'awaiting_approval');
 assert.match(taskDialogue('باقی سارے ایجنٹس کیا کر رہے ہیں؟',{runs:[pending]}).content,/No other agents are running/);
 assert.match(taskDialogue('What are all agents doing?',{runs:[pending,{agent:'Alice',status:'running',prompt:'Fixture task'}]}).content,/Alice: running/);
});
