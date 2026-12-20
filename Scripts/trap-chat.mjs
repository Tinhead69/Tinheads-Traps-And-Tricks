import { movePitLanding } from "./pit-landing.mjs";
import { offerDive, chooseLanding, resolveDive } from "./wall-reaction.mjs";
import { trapCard } from "./trap-cards.mjs";
import { SAVE_ABILITIES } from "./trap-settings.mjs";

const ID = "trap-animator";
const active = new Map(), working = new Set(), queues = new Map();
const gm = () => game.users.activeGM?.isSelf && game.user.isGM;
const chat = () => CONFIG.ChatMessage.documentClass;
const escape = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const report = error => { console.error("Trap Animator | Chat",error); ui.notifications.error(error.message); };

// Public chat is independent of the GM's current roll mode. Keep the GM's
// original proposal, including its controls and trigger details, separate.
async function publicCard(content,flags) {
  const message = await chat().create({
    content,whisper:[],blind:false,speaker:{alias:"Trap Animator"},flags:{[ID]:flags}
  },{mode:"public"});
  if (!message) {
    ui.notifications.warn("Foundry did not create the public trap card.");
    return;
  }
  if (message.whisper?.length || message.blind) await message.update({whisper:[],blind:false});
  return message;
}

export async function announceTrap(tile,token) {
  if (!gm()) return;
  const title = token?.name ? token.name+" has triggered a trap" : "A trap has been triggered";
  const msg = await publicCard(trapCard(title,""),{notice:{title,results:[]}});
  if (msg) active.set(tile.uuid,msg.id);
}

export function endAnnouncement(tileUuid) { active.delete(tileUuid); }

export async function cancelSave(request) {
  const data = request.getFlag(ID,"saveRequest");
  if (!data || !request.getFlag(ID,"saveToken") || !gm() || !request.author?.isGM) return;
  await request.update({[`flags.${ID}.saveToken`]:null,[`flags.${ID}.saveOutcome`]:"Cancelled",content:privateCard(data,"Cancelled")});
  await showResult(data,request.id,"Cancelled");
}

export async function cancelCoverSaves(tile) {
  const notice = active.get(tile.uuid);
  if (!notice) return;
  for (const message of game.messages) {
    if (message.getFlag(ID,"saveRequest")?.notice===notice) await cancelSave(message);
  }
}

// Several affected tokens may save at once. Serialize updates to their shared card.
async function showResult(data,id,result) {
  const key = data.notice;
  if (!key) return;
  const next = (queues.get(key) ?? Promise.resolve()).catch(()=>{}).then(async()=>{
    const message = game.messages.get(key);
    const card = message?.getFlag(ID,"notice");
    if (!message?.author?.isGM || !card) return;
    const rows = card.results.filter(r=>r.id!==id);
    rows.push({id,name:data.name,ability:data.ability,result});
    const body = rows.map(r=>"<p>"+escape(r.name)+" · "+SAVE_ABILITIES[r.ability]+" save<br><strong>"+
      escape(r.result)+"</strong></p>").join("");
    await message.update({content:trapCard(card.title,body),whisper:[],blind:false,[`flags.${ID}.notice.results`]:rows});
  });
  queues.set(key,next);
  try { await next; } finally { if (queues.get(key)===next) queues.delete(key); }
}

function saveButton(name,ability,index) {
  const label = "Roll "+SAVE_ABILITIES[ability]+" Save for "+escape(name).replaceAll('"',"&quot;");
  const attr = index===undefined ? "data-trap-save-roll" : 'data-wall-roll="'+index+'"';
  return '<button type="button" class="trap-save-die" '+attr+' title="'+label+'" aria-label="'+label+'">'
    +'<i class="fa-solid fa-dice-d20" aria-hidden="true"></i></button>';
}

function privateCard(data,result) {
  const label = SAVE_ABILITIES[data.ability];
  const body = "<p>"+escape(data.name)+" · DC "+data.dc+" "+label+" save</p>";
  return trapCard(data.title,body+(result ? "<p><strong>"+escape(result)+"</strong></p>" : ""),
    result ? "" : saveButton(data.name,data.ability));
}

export function midiOutcome(workflow,token) {
  if (!workflow || workflow.aborted) return null;
  const contains = set => [...(set ?? [])].some(t=>(t.document?.uuid ?? t.uuid ?? t)===token.uuid);
  if (contains(workflow.failedSaves)) return false;
  if (contains(workflow.saves)) return true;
  return null;
}

export async function sendSave(token,tile,title,ability,dc,damage,midi,{background=false,wall=false,dive,pitLanding}={}) {
  if (!gm()) return;
  let notice = active.get(tile?.uuid);
  if (!notice) {
    const heading = token.name+" · Trap saving throw";
    const extra = await publicCard(trapCard(heading,""),{notice:{title:heading,results:[]}});
    notice = extra?.id;
  }
  if (wall) return addWallSave(game.messages.get(notice),tile,token,ability,dc,dive);
  const data = {name:token.name,title,ability,dc,damage,notice,epoch:tile?.getFlag(ID,"disarmGeneration") ?? 0,
    ...(pitLanding ? {pitLanding,pitToken:token.uuid} : {})};
  const whisper = game.users.filter(u=>u.isGM || token.actor.testUserPermission(u,"OWNER")).map(u=>u.id);
  const request = await chat().create({
    speaker:chat().getSpeaker({scene:token.parent,token,actor:token.actor,alias:token.name}),
    whisper,content:privateCard(data,midi ? "Awaiting Midi-QOL" : ""),
    flags:{[ID]:{saveToken:token.uuid,saveTile:tile?.uuid,saveRequest:data}}
  });
  if (!request) return;
  await showResult(data,request.id,"Awaiting roll");
  if (!midi) return request;
  const workflow=resolveMidiRequest(request,token,data,midi);
  if (background) {
    void workflow.catch(error=>{
      console.error("Trap Animator | Wall save failed",error);
      ui.notifications.error("Check the sliding wall save for "+token.name);
    });
  } else await workflow;
  return request;
}

async function resolveMidiRequest(request,token,data,midi) {
  let success = null;
  try { success = midiOutcome(await midi(),token); }
  catch (error) { console.warn("Trap Animator | Midi-QOL save unavailable",error); }
  if (!request.getFlag(ID,"saveToken")) return;
  if (success!==null) {
    await resolveRequest(request,success);
    return request;
  }
  ui.notifications.warn("Midi-QOL did not confirm this save. Review the roll before retrying or recording the outcome.");
  await request.update({content:privateCard(data,"")});
  return request;
}

async function liveToken(message) {
  const uuid = message.getFlag(ID,"saveToken");
  if (!uuid || !message.author?.isGM || !game.messages.has(message.id)) return;
  const tileId = message.getFlag(ID,"saveTile");
  if (tileId) {
    const tile = await fromUuid(tileId);
    if (!tile || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==message.getFlag(ID,"saveRequest").epoch) return;
  }
  return fromUuid(uuid);
}

async function resolveRequest(message,success,total,rollMessage) {
  if (!gm() || working.has(message.id)) return;
  working.add(message.id);
  try {
    const data = message.getFlag(ID,"saveRequest");
    const token = await liveToken(message);
    if (!token?.actor || !data || !message.getFlag(ID,"saveToken")) return;
    if (rollMessage) {
      const speaker = rollMessage.speaker;
      if (!rollMessage.author || !(rollMessage.author.isGM || token.actor.testUserPermission(rollMessage.author,"OWNER"))
        || speaker?.actor!==token.actor.id || (speaker.token && speaker.token!==token.id)
        || (speaker.scene && speaker.scene!==token.parent.id) || rollMessage.type!=="save"
        || rollMessage.system?.ability!==data.ability) return;
    }
    const result = (success ? "Success" : "Failure")+(Number.isFinite(total) ? " ("+total+")" : "");
    await message.update({[`flags.${ID}.saveToken`]:null,[`flags.${ID}.saveOutcome`]:result,content:privateCard(data,result)});
    await showResult(data,message.id,result);
    let damageTarget=token;
    if (data.pitLanding) {
      if (success) {
        await message.update({[`flags.${ID}.saveLanding`]:{state:"pending"}});
      } else {
        try {
          damageTarget=await movePitLanding(token,data.pitLanding,message.getFlag(ID,"saveTile"),data.epoch);
          await message.update({[`flags.${ID}.saveLanding`]:{state:"moved"}});
        } catch (error) {
          await message.update({[`flags.${ID}.saveLanding`]:{state:"error"}});
          report(error);
        }
      }
    }
    if (!success && data.damage.length && damageTarget?.actor) await postDamage(damageTarget,data.damage);
  } finally { working.delete(message.id); }
}

Hooks.on("createChatMessage",message=>{
  if (!gm()) return;
  const reply=message.getFlag(ID,"wallReply");
  if (reply) return receiveWallRoll(message,reply).catch(report);
  const id = message.getFlag(ID,"saveReply");
  if (!id) return;
  const request = game.messages.get(id);
  const data = request?.getFlag(ID,"saveRequest");
  const total = message.rolls?.[0]?.total;
  if (data && Number.isFinite(total)) return resolveRequest(request,total>=data.dc,total,message).catch(report);
});

export async function postDamage(token,parts) {
  if (!gm() || !parts.length) return;
  const values = [];
  for (const {formula,type} of parts) {
    const roll = await new Roll(formula,token.actor.getRollData()).evaluate();
    if (!Number.isFinite(roll.total)) throw new Error("Invalid trap damage roll.");
    values.push({formula,type,value:Math.max(0,roll.total)});
  }
  const title = token.name+" · Trap damage";
  const body = values.map(p=>"<p><strong>"+p.value+" "+escape(p.type)+"</strong> ("+escape(p.formula)+")</p>").join("");
  await publicCard(trapCard(title,body),{trapDamage:{token:token.uuid,actor:token.actor.uuid,values}});
}

export async function applyTrapDamage(message) {
  const data = message.getFlag(ID,"trapDamage");
  if (!gm() || !message.author?.isGM || !data || data.state || working.has(message.id)
    || game.messages.get(message.id)!==message) return;
  working.add(message.id);
  try {
    const token = await fromUuid(data.token);
    if (!token?.actor || token.actor.uuid!==data.actor) throw new Error("Original trap target missing.");
    const state = `flags.${ID}.trapDamage.state`;
    await message.update({[state]:"applying"});
    try {
      await token.actor.applyDamage(data.values.map(({type,value})=>({type,value})));
      await message.update({[state]:"applied",content:message.content+"<p>Damage applied</p>"});
    } catch (error) {
      await message.update({[state]:"review",content:message.content+"<p>GM review required</p>"});
      throw error;
    }
  } finally { working.delete(message.id); }
}

function gmButton(html,label,action) {
  const button = document.createElement("button");
  button.type="button"; button.textContent=label;
  button.addEventListener("click",async()=>{
    button.disabled=true;
    try { await action(); } catch (e) { report(e); button.disabled=false; }
  });
  html.querySelector(".trap-animator-card")?.append(button);
}

Hooks.on("renderChatMessageHTML",(message,html)=>{
  if (message.getFlag(ID,"pitFall") && !game.user.isGM) {
    for (const el of html.querySelectorAll("damage-application")) el.remove();
  }
  if (!message.author?.isGM) return;
  if (message.getFlag(ID,"wallSaves")) return bindWallButtons(message,html);
  const damage = message.getFlag(ID,"trapDamage");
  if (damage && !damage.state && gm()) gmButton(html,"Apply Damage",()=>applyTrapDamage(message));
  const data = message.getFlag(ID,"saveRequest");
  const landing=message.getFlag(ID,"saveLanding");
  if (data?.pitLanding && landing?.state==="pending" && gm()) {
    const decide=async allow=>{
      if (!gm() || working.has(message.id) || message.getFlag(ID,"saveLanding")?.state!=="pending") return;
      working.add(message.id);
      try {
        if (!allow) {
          await message.update({[`flags.${ID}.saveLanding.state`]:"kept"});
          return;
        }
        const uuid=message.getFlag(ID,"saveRequest")?.pitToken;
        const token=uuid ? await fromUuid(uuid) : null;
        await message.update({[`flags.${ID}.saveLanding.state`]:"running"});
        try {
          await movePitLanding(token,data.pitLanding,message.getFlag(ID,"saveTile"),data.epoch);
          await message.update({[`flags.${ID}.saveLanding.state`]:"moved"});
        } catch (error) {
          await message.update({[`flags.${ID}.saveLanding.state`]:"error"});
          throw error;
        }
      } finally { working.delete(message.id); }
    };
    gmButton(html,"Allow move to landing",()=>decide(true));
    gmButton(html,"Keep at current location",()=>decide(false));
  }
  if (!data || !message.getFlag(ID,"saveToken")) return;
  const button = html.querySelector("[data-trap-save-roll]");
  if (!button) return;
  if (gm()) {
    gmButton(html,"Record success",()=>resolveRequest(message,true));
    gmButton(html,"Record failure",()=>resolveRequest(message,false));
  }
  button.addEventListener("click",async()=>{
    button.disabled=true;
    try {
      const token = await liveToken(message);
      if (!token?.actor?.isOwner || !game.users.activeGM) throw new Error("An owner and an active GM are required.");
      await token.actor.rollSavingThrow({ability:data.ability,target:data.dc},{},{
        rollMode:"public",data:{speaker:chat().getSpeaker({actor:token.actor,token,scene:token.parent}),
          flags:{[ID]:{saveReply:message.id}}}
      });
    } catch (e) { report(e); }
    finally { button.disabled=!message.getFlag(ID,"saveToken"); }
  });
});

// Scope the native D&D tray restriction to falls through open pit covers.
Hooks.on("preCreateChatMessage",message=>{
  const flags = message.flags?.[ID];
  if (flags?.notice || flags?.trapDamage || flags?.wallReply) {
    message.applyMode("public");
    return;
  }
  if (!message.flags?.dnd5e?.context?.fall || !message.system?.targets?.length) return;
  const affected = message.system.targets.every(target=>{
    const token = target.token && fromUuidSync(target.token);
    return token && [...token.parent.tiles].some(tile=>tile.getFlag(ID,"pitOpen")?.cover
      && token.elevation<tile.elevation && tile.shape.testPoint(token.getCenterPoint()));
  });
  if (affected) message.updateSource({whisper:[],blind:false,[`flags.${ID}.pitFall`]:true});
});
Hooks.on("dnd5e.preApplyDamage",(_actor,_amount,_updates,options)=>{
  if (!game.user.isGM && options?.originatingMessage?.getFlag?.(ID,"pitFall")) return false;
});

// Sliding walls share the activation notice. Serialize writes to prevent two
// simultaneous responses from replacing one another's results.
function updateWall(card,change) {
  if (!card?.author?.isGM || !gm()) return Promise.resolve();
  const task=(queues.get(card.id) ?? Promise.resolve()).catch(()=>{}).then(async()=>{
    if (!game.messages.has(card.id) || !gm()) return;
    const state=await change(structuredClone(card.getFlag(ID,"wallSaves")));
    if (!state) return;
    const heading=card.getFlag(ID,"notice")?.title ?? "Sliding Wall";
    const rows=state.rows.map((r,i)=>{
      const action=r.result ? escape(r.reaction?.status==="Moved" ? r.result : wallLabel(r)) : r.midi ? "Awaiting Midi-QOL" :
        saveButton(r.name,state.ability,i);
      return '<tr><td>'+escape(r.name)+'</td><td data-wall-row="'+i+'">'+action+'</td></tr>'+reactionRow(r,i);
    }).join("");
    const body="<p>Sliding Wall · DC "+state.dc+" "+SAVE_ABILITIES[state.ability]+" save</p><table class=\"trap-wall-saves\"><tbody>"+rows+"</tbody></table>";
    await card.update({content:trapCard(heading,body),whisper:[],blind:false,
      [`flags.${ID}.saveTile`]:state.tile,[`flags.${ID}.wallSaves`]:state});
  });
  queues.set(card.id,task);
  return task.finally(()=>{if (queues.get(card.id)===task) queues.delete(card.id);});
}

export function wallSaveState(request) {
  const state=game.messages.get(request.id)?.getFlag(ID,"wallSaves");
  const row=state?.rows.find(r=>r.token===request.wallToken);
  return row ? wallLabel(row) : "Unavailable";
}

export function cancelWallSaves(card) {
  return updateWall(card,state=>{
    if (!state?.rows.some(r=>!r.result || r.reaction?.status==="Pending")) return;
    for (const row of state.rows) if (row.reaction?.status==="Pending") row.reaction.status="Cancelled";
    for (const row of state.rows) if (!row.result) row.result="Cancelled";
    return state;
  });
}

function setWallResult(card,uuid,result) {
  return updateWall(card,state=>{
    const row=state?.rows.find(r=>r.token===uuid);
    if (!row || row.result) return;
    row.result=result;
    if (state.dive && result?.startsWith("Success")) {
      const reaction=offerDive(fromUuidSync(uuid),state.dive);
      if (reaction) row.reaction=reaction;
    }
    row.midi=false;
    return state;
  });
}

async function addWallSave(card,tile,token,ability,dc,dive) {
  if (!card) throw new Error("Missing sliding wall announcement.");
  await updateWall(card,state=>{
    state ??= {tile:tile.uuid,epoch:tile.getFlag(ID,"disarmGeneration") ?? 0,ability,dc,...(dive?{dive}:{}),rows:[]};
    state.rows.push({token:token.uuid,name:token.name,character:token.actor.type==="character",result:null});
    return state;
  });
  return {id:card.id,wallToken:token.uuid};
}

async function receiveWallRoll(message,{id,token:uuid}) {
  const card=game.messages.get(id), state=card?.getFlag(ID,"wallSaves");
  const row=state?.rows.find(r=>r.token===uuid);
  if (!card?.author?.isGM || !row || row.result || row.midi) return;
  const [token,tile]=await Promise.all([fromUuid(uuid),fromUuid(state.tile)]);
  const total=message.rolls?.[0]?.total, speaker=message.speaker;
  if (!tile || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==state.epoch || !token?.actor
    || !message.author || !(message.author.isGM || token.actor.testUserPermission(message.author,"OWNER"))
    || speaker?.actor!==token.actor.id || (speaker.token && speaker.token!==token.id)
    || (speaker.scene && speaker.scene!==token.parent.id) || message.type!=="save"
    || message.system?.ability!==state.ability || !Number.isFinite(total)) return;
  await setWallResult(card,uuid,(total>=state.dc?"Success":"Failure")+" ("+total+")");
}

// receiveWallRoll validates the native card for both owners and GM proxy rolls.
async function rollWallSave(token,card,state,interactive) {
  return token.actor.rollSavingThrow({ability:state.ability,target:state.dc},
    interactive ? {} : {configure:false},{create:true,rollMode:"public",data:{
      speaker:chat().getSpeaker({actor:token.actor,token,scene:token.parent}),
      flags:{[ID]:{wallReply:{id:card.id,token:token.uuid}}}
    }});
}

const rolling=new Set();
async function receiveWallRequest(sender,{id,uuid}) {
  const card=game.messages.get(id), state=card?.getFlag(ID,"wallSaves");
  const row=state?.rows.find(r=>r.token===uuid);
  if (!gm() || !card?.author?.isGM || !row || row.result || row.midi) return;
  const token=fromUuidSync(row.token), tile=fromUuidSync(state.tile);
  const valid=()=>tile && (tile.getFlag(ID,"disarmGeneration") ?? 0)===state.epoch;
  if (!valid() || !token?.actor) return;
  if (!row.character || token.actor.type!=="character" || sender.isGM || token.actor.testUserPermission(sender,"OWNER")) return;
  const key=id+"."+uuid;
  if (rolling.has(key)) return;
  rolling.add(key);
  try {
    await rollWallSave(token,card,state,false);
  } finally { rolling.delete(key); }
}

function bindWallButtons(card,html) {
  const state=card.getFlag(ID,"wallSaves");
  state.rows.forEach((row,i)=>{
    if (row.result) return bindDive(card,html,row,i);
    const cell=html.querySelector('[data-wall-row="'+i+'"]');
    if (!cell) return;
    const token=fromUuidSync(row.token);
    const button=cell.querySelector("button");
    if (button && !row.character && !token?.actor?.isOwner && !gm()) cell.textContent="Pending";
    else if (button) {
      const key=card.id+"."+i;
      button.disabled=working.has(key);
      button.addEventListener("click",async()=>{
        if (working.has(key)) return;
        if (!game.users.activeGM) return ui.notifications.warn("A GM must be online to resolve saves.");
        working.add(key);
        button.disabled=true;
        try {
          const request={id:card.id,uuid:row.token};
          if (token?.actor?.isOwner || game.user.isGM) {
            await rollWallSave(token,card,state,true);
            return;
          }
          if (gm()) await receiveWallRequest(game.user,request);
          else await game.user.setFlag(ID,"wallRoll",JSON.stringify({...request,nonce:foundry.utils.randomID()}));
        } catch(e) {report(e);}
        finally {
          working.delete(key);
          const current=html.querySelector('[data-wall-roll="'+i+'"]');
          if (current) current.disabled=false;
        }
      });
    }
    if (gm()) for (const result of ["Success","Failure"]) {
      const control=document.createElement("button");
      control.type="button";
      control.textContent=result==="Success"?"✓":"✕";
      control.className="wall-verdict";
      control.title="Record "+result.toLowerCase()+" for "+row.name;
      control.addEventListener("click",()=>setWallResult(card,row.token,result).catch(report));
      control.setAttribute("aria-label",control.title);
      cell.append(control);
    }
  });
}

function wallLabel(row) {
  const r=row.reaction;
  if (!r) return row.result ?? "Pending";
  return row.result+" · "+(r.status==="Pending" ? "Pending reaction ("+r.feet+" ft)" : r.status);
}

// Only the active GM writes results and moves tokens. The sender is the
// authenticated user from Foundry's update hook, never an ID in the payload.
let decisions=Promise.resolve();
function decideDive({id,uuid,point},sender) {
  const card=game.messages.get(id);
  decisions=decisions.catch(()=>{}).then(()=>updateWall(card,async state=>{
    const row=state?.rows.find(r=>r.token===uuid), offer=row?.reaction;
    if (offer?.status!=="Pending" || !row.result.startsWith("Success")) return;
    const token=fromUuidSync(uuid), tile=fromUuidSync(state.tile);
    if (!sender?.isGM && (sender?.id!==offer.user || !token?.actor?.testUserPermission(sender,"OWNER"))) return;
    if (!tile || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==state.epoch || !token?.actor) offer.status="Cancelled";
    else offer.status=await resolveDive(token,state.dive,offer,point);
    return state;
  }));
  return decisions;
}

Hooks.on("updateUser",(user,changes,options,userId)=>{
  if (!gm() || user.id!==userId) return;
  const roll=changes.flags?.[ID]?.wallRoll;
  if (typeof roll==="string") {
    let request;
    try { request=JSON.parse(roll); } catch { return; }
    if (request) return receiveWallRequest(user,request).catch(report);
  }
  const decision=changes.flags?.[ID]?.wallDecision;
  if (decision) return decideDive(decision,user).catch(report);
});

function replyDive(card,row,point) {
  const data={id:card.id,uuid:row.token,point:point ?? null};
  if (gm()) return decideDive(data,game.user);
  // Clearing first prevents Foundry from sending only a partial object diff.
  return game.user.unsetFlag(ID,"wallDecision").then(()=>game.user.setFlag(ID,"wallDecision",data));
}

function reactionRow(row,i) {
  const offer=row.reaction;
  if (row.result?.startsWith("Failure")) {
    return '<tr><td colspan="2"><em>'+escape(row.name)+' was unable to react to the closing wall.</em></td></tr>';
  }
  if (offer?.status==="Moved") {
    return '<tr><td colspan="2"><em>'+escape(row.name)+' dives out of the way of the moving wall.</em></td></tr>';
  }
  if (offer?.status!=="Pending") return "";
  const {feet,normal,rules}=offer;
  const boost=normal<feet;
  const button=(distance,label)=>'<button type="button" disabled data-dive-feet="'+distance+'">'+label+'</button>';
  const extra=boost ? '<p>Use the longer jump only if available this turn. Track 10 ft of movement on your sheet.</p>' : "";
  return '<tr><td colspan="2"><div class="trap-reaction" data-dive-row="'+i+'">'
    +'<strong>'+escape(row.name)+' · D&D '+escape(rules)+'</strong>'+extra
    +button(feet,(boost?"Use 10 ft and reaction":"Use reaction")+" · "+feet+" ft")
    +(boost && normal>0 ? button(normal,"Ordinary jump · "+normal+" ft") : "")
    +button(0,"Stay here")+'</div></td></tr>';
}

// Only one canvas picker can receive clicks on this client. Escape leaves
// the decision pending so either authorised user can choose again.
let picking=false;
function bindDive(card,html,row,i) {
  const offer=row.reaction;
  if (offer?.status!=="Pending" || !card.author?.isGM || !(gm() || offer.user===game.user.id)) return;
  const panel=html.querySelector('[data-dive-row="'+i+'"]');
  if (!panel) return;
  const state=()=>card.getFlag(ID,"wallSaves");
  const pending=()=>game.messages.has(card.id) && state()?.rows.find(r=>r.token===row.token)?.reaction?.status==="Pending";
  for (const button of panel.querySelectorAll("[data-dive-feet]")) {
    button.disabled=false;
    button.addEventListener("click",async()=>{
      if (!pending()) return;
      const distance=Number(button.dataset.diveFeet);
      try {
        if (!distance) return await replyDive(card,row);
        if (picking) return ui.notifications.warn("Finish choosing a landing square or press Escape first.");
        const token=fromUuidSync(row.token);
        if (!token?.object || canvas.scene?.id!==token.parent.id) return ui.notifications.warn("Open the token’s scene and choose again from chat.");
        picking=true;
        try {
          const point=await chooseLanding(token,state().dive,distance,card,pending);
          if (point && pending()) await replyDive(card,row,point);
        } finally { picking=false; }
      } catch (e) { report(e); }
    });
  }
}

