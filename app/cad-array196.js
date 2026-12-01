// ALCIDE 1.0.96 · Réseau (ARRAY) rectangulaire, polaire, trajectoire. Aperçu en direct ; une seule étape d'annulation ;
// le réseau reste modifiable (« Modifier réseau ») : ses copies sont régénérées avec les nouveaux paramètres.
(()=>{
 const C=window.Cad196,esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[c]);
 const num=(v,name)=>{const x=cadNumeric(String(v));if(!Number.isFinite(x))throw Error((name||'Valeur')+' incorrecte.');return x;};
 let preview=null;
 function arrayOf(id){for(const [k,e]of Object.entries(edits))if(e?.array196&&!e.deleted&&(e.array196.copies.includes(id)||e.array196.source.includes(id)))return k;return null;}
 function pathPoints(id){const e=entities.get(id);if(!e)throw Error('Trajectoire introuvable.');const cv=C.curve(e);if(cv){let a0=cv.start,span=cv.full?2*Math.PI:((cv.end-cv.start)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);const n=Math.max(16,Math.ceil(span*24));return Array.from({length:n+1},(_,i)=>{const a=a0+span*i/n;return [cv.center[0]+cv.radius*Math.cos(a),cv.center[1]+cv.radius*Math.sin(a)];});}
  let ps;try{ps=editableVertices(e).map(p=>C.add(p,C.off(id)));}catch{ps=null;}if(!ps||ps.length<2)throw Error('Choisissez une ligne, une polyligne, un arc, un cercle ou une spline comme trajectoire.');if(e.type==='LWPOLYLINE'&&cadClosed(e))ps=[...ps,ps[0]];return ps;}
 function along(ps,t){let total=0;const L=[0];for(let i=1;i<ps.length;i++){total+=C.dist(ps[i],ps[i-1]);L.push(total);}const s=t*total;let i=1;while(i<ps.length-1&&L[i]<s)i++;const seg=L[i]-L[i-1]||1,u=(s-L[i-1])/seg,a=ps[i-1],b=ps[i];return {p:[a[0]+(b[0]-a[0])*u,a[1]+(b[1]-a[1])*u],angle:Math.atan2(b[1]-a[1],b[0]-a[0])*180/Math.PI,total};}
 // Liste des transformations (dx, dy, rotation autour d'un pivot) pour chaque copie (la source exclue).
 function placements(p){const out=[];
  if(p.kind==='rect'){for(let r=0;r<p.rows;r++)for(let c=0;c<p.cols;c++){if(!r&&!c)continue;out.push({dx:c*p.dx,dy:r*p.dy,angle:0});}}
  else if(p.kind==='polar'){const n=p.count,fill=p.fill,step=Math.abs(fill)>=360?fill/n:fill/Math.max(1,n-1);for(let i=1;i<n;i++){const a=step*i,r=a*Math.PI/180,b=p.base,c=p.center;const q=[c[0]+(b[0]-c[0])*Math.cos(r)-(b[1]-c[1])*Math.sin(r),c[1]+(b[0]-c[0])*Math.sin(r)+(b[1]-c[1])*Math.cos(r)];out.push(p.rotate?{dx:0,dy:0,angle:a,pivot:c}:{dx:q[0]-b[0],dy:q[1]-b[1],angle:0});}}
  else if(p.kind==='path'){const ps=pathPoints(p.path),first=along(ps,0),n=p.count;const total=first.total;const step=p.spacing>0?p.spacing/total:1/Math.max(1,n-1);for(let i=1;i<n;i++){const t=step*i;if(t>1+1e-9)break;const s=along(ps,Math.min(1,t));const dx=s.p[0]-p.base[0],dy=s.p[1]-p.base[1];out.push({dx,dy,angle:p.align?s.angle-first.angle:0,pivot:s.p});}}
  return out;}
 // 1.0.96 : création groupée. Chaque copie ne fait plus d'instantané d'annulation, de JSON du dessin ni de
 // reconstruction de l'index : une seule reconstruction (deux si rotation) puis un seul commit dans apply().
 function batched(fn){const keep={snapshot,commit,layersUI,status,refresh,propertiesUI};snapshot=()=>({});commit=()=>{};layersUI=()=>{};status=()=>{};refresh=()=>{};propertiesUI=()=>{};
  try{return fn();}finally{snapshot=keep.snapshot;commit=keep.commit;layersUI=keep.layersUI;status=keep.status;refresh=keep.refresh;propertiesUI=keep.propertiesUI;}}
 // Réseau sans rotation : la 1re copie passe par Copier (toutes ses règles), les suivantes clonent son édition
 // avec un autre décalage — aucun parcours du dessin par copie (1000 copies en une fraction de seconde).
 const SPECIAL=/"(annotation|rebarView|rebarTable|positionLabel100|positionLabelNumberOwner100|chain|array196|rebarMark|axis|level)"/;
 function cloneFast(all,source,copies){const nd=dimensions.length,t0=all[0];copySelection(t0.dx,t0.dy,source);const first=[...selected].filter(id=>!source.includes(id));
  const ok=first.length&&dimensions.length===nd&&first.every(id=>{const e=edits[id];if(!e||!id.startsWith('@'))return false;const j=JSON.stringify({...e,foreignEntity131:undefined});return !j.includes(id)&&!SPECIAL.test(j)&&(!e.foreignEntity131||e.foreignEntity131.id===id);});
  copies.push(...first);if(!ok){for(const t of all.slice(1)){copySelection(t.dx,t.dy,source);copies.push(...[...selected].filter(id=>!source.includes(id)));}return true;}
  const pre=id=>id.match(/^@[a-z0-9-]*?-(?=[0-9a-f]{8}-)/i)?.[0]||'@copy-';
  for(const t of all.slice(1)){const gmap=new Map();for(const id of first){const e=structuredClone(edits[id]),next=pre(id)+crypto.randomUUID();e.dx=(e.dx||0)-t0.dx+t.dx;e.dy=(e.dy||0)-t0.dy+t.dy;
    if(e.foreignEntity131)e.foreignEntity131.id=next;if(e.groupId){if(!gmap.has(e.groupId))gmap.set(e.groupId,crypto.randomUUID());e.groupId=gmap.get(e.groupId);}
    if(e.nativeMirrorOps)e.nativeMirrorOps=e.nativeMirrorOps.map(op=>({...op,a:op.a.map((v,i)=>v+(i?t.dy-t0.dy:t.dx-t0.dx)),b:op.b.map((v,i)=>v+(i?t.dy-t0.dy:t.dx-t0.dx))}));
    edits[next]=e;if(Object.hasOwn(changes,id))changes[next]=changes[id];copies.push(next);}}
  return true;}
 function build(p,source){const before=snapshot(),depth=history.length,copies=[];
  try{batched(()=>{const all=placements(p);if(all.length>1&&!all.some(t=>t.angle)&&cloneFast(all,source,copies))return;const groups=[];for(const t of all){copySelection(t.dx,t.dy,source);const made=[...selected];groups.push([t,made]);copies.push(...made);}
   if(groups.some(([t])=>t.angle)){rebuildTree();for(const [t,made] of groups)if(t.angle)rotateObjects(made,t.pivot||[p.base[0]+t.dx,p.base[1]+t.dy],t.angle);}});}
  catch(e){history.splice(depth);restore(before);throw e;}history.splice(depth);return {before,copies};}
 function apply(p,source,existing){
  const old=existing?edits[existing]?.array196:null;
  if(!source.length||source.some(id=>!entities.has(id)||isLocked(entities.get(id))))throw Error('Les objets source doivent être présents et déverrouillés.');
  const oldCopies=(old?.copies||[]).filter(id=>entities.has(id)&&!edits[id]?.deleted);
  if(oldCopies.some(id=>isLocked(entities.get(id))))throw Error('Déverrouillez les copies existantes pour modifier le réseau.');
  if(!placements(p).length)throw Error('Aucune copie ne tient dans le réseau avec ces réglages.');
  const before=snapshot(),depth=history.length;
  try{
   for(const id of oldCopies)C.remove(id);
   const {copies}=build(p,source);
   if(!copies.length)throw Error('Aucune copie ne tient dans le réseau avec ces réglages.');
   history.splice(depth);
   const id=existing||'@array196-'+crypto.randomUUID();
   edits[id]={array196:{...p,source:[...source],copies,layout:scene.layout}};
   selected=new Set([...source,...copies]);
   commit(before);layersUI();
   status('Réseau '+({rect:'rectangulaire',polar:'polaire',path:'sur trajectoire'})[p.kind]+' : '+copies.length+' copie(s)'+(existing?' régénérées':'')+' · « Modifier réseau » pour le changer · Ctrl+Z annule.');
  }catch(error){history.splice(depth);restore(before);throw error;}
 }
 const fx=v=>String(Math.round(v*1000)/1000);
 function defaults(kind,src){const b=C.bounds(src),w=b[2]-b[0]||1,h=b[3]-b[1]||1;return {kind,rows:3,cols:4,dx:w*1.5,dy:h*1.5,count:6,fill:360,rotate:true,center:[b[2]+w*1.5,(b[1]+b[3])/2],base:[(b[0]+b[2])/2,(b[1]+b[3])/2],path:null,spacing:0,align:true};}
 function readFrom(d,kind,p){const g=id=>d.querySelector('#'+id)?.value;const q={...p,kind};if(kind==='rect'){q.rows=Math.round(num(g('arr196-rows'),'Lignes'));q.cols=Math.round(num(g('arr196-cols'),'Colonnes'));q.dx=num(g('arr196-dx'),'Espacement X');q.dy=num(g('arr196-dy'),'Espacement Y');if(q.rows<1||q.cols<1||q.rows*q.cols<2||q.rows*q.cols>2500)throw Error('Entre 2 et 2500 éléments.');}else if(kind==='polar'){q.count=Math.round(num(g('arr196-count'),'Nombre'));q.fill=num(g('arr196-fill'),'Angle');q.center=[num(g('arr196-cx'),'Centre X'),num(g('arr196-cy'),'Centre Y')];q.rotate=d.querySelector('#arr196-rotate').checked;if(q.count<2||q.count>1000)throw Error('Entre 2 et 1000 éléments.');if(!q.fill)throw Error('Angle à remplir non nul requis.');}else{q.count=Math.round(num(g('arr196-pcount'),'Nombre'));q.spacing=num(g('arr196-spacing'),'Espacement');q.align=d.querySelector('#arr196-align').checked;if(q.count<2||q.count>1000)throw Error('Entre 2 et 1000 éléments.');if(!q.path)throw Error('Choisissez la trajectoire dans le plan.');}return q;}
 function show(kind,p,src,existing){
  const tabs='<div class="cad196-tabs" role="tablist">'+[['rect','Rectangulaire'],['polar','Polaire'],['path','Trajectoire']].map(([k,l])=>'<button type="button" data-kind="'+k+'" aria-pressed="'+(k===kind)+'">'+l+'</button>').join('')+'</div>';
  const fields={rect:'<div class="row2"><label>Lignes<input id="arr196-rows" value="'+p.rows+'"></label><label>Colonnes<input id="arr196-cols" value="'+p.cols+'"></label><label>Espacement entre lignes (Y)<input id="arr196-dy" value="'+fx(p.dy)+'"></label><label>Espacement entre colonnes (X)<input id="arr196-dx" value="'+fx(p.dx)+'"></label></div>',
   polar:'<div class="row2"><label>Nombre d’éléments<input id="arr196-count" value="'+p.count+'"></label><label>Angle à remplir (°)<input id="arr196-fill" value="'+fx(p.fill)+'"></label><label>Centre X<input id="arr196-cx" value="'+fx(p.center[0])+'"></label><label>Centre Y<input id="arr196-cy" value="'+fx(p.center[1])+'"></label></div><div class="row2"><button type="button" id="arr196-pickc">Choisir le centre dans le plan</button><label class="inline"><input type="checkbox" id="arr196-rotate" '+(p.rotate?'checked':'')+'> Faire pivoter les éléments</label></div>',
   path:'<div class="row2"><label>Nombre d’éléments<input id="arr196-pcount" value="'+p.count+'"></label><label>Espacement (0 = toute la trajectoire)<input id="arr196-spacing" value="'+fx(p.spacing)+'"></label></div><div class="row2"><button type="button" id="arr196-pickp">'+(p.path?'Trajectoire choisie ✓ (changer)':'Choisir la trajectoire dans le plan')+'</button><label class="inline"><input type="checkbox" id="arr196-align" '+(p.align?'checked':'')+'> Aligner les éléments sur la trajectoire</label></div>'};
  const d=C.dialog('array196',existing?'Modifier le réseau':'Réseau (RESEAU)',tabs+fields[kind]+'<p id="arr196-warn" role="alert" style="display:none;margin:0;padding:6px 8px;border-radius:6px;background:#4a3410;color:#ffd166;font-size:12px"></p><p class="muted" style="font-size:11px;margin:0">'+src.length+' objet(s) source · aperçu en direct dans le plan · une seule étape Ctrl+Z.</p>',d=>{const q=readFrom(d,kind,p);preview=null;apply(q,src,existing);},existing?'Régénérer':'Créer le réseau');
  const warn=q=>{const w=d.querySelector('#arr196-warn');if(!w)return;let m='';if(q&&q.kind==='rect'){const z=[];if(q.rows>1&&Math.abs(q.dy)<1e-9)z.push(q.rows+' lignes avec un espacement Y nul');if(q.cols>1&&Math.abs(q.dx)<1e-9)z.push(q.cols+' colonnes avec un espacement X nul');if(z.length)m='⚠ '+z.join(' et ')+' : les copies seront superposées (doublons au même endroit). Mettez 1 ligne/colonne ou un espacement non nul.';}
   else if(q&&q.kind==='polar'&&q.center&&q.base&&Math.hypot(q.center[0]-q.base[0],q.center[1]-q.base[1])<1e-9&&!q.rotate)m='⚠ Centre confondu avec les objets et sans rotation : les copies seront superposées.';w.textContent=m;w.style.display=m?'block':'none';};
  const live=()=>{try{preview={p:readFrom(d,kind,p),src:src.map(id=>entities.get(id)).filter(Boolean)};}catch{preview=null;}warn(preview?.p);drawOverlay();};
  d.oninput=live;d.onchange=live;d.onclose=()=>{if(!C.mode){preview=null;drawOverlay();}};live();
  const keepState=()=>{try{Object.assign(p,readFrom(d,kind,p));}catch{}};
  for(const t of d.querySelectorAll('[data-kind]'))t.onclick=()=>{keepState();d.onclose=null;d.close();show(t.dataset.kind,p,src,existing);};
  const pickIn=what=>{keepState();d.onclose=null;d.close();const keep=new Set(selected);C.start({name:'RESEAU',title:what==='c'?'Centre du réseau polaire':'Trajectoire du réseau',keepSelection:true,raw:what!=='c',prompt:what==='c'?'cliquez le centre':'cliquez la ligne, polyligne, arc ou spline',
   onClick:(q,ev,px)=>{if(what==='c')p.center=q;else{const e=pick(px);let ok=false;if(e&&!src.includes(e.id)){try{pathPoints(e.id);ok=true;}catch{}}if(!ok){status('Cliquez une ligne, une polyligne, un arc, un cercle ou une spline (hors objets source).');return;}p.path=e.id;}C.stop();selected=keep;show(kind,p,src,existing);},
   onEscape:()=>{C.stop();selected=keep;show(kind,p,src,existing);},draw:()=>{if(preview)return;}});};
  d.querySelector('#arr196-pickc')&&(d.querySelector('#arr196-pickc').onclick=()=>pickIn('c'));d.querySelector('#arr196-pickp')&&(d.querySelector('#arr196-pickp').onclick=()=>pickIn('p'));
 }
 function openNew(kind){const s=C.selection().filter(id=>!isLocked(entities.get(id)));if(!s.length){status('Réseau : sélectionnez d’abord les objets à répéter.');return;}show(kind,defaults(kind,s),s,null);}
 const draw=drawOverlay;drawOverlay=function(...a){const r=draw.apply(this,a);if(preview&&scene){try{for(const t of placements(preview.p).slice(0,400))C.ghost(preview.src,ctx=>{ctx.translate(t.dx,t.dy);if(t.angle){const c=t.pivot||[preview.p.base[0]+t.dx,preview.p.base[1]+t.dy];ctx.translate(c[0]-t.dx,c[1]-t.dy);ctx.rotate(t.angle*Math.PI/180);ctx.translate(-(c[0]-t.dx),-(c[1]-t.dy));}},.45);if(preview.p.kind==='polar'){const q=screen(preview.p.center);oc.save();oc.strokeStyle='#86caff';oc.lineWidth=2;oc.beginPath();oc.arc(q[0],q[1],6,0,7);oc.moveTo(q[0]-9,q[1]);oc.lineTo(q[0]+9,q[1]);oc.moveTo(q[0],q[1]-9);oc.lineTo(q[0],q[1]+9);oc.stroke();oc.restore();}}catch{}}return r;};
 function edit(){const s=C.selection();const id=Object.keys(edits).find(key=>edits[key]?.array196&&!edits[key].deleted&&s.some(member=>edits[key].array196.copies.includes(member)))||s.map(arrayOf).find(Boolean);if(!id){status('Modifier réseau : sélectionnez un élément d’un réseau créé avec « Réseau ».');return;}const a=edits[id].array196;selected=new Set(a.source);show(a.kind,{...a},a.source,id);}
 const B=C.button,ic={
  rect:'<rect x="3" y="3" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.5"/><rect x="10" y="3" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><rect x="17" y="3" width="4" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><rect x="3" y="10" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><rect x="10" y="10" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><rect x="3" y="17" width="5" height="4" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/>',
  polar:'<circle cx="12" cy="12" r="1.6" fill="currentColor"/><g fill="none" stroke="currentColor" stroke-width="1.4"><rect x="10" y="2" width="4" height="4"/><rect x="18" y="10" width="4" height="4" opacity=".7"/><rect x="10" y="18" width="4" height="4" opacity=".7"/><rect x="2" y="10" width="4" height="4" opacity=".7"/></g>',
  path:'<path d="M3 19C7 5 15 21 21 6" fill="none" stroke="currentColor" stroke-width="1.2" stroke-dasharray="2 2"/><g fill="none" stroke="currentColor" stroke-width="1.4"><rect x="2" y="15" width="4" height="4"/><rect x="9.5" y="10" width="4" height="4" opacity=".7"/><rect x="17" y="5" width="4" height="4" opacity=".7"/></g>',
  edit:'<rect x="3" y="3" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.4"/><rect x="10" y="3" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><rect x="3" y="10" width="5" height="5" fill="none" stroke="currentColor" stroke-width="1.2" opacity=".7"/><path d="M14 20l1-4 6-6 3 3-6 6z" fill="none" stroke="currentColor" stroke-width="1.3"/>'};
 const hasSel=()=>C.selection().length>0,inArray=()=>C.selection().some(id=>arrayOf(id));
 const buttons=[
  C.register(B('array-rect196','Réseau rect.',ic.rect,'Réseau rectangulaire (RESEAU · alias AR) · lignes, colonnes, espacements · aperçu en direct',()=>openNew('rect')),hasSel),
  C.register(B('array-polar196','Réseau polaire',ic.polar,'Réseau polaire · nombre, angle à remplir, centre, rotation des éléments',()=>openNew('polar')),hasSel),
  C.register(B('array-path196','Réseau trajectoire',ic.path,'Réseau le long d’une ligne, polyligne, arc ou spline · nombre ou espacement, alignement',()=>openNew('path')),hasSel),
  C.register(B('array-edit196','Modifier réseau',ic.edit,'Modifier un réseau existant : sélectionnez un de ses éléments · les copies sont régénérées',edit),inArray)];
 C.group('ribbon-cao','ribbon-group-array196','Réseau',buttons);C.sync();
 window.CadArray196={open:k=>openNew(k||'rect'),edit,placements};
})();
