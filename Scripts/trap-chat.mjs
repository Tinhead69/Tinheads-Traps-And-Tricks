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

function privateCard(data,result) {
  const label = SAVE_ABILITIES[data.ability];
  const body = "<p>"+escape(data.name)+" · DC "+data.dc+" "+label+" save</p>";
  return trapCard(data.title,body+(result ? "<p><strong>"+escape(result)+"</strong></p>" : ""),
    result ? "" : '<button type="button" data-trap-save-roll>Roll '+label+' Save</button>');
}

export function midiOutcome(workflow,token) {
  if (!workflow || workflow.aborted) return null;
  const contains = set => [...(set ?? [])].some(t=>(t.document?.uuid ?? t.uuid ?? t)===token.uuid);
  if (contains(workflow.failedSaves)) return false;
  if (contains(workflow.saves)) return true;
  return null;
}

export async function sendSave(token,tile,title,ability,dc,damage,midi,{background=false}={}) {
  if (!gm()) return;
  let notice = active.get(tile?.uuid);
  if (!notice) {
    const heading = token.name+" · Trap saving throw";
    const extra = await publicCard(trapCard(heading,""),{notice:{title:heading,results:[]}});
    notice = extra?.id;
  }
  const data = {name:token.name,title,ability,dc,damage,notice,epoch:tile?.getFlag(ID,"disarmGeneration") ?? 0};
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
    if (!success && data.damage.length) await postDamage(token,data.damage);
  } finally { working.delete(message.id); }
}

Hooks.on("createChatMessage",message=>{
  if (!gm()) return;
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
  const damage = message.getFlag(ID,"trapDamage");
  if (damage && !damage.state && gm()) gmButton(html,"Apply Damage",()=>applyTrapDamage(message));
  const data = message.getFlag(ID,"saveRequest");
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
  if (flags?.notice || flags?.trapDamage) {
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
