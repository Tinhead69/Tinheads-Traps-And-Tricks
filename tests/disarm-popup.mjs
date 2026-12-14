import assert from 'node:assert/strict';
const hooks={},gm={id:'gm',isGM:true},player={id:'player',active:true,name:'Jo'},users=[gm,player],messages=new Map(),cards=[],results=[],outcomes=[],flags={},errors=[];
users.activeGM={isSelf:true};users.get=id=>users.find(u=>u.id===id);
globalThis.Hooks={on:(k,f)=>hooks[k]=f};
globalThis.game={messages,users,user:gm,system:{id:'dnd5e'},i18n:{localize:x=>x}};
globalThis.ui={notifications:{info:()=>{},warn:()=>{},error:e=>errors.push(e)}};
globalThis.Option=class{constructor(text,value){Object.assign(this,{text,value})}};
const scene={id:'scene',name:'Dungeon',tiles:new Map(),tokens:[]},tile={uuid:'Scene.scene.Tile.tile',name:'Pit',id:'tile',parent:scene,getFlag:(_,k)=>flags[k]};
scene.tiles.set(tile.id,tile);
const actor={id:'hero',hasPlayerOwner:true,isOwner:true,testUserPermission:u=>u===player,items:[],system:{skills:{inv:{},slt:{}},tools:{thief:{ability:'dex'}}}};
const token={id:'token',name:'Test',uuid:'Scene.scene.Token.token',actor,parent:scene};
scene.tokens.push(token);scene.tokens.get=id=>id===token.id?token:null;
globalThis.fromUuidSync=()=>token;globalThis.fromUuid=async id=>id===tile.uuid?tile:token;
globalThis.CONFIG={DND5E:{skills:{inv:{label:'Investigation'},slt:{label:'Sleight of Hand'}},tools:{thief:{label:"Thieves' Tools"}}},ChatMessage:{documentClass:{
getSpeaker:()=>({scene:'scene',token:'token'}),
create:async data=>{let m={id:'m'+cards.length,...data,author:gm,getFlag:(id,key)=>data.flags?.[id]?.[key],update:async d=>{if(d['flags.trap-animator.completed']) data.flags['trap-animator'].completed=true;Object.assign(m,d)}};messages.set(m.id,m);cards.push(m);return m}
}}};
let kind,outcome,rollData,cancel;
globalThis.foundry={applications:{api:{DialogV2:{wait:async d=>{
assert(!d.content.includes("recipient"));if(!d.render){results.push(d.content);return d.buttons.find(b=>b.action===outcome)?.callback()}
const elements={},el=k=>elements[k]??={style:{},replaceChildren(...list){this.value=list[0]?.value},closest(){return this},addEventListener(k,f){this[k]=f}};
el('dc').valueAsNumber=15;el('kind').value=kind;
const form={elements,reportValidity:()=>true,querySelector:q=>el(q.split('"')[1]||q)};
d.render(null,{element:{querySelector:()=>form}});
if(kind==='tool'){const get=scene.tokens.get;scene.tokens.get=()=>null;el('kind').change();el('check').change();el('subject').change();scene.tokens.get=get;el('subject').change();}
return d.buttons[0].callback(null,{form})}}}}};
const {requestCheck,registerCheckOutcome}=await import('../Scripts/trap-checks.mjs');registerCheckOutcome((tile,a)=>outcomes.push(a));
for(const method of ['rollSkill','rollAbilityCheck','rollToolCheck'])actor[method]=async (cfg,d,m)=>{assert.equal(m.rollMode,"public");rollData={method,cfg,...m.data};return cancel?null:[{total:12}]};
async function test(k,decision,stale=false,privateRoll=false){
 kind=k;outcome=decision;game.user=gm;
 await requestCheck(tile,!!k,a=>outcomes.push(a));
 const req=cards.at(-1);assert(!req.content.includes('Pit'));assert(!req.content.includes('15'));assert.deepEqual(req.whisper,[]);assert.deepEqual(cards.at(-2).whisper,['gm']);game.user={id:'other'};const other={addEventListener(){}};hooks.renderChatMessageHTML(req,{querySelector:()=>other});assert(other.disabled);
 game.user=player;const btn={addEventListener(_,f){this.click=f}};hooks.renderChatMessageHTML(req,{querySelector:()=>btn});
 cancel=true;await btn.click();assert(!btn.disabled);cancel=false;await btn.click();assert(btn.disabled);
 assert.equal(rollData.method,({ability:'rollAbilityCheck',tool:'rollToolCheck'})[k]||'rollSkill');
 if(!k)assert.equal(rollData.cfg.skill,'inv');
 if(k==='tool')assert.equal(rollData.cfg.ability,'dex');
 game.user=gm;
 const roll={...rollData,speaker:k?{actor:'hero'}:rollData.speaker,author:player,getFlag:(id,key)=>rollData.flags[id][key],system:{ability:'str'},rolls:[{total:12},{total:18}],whisper:privateRoll?['player']:[]};
 if(stale)flags.disarmGeneration=(flags.disarmGeneration||0)+1;
 const n=results.length;
 hooks.createChatMessage({...roll,speaker:{actor:'different'}},{},'player');hooks.createChatMessage({...roll,speaker:{actor:'hero',token:'other'}},{},'player');messages.set('r'+n+req.id,roll);
 if(k==='ability'){const fresh=await import('../Scripts/trap-checks.mjs?newgm');fresh.registerCheckOutcome((tile,a)=>outcomes.push(a));hooks.ready();}hooks.createChatMessage(roll,{},'other');hooks.createChatMessage(roll,{},'player');hooks.createChatMessage(roll,{},'player');
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(results.length,n+(k&&!stale?1:0));
 if(k&&!stale)assert(results.at(-1).includes(privateRoll?'private':'Failure by 3'));
 if(k==='tool'&&!stale){assert(results.at(-1).includes('Strength (requested Dexterity)'));assert(results.at(-1).includes('Success by 3'))}if(!k)assert(cards.at(-2).content.includes('Failure by 3'));
}
await test(null);await test('ability','disarm');await test('tool','trigger');await test('skill','leave');await test('skill',null,false,true);await test('tool','trigger',true);
hooks.ready();await new Promise(r=>setImmediate(r));player.active=false;kind='skill';await requestCheck(tile,true);assert.deepEqual(cards.at(-1).whisper,[]);
const record=cards.at(-2);assert(record.content.includes("Resolve Disarm"));const manual={addEventListener:(_,f)=>manual.click=f};hooks.renderChatMessageHTML(record,{querySelector:q=>q==='[data-resolve-disarm]'?manual:null});outcome='disarm';await manual.click();await manual.click();assert.deepEqual(outcomes,['disarm','trigger','disarm']);assert.deepEqual(errors,[]);console.log('Check requests, roll modes, DC comparison, cancellation, decisions, stale and duplicate responses passed');
