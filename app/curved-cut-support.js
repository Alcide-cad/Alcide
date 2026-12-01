// Exact trimming of circular arcs, circles and bulged polylines.
(()=>{
 const base={...CutPortion},tau=Math.PI*2,eps=1e-8,mod=a=>(a%tau+tau)%tau;
 const point=(s,t)=>s.kind==='line'?s.a.map((v,i)=>v+(s.b[i]-v)*t):[s.c[0]+s.r*Math.cos(s.a+s.span*t),s.c[1]+s.r*Math.sin(s.a+s.span*t)];
 function arc(c,r,a,span){return {kind:'arc',c,r,a,span,length:r*Math.abs(span)};}
 function info(e,boundary=false){if(!e||!['LINE','LWPOLYLINE','ARC','CIRCLE'].includes(e.type)||e.rebar||e.annotation||e.dimension||edits[e.id]?.props?.fillOnly||!boundary&&isLocked(e))throw Error('Choisissez un contour géométrique modifiable.');let segments=[],closed=false;
 if(e.type==='CIRCLE'){const [c,p]=cadCirclePoints(e);segments=[arc(c,cadDistance(c,p),0,tau)];closed=true;}
 else if(e.type==='ARC'){const delta=[edits[e.id]?.dx||0,edits[e.id]?.dy||0],ps=editableVertices(e).map(p=>p.map((v,i)=>v+delta[i])),[c,a,b]=ps,r=cadDistance(c,a),angle=Math.atan2(a[1]-c[1],a[0]-c[0]);segments=[arc(c,r,angle,mod(Math.atan2(b[1]-c[1],b[0]-c[0])-angle))];}
 else{const edit=edits[e.id]||{},ps=e.hasBulge
  ? (edit.geometry?.points||e.originalSnap||e.snap).map(([x,y])=>[x+(edit.dx||0),y+(edit.dy||0)])
  : straightContourGeometry.vertices(e),bulges=edit.geometry?.bulges||edit.drawing?.bulges||e.shape?.[1]?.map?.(p=>p[2]||0)||[];closed=cadClosed(e);for(let i=0;i<ps.length-1+(closed?1:0);i++){const a=ps[i],b=ps[(i+1)%ps.length],B=bulges[i]||0,L=cadDistance(a,b);if(L<eps)continue;if(Math.abs(B)<eps)segments.push({kind:'line',a,b,length:L});else{const span=4*Math.atan(B),d=L/2/Math.tan(span/2),c=[(a[0]+b[0])/2-(b[1]-a[1])/L*d,(a[1]+b[1])/2+(b[0]-a[0])/L*d];segments.push(arc(c,cadDistance(c,a),Math.atan2(a[1]-c[1],a[0]-c[0]),span));}}}
 let total=0;for(const s of segments){s.offset=total;total+=s.length;}if(!(total>eps))throw Error('Contour de longueur nulle.');return {segments,total,closed,curved:segments.some(s=>s.kind==='arc')};}
 function parameter(s,p){if(s.kind==='line'){const dx=s.b[0]-s.a[0],dy=s.b[1]-s.a[1];return ((p[0]-s.a[0])*dx+(p[1]-s.a[1])*dy)/(s.length*s.length);}const a=Math.atan2(p[1]-s.c[1],p[0]-s.c[0]);return (s.span>0?mod(a-s.a):mod(s.a-a))/Math.abs(s.span);}
 function project(I,p){let best=null;for(const s of I.segments){let t=parameter(s,p);if(s.kind==='arc'&&t>1){const A=point(s,0),B=point(s,1);t=cadDistance(p,A)<cadDistance(p,B)?0:1;}t=Math.max(0,Math.min(1,t));const q=point(s,t),distance=cadDistance(p,q);if(!best||distance<best.distance)best={point:q,distance,at:s.offset+t*s.length};}return best;}
 function intersections(a,b){if(a.kind==='line'&&b.kind==='line'){const h=cadLineIntersection(a.a,a.b,b.a,b.b);return h&&h.t>=-eps&&h.t<=1+eps&&h.q>=-eps&&h.q<=1+eps?[h.point]:[];}
 let hits=[];if(a.kind==='line'||b.kind==='line'){const l=a.kind==='line'?a:b,c=a.kind==='arc'?a:b,dx=l.b[0]-l.a[0],dy=l.b[1]-l.a[1],x=l.a[0]-c.c[0],y=l.a[1]-c.c[1],A=dx*dx+dy*dy,B=2*(x*dx+y*dy),C=x*x+y*y-c.r*c.r,D=B*B-4*A*C;if(D<-eps)return [];for(const t of [(-B-Math.sqrt(Math.max(0,D)))/(2*A),(-B+Math.sqrt(Math.max(0,D)))/(2*A)])if(t>=-eps&&t<=1+eps)hits.push(point(l,t));}
 else{const d=cadDistance(a.c,b.c);if(d<eps||d>a.r+b.r+eps||d<Math.abs(a.r-b.r)-eps)return [];const x=(a.r*a.r-b.r*b.r+d*d)/(2*d),h=Math.sqrt(Math.max(0,a.r*a.r-x*x)),u=[(b.c[0]-a.c[0])/d,(b.c[1]-a.c[1])/d],c=[a.c[0]+u[0]*x,a.c[1]+u[1]*x];hits=[[c[0]-u[1]*h,c[1]+u[0]*h],[c[0]+u[1]*h,c[1]-u[0]*h]];}
 return hits.filter(p=>[a,b].every(s=>{const t=parameter(s,p);return t>=-eps&&t<=1+eps;}));}
 function slice(I,lo,hi){const result=[];for(let cycle=0;cycle<=2;cycle++)for(const s of I.segments){const start=s.offset+cycle*I.total,end=start+s.length,A=Math.max(lo,start),B=Math.min(hi,end);if(B-A<eps)continue;const x=(A-start)/s.length,y=(B-start)/s.length;result.push(s.kind==='line'?{kind:'line',a:point(s,x),b:point(s,y),length:B-A}:arc(s.c,s.r,s.a+s.span*x,s.span*(y-x)));}return result;}
 function sample(ss){const ps=[];for(const s of ss){const n=s.kind==='arc'?Math.max(2,Math.ceil(Math.abs(s.span)/(Math.PI/48))):1;for(let i=0;i<=n;i++){const p=point(s,i/n);if(!ps.length||cadDistance(ps.at(-1),p)>eps)ps.push(p);}}return ps;}
 function range(I,lo,hi){const kept=I.closed?[slice(I,hi,lo+I.total)]:[...(lo>eps?[slice(I,0,lo)]:[]),...(hi<I.total-eps?[slice(I,hi,I.total)]:[])];return {curvePaths:kept,removed:sample(slice(I,lo,hi))};}
 function split(e,A,B){const I=info(e);if(!I.curved)return base.split(e,A,B);const a=project(I,A),b=project(I,B),lo=Math.min(a.at,b.at),hi=Math.max(a.at,b.at);if(hi-lo<eps)throw Error('Choisissez deux points distincts.');return {...(I.closed&&hi-lo>I.total/2?range(I,hi,lo+I.total):range(I,lo,hi)),a,b};}
 function bounded(e,p,ends){const I=info(e),click=project(I,p),hits=[];for(const other of query(e.bounds)){if(other.id===e.id||other.layout!==e.layout||!visible(other))continue;let J;try{J=info(other,true);}catch{continue;}for(const a of I.segments)for(const b of J.segments)for(const q of intersections(a,b)){const at=a.offset+Math.max(0,Math.min(1,parameter(a,q)))*a.length;if((I.closed||at>eps&&at<I.total-eps)&&!hits.some(v=>Math.abs(v-at)<eps))hits.push(at);}}
 // Every actual corner is a limit, even when external intersections exist.
 const add=t=>{if((I.closed||t>eps&&t<I.total-eps)&&!hits.some(v=>Math.abs(v-t)<eps))hits.push(t);};
 const tangent=(s,end)=>{if(s.kind==='line')return [(s.b[0]-s.a[0])/s.length,(s.b[1]-s.a[1])/s.length];const a=s.a+(end?s.span:0),sign=Math.sign(s.span);return [-Math.sin(a)*sign,Math.cos(a)*sign];};
 for(let i=I.closed?0:1;i<I.segments.length;i++){const a=tangent(I.segments[(i+I.segments.length-1)%I.segments.length],true),b=tangent(I.segments[i],false);if(a[0]*b[0]+a[1]*b[1]<1-1e-8)add(I.segments[i].offset);}
 // Self crossings also bound the local portion on each branch.
 for(let i=0;i<I.segments.length;i++)for(let j=i+2;j<I.segments.length;j++){if(I.closed&&i===0&&j===I.segments.length-1)continue;const a=I.segments[i],b=I.segments[j];for(const q of intersections(a,b)){add(a.offset+Math.max(0,Math.min(1,parameter(a,q)))*a.length);add(b.offset+Math.max(0,Math.min(1,parameter(b,q)))*b.length);}}
 hits.sort((a,b)=>a-b);if(!hits.length||I.closed&&hits.length<2||hits.some(t=>Math.abs(t-click.at)*view.s<3))return null;let lo=hits.filter(t=>t<click.at).at(-1),hi=hits.find(t=>t>click.at);if(I.closed){lo??=hits.at(-1)-I.total;hi??=hits[0]+I.total;if(lo<0){lo+=I.total;hi+=I.total;}}else{if(!ends&&(lo===undefined||hi===undefined))return null;lo??=0;hi??=I.total;}
 const r=range(I,lo,hi);if(!I.curved)return {paths:r.curvePaths.map(sample),removed:r.removed};return r;}
 function pick(pixel){
  const p=world(pixel),r=12/view.s;
  let best=null,d=Infinity;
  for(const e of query([p[0]-r,p[1]-r,p[0]+r,p[1]+r])){
   if(!visible(e))continue;
   try{
    const projection=project(info(e),p);
    if(projection.distance<d && projection.distance<r+(e.nativePolylineWidth||0)/2){
     d=projection.distance;best=e;
    }
   }catch{}
  }
  return best;
 }
 function create(ss,props){if(ss.length===1&&ss[0].kind==='arc'){const s=ss[0],A=point(s,0),B=point(s,1);return cadNewDrawing('ARC',[s.c,...(s.span>0?[A,B]:[B,A])],props,false);}const points=ss.map(s=>point(s,0));points.push(point(ss.at(-1),1));const id=cadNewDrawing(points.length===2?'LINE':'LWPOLYLINE',points,props,false);if(ss.some(s=>s.kind==='arc'))edits[id].drawing.bulges=[...ss.map(s=>s.kind==='arc'?Math.tan(s.span/4):0),0];return id;}
 function apply(e,r){if(!r.curvePaths)return base.apply(e,r);const before=snapshot();try{const I=info(e),props=cadProps(e);if(I.closed&&props.filled){const ring=sample(I.segments);if(cadDistance(ring[0],ring.at(-1))<eps)ring.pop();cadNewDrawing('LWPOLYLINE',ring,{...props,fillOnly:true,fillReference:ring,fillTransparency:shapeFillTransparency(e),fillTransparencyByLayer:false},true);}edits[e.id]={...edits[e.id],deleted:true};const elevation=edits[e.id]?.drawing?.planeElevation??e.planeElevation;
 const ids=r.curvePaths.filter(ss=>ss.length).map(ss=>{
  const id=create(ss,{...props,filled:false});
  if(elevation!==undefined)edits[id].drawing.planeElevation=elevation;
  return id;
 });selected=new Set(ids);commit(before);}catch(ex){restore(before);throw ex;}}
 CutPortion.info=e=>{const I=info(e);return I.curved?I:base.info(e);};CutPortion.project=(I,p)=>I.segments?project(I,p):base.project(I,p);Object.assign(CutPortion,{split,bounded,pick,apply});
})();
