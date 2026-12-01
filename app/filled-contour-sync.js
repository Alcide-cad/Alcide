// Les remplissages liés suivent aussi les changements de nombre de sommets.
(()=>{
 let pending=Promise.resolve();
 function vertices(e,state){const edit=state[e.id]||{},ps=edit.geometry?.points||edit.drawing?.points||e.originalSnap||e.snap;return ps?.map(p=>[p[0]+(edit.dx||0),p[1]+(edit.dy||0)])||[];}
 function closed(e,state){const edit=state[e.id]||{};return e.type==='LWPOLYLINE'&&(edit.geometry?.closed??edit.drawing?.closed??e.shape?.[0]);}
 function local(p,edit){let q=[p[0]-(edit.dx||0),p[1]-(edit.dy||0)];for(const op of [...(edit.nativeMirrorOps||[])].reverse())q=nativeMirrorPoint(q,[op.scale?{...op,scale:1/op.scale}:op]);if(edit.rotation)q=gripRotatePoint(q,edit.rotation.pivot,-edit.rotation.angle);return q;}
 function preserveHoles(oldEdit,nextPoints){const props=oldEdit.props||{},holes=props.fillHoles||[],ref=props.fillReference||oldEdit.drawing?.points,ps=oldEdit.geometry?.points||oldEdit.drawing?.points;if(!holes.length||!ref?.[1]||!ps?.[1])return holes;
 const similarity=(from,to)=>{const a=from[0],b=from[1],c=to[0],d=to[1],x=b[0]-a[0],y=b[1]-a[1],den=x*x+y*y;if(den<1e-16)return null;const co=((d[0]-c[0])*x+(d[1]-c[1])*y)/den,si=((d[1]-c[1])*x-(d[0]-c[0])*y)/den;return p=>[c[0]+co*(p[0]-a[0])-si*(p[1]-a[1]),c[1]+si*(p[0]-a[0])+co*(p[1]-a[1])];};
 const previous=similarity(ref,ps),current=previous?holes.map(r=>r.map(previous)):holes,transform=nextPoints?.length===ps.length?similarity(ps,nextPoints):null;
 if(transform&&ps.every((p,i)=>cadDistance(transform(p),nextPoints[i])<Math.max(1e-7,cadDistance(nextPoints[0],nextPoints[1])*1e-7)))return current.map(r=>r.map(transform));return current;}

 function strictlyInside(inner,outer){
  if(inner.length<3||outer.length<3)return false;
  for(let i=0;i<inner.length;i++){
   const p=inner[i],q=inner[(i+1)%inner.length];
   let inside=false;
   for(let j=0;j<outer.length;j++){
    const a=outer[j],b=outer[(j+1)%outer.length];
    if(segmentDistance(p,a,b)<1e-7||segmentDistance(a,p,q)<1e-7)return false;
    const hit=cadLineIntersection(p,q,a,b);
    if(hit&&hit.t>=0&&hit.t<=1&&hit.q>=0&&hit.q<=1)return false;
    if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1]))inside=!inside;
   }
   if(!inside)return false;
  }
  return true;
 }
 const base=commit;commit=function(before,...args){const requests=[],changed=[],replacementLoops=new Map();for(const [id,edit]of Object.entries(edits)){const old=before.edits[id];if(edit.props?.fillOnly&&old&&edit.geometry?.points&&JSON.stringify(edit.geometry.points)!==JSON.stringify(old.geometry?.points||old.drawing?.points)){edit.props={...edit.props,fillHoles:preserveHoles(old,edit.geometry.points),fillReference:structuredClone(edit.geometry.points)};}}
  for(const e of entities.values()){if(!closed(e,edits)||edits[e.id]?.props?.fillOnly||edits[e.id]?.deleted)continue;const old=vertices(e,before.edits),next=vertices(e,edits);if(old.length<3||next.length<3||JSON.stringify(old)===JSON.stringify(next))continue;changed.push({e,old,next});}
  for(const e of entities.values()){if(e.type!=='CIRCLE'||edits[e.id]?.deleted)continue;const old=before.edits[e.id]||{},next=edits[e.id]||{},oldPs=old.geometry?.points||old.drawing?.points,nextPs=next.geometry?.points||next.drawing?.points;if(!nextPs||JSON.stringify(nextPs)===JSON.stringify(oldPs))continue;const center=oldPs?.[0]||(e.originalSnap||e.snap)[0],oldRadius=oldPs?cadDistance(...oldPs):e.radius,newRadius=cadDistance(...nextPs),worldCenter=center.map((v,i)=>v+(i?old.dy||0:old.dx||0)),newCenter=nextPs[0].map((v,i)=>v+(i?next.dy||0:next.dx||0));if(cadDistance(worldCenter,newCenter)>1e-7)continue;for(const fill of entities.values()){const fillEdit=edits[fill.id]||{};if(fillEdit.props?.fillOnly&&!fillEdit.deleted){const oldFill=before.edits[fill.id]||fillEdit,loop=vertices(fill,before.edits);if(next.fillId===fill.id||loop.length>=8&&loop.every(p=>Math.abs(cadDistance(p,worldCenter)-oldRadius)<Math.max(1e-5,oldRadius*1e-6))){if(isLocked(fill)){restore(before);status('Le remplissage lié est verrouillé.');return;}const ps=loop.map(p=>local([newCenter[0]+(p[0]-worldCenter[0])*newRadius/oldRadius,newCenter[1]+(p[1]-worldCenter[1])*newRadius/oldRadius],fillEdit));edits[fill.id]={...fillEdit,geometry:{points:ps,closed:true},props:{...fillEdit.props,fillReference:structuredClone(ps),fillHoles:preserveHoles(oldFill,ps)}};}}if(fill.type!=='HATCH'||!fill.nativeHatch||edits[fill.id]?.deleted)continue;const edit=edits[fill.id]||{},loops=fill.hatchDisplayedLoops||fill.nativeHatch.loops.map(loop=>loop.map(p=>[p[0]+(edit.dx||0),p[1]+(edit.dy||0)])),indices=loops.flatMap((loop,i)=>loop.length>=8&&loop.every(p=>Math.abs(cadDistance(p,worldCenter)-oldRadius)<Math.max(1e-5,oldRadius*1e-6))?[i]:[]);if(!indices.length)continue;if(isLocked(fill)){restore(before);status('Le remplissage lié est verrouillé : modification annulée.');return;}const geometry=[...(edit.hatchGeometry||[]),{replaceCircles:indices.map(index=>({index,center:local(newCenter,edit),radius:newRadius}))}];edits[fill.id]={...edit,hatchGeometry:geometry};requests.push({id:fill.id,source:sourceHandle(fill),style:edit.hatchStyle||{},geometry});}}
  try{for(const {e,old,next}of changed){
   for(const fill of entities.values()){if(fill.id===e.id||edits[fill.id]?.deleted)continue;const edit=edits[fill.id]||{};
    if(edit.props?.fillOnly&&closed(fill,edits)&&(edits[e.id]?.fillId===fill.id||edit.fillBoundaryId===e.id||hatchLoopMatches(vertices(fill,before.edits),old))){if(isLocked(fill))throw Error('Le remplissage lié est verrouillé : modification annulée.');const ps=next.map(p=>local(p,edit));edits[fill.id]={...edit,fillBoundaryId:e.id,geometry:{points:ps,closed:true},props:{...edit.props,fillHoles:preserveHoles(before.edits[fill.id]||edit,ps),fillReference:structuredClone(ps)}};}
    if(fill.type!=='HATCH'||!fill.nativeHatch)continue;const loops=fill.hatchDisplayedLoops||fill.nativeHatch.loops.map(loop=>loop.map(p=>[p[0]+(edit.dx||0),p[1]+(edit.dy||0)]));const bound=edit.contourLoopBindings?.[e.id],indices=bound!==undefined?[bound]:loops.flatMap((loop,i)=>hatchLoopMatches(loop,old)?[i]:[]);if(!indices.length)continue;if(isLocked(fill)||!fill.nativeHatch.editable)throw Error('La hachure liée est verrouillée ou non modifiable : modification annulée.');
    const replacement=replacementLoops.get(fill.id)||{before:loops,after:[...loops],changed:new Set()};
    for(const i of indices){replacement.after[i]=next;replacement.changed.add(i);}
    replacementLoops.set(fill.id,replacement);
    const geometry=[...(edit.hatchGeometry||[]),{replacePaths:indices.map(index=>({index,points:next.map(p=>local(p,edit))}))}];edits[fill.id]={...edit,hatchGeometry:geometry,contourLoopBindings:{...edit.contourLoopBindings,[e.id]:indices[0]}};requests.push({id:fill.id,source:sourceHandle(fill),style:edit.hatchStyle||{},geometry});
   }
  }
  // A DWG preserves the hole loops, so check their original nesting when a contour changes.
  for(const {before:loops,after,changed} of replacementLoops.values()){
   for(let inner=0;inner<loops.length;inner++)for(let outer=0;outer<loops.length;outer++){
    if(inner===outer||!changed.has(inner)&&!changed.has(outer))continue;
    if(strictlyInside(loops[inner],loops[outer])&&!strictlyInside(after[inner],after[outer]))
     throw Error('La réservation liée doit rester à l’intérieur du remplissage.');
   }
  }
  }catch(ex){restore(before);status(ex.message);return;}
  const result=base(before,...args);if(requests.length){const doc=activeId,token=saveToken;pending=api.hatchPreview(doc,typeof clipboardPreviewRequests131==='function'?clipboardPreviewRequests131(requests):requests).then(renders=>{if(activeId!==doc||saveToken!==token)return;for(const render of renders)if(edits[render.id])edits[render.id]={...edits[render.id],hatchRender:render};refresh();}).catch(ex=>{if(activeId===doc&&saveToken===token){document.getElementById('undo').click();status('Modification annulée : '+ex.message);}});}return result;
 };
 window.FilledContourSync={wait:()=>pending};
})();
