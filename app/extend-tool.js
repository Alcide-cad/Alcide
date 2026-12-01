function extendBoundary(e){return !!(e&&['LINE','LWPOLYLINE'].includes(e.type)&&editableVertices(e).length>=2);}
function extendFromStart(points, click) {
 const nearestEndIsStart = cadDistance(click, points[0]) <= cadDistance(click, points.at(-1));
 if (points.length === 2) return nearestEndIsStart;
 const first = segmentDistance(click, points[0], points[1]);
 const last = segmentDistance(click, points.at(-2), points.at(-1));
 if (first === last) return nearestEndIsStart;
 const nearestTerminal = Math.min(first, last);
 // A click on a terminal segment selects its own end, even across a hairpin.
 // For a click on an intermediate segment keep the usual nearest-end choice.
 for (let i = 2; i < points.length - 1; i++) {
  if (segmentDistance(click, points[i - 1], points[i]) < nearestTerminal) return nearestEndIsStart;
 }
 return first < last;
}
function extendedPoints(target, boundary, clicked) {
 if (!cadEligible(target) || cadClosed(target)) throw Error('Choisissez une ligne ou une polyligne droite ouverte non verrouillée.');
 if (!extendBoundary(boundary) || boundary.id === target.id) throw Error('Choisissez une autre ligne comme limite.');
 const points = cadVertices(target);
 const first = extendFromStart(points, clicked);
 const end = first ? 0 : points.length - 1;
 const tip = points[end], neighbor = first ? points[1] : points.at(-2);
 const segments = cadBoundarySegments(boundary);
 const tolerance = Math.max(1e-8, 4 * Number.EPSILON * Math.max(Math.abs(tip[0]), Math.abs(tip[1])));
 if (segments.some(([a, b]) => segmentDistance(tip, a, b) <= tolerance)) return null;

 let nearest;
 for (const [a, b] of segments) {
  const hit = cadLineIntersection(tip, neighbor, a, b);
  if (!hit || hit.t >= 0) continue;
  if (hit.q < 0 && cadDistance(hit.point, a) > tolerance) continue;
  if (hit.q > 1 && cadDistance(hit.point, b) > tolerance) continue;
  if (!nearest || hit.t > nearest.t) nearest = hit;
 }
 if (!nearest) throw Error('Cette extrémité ne rencontre pas la limite dans son prolongement.');
 points[end] = nearest.point;
 return points;
}
function raccordVertices(e){
 if(!cadStretchEligible(e)||cadClosed(e))return null;
 const points=cadStretchVertices(e);
 return points.length===2?points:null;
}
function joinedLines(a,b,clickedA=null,clickedB=null){
 const p=raccordVertices(a),q=raccordVertices(b);
 if(!p||!q||a.id===b.id)throw Error('Choisissez deux droites distinctes non verrouillées.');
 const elevation=e=>{
  const edit=edits[e.id],z=edit?.geometry?.lineZ||edit?.drawing?.lineZ||e.lineZ;
  if(e.nonStandardPlane||z&&Math.abs(z[0]-z[1])>1e-8)return null;
  return z?.[0]??edit?.drawing?.planeElevation??e.planeElevation??0;
 };
 const za=elevation(a),zb=elevation(b);
 if(za===null||zb===null||Math.abs(za-zb)>1e-8)throw Error('Raccorder nécessite deux droites dans le même plan horizontal.');
 const hit=cadLineIntersection(...p,...q);if(!hit)throw Error('Droites parallèles : aucun raccord possible.');
 const replace=(ps,t,clicked)=>{if(t<-1e-8)return [hit.point,ps[1]];if(t>1+1e-8)return [ps[0],hit.point];if(t<=1e-8||t>=1-1e-8)return ps;const first=clicked?cadDistance(clicked,ps[0])<=cadDistance(clicked,ps[1]):t<.5;return first?[hit.point,ps[1]]:[ps[0],hit.point];};const result=[replace(p,hit.t,clickedA),replace(q,hit.q,clickedB)];if(result.every((ps,i)=>ps.every((v,j)=>cadDistance(v,[p,q][i][j])<1e-8)))throw Error('Ces deux droites sont déjà raccordées.');if(result.some(ps=>cadDistance(...ps)<1e-8))throw Error('Le raccord ferait disparaître une ligne.');return {point:hit.point,paths:result};}
function joinTwoLines(a,b,clickedA=null,clickedB=null){const result=joinedLines(a,b,clickedA,clickedB),before=snapshot();cadWriteGeometry(a,result.paths[0]);cadWriteGeometry(b,result.paths[1]);selected=new Set([a.id,b.id]);commit(before);return result;}

(()=>{
 const trim=cadTrimExtend;
 cadTrimExtend=function(target,boundary,clicked,extend) {
  if (!extend) return trim(target,boundary,clicked,extend);
  const points = extendedPoints(target, boundary, clicked);
  if (!points) return false;
  const before = snapshot();
  cadWriteGeometry(target, points, false);
  commit(before);
  return true;
 };
 const button=document.createElement('button');button.id='joinlines';button.textContent='Raccorder deux droites';button.title='Prolonger deux lignes jusqu’à leur intersection commune';button.onclick=()=>{cadStart('join');status('Raccorder : cliquez près du bout à ajuster sur la première droite, puis sur la seconde · aperçu au survol.');};$('#extendobjects').after(button);
 const refreshBase=refresh;refresh=function(...args){const r=refreshBase(...args);button.disabled=!scene||busy;return r;};button.disabled=!scene||busy;
 document.addEventListener('pointerdown',ev=>{if(ev.target!==overlay||!['extend','join'].includes(cadMode?.mode)||ev.button!==0||ev.altKey||busy)return;ev.preventDefault();ev.stopImmediatePropagation();const mode=cadMode,p=world(eventPoint(ev)),e=pick(eventPoint(ev));if(mode.docId!==activeId||mode.token!==saveToken){setTool('select');status('Le dessin a changé ; relancez l’outil.');return;}try{
  if(mode.mode==='join'){if(!mode.source){if(!raccordVertices(e))throw Error('Choisissez une droite non verrouillée.');mode.source=e.id;mode.sourceClick=[...p];status('Choisissez la seconde droite · aperçu du raccord au survol.');}else{joinTwoLines(entities.get(mode.source),e,mode.sourceClick,p);mode.source=null;mode.sourceClick=null;mode.token=saveToken;cadPreview=null;status('Deux droites raccordées · choisissez une nouvelle paire · Ctrl+Z pour annuler.');}}
  else if(!mode.target){if(!cadEligible(e)||cadClosed(e))throw Error('Cliquez près de l’extrémité d’une ligne ou polyligne ouverte non verrouillée.');mode.target=e.id;mode.targetClick=[...p];status('Extrémité choisie · cliquez la limite à atteindre · aperçu au survol.');}
  else {
   const changed = cadTrimExtend(entities.get(mode.target), e, mode.targetClick, true);
   mode.token=saveToken;mode.target=null;mode.targetClick=null;cadPreview=null;
   status(changed ? 'Extrémité prolongée · choisissez le prochain bout, puis sa limite · Ctrl+Z annule.'
                  : 'Extrémité déjà sur la limite · choisissez le prochain bout à prolonger.');
  }
 }catch(ex){error(ex);}drawOverlay();},true);
 document.addEventListener('pointermove',ev=>{if(ev.target!==overlay||!['extend','join'].includes(cadMode?.mode)||busy)return;ev.stopImmediatePropagation();cadPreview=null;const e=pick(eventPoint(ev));try{if(cadMode.mode==='join'&&cadMode.source)cadPreview=joinedLines(entities.get(cadMode.source),e,cadMode.sourceClick,world(eventPoint(ev)));else if(cadMode.mode==='extend'&&cadMode.target){
  const points=extendedPoints(entities.get(cadMode.target),e,cadMode.targetClick);
  if(points)cadPreview={paths:[points]};
 }}catch{}drawOverlay();},true);
 const draw=drawOverlay;drawOverlay=function(){draw();if(!['extend','join'].includes(cadMode?.mode))return;let b=$('#quick-join');if(!b){b=document.createElement('button');b.id='quick-join';b.textContent='Raccorder deux droites';b.onclick=button.onclick;$('#toolquickbar').append(b);}if(cadPreview?.point){const p=screen(cadPreview.point);oc.save();oc.strokeStyle='#ffc978';oc.beginPath();oc.arc(...p,5,0,Math.PI*2);oc.stroke();oc.restore();}};
})();
