import { parseLanding } from "./pit-landing.mjs";
import { SAVE_ABILITIES } from "./trap-settings.mjs";
import { fallSummary } from "./pit-cover.mjs";

export const SPIKE_SAVES = {none:"No save",...SAVE_ABILITIES};

export function pitSettings(data = {}) {
  const positive = (v,d) => Number.isSafeInteger(Number(v)) && Number(v)>0 ? Number(v) : d;
  const formula = String(data.spikeDamage ?? "2d6").replace(/\s/g,"").toLowerCase();
  if (!/^(?:\d{1,5}|[1-9]\d?d[1-9]\d{0,2}(?:[+-]\d{1,4})?)$/.test(formula))
    throw new Error("Enter spike damage as dice or a number, such as 2d6, 1d8+3 or 5.");
  const landing=parseLanding(data.pitLanding);
  return {pitCover:data.pitCover || "",pitLanding:landing ? JSON.stringify(landing) : "",pitDepth:positive(data.pitDepth,10),spikeDamage:formula,
    spikeSave:Object.hasOwn(SPIKE_SAVES,data.spikeSave) ? data.spikeSave : "none",
    spikeDC:positive(data.spikeDC,15)};
}

export function pitEffects(data) {
  const p = pitSettings(data);
  const dice = p.pitCover ? 0 : Math.min(20, Math.floor(p.pitDepth / 10));
  const damage = dice ? [{formula:dice+"d6",type:"bludgeoning"}] : [];
  const spikes = !p.pitCover && data.spikes && p.spikeDamage !== "0" ? {formula:p.spikeDamage,type:"piercing"} : null;
  const separate = spikes && p.spikeSave !== "none";
  if (spikes && !separate) damage.push(spikes);
  const detail = p.pitCover ? [fallSummary(data.fall),"D&D 5e resolves the fall and damage. Click Falling to descend."]
    : ["<strong>"+p.pitDepth+" ft deep</strong>",dice ? dice+"d6 bludgeoning" : "No falling damage"];
  if (spikes) detail.push(spikes.formula+" piercing from spikes");
  if (separate) detail.push("DC "+p.spikeDC+" "+SAVE_ABILITIES[p.spikeSave]+" save to avoid spike damage");
  return {...p,damage,spike:separate ? spikes : null,summary:detail.join("<br>")};
}

export function trapCard(title,body,buttons="") {
  const safe = String(title).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  return `<div class="chat-card trap-animator-card">
    <header class="card-header flexrow"><h3>${safe}</h3></header>
    <div class="card-content">${body}</div>
    ${buttons ? '<div class="card-buttons">'+buttons+'</div>' : ""}
  </div>`;
}
