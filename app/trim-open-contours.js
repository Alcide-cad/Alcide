// Trim the clicked interval of a straight open contour; boundaries are read-only references.
(()=>{
 let ghost=null;
 function wide(e) { return e?.type === 'LWPOLYLINE' && e.nativePolylineWidth > 0 && !e.hasBulge; }
 function vertices(e) {
  if (!wide(e)) return cadVertices(e);
  const edit = edits[e.id] || {}, points = edit.geometry?.points || e.originalSnap || e.snap;
  return points.map(([x,y]) => [x+(edit.dx||0), y+(edit.dy||0)]);
 }
 function eligible(e) {
  return e && !e.annotation && !e.rebar && !isLocked(e) && !cadClosed(e) && (wide(e) || cadEligible(e));
 }
 function boundarySegments(e) {
  if (!wide(e)) return cadBoundarySegments(e);
  const points = vertices(e);
  if (cadClosed(e)) points.push(points[0]);
  return points.slice(1).map((p,i) => [points[i],p]);
 }
 function pickTarget(pixel, boundaryId) {
  const e = pick(pixel);
  if (e?.id !== boundaryId) return e;
  return overlappingObjects(pixel).find(other => other.id !== boundaryId && eligible(other));
 }
 // Physical polylines have a filled footprint independent of the pen weight.
 // Rebuild it for edited pieces so picking, drawing bounds and print all see it.
 function footprint(points, width, closed = false) {
  const [ox,oy] = points[0];
  const extent = points.reduce((n,[x,y]) => Math.max(n,Math.abs(x-ox),Math.abs(y-oy)),width);
  const scale = Math.min(1e12/extent, 1e6/width);
  const input = points.map(([x,y]) => ({X:Math.round((x-ox)*scale),Y:Math.round((y-oy)*scale)}));
  const offset = new ClipperLib.ClipperOffset(20), polygons = [];
  offset.AddPath(input, ClipperLib.JoinType.jtMiter, closed ? ClipperLib.EndType.etClosedLine : ClipperLib.EndType.etOpenButt);
  offset.Execute(polygons, width*scale/2);
  return polygons.map(ring => ring.map(p => [ox+p.X/scale,oy+p.Y/scale]));
 }
 function applyWideFootprint(e, points, closed, primitive) {
  const rings = footprint(points, e.nativePolylineWidth, closed), path = new Path2D();
  if (!rings.length) return;
  const bounds = [Infinity,Infinity,-Infinity,-Infinity];
  for (const ring of rings) {
   path.moveTo(...ring[0]);
   for (const [i,[x,y]] of ring.entries()) {
    if (i) path.lineTo(x,y);
    bounds[0]=Math.min(bounds[0],x);bounds[1]=Math.min(bounds[1],y);
    bounds[2]=Math.max(bounds[2],x);bounds[3]=Math.max(bounds[3],y);
   }
   path.closePath();
  }
  e.originalBounds = bounds;
  e.primitives = [{...primitive,d:undefined,offset:undefined,path,fill:true,
   paths:rings.map(ring => [...ring,ring[0]]),selectionPaths:[closed?[...points,points[0]]:points]}];
 }
 const applyBase = applyGeometry;
 applyGeometry = function(e) {
  applyBase(e);
  const geometry = edits[e.id]?.geometry;
  if (geometry && wide(e))applyWideFootprint(e,geometry.points,geometry.closed??cadClosed(e),e.originalPrimitives[0]);
 };
 const buildDrawing = cadDrawingEntity;
 cadDrawingEntity = function(id,edit) {
  const e=buildDrawing(id,edit), drawing=edit.drawing;
  if(drawing.type==='LWPOLYLINE' && drawing.constantWidth>0 && !drawing.bulges?.some(Boolean)) {
   e.nativePolylineWidth=drawing.constantWidth;
   applyWideFootprint(e,edit.geometry?.points||drawing.points,e.closed,e.primitives[0]);
   e.bounds=e.originalBounds.map((value,i)=>value+(i%2?edit.dy||0:edit.dx||0));
  }
  return e;
 };
 function cutStations(points, boundary, clicked, stations, epsilon) {
  const intersections = [], overlaps = [];
  let clickedAt = 0, bestDistance = Infinity;
  for (let i = 1; i < points.length; i++) {
   const a = points[i - 1], b = points[i], start = stations[i - 1], length = stations[i] - start;
   if (length <= epsilon) continue;
   const ux = (b[0] - a[0]) / length, uy = (b[1] - a[1]) / length;
   const along = p => (p[0] - a[0]) * ux + (p[1] - a[1]) * uy;
   const across = p => (p[1] - a[1]) * ux - (p[0] - a[0]) * uy;
   const at = Math.max(0, Math.min(length, along(clicked)));
   const distance = Math.hypot(clicked[0] - a[0] - at*ux, clicked[1] - a[1] - at*uy);
   if (distance < bestDistance) { bestDistance = distance; clickedAt = start + at; }
   for (const [c, d] of boundary) {
    if (Math.abs(across(c)) <= epsilon && Math.abs(across(d)) <= epsilon) {
     const s = along(c), t = along(d);
     const lo = Math.max(0, Math.min(s,t)), hi = Math.min(length, Math.max(s,t));
     if (hi > lo + epsilon) overlaps.push([start + lo, start + hi]);
     else if (hi >= lo - epsilon) intersections.push(start + Math.max(0, Math.min(length, lo)));
     continue;
    }
    const hit = cadLineIntersection(a, b, c, d);
    if (!hit || hit.t * length < -epsilon || (hit.t - 1) * length > epsilon) continue;
    if (hit.q < 0 && cadDistance(hit.point, c) > epsilon || hit.q > 1 && cadDistance(hit.point, d) > epsilon) continue;
    intersections.push(start + Math.max(0, Math.min(length, hit.t * length)));
   }
  }

  // A common span can contain several vertices on either object. Only its
  // outside ends delimit the clickable interval.
  overlaps.sort((a,b) => a[0] - b[0]);
  const spans = [];
  for (const span of overlaps) {
   const last = spans.at(-1);
   if (last && span[0] <= last[1] + epsilon) last[1] = Math.max(last[1], span[1]);
   else spans.push(span);
  }
  const cuts = intersections.filter(x => !spans.some(([a,b]) => x > a+epsilon && x < b-epsilon));
  for (const [a,b] of spans) cuts.push(a,b);
  const total = stations.at(-1);
  const hits = cuts.filter(s => s > epsilon && s < total - epsilon).sort((a,b) => a-b);
  return {clickedAt, hits};
 }
 function result(target, boundary, clicked) {
  if (!eligible(target)) throw Error('Choisissez une ligne ou une polyligne droite ouverte non verrouillée.');
  if (!(wide(boundary) || extendBoundary(boundary)) || boundary.id === target.id) throw Error('Choisissez une autre ligne ou polyligne droite comme limite.');
  const ps = vertices(target), stations = [0];
  for (let i=1; i<ps.length; i++) stations.push(stations.at(-1) + cadDistance(ps[i-1],ps[i]));
  const total = stations.at(-1), magnitude = ps.reduce((m,[x,y]) => Math.max(m,Math.abs(x),Math.abs(y)), total);
  const epsilon = Math.max(1e-8, 8*Number.EPSILON*magnitude);
  const {clickedAt, hits} = cutStations(ps, boundarySegments(boundary), clicked, stations, epsilon);
  if (!hits.length) throw Error('La limite ne coupe pas ce contour.');
  if (hits.some(s => Math.abs(s-clickedAt) <= epsilon)) throw Error('Cliquez la partie à supprimer, à distance de l’intersection.');
  const lo = hits.filter(s => s < clickedAt).at(-1) ?? 0, hi = hits.find(s => s > clickedAt) ?? total;

 function pointAt(s){if(s<=0)return [...ps[0]];if(s>=total)return [...ps.at(-1)];const i=stations.findIndex(t=>t>=s),t=(s-stations[i-1])/(stations[i]-stations[i-1]);return ps[i-1].map((v,k)=>v+(ps[i][k]-v)*t);}
 function slice(a,b){const out=[pointAt(a)];for(let i=1;i<ps.length-1;i++)if(stations[i]>a+epsilon&&stations[i]<b-epsilon)out.push([...ps[i]]);const last=pointAt(b);if(cadDistance(out.at(-1),last)>epsilon)out.push(last);return out;}
 const paths=[];if(lo>epsilon)paths.push(slice(0,lo));if(hi<total-epsilon)paths.push(slice(hi,total));if(!paths.length)throw Error('Aucun tronçon à conserver.');return {paths,removed:slice(lo,hi)};
 }
 function splitPiece(target, points) {
  // Keep the DWG entity as the prototype: a 2D vertex list alone loses the
  // native elevation, extrusion, geometric width and per-entity attributes.
  const copy = structuredClone(edits[target.id] || {});
  const id = (copy.drawing ? '@draw-' : copy.clipboard131 ? '@paste-' : '@copy-') + crypto.randomUUID();
  if (!copy.drawing && !copy.clipboard131) copy.source = sourceHandle(target);
  if (copy.foreignEntity131) copy.foreignEntity131.id = id;
  copy.layout = target.layout;
  edits[id] = copy;
  if (Object.hasOwn(changes, target.id)) changes[id] = changes[target.id];
  cadWriteGeometry({id}, points, false);
  return id;
 }
 window.straightContourGeometry = {vertices, splitPiece};
 function apply(target, boundary, clicked) {
  const cut = result(target, boundary, clicked), before = snapshot();
  const heights = target.type === 'LINE' && (edits[target.id]?.geometry?.lineZ || target.lineZ);
  const original = heights && vertices(target);
  function preserveHeight(id, points) {
   if (!heights) return;
   const [a,b] = original, dx = b[0]-a[0], dy = b[1]-a[1];
   edits[id].geometry.lineZ = points.map(([x,y]) => {
    const t = ((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy);
    return heights[0]+t*(heights[1]-heights[0]);
   });
  }
  try {
   for (const points of cut.paths.slice(1)) preserveHeight(splitPiece(target, points), points);
   cadWriteGeometry(target, cut.paths[0], false);
   preserveHeight(target.id, cut.paths[0]);
   commit(before);
   status('Contour ajusté · '+cut.paths.length+' tronçon(s) conservé(s) · Ctrl+Z annule.');
   return cut;
  } catch (error) { restore(before); throw error; }
 }
 const trimExtend=cadTrimExtend;cadTrimExtend=function(target,boundary,clicked,extend=false){return extend?trimExtend(target,boundary,clicked,extend):apply(target,boundary,clicked);};
 document.addEventListener('pointerdown', ev => {
  if (cadMode?.mode !== 'trim' || ev.target !== overlay || ev.button !== 0 || ev.altKey || busy) return;
  ev.preventDefault(); ev.stopImmediatePropagation();
  const mode = cadMode, pixel = eventPoint(ev);
  if (mode.docId !== activeId || mode.token !== saveToken) {
   setTool('select'); status('Le dessin a changé : relancez Ajuster.'); return;
  }
  try {
   if (!mode.boundary) {
    const e = pick(pixel);
    if (!wide(e) && !extendBoundary(e)) throw Error('Choisissez une ligne ou polyligne droite comme limite.');
    mode.boundary = e.id;
    status('Limite choisie · cliquez la partie à supprimer · aperçu rouge au survol.');
   } else {
    apply(pickTarget(pixel,mode.boundary), entities.get(mode.boundary), world(pixel));
    mode.token = saveToken;
    ghost = cadPreview = null;
   }
  } catch (ex) { error(ex); }
  drawOverlay();
 }, true);
 document.addEventListener('pointermove', ev => {
  if (cadMode?.mode !== 'trim' || ev.target !== overlay || busy) return;
  ev.stopImmediatePropagation();
  ghost = cadPreview = null;
  if (cadMode.boundary) {
   const pixel=eventPoint(ev), e=pickTarget(pixel,cadMode.boundary);
   try {
    ghost=result(e, entities.get(cadMode.boundary), world(pixel));
    if (wide(e)) ghost.fill = footprint(ghost.removed,e.nativePolylineWidth);
    cadPreview={paths:ghost.paths};
   } catch {}
  }
  drawOverlay();
 },true);
 const draw = drawOverlay;
 drawOverlay=function() {
  draw();
  if (cadMode?.mode !== 'trim') return;
  oc.save();
  const boundary=entities.get(cadMode.boundary);
  oc.strokeStyle='#89cce5';oc.lineWidth=2;
  if (boundary) for (const [a,b] of boundarySegments(boundary)) {
   oc.beginPath();oc.moveTo(...screen(a));oc.lineTo(...screen(b));oc.stroke();
  }
  if (ghost) {
   if (ghost.fill) {
    oc.beginPath();oc.fillStyle='#ff7c8055';
    for (const ring of ghost.fill) {
     ring.forEach((p,i)=>i?oc.lineTo(...screen(p)):oc.moveTo(...screen(p)));oc.closePath();
    }
    oc.fill('evenodd');
   }
   oc.strokeStyle='#ff7c80';oc.lineWidth=3;oc.beginPath();
   ghost.removed.forEach((p,i)=>i?oc.lineTo(...screen(p)):oc.moveTo(...screen(p)));oc.stroke();
  }
  oc.restore();
 };

 document.getElementById('trimobjects').title='Choisir la limite, puis cliquer la partie de ligne ou polyligne droite à supprimer';document.getElementById('extendobjects').title='Cliquer près du bout à prolonger, puis sur la limite à atteindre';document.getElementById('joinlines').title='Cliquer les bouts des deux droites à raccorder par prolongement ou raccourcissement';
 window.TrimOpenContours={result};
})();
