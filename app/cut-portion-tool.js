(()=>{

 let ghost=null;

 function pathInfo(e){if((!e?.nativePolylineWidth&&!cadEligible(e))||e.dimension||isLocked(e)||e.annotation||e.rebar||edits[e.id]?.props?.fillOnly||e.shape?.[1]?.some?.(p=>p[2]))throw Error('Choisissez un trait ou un contour droit non verrouillé.');const vertices=straightContourGeometry.vertices(e),closed=cadClosed(e),points=closed?[...vertices,vertices[0]]:vertices,at=[0];for(let i=1;i<points.length;i++)at.push(at.at(-1)+cadDistance(points[i-1],points[i]));return {points,at,total:at.at(-1),closed};}
 function project(info,p){let best=null;for(let i=1;i<info.points.length;i++){const a=info.points[i-1],b=info.points[i],L=info.at[i]-info.at[i-1];if(L<1e-10)continue;const t=Math.max(0,Math.min(1,((p[0]-a[0])*(b[0]-a[0])+(p[1]-a[1])*(b[1]-a[1]))/(L*L))),point=a.map((n,k)=>n+(b[k]-n)*t),distance=cadDistance(p,point);if(!best||distance<best.distance)best={point,distance,at:info.at[i-1]+t*L};}if(!best)throw Error('Le contour est vide.');return best;}
 function pointAt(info,s){const L=info.total;if(info.closed)s=((s%L)+L)%L;else s=Math.max(0,Math.min(L,s));if(s<=1e-10)return [...info.points[0]];if(s>=L)return [...info.points.at(-1)];const i=info.at.findIndex(v=>v>=s),t=(s-info.at[i-1])/(info.at[i]-info.at[i-1]);return info.points[i-1].map((n,k)=>n+(info.points[i][k]-n)*t);}
 function slice(info,a,b){const eps=Math.max(1e-8,info.total*1e-10),result=[pointAt(info,a)];for(let cycle=0;cycle<=(b>info.total?1:0);cycle++)for(let i=1;i<info.points.length;i++){const t=info.at[i]+cycle*info.total;if(t>a+eps&&t<b-eps)result.push([...info.points[i]]);}result.push(pointAt(info,b));return result.filter((p,i,ps)=>!i||cadDistance(p,ps[i-1])>eps);}
 function range(info,lo,hi){const eps=Math.max(1e-8,info.total*1e-10);return {paths:info.closed?[slice(info,hi,lo+info.total)]:[...(lo>eps?[slice(info,0,lo)]:[]),...(hi<info.total-eps?[slice(info,hi,info.total)]:[])],removed:slice(info,lo,hi)};}
 function split(e,A,B){const info=pathInfo(e),a=project(info,A),b=project(info,B),lo=Math.min(a.at,b.at),hi=Math.max(a.at,b.at),epsilon=Math.max(1e-8,info.total*1e-10);if(hi-lo<=epsilon)throw Error('Choisissez deux points distincts sur le contour.');const result=info.closed&&hi-lo>info.total/2?range(info,hi,lo+info.total):range(info,lo,hi);return {...result,a,b};}
 function bounded(e,p,includeEnds=false){const info=pathInfo(e),click=project(info,p),hits=[];for(const limit of query(e.bounds)){if(limit.id===e.id||limit.layout!==e.layout||!visible(limit)||limit.annotation||limit.dimension||limit.rebar||edits[limit.id]?.props?.fillOnly||!extendBoundary(limit))continue;for(let i=1;i<info.points.length;i++)for(const [a,b]of cadBoundarySegments(limit)){const h=cadLineIntersection(info.points[i-1],info.points[i],a,b);if(!h||h.t<-1e-8||h.t>1+1e-8||h.q<-1e-8||h.q>1+1e-8)continue;const at=info.at[i-1]+Math.max(0,Math.min(1,h.t))*(info.at[i]-info.at[i-1]);if((info.closed||at>1e-8&&at<info.total-1e-8)&&!hits.some(v=>Math.abs(v.at-at)<1e-7))hits.push({at,point:h.point});}}
 if(info.closed&&hits.length<2){for(let i=0;i<info.points.length-1;i++)if(!hits.some(h=>Math.abs(h.at-info.at[i])<1e-7))hits.push({at:info.at[i],point:info.points[i]});}hits.sort((a,b)=>a.at-b.at);if(hits.some(h=>Math.abs(h.at-click.at)*view.s<3))return null;if(!hits.length)return null;
 if(info.closed){let left=hits.filter(h=>h.at<click.at).at(-1)?.at??hits.at(-1).at-info.total,right=hits.find(h=>h.at>click.at)?.at??hits[0].at+info.total;if(left<0){left+=info.total;right+=info.total;}return range(info,left,right);}
 const left=hits.filter(h=>h.at<click.at).at(-1),right=hits.find(h=>h.at>click.at);return (left&&right||includeEnds)?range(info,left?.at||0,right?.at??info.total):null;}
 function pickContour(pixel){const p=world(pixel),r=12/view.s;let best=null,distance=r;for(const e of query([p[0]-r,p[1]-r,p[0]+r,p[1]+r])){if(!visible(e))continue;try{const projection=project(pathInfo(e),p);if(projection.distance<distance){distance=projection.distance;best=e;}}catch{}}return best;}
 function apply(e,r){const before=snapshot();try{const props=cadProps(e),filled=cadClosed(e)&&props.filled;if(filled){const fillProps={...props,filled:true,fillOnly:true,fillTransparency:shapeFillTransparency(e),fillTransparencyByLayer:false,fillReference:cadVertices(e)};delete fillProps.transparency;cadNewDrawing('LWPOLYLINE',cadVertices(e),fillProps,true);}
 if(r.paths.length){
  const copies=r.paths.slice(1).map(points=>straightContourGeometry.splitPiece(e,points));
  cadWriteGeometry(e,r.paths[0],false);
  if(filled)for(const id of [e.id,...copies])edits[id].props={...edits[id].props,filled:false};
 }else edits[e.id]={...edits[e.id],deleted:true};commit(before);}catch(ex){restore(before);throw ex;}}
 function secondPoint(e,p){
  const cut=window.CutPortion;
  const projected=cut.project(cut.info(e),p);
  // Measure from the outside of a wide polyline, with the usual cursor tolerance.
  const halfWidth=(e.nativePolylineWidth||0)/2;
  if((projected.distance-halfWidth)*view.s>12)throw Error('Cliquez B sur la même ligne ou polyligne.');
  return projected.point;
 }
 function prompt(){status('Couper entre deux points : cliquez A puis B sur le même contour. Les morceaux extérieurs sont conservés.');}

 const button=document.getElementById('cutbetweenobjects');button.onclick=()=>{cadStart('cut');cadMode.cutMode='points';prompt();};button.title='Cliquez A puis B sur le même contour pour retirer uniquement la portion entre ces deux points';button.setAttribute('aria-label','Couper entre deux points');const label=button.querySelector('.tool-label');if(label)label.textContent='Couper entre 2 points';

 document.addEventListener('pointerdown',ev=>{if(cadMode?.mode!=='cut'||ev.target!==overlay||ev.button!==0||ev.altKey||busy)return;ev.preventDefault();ev.stopImmediatePropagation();const m=cadMode,p=snap(eventPoint(ev));if(m.docId!==activeId||m.token!==saveToken){setTool('select');status('Le dessin a changé : relancez la coupe.');return;}try{if(!m.source){const e=window.CutPortion.pick(eventPoint(ev)),info=window.CutPortion.info(e);m.source=e.id;m.pointA=window.CutPortion.project(info,p).point;status('Point A posé · cliquez le point B sur le même contour · Échap annule.');}else{const e=entities.get(m.source),b=secondPoint(e,p);window.CutPortion.apply(e,window.CutPortion.split(e,m.pointA,b));m.source=null;m.pointA=null;m.token=saveToken;ghost=null;cadPreview=null;status('Portion A–B supprimée · coupe suivante ou Échap · Ctrl+Z annule.');}}catch(ex){error(ex);}drawOverlay();},true);

 document.addEventListener('pointermove',ev=>{if(cadMode?.mode!=='cut'||ev.target!==overlay||busy)return;ghost=null;cadPreview=null;try{const e=cadMode.source?entities.get(cadMode.source):window.CutPortion.pick(eventPoint(ev)),p=snap(eventPoint(ev));ghost=cadMode.source?window.CutPortion.split(e,cadMode.pointA,secondPoint(e,p)):null;}catch{}drawOverlay();},true);

 const draw=drawOverlay;drawOverlay=function(){draw();document.getElementById('quick-cut-mode')?.remove();if(cadMode?.mode!=='cut')return;if(!ghost)return;oc.save();oc.strokeStyle='#ff777e';oc.lineWidth=4;oc.beginPath();ghost.removed.forEach((p,i)=>i?oc.lineTo(...screen(p)):oc.moveTo(...screen(p)));oc.stroke();oc.restore();};

 window.CutPortion={split,bounded,apply,pick:pickContour,info:pathInfo,project};

})();

