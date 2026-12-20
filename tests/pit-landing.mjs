import assert from "node:assert/strict";
import { parseLanding, landingTarget, landingPosition, landingSummary, transferToLanding } from "../Scripts/pit-landing.mjs";

const summary=landingSummary({name:"Hall <A>"},{name:"Lower & deep",elevation:{base:-30}},{x:125,y:250});
assert.match(summary,/Hall &lt;A&gt;/);
assert.match(summary,/Lower &amp; deep/);
assert.match(summary,/125, 250/);
assert.match(summary,/-30/);
const rect={contains:(x,y)=>x>=0 && y>=0 && x<1000 && y<1000};
const makeScene=(id,z)=>({id,grid:{size:100},dimensions:{sceneRect:rect},tokens:new Map(),
  levels:new Map([["floor",{id:"floor",elevation:{base:z}}]]),
  async createEmbeddedDocuments(_type,[data]){
    const copy={...data,id:"copy",parent:this,async delete(){this.parent.tokens.delete(this.id);}};
    this.tokens.set(copy.id,copy);return [copy];
  }});
const a=makeScene("a",0),b=makeScene("b",-30);
globalThis.game={users:{activeGM:{isSelf:true}},scenes:new Map([["a",a],["b",b]]),combats:[]};
const dest=JSON.stringify({sceneId:"b",levelId:"floor",x:400,y:500});
assert.equal(parseLanding(""),null);
assert.throws(()=>parseLanding('{"sceneId":"b","x":"bad"}'));
assert.throws(()=>landingTarget(JSON.stringify({sceneId:"missing",levelId:null,x:2,y:3})));
assert.deepEqual(landingPosition({width:2,height:1},landingTarget(dest)),{x:300,y:450,elevation:-30});
const token={id:"source",uuid:"Scene.a.Token.source",parent:a,width:2,height:1,actorId:"actor",actorLink:false,
  toObject(){return {_id:this.id,actorId:"actor",actorLink:false,delta:{system:{attributes:{hp:{value:7}}}}};},
  async delete(){this.parent.tokens.delete(this.id);},
  async update(data){Object.assign(this,data);}};
a.tokens.set(token.id,token);
game.combats=[{scene:a,combatants:[{tokenId:token.id}]}];
await assert.rejects(transferToLanding(token,dest),/combat/);
game.combats=[];
token.delete=async()=>{throw new Error("delete failed");};
await assert.rejects(transferToLanding(token,dest),/delete failed/);
assert.equal(b.tokens.size,0);
assert.equal(a.tokens.size,1);
token.delete=async()=>{a.tokens.delete(token.id);};
const copy=await transferToLanding(token,dest);
assert.equal(a.tokens.size,0);
assert.equal(b.tokens.size,1);
assert.equal(copy.actorLink,false);
assert.equal(copy.delta.system.attributes.hp.value,7);
assert.equal(copy.x,300);
assert.equal(copy.elevation,-30);
globalThis.CONFIG={Token:{movement:{actions:{walk:{teleport:false},blink:{teleport:true}}}}};
const same={id:"same",uuid:"Scene.a.Token.same",parent:a,width:1,height:1,x:0,y:0,elevation:0,level:"upper",
  async move(waypoint,options){
    assert.equal(waypoint.action,"blink");
    assert.equal(waypoint.level,"floor");
    assert.equal(options.animate,false);
    assert.deepEqual(options.constrainOptions,{ignoreWalls:true,ignoreCost:true});
    const {action,...position}=waypoint; Object.assign(this,position); return true;
  }};
a.tokens.set(same.id,same);
const sameDest=JSON.stringify({sceneId:"a",levelId:"floor",x:500,y:600});
assert.equal(await transferToLanding(same,sameDest),same);
assert.deepEqual([same.x,same.y,same.elevation,same.level],[450,550,0,"floor"]);
same.move=async()=>false;
await assert.rejects(transferToLanding(same,sameDest),/stopped/);
same.move=async()=>true;
same.x=0;
await assert.rejects(transferToLanding(same,sameDest),/did not reach/);
console.log("Custom landing validation, same-scene teleport, combat guard and rollback passed");
