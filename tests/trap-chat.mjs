import assert from "node:assert/strict";
const id="trap-animator",hooks={},messages=[],applied=[];
globalThis.Hooks={on:(key,hook)=>hooks[key]=hook};
const gm={id:"gm",isGM:true,isSelf:true},player={id:"player"},other={id:"other"};
const users=Object.assign([gm,player,other],{activeGM:gm});
messages.get=key=>messages.find(m=>m.id===key);
messages.has=key=>!!messages.get(key);
globalThis.game={messages,users,user:gm};
globalThis.ui={notifications:{warn:()=>{},error:assert.fail}};
globalThis.CONFIG={ChatMessage:{documentClass:{
  getSpeaker:({token})=>({actor:token.actor.id,token:token.id,scene:token.parent.id}),
  create:async (data,options)=>{
    const message={...data,id:String(messages.length+1),author:gm,
      applyMode(mode){assert.equal(mode,"public");this.whisper=[];this.blind=false;},
      getFlag(ns,k){return this.flags[ns]?.[k]},
      async update(patch){
        for (const [path,value] of Object.entries(patch)) {
          const parts=path.split("."),key=parts.pop();
          parts.reduce((o,k)=>o[k],this)[key]=value;
        }
      }};
    if (data.flags[id].notice || data.flags[id].trapDamage) {
      assert.equal(options.mode,"public");
      message.whisper=[gm.id];
      message.blind=true;
    }
    hooks.preCreateChatMessage(message);
    messages.push(message);
    return message;
  }
}}};
globalThis.Roll=class {async evaluate(){return {total:6}}};
const tile={uuid:"tile",getFlag:()=>0};
const token={id:"t",name:"Aelfis",uuid:"Token.t",parent:{id:"scene"},
  actor:{id:"a",uuid:"Actor.a",testUserPermission:u=>u===player,
    getRollData:()=>({}),applyDamage:async parts=>applied.push(parts)}};
globalThis.fromUuid=async uuid=>uuid===tile.uuid?tile:uuid===token.uuid?token:null;
const {announceTrap,sendSave,applyTrapDamage,cancelSave,midiOutcome}=await import("../Scripts/trap-chat.mjs");
const parts=[{formula:"1d6",type:"bludgeoning"}];
await announceTrap(tile,token);
const notice=messages[0];
assert.match(notice.content,/Aelfis has triggered a trap/);
assert.deepEqual(notice.whisper,[]);
assert.equal(notice.blind,false);
await sendSave(token,tile,"Pit","dex",15,parts);
const request=messages[1];
assert.deepEqual(request.whisper,["gm","player"]);
assert.match(request.content,/Roll Dexterity Save/);
assert.match(notice.content,/Awaiting roll/);
const roll={author:other,type:"save",speaker:request.speaker,system:{ability:"dex"},
  rolls:[{total:9}],getFlag:(_,k)=>k==="saveReply"?request.id:null};
await hooks.createChatMessage(roll);
assert.equal(messages.length,2);
roll.author=player;
await hooks.createChatMessage({...roll,speaker:{...roll.speaker,token:"different"}});
assert.equal(messages.length,2);
await Promise.all([hooks.createChatMessage(roll),hooks.createChatMessage(roll)]);
assert.match(notice.content,/Failure \(9\)/);
assert.match(request.content,/Failure/);
assert.equal(messages.length,3);
const damage=messages[2];
assert.match(damage.content,/6 bludgeoning/);
assert.deepEqual(damage.whisper,[]);
assert.equal(damage.blind,false);
game.user=player;
await applyTrapDamage(damage);
assert.equal(applied.length,0);
game.user=gm;
await Promise.all([applyTrapDamage(damage),applyTrapDamage(damage)]);
await applyTrapDamage(damage);
assert.deepEqual(applied,[[{type:"bludgeoning",value:6}]]);
assert.match(damage.content,/Damage applied/);
await sendSave(token,tile,"Gas","con",14,parts,async()=>({saves:new Set([{document:token}])}));
assert.match(notice.content,/Success/);
assert.match(notice.content,/Failure/);
assert.equal(messages.length,4);
await sendSave(token,tile,"Trap","dex",14,parts,async()=>({failedSaves:new Set([token])}));
assert.equal(messages.length,6);
assert.equal(applied.length,1);
assert.equal(midiOutcome({aborted:true,failedSaves:new Set([token])},token),null);
await sendSave(token,tile,"Trap","dex",14,[],async()=>({aborted:true}));
const last=messages.at(-1);
assert.match(last.content,/Roll Dexterity Save/);
await cancelSave(last);
assert.match(notice.content,/Cancelled/);
assert.equal(last.getFlag(id,"saveToken"),null);
await announceTrap(tile,null);
const manual=messages.at(-1);
assert.match(manual.content,/A trap has been triggered/);
assert.deepEqual(manual.whisper,[]);
assert.equal(manual.blind,false);
await sendSave(token,tile,"Sliding Wall","dex",15,[],async()=>({saves:new Set([token])}));
assert.match(manual.content,/Success/);
assert.deepEqual(manual.whisper,[]);
assert.deepEqual(messages.at(-1).whisper,["gm","player"]);
const proposal={flags:{[id]:{proposal:{}}},whisper:["gm"],applyMode:assert.fail};
hooks.preCreateChatMessage(proposal);
assert.deepEqual(proposal.whisper,["gm"]);
assert.equal(hooks["dnd5e.preApplyDamage"](null,0,{}, {originatingMessage:{getFlag:()=>true}}),undefined);
game.user=player;
assert.equal(hooks["dnd5e.preApplyDamage"](null,0,{}, {originatingMessage:{getFlag:()=>true}}),false);
assert.equal(hooks["dnd5e.preApplyDamage"](null,0,{}, {originatingMessage:{getFlag:()=>false}}),undefined);
console.log("Public notices, owner saves, Midi-QOL results, cancellation and GM-only damage passed");

// Wall requests must be available to the GM before Midi-QOL completes.
game.user=gm;
let finishMidi;
const deferred=new Promise(resolve=>{finishMidi=resolve});
const wallRequest=await sendSave(token,tile,"Sliding Wall","dex",13,[],()=>deferred,{background:true});
assert.equal(wallRequest.getFlag(id,"saveToken"),token.uuid);
finishMidi({saves:new Set([token])});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(wallRequest.getFlag(id,"saveOutcome"),"Success");
assert.equal(wallRequest.getFlag(id,"saveToken"),null);
