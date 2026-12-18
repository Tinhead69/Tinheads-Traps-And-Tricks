// Coordinates are fractions of the captured pit, in the tile's local axes.
export const PIT_MODES = {
  left:"Hinge on left", right:"Hinge on right", top:"Hinge on top", bottom:"Hinge on bottom",
  doubleX:"Two hinges, left and right", doubleY:"Two hinges, top and bottom", crumble:"Crumble"
};
export function pitMode(mode) { return Object.hasOwn(PIT_MODES,mode) ? mode : "doubleX"; }

export function pitPanels(mode, progress) {
  const p=Math.max(0,Math.min(1,progress));
  const hinges=({left:["left"],right:["right"],top:["top"],bottom:["bottom"],
    doubleX:["left","right"],doubleY:["top","bottom"]})[pitMode(mode)] ?? [];
  return hinges.map(edge=>{
    const horizontal=edge==="left" || edge==="right";
    const split=hinges.length===2;
    const source={x:split && edge==="right"?0.5:0,y:split && edge==="bottom"?0.5:0,
      w:split && horizontal?0.5:1,h:split && !horizontal?0.5:1};
    const dest={...source};
    if (horizontal) {
      dest.w=source.w*(1-p);
      if (edge==="right") dest.x=source.x+source.w-dest.w;
    } else {
      dest.h=source.h*(1-p);
      if (edge==="bottom") dest.y=source.y+source.h-dest.h;
    }
    return {source,dest};
  });
}

// Deterministic fragments keep every client and the preview in agreement.
export function pitFragments(progress) {
  const p=Math.max(0,Math.min(1,progress)), result=[];
  const cols=6, rows=6;
  for (let y=0;y<rows;y++) for (let x=0;x<cols;x++) {
    const a=[x/cols,y/rows],b=[(x+1)/cols,y/rows];
    const c=[(x+1)/cols,(y+1)/rows],d=[x/cols,(y+1)/rows];
    const triangles=(x+y)%2 ? [[a,b,d],[b,c,d]] : [[a,b,c],[a,c,d]];
    for (const [i,triangle] of triangles.entries()) {
      const delay=((x*17+y*29+i*13)%23)/23*0.35;
      const size=1-Math.max(0,Math.min(1,(p-delay)/(1-delay)));
      if (size<=0) continue;
      const cx=triangle.reduce((sum,v)=>sum+v[0],0)/3;
      const cy=triangle.reduce((sum,v)=>sum+v[1],0)/3;
      result.push(triangle.map(([u,v])=>[cx+(u-cx)*size,cy+(v-cy)*size]));
    }
  }
  return result;
}

export function pitPoint(frame,u,v) {
  const dx=(u-0.5)*frame.width,dy=(v-0.5)*frame.height;
  const c=Math.cos(frame.rotation),s=Math.sin(frame.rotation);
  return [frame.x+dx*c-dy*s,frame.y+dx*s+dy*c];
}
