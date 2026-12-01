(()=>{
 const content=document.getElementById('ribboncontent'),ribbonTabs=document.querySelector('.ribbon-tabs'),dialog=document.getElementById('paper116');
 const tab=document.createElement('button');tab.id='ruban-print156';tab.dataset.tab='print156';tab.textContent='Mise en page';tab.setAttribute('role','tab');tab.setAttribute('aria-controls','ribbon-print156');ribbonTabs.append(tab);
 const panel=document.createElement('div');panel.id='ribbon-print156';panel.className='ribbon-page';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);content.append(panel);
 const controls=new Map(),q=id=>document.getElementById('paper116-'+id);let currentKey=null,modelSettings=null,previousTab='accueil',queued=false;
 const active=()=>!!scene&&scene.layout!=='Model';
 let saved={};try{saved=JSON.parse(localStorage.getItem('layoutPrint156')||'{}');}catch{}
 const key=()=>JSON.stringify([scene?.source,scene?.layout]);
 function group(name){const g=document.createElement('section');g.className='print156-group';const body=document.createElement('div');body.className='print156-controls';const caption=document.createElement('small');caption.textContent=name;g.append(body,caption);panel.append(g);return body;}
 const makeLayout=document.createElement('button');
 makeLayout.id='new-presentation';makeLayout.type='button';makeLayout.textContent='Présentation';
 makeLayout.title='Créer une feuille DWG avec une fenêtre à échelle définie';
 document.querySelector('#layouts').after(makeLayout);
 const form=document.createElement('dialog');
 form.id='new-presentation-dialog';
 form.innerHTML=`<form method="dialog">
 <header><h2>Atelier de présentation</h2><button value="cancel" formnovalidate aria-label="Fermer">×</button></header>
 <div class="presentation-grid"><section class="presentation-controls">
 <label id="viewport-choice" hidden>Fenêtre <select id="viewport-target"></select></label>
 <label>Nom de la feuille <input name="name" required maxlength="100"></label>
 <div class="presentation-pair"><label>Format <select name="format"><option>A4</option><option selected>A3</option><option>A2</option><option>A1</option><option>A0</option></select></label>
 <label>Orientation <select name="orientation"><option value="landscape">Paysage</option><option value="portrait">Portrait</option></select></label></div>
 <fieldset><legend>Zone à placer</legend><div class="presentation-actions">
 <button type="button" id="presentation-view" aria-pressed="false">Vue actuelle</button>
 <button type="button" id="presentation-pick" aria-pressed="false">Encadrer sur le plan</button>
 <button type="button" id="presentation-all" aria-pressed="false">Plan entier</button></div>
 <output id="presentation-frame-status"></output></fieldset>
 <div class="presentation-pair"><label>Échelle 1:<input name="scale" type="number" min="1" max="100000" value="50" step="any" required></label>
 <button type="button" id="presentation-fit">Ajuster à la feuille</button></div>
 <output id="presentation-check" role="status"></output>
 <details id="presentation-carnet"><summary>Carnet PDF</summary><div id="presentation-sheets"></div><button type="button" id="presentation-pdf">Exporter les feuilles cochées…</button></details>
 </section><section class="presentation-preview" aria-label="Aperçu papier"><div class="presentation-preview-heading"><strong>Aperçu papier</strong><span id="presentation-paper-size"></span></div><img alt="Aperçu de la feuille" title="Glissez pour déplacer le plan sur la feuille" draggable="false" hidden></section></div>
 <footer><button value="cancel" formnovalidate>Fermer</button><button value="append">Ajouter au DWG</button><button class="primary" value="create">Créer dans une copie…</button></footer>
 </form>`;
 document.body.append(form);
 let frame=null, picking=null, editing=null, modelView=null, previewTimer=null;
 const viewportChoice=form.querySelector('#viewport-choice'), viewportTarget=form.querySelector('#viewport-target');
 const fields=form.querySelector('form').elements;
 function selectedViewport(){return viewportTarget.value===''?null:editing?.viewports[Number(viewportTarget.value)];}
 function viewportScale(){const v=selectedViewport();if(!v){fields.scale.value='';return;}fields.scale.value=Number((v.scale ?? v.ratio*unitMM()).toFixed(6));}
 viewportTarget.onchange=()=>{frame=null;markFrame(null);frameStatus.textContent='Cadrage actuel';viewportScale();updatePreview();};
 const frameStatus=form.querySelector('#presentation-frame-status');
 const pickButton=form.querySelector('#presentation-pick');
 const formats={A4:[297,210],A3:[420,297],A2:[594,420],A1:[841,594],A0:[1189,841]};
 const paperSize=()=>editing?[editing.paper.widthMM,editing.paper.heightMM]:fields.orientation.value==='portrait'?[...formats[fields.format.value]].reverse():formats[fields.format.value];
 const unitMM=()=>({mm:1,cm:10,m:1000,in:25.4,ft:304.8}[$('#units').value]);
 const midpoint=b=>[(b[0]+b[2])/2,(b[1]+b[3])/2];
 const check=form.querySelector('#presentation-check');
 const image=form.querySelector('.presentation-preview img');
 const sheets=form.querySelector('#presentation-sheets');
 const carnet=form.querySelector('#presentation-carnet');
 const create=form.querySelector('button[value=create]');
 const append=form.querySelector('button[value=append]');
 const pdf=form.querySelector('#presentation-pdf');
 function modelFrame(){
  if(scene.layout!=='Model')return null;
  const box=scene.bounds.slice();
  // A horizontal or vertical drawing still needs a rectangular picking area.
  const padding=0.01/(unitMM()||1);
  for(const axis of [0,1])if(box[axis]===box[axis+2]){box[axis]-=padding;box[axis+2]+=padding;}
  return box;
 }
 function neededScale(){
  if(!frame)return 1;
  const vp=editing&&selectedViewport();
  if(editing&&!vp)return Infinity;
  const [width,height]=vp?[vp.widthMM,vp.heightMM]:paperSize().map(v=>v-20);
  const unit=vp?.scale&&vp.ratio?vp.scale/vp.ratio:unitMM();
  return Math.max((frame[2]-frame[0])*unit/width,(frame[3]-frame[1])*unit/height);
 }
 function markFrame(source){
  for(const id of ['view','pick','all'])form.querySelector('#presentation-'+id).setAttribute('aria-pressed',String(id===source));
 }
 function setFrame(bounds,label,source){
  if(source)markFrame(source);
  frame=bounds;
  frameStatus.textContent=label;
  updatePreview();
 }
 function presentationOptions(){
  const [width,height]=paperSize();
  return {name:fields.name.value.trim(),width,height,scale:Number(fields.scale.value),
   units:{mm:4,cm:5,m:6,in:1,ft:2}[$('#units').value],frame,viewport:editing?selectedViewport()?.handle:undefined};
 }
 let revision=0, rendering=false, pendingPreview=null;
 async function renderViewport(ticket){
  pendingPreview=ticket;
  if(rendering)return;
  rendering=true;
  try{
   while(pendingPreview!==null){
    const current=pendingPreview;pendingPreview=null;
    if(current!==revision||!form.open)continue;
    try{
     const svg=await api.viewportPreview({...drawingSavePayload(),presentation:presentationOptions()});
     if(current!==revision||!form.open)continue;
     image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg);
     image.hidden=false;
     if(frame&&selectedViewport()?.clipped){
      create.disabled=false;
      check.textContent='';
     }
    }catch(error){
     if(current===revision&&form.open){check.textContent=error.message;check.classList.add('presentation-warning');}
    }
   }
  }finally{rendering=false;}
 }
 function updatePreview(){
  const ticket=++revision;
  clearTimeout(previewTimer);
  if(!form.open)return;
  const scale=Number(fields.scale.value),needed=neededScale();
  const valid=Number.isFinite(scale)&&scale>=1&&scale<=100000;
  const overflow=frame&&scale<needed;
  const missing=Boolean(editing&&!selectedViewport()?.editable);
  fields.scale.disabled=pickButton.disabled=missing;
  if(editing)form.querySelector('#presentation-fit').disabled=!frame||missing;
  create.disabled=append.disabled=missing||!valid||Boolean(overflow);
  document.getElementById('presentation-paper-size').textContent=
   fields.format.selectedOptions[0].textContent+' · '+(fields.orientation.value==='portrait'?'Portrait':'Paysage')+(valid?' · 1:'+scale:'');
  check.classList.toggle('presentation-warning',Boolean(overflow));
  check.textContent=missing?'Choisissez la fenêtre à modifier.':overflow?'La zone dépasse '+(editing?'la fenêtre':'la feuille')+' à cette échelle. Choisissez 1:'+Math.ceil(needed)+' ou un dénominateur supérieur, ou réduisez la zone.':'';
  if(editing&&frame&&selectedViewport()?.clipped&&!create.disabled){
   create.disabled=true;
   check.textContent='Vérification du contour découpé…';
  }
  image.hidden=true;
  if(!valid||missing||(editing&&overflow))return;
  if(editing){previewTimer=setTimeout(()=>renderViewport(ticket),220);return;}
  previewTimer=setTimeout(()=>{
   if(!form.open||busy)return;
   try{
    const [width,height]=paperSize();
    const sheet=scene.layout==='Model'
     ?Paper116.previewLayout({width,height,scale,margin:10,unit:unitMM(),center:midpoint(frame||scene.bounds)})
     :Paper116.render();
    image.src=sheet.image||'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(sheet.svg);
    image.hidden=false;
   }catch(error){image.hidden=true;check.textContent=error.message;}
  },90);
 }
 form.addEventListener('input',e=>{if(['format','orientation','scale'].includes(e.target.name))updatePreview();});
 form.addEventListener('close',()=>{if(!form.open){++revision;clearTimeout(previewTimer);image.hidden=true;}});
 form.querySelector('#presentation-view').onclick=()=>{if(modelView)setFrame(modelView,'Vue actuelle du plan','view');};
 form.querySelector('#presentation-all').onclick=()=>setFrame(modelFrame(),'Plan entier','all');
 function fitScale(){
  const needed=neededScale()*1.01;
  fields.scale.value=[1,2,5,10,20,25,50,75,100,125,150,200,250,500,1000].find(n=>n>=needed)||Math.ceil(needed);
 }
 form.querySelector('#presentation-fit').onclick=()=>{fitScale();updatePreview();};
 let drag=null;
 image.addEventListener('pointerdown',event=>{
  if(event.button!==0||scene?.layout!=='Model'||editing||!image.naturalWidth)return;
  event.preventDefault();
  const [width,height]=paperSize(),rect=image.getBoundingClientRect();
  const pixelsPerMM=Math.min(rect.width/width,rect.height/height);
  drag={x:event.clientX,y:event.clientY,unit:Number(fields.scale.value)/(pixelsPerMM*unitMM())};
  image.setPointerCapture(event.pointerId);
 });
 image.addEventListener('pointerup',event=>{
  if(!drag)return;
  const {x,y,unit}=drag;drag=null;
  const dx=(x-event.clientX)*unit,dy=(event.clientY-y)*unit;
  if(Math.hypot(event.clientX-x,event.clientY-y)<3)return;
  const b=frame||scene.bounds;
  setFrame([b[0]+dx,b[1]+dy,b[2]+dx,b[3]+dy],'Cadrage déplacé sur la feuille');
 });
 image.addEventListener('pointercancel',()=>{drag=null;});
 function bookKey(){
  const tab=tabs.find(t=>t.id===activeId);
  return 'alcideBook144:'+String(tab?.drawingPath||tab?.inputPath||scene.source).toLowerCase();
 }
 function rememberSheets(){
  const rows=Array.from(sheets.querySelectorAll('input'),input=>[input.value,input.checked]);
  try{localStorage.setItem(bookKey(),JSON.stringify(rows));}catch{}
 }
 sheets.addEventListener('change',rememberSheets);
 function refreshSheets(){
  const available=new Set((scene?.layouts||[]).filter(name=>name!=='Model'));
  let previous=[];
  try{const value=JSON.parse(localStorage.getItem(bookKey()));if(Array.isArray(value))previous=value;}catch{}
  const choices=new Map();
  for(const row of previous)if(Array.isArray(row)&&available.has(row[0])&&typeof row[1]==='boolean')choices.set(row[0],row[1]);
  for(const name of available)if(!choices.has(name))choices.set(name,previous.length===0);
  const names=[...choices.keys()];
  sheets.replaceChildren(...names.map(name=>{
   const row=document.createElement('div');
   const label=document.createElement('label'),checkbox=document.createElement('input');
   checkbox.type='checkbox';checkbox.value=name;checkbox.checked=choices.get(name);
   label.append(checkbox,document.createTextNode(name));
   row.append(label);
   for(const direction of [-1,1]){
    const button=document.createElement('button');button.type='button';
    const action=direction<0?'Monter':'Descendre';
    button.textContent=direction<0?'↑':'↓';
    button.title=action;button.setAttribute('aria-label',action+' '+name);
    button.onclick=()=>{
     const sibling=direction<0?row.previousElementSibling:row.nextElementSibling;
     if(sibling){sheets.insertBefore(direction<0?row:sibling,direction<0?sibling:row);rememberSheets();}
     button.focus();
    };
    row.append(button);
   }
   return row;
  }));
  carnet.hidden=!names.length;
 }
 async function switchLayout(name){
  if(scene.layout===name)return;
  const selector=document.getElementById('layouts');
  selector.value=name;await selector.onchange();
  if(scene.layout!==name)throw Error('Présentation introuvable : '+name);
 }
 pdf.onclick=async()=>{
  const names=[...sheets.querySelectorAll('input:checked')].map(input=>input.value);
  if(!names.length){check.textContent='Cochez au moins une feuille.';return;}
  const original=scene.layout,doc=activeId,pages=[];
  const originalView={...view},originalSelection=[...selected];
  const controls=[...form.querySelectorAll('button, input, select')];
  const state=controls.map(control=>control.disabled);
  controls.forEach(control=>{control.disabled=true;});
  ++revision;clearTimeout(previewTimer);
  const preventClose=event=>event.preventDefault();
  form.addEventListener('cancel',preventClose);
  try{
   for(const name of names){
    if(activeId!==doc)throw Error('Le dessin actif a changé.');
    check.textContent='Préparation de '+name+'…';
    await switchLayout(name);
    const settings=Paper116.presentation();
    try{
     Paper116.restorePresentation({width:scene.paper.widthMM,height:scene.paper.heightMM,scale:1,margin:0,dpi:96,scope:'sheet'});
     pages.push({...Paper116.renderVector(),name});
    }finally{Paper116.restorePresentation(settings);}
   }
   const result=await api.printPaper({sheets:pages,pdf:true});
   if(result?.path&&activeId===doc)rememberSheets();
   check.textContent=result?.path?'Carnet enregistré · '+pages.length+' page(s)':'Export annulé.';
  }catch(error){check.textContent=error.message;}
  finally{
   try{
    if(activeId===doc){
     await switchLayout(original);
     if(activeId===doc){
      Object.assign(view,originalView);
      selected.clear();for(const id of originalSelection)selected.add(id);
      requestRender();drawOverlay();
     }
    }
   }
   catch(error){check.textContent=error.message;}
   form.removeEventListener('cancel',preventClose);
   controls.forEach((control,i)=>{control.disabled=state[i];});
   if(activeId===doc&&form.open&&image.hidden){
    const message=check.textContent;updatePreview();
    if(!check.textContent)check.textContent=message;
   }
  }
 };
 let origin=null;
 function rememberOrigin(){
  origin={doc:activeId,layout:scene.layout,view:{...view},selection:[...selected]};
 }
 async function restoreOrigin(){
  const old=origin;origin=null;
  if(!old||activeId!==old.doc)return;
  try{
   await switchLayout(old.layout);
   if(activeId!==old.doc)return;
   Object.assign(view,old.view);
   selected.clear();for(const id of old.selection)selected.add(id);
   requestRender();drawOverlay();
  }catch(error){status(error.message);}
 }
 form.addEventListener('cancel',event=>{
  if(pdf.disabled)return;
  event.preventDefault();form.close('cancel');void restoreOrigin();
 });
 function endPick(keep) {
  const pick=picking;
  if(!pick)return;
  picking=null;
  pick.listeners.abort();
  pick.box.remove();
  if(activeId!==pick.doc || scene?.layout!=='Model')return;
  if(!keep){void restoreOrigin();return;}
  if(keep){frame=keep;markFrame('pick');}
  if(!editing){form.querySelector('#presentation-view').disabled=!modelView;form.querySelector('#presentation-all').disabled=false;}
  frameStatus.textContent=frame?'Zone encadrée':editing?'Cadrage actuel':'Modèle entier';
  form.returnValue='';
  form.showModal();updatePreview();
 }
 pickButton.onclick=async()=>{
  if(scene?.layout!=='Model'){
   form.close('pick');
   try{await switchLayout('Model');modelView=viewport();}
   catch(error){status(error.message);form.showModal();updatePreview();return;}
  }
  if(scene?.layout!=='Model')return;
  const box=document.createElement('div');
  box.style.cssText='position:fixed;pointer-events:none;z-index:99999;border:1px dashed #7ce2ff;background:#7ce2ff22';
  box.hidden=true;document.body.append(box);
  const listeners=new AbortController();
  const opts={capture:true,signal:listeners.signal};
  const pick=picking={doc:activeId,box,listeners,start:null};
  form.close('pick');
  status('Cliquez le premier coin de la zone à placer sur la feuille.');
  document.addEventListener('pointerdown',e=>{
   if(e.target!==overlay||e.button!==0)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(activeId!==pick.doc||scene?.layout!=='Model'){endPick();return;}
   const point=eventPoint(e);
   if(!pick.start){pick.start=world(point);status('Cliquez le coin opposé · Échap pour annuler.');return;}
   const other=world(point), a=pick.start;
   if(Math.abs(a[0]-other[0])<1e-8||Math.abs(a[1]-other[1])<1e-8)return;
   endPick([Math.min(a[0],other[0]),Math.min(a[1],other[1]),Math.max(a[0],other[0]),Math.max(a[1],other[1])]);
  },opts);
  document.addEventListener('pointermove',e=>{
   if(!pick.start||e.target!==overlay)return;
   const a=screen(pick.start), b=eventPoint(e), r=overlay.getBoundingClientRect();
   Object.assign(box.style,{left:r.left+Math.min(a[0],b[0])+'px',top:r.top+Math.min(a[1],b[1])+'px',width:Math.abs(a[0]-b[0])+'px',height:Math.abs(a[1]-b[1])+'px'});box.hidden=false;
  },opts);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();endPick();}},opts);
 };
 makeLayout.onclick=async()=>{
  if(!scene||busy||drawingSaveInFlight)return;
  rememberOrigin();editing=null;
  try{await switchLayout('Model');}catch(error){status(error.message);return;}
  form.querySelector('h2').textContent='Atelier de présentation';
  image.title='Glissez pour déplacer le plan sur la feuille';
  create.textContent='Créer dans une copie…';
  append.hidden=!tabs.find(t=>t.id===activeId)?.drawingPath;
  viewportChoice.hidden=true;
  fields.name.readOnly=false;fields.format.disabled=false;fields.orientation.disabled=false;
  fields.format.querySelector('option[value=custom]')?.remove();
  fields.format.value='A3';fields.orientation.value='landscape';fields.scale.value=50;
  modelView=scene.layout==='Model'?viewport():null;
  frame=modelFrame();
  if(neededScale()>50)fitScale();
  markFrame(frame?'all':null);
  frameStatus.textContent=frame?'Plan entier':'Encadrez une zone dans l’espace objet';
  form.querySelector('#presentation-view').disabled=!modelView;
  form.querySelector('#presentation-all').disabled=!modelView;
  form.querySelector('#presentation-fit').disabled=false;
  let index=1;
  while(scene.layouts.some(n=>n.toLowerCase()===('Feuille '+index).toLowerCase()))index++;
  fields.name.value='Feuille '+index;
  refreshSheets();form.returnValue='';form.showModal();updatePreview();
 };
 form.querySelector('form').addEventListener('submit',async event=>{
  event.preventDefault();
  if(!['create','append'].includes(event.submitter?.value)){form.close('cancel');await restoreOrigin();return;}
  if(create.disabled||Number(fields.scale.value)<neededScale())return;
  const options=presentationOptions(),name=options.name,doc=activeId;
  options.append=event.submitter.value==='append';
  form.close();
  const result=await saveDrawing(!options.viewport&&!options.append,false,null,options);
  if(!result?.verified||result.recovery||activeId!==doc){await restoreOrigin();return;}
  origin=null;
  await closeTab(doc);
  await openFile(result.path);
  const selector=document.getElementById('layouts');
  selector.value=name;await selector.onchange();
 });
 const primary=group('Présentation et sortie');primary.classList.add('print156-primary-controls');
 const page=group('Feuille'),scale=group('Impression'),appearance=group('Rendu papier'),output=group('Sortie');
 function field(host,id,label,width,type){const row=document.createElement('label');row.className='print156-field';const text=document.createElement('span');text.textContent=label;const source=q(id),input=source.cloneNode(true);input.id='print156-'+id;input.removeAttribute('style');if(type)input.type=type;input.style.width=width+'px';row.append(text,input);host.append(row);controls.set(id,input);input.addEventListener('change',()=>{source.value=input.value;source.checked=input.checked;source.dispatchEvent(new Event('input',{bubbles:true}));source.dispatchEvent(new Event('change',{bubbles:true}));persist();sync();});return input;}
 const icons={orient:'M4 7h15m-3-3 3 3-3 3M20 17H5m3-3-3 3 3 3',preview:'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm7 0a3 3 0 1 0 6 0 3 3 0 0 0-6 0',print:'M6 8V3h12v5M6 17H3V9h18v8h-3M6 14h12v7H6z',pdf:'M5 2h10l4 4v16H5zM15 2v5h4M8 12h8M8 16h6',settings:'M3 6h18M3 12h18M3 18h18M8 3v6M16 9v6M10 15v6',fit:'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'};
 function button(host,id,label,icon,action){const b=document.createElement('button');b.id='print156-'+id;b.type='button';b.title=label;b.setAttribute('aria-label',label);b.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+icons[icon]+'"/></svg><span>'+label+'</span>';b.onclick=async()=>{if(busy)return;try{await action();}finally{sync();}};host.append(b);return b;}
 const editViewport=button(primary,'edit-viewport','Modifier la fenêtre','fit',()=>{
  if(!scene?.viewports?.length||!scene.paper)return;
  rememberOrigin();editing={viewports:scene.viewports,paper:scene.paper};frame=null;append.hidden=true;markFrame(null);
  form.querySelector('h2').textContent='Modifier la fenêtre';
  form.querySelector('button[value=create]').textContent='Enregistrer la fenêtre';
  const [width,height]=paperSize(),long=Math.max(width,height),short=Math.min(width,height);
  const format=Object.keys(formats).find(key=>Math.abs(formats[key][0]-long)<0.5&&Math.abs(formats[key][1]-short)<0.5);
  fields.format.querySelector('option[value=custom]')?.remove();
  if(!format)fields.format.add(new Option(width+' × '+height+' mm','custom'));
  fields.format.value=format||'custom';fields.orientation.value=width<height?'portrait':'landscape';
  image.title='Aperçu de la présentation avec le cadrage choisi';
  fields.name.value=scene.layout;fields.name.readOnly=true;fields.format.disabled=true;fields.orientation.disabled=true;
  for(const id of ['view','all','fit'])form.querySelector('#presentation-'+id).disabled=true;
  refreshSheets();
  viewportChoice.hidden=editing.viewports.length<2;
  const windows=editing.viewports;
  viewportTarget.replaceChildren(...windows.map((v,i)=>{
   const location=windows.length===2&&windows[0].center[0]!==windows[1].center[0]?(v.center[0]<windows[1-i].center[0]?'à gauche':'à droite'):'';
   const label=['Fenêtre '+(i+1),location,v.locked?'verrouillée':'',v.rotated?'tournée':'',v.clipped?'découpée':'',v.editable?'':'lecture seule',v.handle].filter(Boolean).join(' · ');
   const option=new Option(label,String(i));option.disabled=!v.editable;return option;
  }));
  if(windows.length>1){viewportTarget.prepend(new Option('Choisir une fenêtre…',''));viewportTarget.value='';}
  viewportScale();frameStatus.textContent='Cadrage actuel';
  pickButton.disabled=false;pickButton.title='';
  form.returnValue='';form.showModal();updatePreview();
 });
 field(page,'format','Format',125);button(primary,'orient','Orientation','orient',()=>{q('orient').click();persist();});
 field(page,'width','Largeur mm',72);field(page,'height','Hauteur mm',72);
 field(scale,'scale','Échelle 1:',68).title='Échelle de sortie de la feuille : 1:1 conserve les dimensions papier et les échelles des fenêtres du DWG.';
 field(scale,'margin','Marges mm',64);field(scale,'scope','Cadrage',150);button(primary,'fit','Ajuster','fit',()=>{Paper116.fit();persist();});
 field(appearance,'dpi','Qualité',160);field(appearance,'colors','Couleurs harmonisées',16,'checkbox');
 button(appearance,'settings','Tous les réglages','settings',()=>Paper116.open());
 field(output,'profile','Préréglage',140);button(primary,'preview','Aperçu','preview',()=>Paper116.open());button(primary,'pdf','PDF','pdf',()=>{prepare();return q('pdf').onclick();}).classList.add('print156-primary');button(primary,'print','Imprimer','print',()=>{prepare();return q('print').onclick();});
 const info=document.createElement('span');info.className='print156-status';info.setAttribute('role','status');output.append(info);
 function prepare(){if(!active())return;const id=key();if(id===currentKey)return;if(currentKey===null)modelSettings=Paper116.presentation();currentKey=id;const value=saved[id];if(value){Paper116.restorePresentation(value);}else if(scene.paper){Paper116.restorePresentation({width:scene.paper.widthMM,height:scene.paper.heightMM,scale:1,margin:0,dpi:scene.paper.widthMM*scene.paper.heightMM*(150/25.4)**2>36000000?96:150,scope:'sheet',title129:''});}sync();}
 function persist(){if(!active())return;try{Paper116.config();saved[key()]=Paper116.presentation();const keys=Object.keys(saved);while(keys.length>40)delete saved[keys.shift()];localStorage.setItem('layoutPrint156',JSON.stringify(saved));Paper116.remember();}catch{}}
 function sync(){makeLayout.disabled=!scene||busy||drawingSaveInFlight;const on=active();tab.hidden=!on;if(on&&currentKey!==key())prepare();for(const [id,input]of controls){const source=q(id);if(input.tagName==='SELECT'&&input.innerHTML!==source.innerHTML)input.innerHTML=source.innerHTML;if(document.activeElement!==input)input.value=source.value;if(input.type==='checkbox')input.checked=source.checked;input.disabled=busy||source.disabled;}for(const b of panel.querySelectorAll('button'))b.disabled=busy;editViewport.disabled=busy||!scene?.viewports?.some(v=>v.editable);editViewport.title=scene?.viewports?.length&&scene.viewports.every(v=>v.locked)?'Toutes les fenêtres de cette feuille sont verrouillées.':'Modifier la fenêtre';info.textContent=q('info').textContent;info.title=info.textContent;if(!on){panel.hidden=true;if(tab.getAttribute('aria-selected')==='true')activateRibbon(previousTab);if(currentKey!==null&&modelSettings){Paper116.restorePresentation(modelSettings);modelSettings=null;}currentKey=null;}}
 tab.onclick=()=>{prepare();activateRibbon('print156');};
 let wasActive=false,lastDoc=null;function schedule(){if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;const on=active(),id=on?key():null;if(on&&(!wasActive||id!==lastDoc)){previousTab=document.querySelector('.ribbon-tabs [aria-selected="true"]')?.dataset.tab||'accueil';if(previousTab==='print156')previousTab='accueil';prepare();activateRibbon('print156');}wasActive=on;lastDoc=id;sync();});}
 const refreshBefore=refresh;refresh=function(...args){const r=refreshBefore.apply(this,args);schedule();return r;};
 dialog.addEventListener('change',()=>{persist();sync();});dialog.addEventListener('input',()=>sync());dialog.addEventListener('close',()=>{persist();sync();});new MutationObserver(()=>sync()).observe(q('info'),{childList:true,subtree:true});
 const switchBefore=switchTab;switchTab=function(...args){const r=switchBefore.apply(this,args);schedule();return r;};
 window.LayoutPrint156={prepare,sync};schedule();
 const atelier=document.createElement('link');atelier.rel='stylesheet';atelier.href='presentation-atelier.css';document.head.append(atelier);
 const style=document.createElement('style');style.textContent=`#ruban-print156:not([hidden]){color:#97dbe0;border-bottom:2px solid #69b9c5}#ribboncontent #ribbon-print156{gap:0;align-items:stretch;overflow-x:auto!important;overflow-y:hidden!important;scrollbar-width:thin!important}#ribbon-print156[hidden]{display:none!important}#ribbon-print156 .print156-group{flex:0 0 auto;display:flex;flex-direction:column;padding:3px 10px 1px;border-right:1px solid var(--border,#3c5361);gap:3px}#ribbon-print156 .print156-controls{display:grid;grid-auto-flow:column;grid-template-rows:repeat(2,30px);align-items:center;gap:4px 10px;flex:1}#ribbon-print156 small{text-align:center;color:var(--muted,#adbac4);font-size:10px}#ribbon-print156 .print156-field{display:flex;align-items:center;gap:6px;margin:0;font-size:11px;white-space:nowrap}#ribbon-print156 input,#ribbon-print156 select{box-sizing:border-box;min-height:26px!important;height:26px!important;padding:2px 5px;font-size:11px;max-width:160px;min-width:0}#ribbon-print156 input[type=checkbox]{width:16px!important;height:16px!important;min-height:16px!important;accent-color:#a9df80}#ribboncontent #ribbon-print156 button{height:28px!important;min-height:28px!important;min-width:0!important;width:auto!important;display:inline-flex!important;flex-direction:row!important;align-items:center;gap:6px;padding:3px 7px!important;font-size:11px;white-space:nowrap}#ribbon-print156 button svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.6;flex:0 0 18px}#ribbon-print156 button .tool-label{display:inline!important}#ribbon-print156 .print156-primary{border-color:#7ba759;color:#bce691}#ribbon-print156 .print156-status{max-width:160px;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#ribbon-print156 .numeric-stepper{height:26px!important;min-height:26px!important;max-height:26px!important;width:auto!important;flex:0 0 auto;gap:0}#ribbon-print156 .numeric-stepper-buttons{width:18px!important;flex-basis:18px!important;height:26px!important}#ribboncontent #ribbon-print156 .numeric-stepper-buttons>button{height:13px!important;min-height:0!important;max-height:13px!important;width:18px!important;padding:0!important;font-size:10px!important;line-height:11px!important;display:block!important}#ribboncontent #ribbon-print156::-webkit-scrollbar{display:block!important;height:4px!important}`;document.head.append(style);
})();

document.head.insertAdjacentHTML('beforeend', `<style>
#ribbon #ribbon-print156 .print156-primary-controls { display:flex; align-items:flex-start; gap:3px; }
#ribbon #ribbon-print156 .print156-primary-controls > button {
 display:grid!important; grid-template:18px 16px / 1fr; justify-items:center; align-content:start;
 width:76px!important; height:54px!important; min-height:54px!important; padding:5px 2px!important; gap:4px;
}
#ribbon #ribbon-print156 .print156-primary-controls > button > svg { width:18px; height:18px; }
</style>`);
