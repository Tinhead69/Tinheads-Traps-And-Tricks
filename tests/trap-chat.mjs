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

const {wallSaveState,cancelWallSaves}=await import("../Scripts/trap-chat.mjs");
await announceTrap(tile,token);
const grouped=messages.at(-1), before=messages.length;
const party=[token,{...token,id:"second",uuid:"Token.second",name:"Second"},{...token,id:"third",uuid:"Token.third",name:"Third"}];
globalThis.fromUuid=async uuid=>uuid===tile.uuid?tile:party.find(t=>t.uuid===uuid);
const refs=await Promise.all(party.map(t=>sendSave(t,tile,"Sliding Wall","dex",13,[],null,{wall:true})));
assert.equal(messages.length,before);
assert.equal(grouped.content.match(/data-wall-roll/g).length,3);
assert.equal(grouped.content.match(/fa-dice-d20/g).length,3);
assert.match(grouped.content,/aria-label="Roll Dexterity Save for Second"/);
const reply=(t,total,author=player)=>hooks.createChatMessage({...roll,author,rolls:[{total}],
  speaker:{...roll.speaker,token:t.id},getFlag:(_,key)=>key==="wallReply"?{id:grouped.id,token:t.uuid}:null});
await reply(token,17,other);
assert.equal(wallSaveState(refs[0]),"Pending");
await Promise.all([reply(party[1],8),reply(token,15)]);
assert.deepEqual(refs.map(wallSaveState),["Success (15)","Failure (8)","Pending"]);
assert.equal(grouped.content.match(/data-wall-roll/g).length,1);
await cancelWallSaves(grouped);
await reply(party[2],18);
assert.deepEqual(refs.map(wallSaveState),["Success (15)","Failure (8)","Cancelled"]);
assert.equal(messages.length,before);
await announceTrap(tile,null);
const count=messages.length;
const shared=messages.at(-1);
token.actor.type="character";
party[2].actor={...token.actor,type:"npc"};
let workflows=0, proxyRolls=0;
const midiRefs=await Promise.all(party.map(t=>sendSave(t,tile,"Sliding Wall","dex",13,[],async()=>{workflows++},{wall:true})));
assert.equal(workflows,0);
assert.deepEqual(shared.whisper,[]);
assert.equal(shared.blind,false);
assert.equal(shared.content.match(/data-wall-roll/g).length,3);
globalThis.fromUuidSync=uuid=>uuid===tile.uuid?tile:party.find(t=>t.uuid===uuid);
token.actor.rollSavingThrow=async (config,dialog,message)=>{
  assert.deepEqual(config,{ability:"dex",target:13});
  assert.equal(message.create,true);
  assert.equal(message.rollMode,"public");
  const target=party.find(t=>t.id===message.data.speaker.token);
  assert.deepEqual(message.data.flags[id].wallReply,{id:shared.id,token:target.uuid});
  if (dialog.configure===false) proxyRolls++;
  const total=dialog.configure===false ? 11 : 16;
  const author=game.user;
  const native=await CONFIG.ChatMessage.documentClass.create({...message.data,rolls:[{total}],type:"save",system:{ability:config.ability}});
  native.author=author;
  assert.deepEqual(native.whisper,[]);
  const html={style:{}};
  hooks.renderChatMessageHTML(native,html);
  assert.notEqual(html.style.display,"none");
  game.user=gm;
  try { await hooks.createChatMessage(native); } finally { game.user=author; }
  return native.rolls;
};
const cells=party.map(()=>{
  const button={addEventListener(event,fn){this[event]=fn}};
  return {button,querySelector:()=>button};
});
globalThis.foundry={utils:{randomID:()=>"test"}};
game.user=other;
let submitted;
other.setFlag=async (ns,key,data)=>{submitted=JSON.parse(data);};
hooks.renderChatMessageHTML(shared,{querySelector:selector=>cells[Number(selector.match(/\d+/)[0])]});
assert.equal(cells[2].textContent,"Pending");
await cells[0].button.click();
assert.equal(submitted.uuid,token.uuid);
assert.equal(submitted.total,undefined);
game.user=player;
player.setFlag=other.setFlag;
token.actor.isOwner=true;
await cells[1].button.click();
assert.equal(submitted.uuid,token.uuid);
assert.equal(wallSaveState(midiRefs[1]),"Success (16)");
delete token.actor.isOwner;
game.user=gm;
const wallClick=(sender,index,total)=>hooks.updateUser(sender,{flags:{[id]:{wallRoll:JSON.stringify({
  id:shared.id,uuid:party[index].uuid,total
})}}},{},sender.id);
await Promise.all([wallClick(other,0,99),wallClick(other,0,99),wallClick(player,1,16),wallClick(other,2,99)]);
assert.equal(proxyRolls,1);
assert.deepEqual(midiRefs.map(wallSaveState),["Failure (11)","Success (16)","Pending"]);
await wallClick(other,0,42);
assert.equal(proxyRolls,1);
await cancelWallSaves(shared);
assert.equal(messages.length,count+2);

player.active=true;
token.actor.system={abilities:{str:{value:14}},attributes:{movement:{walk:30}}};
token.parent.grid={isSquare:true,distance:5};
globalThis.fromUuidSync=uuid=>uuid===tile.uuid?tile:party.find(t=>t.uuid===uuid);
await announceTrap(tile,null);
const card=messages.at(-1);
const dives=await Promise.all(party.slice(0,2).map(t=>sendSave(t,tile,"Sliding Wall","dex",13,[],null,{wall:true,dive:{mode:"jump"}})));
for (const [i,t] of party.slice(0,2).entries()) await hooks.createChatMessage({...roll,author:player,rolls:[{total:i?8:17}],
  speaker:{...roll.speaker,token:t.id},getFlag:(_,key)=>key==="wallReply"?{id:card.id,token:t.uuid}:null});
assert.deepEqual(dives.map(wallSaveState),["Success (17) · Pending reaction (7 ft)","Failure (8)"]);
assert.match(card.content,/Failure \(8\)/);
assert.match(card.content,/Second was unable to react to the closing wall\./);
assert.equal(card.content.match(/was unable to react/g).length,1);
const pass=user=>hooks.updateUser(user,{flags:{[id]:{wallDecision:{id:card.id,uuid:token.uuid,point:null}}}},{},user.id);
await pass(other);
assert.match(wallSaveState(dives[0]),/Pending/);
assert.match(card.content,/data-dive-row="0"/);
assert.doesNotMatch(card.content,/data-dive-row="1"/);
assert.match(card.content,/Use reaction.*7 ft/);
assert.match(card.content,/Stay here/);
const stay={disabled:true,dataset:{diveFeet:"0"},addEventListener(k,cb){this[k]=cb}};
const panel={querySelectorAll:()=>[stay]};
const view={querySelector:()=>panel};
game.user=other;
game.users.activeGM.isSelf=false;
hooks.renderChatMessageHTML(card,view);
assert.equal(stay.disabled,true);
game.user=player;
hooks.renderChatMessageHTML(card,view);
assert.equal(stay.disabled,false);
const decisions=[];
player.unsetFlag=async()=>{};
player.setFlag=async(ns,key,data)=>decisions.push(data);
await stay.click();
assert.deepEqual(decisions,[{id:card.id,uuid:token.uuid,point:null}]);
game.user=gm;
game.users.activeGM.isSelf=true;
await pass(player);
assert.doesNotMatch(card.content,/data-dive-row/);
assert.equal(wallSaveState(dives[0]),"Success (17) · Stayed");
assert.doesNotMatch(card.content,/dives out of the way/);
await announceTrap(tile,null);
const movedCard=messages.at(-1);
await sendSave(token,tile,"Sliding Wall","dex",13,[],null,{wall:true});
const movedRow=movedCard.getFlag(id,"wallSaves").rows[0];
movedRow.name="Lo-Kang";
movedRow.result="Success (22)";
movedRow.reaction={status:"Moved"};
await sendSave(party[1],tile,"Sliding Wall","dex",13,[],null,{wall:true});
assert.match(movedCard.content,/Success \(22\)/);
assert.match(movedCard.content,/Lo-Kang dives out of the way of the moving wall\./);
assert.doesNotMatch(movedCard.content,/· Moved/);


// Custom pits move on failure and leave successful saves to the GM.
const landingScene={id:"landing-scene",grid:{size:100},tokens:new Map(),
  dimensions:{sceneRect:{contains:(x,y)=>x>=0 && y>=0 && x<1000 && y<1000}},
  levels:new Map([["lower",{id:"lower",elevation:{base:-20}}]])};
const fallToken={...token,id:"fall",uuid:"Token.fall",parent:landingScene,width:1,height:1,
  x:0,y:0,elevation:0,level:"upper",
  async move({action,...point}) {Object.assign(this,point);return true;}};
landingScene.tokens.set(fallToken.id,fallToken);
const pit={uuid:"Scene.landing-scene.Tile.pit",parent:landingScene,
  getFlag:(_,key)=>key==="triggered" ? true : 0};
game.scenes=new Map([[landingScene.id,landingScene]]);
globalThis.CONFIG.Token={movement:{actions:{teleport:{teleport:true}}}};
globalThis.fromUuid=async uuid=>uuid===pit.uuid ? pit : uuid===fallToken.uuid ? fallToken : null;
const landing=JSON.stringify({sceneId:landingScene.id,levelId:"lower",x:500,y:600});
await announceTrap(pit,fallToken);
await sendSave(fallToken,pit,"Pit","dex",15,parts,async()=>({failedSaves:new Set([fallToken])}),{pitLanding:landing});
assert.deepEqual([fallToken.x,fallToken.y,fallToken.elevation,fallToken.level],[450,550,-20,"lower"]);
fallToken.x=0;fallToken.y=0;
const success=await sendSave(fallToken,pit,"Pit","dex",15,parts,async()=>({saves:new Set([fallToken])}),{pitLanding:landing});
assert.equal(success.getFlag(id,"saveLanding").state,"pending");
assert.equal(fallToken.x,0);
const controls=[];
globalThis.document={createElement:()=>({addEventListener(key,fn){this[key]=fn}})};
hooks.renderChatMessageHTML(success,{querySelector:selector=>selector===".trap-animator-card" ? {append:b=>controls.push(b)} : null});
assert.deepEqual(controls.map(b=>b.textContent),["Allow move to landing","Keep at current location"]);
await controls[1].click();
assert.equal(success.getFlag(id,"saveLanding").state,"kept");
assert.equal(fallToken.x,0);
const successAgain=await sendSave(fallToken,pit,"Pit","dex",15,[],async()=>({saves:new Set([fallToken])}),{pitLanding:landing});
controls.length=0;
hooks.renderChatMessageHTML(successAgain,{querySelector:selector=>selector===".trap-animator-card" ? {append:b=>controls.push(b)} : null});
await controls[0].click();
assert.equal(successAgain.getFlag(id,"saveLanding").state,"moved");
assert.equal(fallToken.x,450);
