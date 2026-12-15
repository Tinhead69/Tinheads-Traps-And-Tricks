import { trapDialog } from "./trap-dialog.mjs";
import { trapCard } from "./trap-cards.mjs";
import { SAVE_ABILITIES } from "./trap-settings.mjs";

const ID = "trap-animator";
const resolving = new Set();
let applyOutcome;
export function registerCheckOutcome(callback) { applyOutcome=callback; }
const rolling = new Set();
const esc = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
const label = (cfg,key) => game.i18n.localize(cfg?.label ?? (typeof cfg === "string" ? cfg : key));
const generation = tile => tile.getFlag(ID,"disarmGeneration") ?? 0;
const allowed = (actor,user) => !!user && !!actor && (user.isGM || actor.testUserPermission(user,"OWNER"));
const error = e => { console.error("Trap Animator | Check failed",e); ui.notifications.error(e.message); };

function choices(select, entries, preferred) {
  select.replaceChildren(...entries.map(([key,name]) => new Option(name,key)));
  if (entries.some(([key]) => key === preferred)) select.value = preferred;
  select.disabled = !entries.length;
}

function checks(actor,kind) {
  if (kind === "ability") return Object.entries(SAVE_ABILITIES);
  const config = kind === "skill" ? CONFIG.DND5E.skills : CONFIG.DND5E.tools;
  const keys = new Set(Object.keys(kind === "skill" ? actor.system.skills ?? {} : actor.system.tools ?? {}));
  if (kind === "tool") {
    for (const item of actor.items) {
      if (item.type !== "tool") continue;
      const key = [item.system.type?.baseItem,item.system.identifier,item.identifier,item.system.toolId,item.system.type?.value]
        .find(k => Object.hasOwn(config,k)) ?? Object.keys(config).find(k => label(config[k],k) === item.name);
      if (key) keys.add(key);
    }
  }
  return [...keys].filter(k => Object.hasOwn(config,k)).map(k=>[k,label(config[k],k)]).sort((a,b)=>a[1].localeCompare(b[1]));
}

export async function requestCheck(tile,disarm) {
  if (game.system.id !== "dnd5e") return ui.notifications.warn("Trap checks require D&D 5e.");
  const scene = tile.parent;
  const tokens = [...scene.tokens].filter(t=>t.actor?.system?.skills).sort((a,b)=>a.name.localeCompare(b.name));
  if (!tokens.length) return ui.notifications.warn("Place a character on the scene first.");
  const epoch = generation(tile);
  const check = await foundry.applications.api.DialogV2.wait({
    ...trapDialog(disarm ? 410 : 380),
    window:{title:disarm ? "Disarm Trap" : "Investigate Trap"},rejectClose:false,
    content:`<div class="form-group"><label>Actor</label><select name="subject"></select></div>
      ${disarm ? `<div class="form-group"><label>Check type</label><select name="kind">
        <option value="skill">Skill</option><option value="ability">Ability</option><option value="tool">Tool</option></select></div>
        <div class="form-group"><label>Check</label><select name="check"></select></div>
        <div class="form-group"><label>Tool ability</label><select name="ability"></select></div>
        <p class="hint" data-empty hidden>No recognised tools on this actor. Choose a skill or ability.</p>` : ""}
      <div class="form-group"><label>${disarm ? "Disarm" : "Investigation"} DC</label>
        <input name="dc" type="number" min="1" step="1" required value="15"></div>`,
    render:(_event,dialog)=>{
      const f=dialog.element.querySelector("form") ?? dialog.element;
      const el=name=>f.querySelector('[name="'+name+'"]');
      const subject=el("subject"), kind=el("kind"), check=el("check"), ability=el("ability");
      choices(subject,tokens.map(t=>[t.id,tokens.some(o=>o!==t && o.name===t.name) ? t.name+" ("+t.x+", "+t.y+")" : t.name]),
        tokens.find(t=>t.actor.hasPlayerOwner)?.id);
      function selectedActor() {
        const actor=scene.tokens.get(subject.value)?.actor;
        if (!actor) {
          if (check) choices(check,[]);
          ui.notifications.warn("That token was removed. Choose another actor.");
        }
        return actor;
      }
      function updateAbility() {
        const actor=selectedActor();
        if (!actor) return;
        ability.closest(".form-group").style.display=kind.value==="tool" ? "" : "none";
        choices(ability,Object.entries(SAVE_ABILITIES),actor.system.tools?.[check.value]?.ability ?? CONFIG.DND5E.tools[check.value]?.ability ?? "dex");
      }
      function updateCheck() {
        const actor=selectedActor();
        if (!actor) return;
        choices(check,checks(actor,kind.value),{skill:"slt",ability:"dex",tool:"thief"}[kind.value]);
        f.querySelector("[data-empty]").hidden=!check.disabled;
        updateAbility();
      }
      function updateActor() {
        const actor=selectedActor();
        if (!actor) return;
        if (disarm) updateCheck();
      }
      subject.addEventListener("change",updateActor);
      kind?.addEventListener("change",updateCheck);
      check?.addEventListener("change",updateAbility);
      updateActor();
    },
    buttons:[{action:"send",label:"Send Roll",default:true,callback:(_event,b)=>{
      const f=b.form.elements;
      if (!b.form.reportValidity() || (disarm && !f.check.value)) throw new Error("Choose a check and enter a positive whole DC.");
      return {tokenId:f.subject.value,kind:disarm?f.kind.value:"skill",
        key:disarm?f.check.value:"inv",ability:f.ability?.value,dc:f.dc.valueAsNumber};
    }},{action:"cancel",label:"Cancel",callback:()=>null}]
  });
  if (!check || !game.users.activeGM?.isSelf) return;
  const token=scene.tokens.get(check.tokenId);
  if (!token?.actor || epoch!==generation(tile) || scene.tiles.get(tile.id)!==tile)
    return ui.notifications.warn("The scene or actor changed. Please request a new check.");
  const name=checks(token.actor,check.kind).find(([k])=>k===check.key)?.[1];
  if (!name) return ui.notifications.warn("That check is unavailable for this actor.");
  const text=check.kind==="tool" ? name+" ("+SAVE_ABILITIES[check.ability]+")" : name;
  const {kind,key,ability}=check;
  const title=disarm?"Disarm attempt":"Investigation check";
  const Chat=CONFIG.ChatMessage.documentClass;
  const record=await Chat.create({
    whisper:game.users.filter(u=>u.isGM).map(u=>u.id),
    content:trapCard(title,"<p>"+esc(token.name)+" · "+esc(text)+" · DC "+check.dc+"</p><p>Awaiting roll</p>",
      disarm ? '<button type="button" data-resolve-disarm>Resolve Disarm</button>' : ""),
    flags:{[ID]:{job:{tile:tile.uuid,token:token.uuid,epoch,check,name,title,disarm}}}
  });
  if (!record) return;
  try {
    const message=await Chat.create({
      whisper:[],
      content:trapCard(title,"<p>"+esc(token.name)+" · "+esc(text)+"</p>",'<button type="button" data-trap-check>Roll Public Check</button>'),
      flags:{[ID]:{check:{kind,key,ability,token:token.uuid,record:record.id}}}
    },{messageMode:"public"});
    if (!message) throw new Error("Could not create the roll request.");
  } catch (e) {
    await record.delete();
    throw e;
  }
}

Hooks.on("renderChatMessageHTML",(message,html)=>{
  const job=message.getFlag(ID,"job");
  if (job?.disarm && message.author?.isGM && game.users.activeGM?.isSelf && !message.getFlag(ID,"completed")) {
    const fallback=html.querySelector("[data-resolve-disarm]");
    fallback?.addEventListener("click",async()=>{
      const request=[...game.messages.values()].find(m=>m.author?.isGM && m.getFlag(ID,"check")?.record===message.id);
      if (!request) return ui.notifications.warn("Request missing. Send a new disarm check.");
      if (resolving.has(request.id) || message.getFlag(ID,"completed")) return;
      resolving.add(request.id);
      fallback.disabled=true;
      try { await finishCheck(request,message,job,null); }
      catch(e) {error(e);}
      finally {resolving.delete(request.id);fallback.disabled=false;}
    });
  }
  const button=html.querySelector("[data-trap-check]");
  if (!button) return;
  const req=message.getFlag(ID,"check");
  const actor=req?.token && fromUuidSync(req.token)?.actor;
  button.disabled=!message.author?.isGM || !allowed(actor,game.user) || rolling.has(message.id);
  button.addEventListener("click",async()=>{
    if (button.disabled || !message.author?.isGM || !req || rolling.has(message.id)) return;
    button.disabled=true;
    rolling.add(message.id);
    try {
      const token=await fromUuid(req.token);
      const actor=token?.actor;
      if (!actor?.isOwner) throw new Error("You need ownership of the requested actor.");
      const method={skill:"rollSkill",ability:"rollAbilityCheck",tool:"rollToolCheck"}[req.kind];
      if (!method || !checks(actor,req.kind).some(([key])=>key===req.key)) throw new Error("Check unavailable.");
      const config={[req.kind]:req.key};
      if (req.kind==="tool") config.ability=req.ability;
      const rolls=await actor[method](config,{}, {rollMode:"public",data:{
        speaker:CONFIG.ChatMessage.documentClass.getSpeaker({actor,token,scene:token.parent}),
        flags:{[ID]:{checkId:message.id}}
      }});
      if (!rolls?.length) button.disabled=false;
    } catch(e) {button.disabled=false;error(e);}
    finally {rolling.delete(message.id);}
  });
});

// Keep the DC and trap reference off the player-facing message. Resolve only
// requests issued by a GM, against the selected scene token and its current owners.
function matchesSpeaker(roll,token) {
  const speaker=roll.speaker ?? {};
  const id=value=>value?.id ?? value;
  const sceneId=id(speaker.scene), tokenId=id(speaker.token), actorId=id(speaker.actor);
  if (sceneId && sceneId!==token.parent.id) return false;
  if (tokenId && tokenId!==token.id) return false;
  if (actorId && actorId!==token.actor.id) return false;
  // A linked character may roll from its sheet without a token speaker.
  return Boolean(tokenId || actorId);
}

function receiveRoll(roll,userId) {
  if (!game.users.activeGM?.isSelf || !roll.rolls?.length) return;
  const id=roll.getFlag(ID,"checkId");
  if (!id || resolving.has(id)) return;
  const request=game.messages.get(id);
  const req=request?.getFlag(ID,"check");
  if (!request?.author?.isGM || !req?.record || !userId || roll.author?.id!==userId) return;
  const record=game.messages.get(req.record);
  const job=record?.getFlag(ID,"job");
  if (!record?.author?.isGM || !job || record.getFlag(ID,"completed") || job.token!==req.token) return;
  const token=fromUuidSync(job.token);
  if (!token?.actor || !matchesSpeaker(roll,token)
    || !allowed(token.actor,game.users.get(userId)) || job.check.key!==req.key || job.check.kind!==req.kind
    || token.id!==job.check.tokenId) return;
  resolving.add(id);
  void finishCheck(request,record,job,roll).catch(error).finally(()=>resolving.delete(id));
}

Hooks.on("createChatMessage",(roll,_options,userId)=>receiveRoll(roll,userId));
function recoverChecks() {
  if (!game.users.activeGM?.isSelf) return;
  for (const roll of game.messages.values()) {
    if (roll.getFlag(ID,"checkId")) receiveRoll(roll,roll.author?.id);
  }
}
Hooks.on("ready",recoverChecks);
Hooks.on("userConnected",()=>setTimeout(recoverChecks,0));

function describeRoll(roll,job) {
  if (!roll) return "Manual decision · DC "+job.check.dc+" · Check the public roll in chat.";
  const visible=roll.isContentVisible!==false && (!roll.whisper?.length || roll.whisper.includes(game.user.id) || roll.author.isSelf);
  if (!visible) return "Roll private or unavailable · DC "+job.check.dc;
  const {check}=job;
  return roll.rolls.map((r,i)=>{
    const ability=r.options?.ability ?? roll.system?.ability;
    const actual=SAVE_ABILITIES[ability];
    const changed=check.kind==="tool" && actual && ability!==check.ability;
    const used=actual ? " · "+actual+(changed?" (requested "+SAVE_ABILITIES[check.ability]+")":"") : "";
    const margin=r.total-check.dc;
    const result=Number.isFinite(r.total) ? r.total+" · DC "+check.dc+" · "+(margin>=0?"Success":"Failure")+" by "+Math.abs(margin) : "unavailable";
    return "Roll "+(roll.rolls.length>1?(i+1)+": ":"")+result+used;
  }).map(esc).join("<br>");
}

async function finishCheck(request,record,job,roll) {
  const {epoch,title,disarm}=job;
  const [tile,token]=await Promise.all([fromUuid(job.tile),fromUuid(job.token)]);
  if (!game.users.activeGM?.isSelf || record.getFlag(ID,"completed")) return;
  const detail="<p><strong>"+esc(token?.name ?? "Missing token")+"</strong> · "+esc(job.name)+"</p><p>"+describeRoll(roll,job)+"</p>";
  const valid=()=>tile && token && tile.parent===token.parent && generation(tile)===epoch
    && tile.parent.tiles.get(tile.id)===tile && tile.parent.tokens.get(token.id)===token
    && !tile.getFlag(ID,"triggered") && !tile.getFlag(ID,"disarmed") && (roll ? allowed(token.actor,game.users.get(roll.author.id)) : game.user.isGM);
  if (roll) await request.update({content:trapCard(title,"<p>"+esc(token?.name ?? "Missing token")+" · Rolled</p>")}).catch(error);
  let outcome;
  if (disarm && valid()) {
    outcome=await foundry.applications.api.DialogV2.wait({
      ...trapDialog(420),
      window:{title:"Disarm attempt"},content:"<p><strong>"+esc(tile.name || "Trap")+" · "+esc(tile.parent.name)+"</strong></p>"+detail,rejectClose:false,
      buttons:[
        {action:"disarm",label:"Disarm Trap",callback:()=>"disarm"},
        {action:"leave",label:"Leave Armed",default:true,callback:()=>"leave"},
        {action:"trigger",label:"Trigger Trap",callback:()=>"trigger"}
      ]
    });
  }
  if (!game.users.activeGM?.isSelf || record.getFlag(ID,"completed")) return;
  if (!roll && !outcome) return;
  if (!roll) await request.update({content:trapCard(title,"<p>Resolved by the GM.</p>")});
  const stale=disarm && !valid();
  await record.update({["flags."+ID+".completed"]:true,content:trapCard(title,detail+(stale?"<p>Trap or token changed. No action taken.</p>":""))});
  if (!game.users.activeGM?.isSelf) return;
  if (!disarm) {
    ui.notifications.info("Investigation complete. See the GM result card in chat.");
    return;
  }
  if (!valid()) return ui.notifications.warn("Trap or actor changed. No action taken.");
  if (["trigger","disarm"].includes(outcome)) await applyOutcome(tile,outcome,token,epoch);
}
