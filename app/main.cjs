const {app,BrowserWindow,ipcMain,dialog,webUtils,Menu,shell}=require('electron');
const {spawn}=require('child_process');
const fs=require('fs');const path=require('path');const readline=require('readline');const zlib=require('zlib');
let win,worker,seq=0,pending=new Map(),sources=new Map(),newDrawingSources=new Set();
app.setName('ALCIDE');
if(process.platform==='win32')app.setAppUserModelId('NicolasScherer.ALCIDE');
app.commandLine.appendSwitch('lang','fr');
// Keep the historical profile path to retain shortcuts and preferences after renaming.
app.setPath('userData',app.commandLine.getSwitchValue('user-data-dir')||path.join(app.getPath('appData'),'DWG-Alcide'));
const detachedSessionArgument=process.argv.find(a=>a.startsWith('--alcide-detached-session='));let detachedInitial=null,detachedTransferFile=null;
if(detachedSessionArgument){detachedTransferFile=path.resolve(detachedSessionArgument.split('=').slice(1).join('='));const allowed=path.join(app.getPath('temp'),'ALCIDE-detached')+path.sep;if(!detachedTransferFile.startsWith(allowed))throw Error('Session détachée invalide.');detachedInitial=JSON.parse(fs.readFileSync(detachedTransferFile,'utf8'));app.setPath('userData',path.join(path.dirname(detachedTransferFile),'profile'));}
const libraryStorage163=require('./library-folder163.cjs')({app,ipcMain,dialog,BrowserWindow,shell});
const recoveryHistory=require('./recovery09-main.cjs')({app,ipcMain,sources});
const recentPath=path.join(app.commandLine.getSwitchValue('user-data-dir')||path.join(app.getPath('appData'),'DWG-Alcide'),'recent-files.json');
function recentFiles(){try{const entries=JSON.parse(fs.readFileSync(recentPath,'utf8'));return Array.isArray(entries)?entries.filter(e=>typeof e.path==='string'&&/\.(dwg|dxf|alcide|pdf)$/i.test(e.path)).slice(0,20):[];}catch{return [];}}
function storeRecent(entries){fs.mkdirSync(path.dirname(recentPath),{recursive:true});const temp=recentPath+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify(entries,null,2),'utf8');fs.renameSync(temp,recentPath);return entries;}
const dialogSettingsPath=path.join(path.dirname(recentPath),'file-dialog-settings.json');
function internalDialogFolder(folder){const value=path.resolve(folder).toLowerCase(),roots=[app.getPath('userData'),path.join(process.env.LOCALAPPDATA||app.getPath('temp'),'DWG-Alcide')];return roots.some(root=>value===path.resolve(root).toLowerCase()||value.startsWith(path.resolve(root).toLowerCase()+path.sep));}
function cleanSuggestedName(file){const ext=path.extname(file);let name=path.basename(file,ext);name=name.replace(/(?: - objets libres - [a-f0-9]{8})+(?=-Alcide$|$)/gi,'');return (name||'Dessin sans titre')+ext;}
function lastDialogFolder(){try{const value=JSON.parse(fs.readFileSync(dialogSettingsPath,'utf8')).lastFolder;return typeof value==='string'&&path.isAbsolute(value)&&!internalDialogFolder(value)&&fs.existsSync(value)?value:null;}catch{return null;}}
function rememberDialogFolder(file){try{const folder=path.dirname(path.resolve(file));if(internalDialogFolder(folder))return;fs.mkdirSync(path.dirname(dialogSettingsPath),{recursive:true});const temp=dialogSettingsPath+'.'+process.pid+'.tmp';fs.writeFileSync(temp,JSON.stringify({lastFolder:folder}),'utf8');fs.renameSync(temp,dialogSettingsPath);}catch(error){console.warn('Dossier récent non mémorisé :',error.message);}}
function dialogSavePath(suggested){const folder=lastDialogFolder();return path.join(folder||app.getPath('desktop'),cleanSuggestedName(suggested));}
ipcMain.handle('recent-files',()=>recentFiles());
ipcMain.handle('remember-recent',(_,file)=>{if(typeof file!=='string'||!/\.(dwg|dxf|alcide|pdf)$/i.test(file))return recentFiles();const normalized=path.resolve(file);if(normalized.toLowerCase().startsWith((path.join(app.getPath('userData'),'pdf-imports')+path.sep).toLowerCase()))return recentFiles();rememberDialogFolder(normalized);return storeRecent([{path:normalized,openedAt:new Date().toISOString()},...recentFiles().filter(e=>e.path.toLowerCase()!==normalized.toLowerCase())].slice(0,20));});
ipcMain.handle('clear-recent',()=>storeRecent([]));
// File associations always route to the primary window; explicitly detached tabs remain independent.
const ownsInstance=!!detachedInitial||app.requestSingleInstanceLock();
let rendererReady=false,externalFiles=[];
function deliverExternalFiles(){if(!rendererReady||!win||win.isDestroyed())return;for(const file of externalFiles.splice(0))win.webContents.send('initial-file',file);}
function acceptExternalFiles(argv,cwd=process.cwd()){for(const value of argv){if(typeof value==='string'&&!value.startsWith('--')&&/\.(dwg|dxf|alcide|pdf)$/i.test(value)){const file=path.resolve(cwd,value);if(!externalFiles.includes(file))externalFiles.push(file);}}deliverExternalFiles();}
if(!ownsInstance){app.whenReady().then(()=>{if(process.argv.some(a=>a.startsWith('--expected-build=')))dialog.showErrorBox('ALCIDE est déjà ouvert','Une instance ALCIDE est déjà active. Enregistrez vos dessins puis fermez toutes les fenêtres ALCIDE avant de lancer la version installée.');app.quit();});}
else if(!detachedInitial){app.on('second-instance',(_,argv,cwd)=>{acceptExternalFiles(argv,cwd);if(win){if(win.isMinimized())win.restore();win.show();win.focus();}});app.on('open-file',(event,file)=>{event.preventDefault();acceptExternalFiles([file]);});}
ipcMain.on('detached-bootstrap',(event)=>{event.returnValue=detachedInitial?.preferences||null;});

let workerFailure=null,workerStderr='';
function engineDiagnostic(event,detail){try{const dir=path.join(app.getPath('userData'),'diagnostics');fs.mkdirSync(dir,{recursive:true});fs.appendFileSync(path.join(dir,'engine-startup.log'),JSON.stringify({at:new Date().toISOString(),version:app.getVersion(),event,detail})+'\n');}catch{}}
async function openCompatibilityDiagnostic(){const dir=path.join(app.getPath('userData'),'diagnostics');fs.mkdirSync(dir,{recursive:true});engineDiagnostic('manual-check',{engineRunning:!!worker&&!workerFailure&&worker.exitCode===null,error:workerFailure?.message||null});return shell.openPath(path.join(dir,'engine-startup.log'));}
ipcMain.handle('compatibility-diagnostic',()=>openCompatibilityDiagnostic());
function startWorker(){
 const exe=path.join(__dirname,'engine','alcide-engine.exe'),args=[];
 workerFailure=null;workerStderr='';engineDiagnostic('start',{engine:exe,exists:fs.existsSync(exe),platform:process.platform,arch:process.arch});const child=spawn(exe,args,{windowsHide:true,stdio:['pipe','pipe','pipe']});worker=child;
 // Events from a previous engine process must never reject requests sent to its replacement.
 const current=()=>worker===child;
 readline.createInterface({input:child.stdout}).on('line',line=>{if(!current())return;try{const msg=JSON.parse(line);if(msg.event){if(msg.docId)extendOpenTimers(msg.docId);win?.webContents.send('load-progress',msg);return;}const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(new Error(msg.error)):p.resolve(msg.result);}}catch(e){console.error(e);}});
 child.stderr.on('data',d=>{if(!current())return;const text=d.toString().slice(0,2000);workerStderr=(workerStderr+text).slice(-6000);engineDiagnostic('stderr',text);console.error(text);});
 child.stdin.on('error',error=>{if(!current())return;workerFailure=error;engineDiagnostic('stdin-error',{message:error.message,code:error.code});fail(error);});child.on('error',error=>{if(!current())return;workerFailure=new Error('Le moteur de dessin ne peut pas démarrer : '+error.message+' · Composant : '+exe);engineDiagnostic('launch-error',{message:error.message,code:error.code,engine:exe});fail(workerFailure);});child.on('exit',(code,signal)=>{if(!current())return;workerFailure=new Error('Le moteur de dessin s’est arrêté (code '+code+'). '+(workerStderr.trim()||'Consultez le diagnostic de compatibilité dans Aide.'));engineDiagnostic('exit',{code,signal});fail(workerFailure);if(!appQuitting)engineStatus('stopped','Le moteur de dessin s’est arrêté. Il redémarrera automatiquement à la prochaine action ; vos modifications non enregistrées sont conservées.');});
}
function fail(e){for(const p of pending.values()){clearTimeout(p.timer);p.reject(e);}pending.clear();}
const engineAlive=()=>!!worker&&!workerFailure&&worker.exitCode===null&&worker.signalCode===null&&!!worker.stdin?.writable;
function engineStatus(state,message){try{if(win&&!win.isDestroyed())win.webContents.send('engine-status',{state,message});}catch{}}
// Automatic engine restart: the drawing edits live in the window, the engine only holds
// the base documents. Reopening those bases restores every pending (unsaved) modification.
let engineRestart=null,engineRestarts=[],appQuitting=false;
function ensureEngine(){
 if(engineAlive())return Promise.resolve();
 if(engineRestart)return engineRestart;
 if(appQuitting)return Promise.reject(new Error('ALCIDE se ferme.'));
 const now=Date.now();engineRestarts=engineRestarts.filter(t=>now-t<120000);
 if(engineRestarts.length>=3)return Promise.reject(new Error('Le moteur de dessin s’arrête à répétition. Enregistrez une copie si possible, puis relancez ALCIDE. '+(workerFailure?.message||'')));
 engineRestarts.push(now);const reason=workerFailure?.message||'';
 engineRestart=(async()=>{
  engineDiagnostic('auto-restart',{reason,documents:sources.size});
  engineStatus('restarting','Le moteur de dessin s’est arrêté. Redémarrage automatique… Vos modifications non enregistrées sont conservées dans la fenêtre.');
  startWorker();const failed=[];
  for(const [docId,file] of [...sources]){try{await rawRequest({cmd:'open',path:file,docId},openTimeout(file),docId);}catch(error){failed.push(path.basename(file)+' : '+error.message);}}
  if(!engineAlive())throw workerFailure||new Error('Le moteur de dessin n’a pas pu redémarrer.');
  engineStatus(failed.length?'partial':'restarted',failed.length?'Moteur de dessin redémarré, mais certains dessins n’ont pas pu être rechargés : '+failed.join(' · ')+'. Vos modifications restent dans la fenêtre ; utilisez Enregistrer sous ou la récupération automatique.':'Moteur de dessin redémarré automatiquement. Les dessins ouverts ont été rechargés ; vos modifications non enregistrées sont conservées.');
 })().catch(error=>{engineStatus('failed','Le moteur de dessin n’a pas pu redémarrer : '+error.message+' Vos modifications restent dans la fenêtre et dans la récupération automatique. Relancez ALCIDE.');throw error;}).finally(()=>{engineRestart=null;});
 return engineRestart;
}
// Opening time grows with the file: 3 min base + 6 s per MB (30 min max); progress events re-arm it.
function openTimeout(file){let size=0;try{size=fs.statSync(file).size;}catch{}return Math.min(1800000,180000+Math.ceil(size/1e6)*6000);}
function extendOpenTimers(docId){for(const [id,p] of pending)if(p.docId===docId&&p.timeoutMs){clearTimeout(p.timer);p.timer=setTimeout(p.expire,p.timeoutMs);}}
function rawRequest(cmd,timeoutMs,docId){if(workerFailure)return Promise.reject(workerFailure);if(!worker?.stdin?.writable)return Promise.reject(new Error('Moteur de dessin indisponible. Consultez Aide → Diagnostic de compatibilité.'));return new Promise((resolve,reject)=>{const id=++seq;const delay=timeoutMs||(['export','decompose-all','begin-block-edit','finish-block-edit','pdf-import'].includes(cmd.cmd)?600000:180000);const expire=()=>{pending.delete(id);reject(new Error('Le traitement du dessin dépasse le délai prévu.'));};const timer=setTimeout(expire,delay);pending.set(id,{resolve,reject,timer,expire,docId:docId||null,timeoutMs:timeoutMs?delay:0});worker.stdin.write(JSON.stringify({...cmd,id})+'\n');});}
function request(cmd,timeoutMs,docId){return ensureEngine().then(()=>rawRequest(cmd,timeoutMs,docId));}
function validateFile(p,exts){if(typeof p!=='string'||!exts.includes(path.extname(p).toLowerCase())||!fs.statSync(p).isFile())throw new Error('Fichier non pris en charge.');return path.resolve(p);}
let releaseStatus150=null;
ipcMain.handle('release-info150',async(event,deep)=>{if(event.sender!==win?.webContents)throw Error('Fenêtre non autorisée.');const checked=deep===true?await require('./release-integrity150.cjs').verify(__dirname,app.getVersion(),{deep:true}):releaseStatus150;return {...checked,executable:process.execPath,application:app.getAppPath()};});
app.whenReady().then(async()=>{
 if(!ownsInstance)return;
 releaseStatus150=await require('./release-integrity150.cjs').verify(__dirname,app.getVersion());
 const expected=process.argv.find(a=>a.startsWith('--expected-build='))?.slice(17);
 if(expected&&expected!==releaseStatus150.buildId){releaseStatus150.ok=false;releaseStatus150.errors.push('Le raccourci attend une autre compilation.');}
 if(!releaseStatus150.ok){dialog.showErrorBox('Installation ALCIDE incomplète','Cette installation mélange des fichiers de versions différentes ou contient un fichier manquant. Réinstallez ALCIDE depuis son installeur officiel.\n\n'+releaseStatus150.errors.slice(0,8).join('\n'));app.quit();return;}
 startWorker();
 const action=name=>()=>win?.webContents.send('menu-action',name);
 Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'&Fichier',submenu:[{label:'&Nouveau dessin',accelerator:'Ctrl+N',click:action('new')},{label:'&Ouvrir…',accelerator:'Ctrl+O',click:action('open')},{type:'separator'},{label:'Préparer les fonds Allplan depuis un dossier…',click:generateAllplanFolder},{label:'Importer un PDF vectoriel…',click:action('importpdf')},{label:'&Enregistrer',accelerator:'Ctrl+S',click:action('save')},{label:'Enregistrer &sous…',accelerator:'Ctrl+Shift+S',click:action('saveas')},{label:'Enregistrer un projet ALCIDE…',click:action('saveproject')},{label:'Exporter en DXF…',accelerator:'Ctrl+E',click:action('export')},{label:'Charger un LISP…',click:action('lisp')},{type:'separator'},{label:'Fermer le dessin',accelerator:'Ctrl+W',click:action('close')},{label:'Quitter',accelerator:'Alt+F4',click:()=>win?.close()}]},{label:'&Édition',submenu:[{label:'Annuler',click:action('undo')},{label:'Rétablir',click:action('redo')},{type:'separator'},{label:'Paramètres…',click:action('settings')},{label:'Raccourcis clavier…',click:action('shortcuts')}]},{label:'&Aide',submenu:[{label:'Aide et version…',accelerator:'F1',click:action('help')},{label:'Mises à jour…',click:action('updates')}]}]));
 const screen=require('electron').screen,initialArea=screen.getPrimaryDisplay().workArea;
 win=new BrowserWindow({width:Math.min(1440,initialArea.width),height:Math.min(940,initialArea.height),minWidth:Math.min(640,initialArea.width),minHeight:Math.min(520,initialArea.height),title:'ALCIDE',icon:path.join(__dirname,'app-icon.ico'),backgroundColor:'#111820',autoHideMenuBar:false,webPreferences:{backgroundThrottling:false,preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 function updateWindowMinimum(){if(win?.isDestroyed())return;const area=screen.getDisplayMatching(win.getBounds()).workArea;win.setMinimumSize(Math.min(640,area.width),Math.min(520,area.height));}
 win.on('moved',updateWindowMinimum);screen.on('display-metrics-changed',updateWindowMinimum);win.on('closed',()=>screen.removeListener('display-metrics-changed',updateWindowMinimum));
 if(!detachedInitial)win.maximize();
 win.setMenuBarVisibility(false);
 if(detachedInitial)win.once('ready-to-show',()=>{if(!win?.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();}});
 if(detachedInitial?.position){const pt=detachedInitial.position,area=require('electron').screen.getDisplayNearestPoint({x:Math.round(pt.x),y:Math.round(pt.y)}).workArea;win.setPosition(Math.max(area.x,Math.min(Math.round(pt.x)-100,area.x+area.width-400)),Math.max(area.y,Math.min(Math.round(pt.y)-30,area.y+area.height-200)));}
 let altUsed=false,lastAltToggle=0;
 const toggleMenu=()=>{const now=Date.now();if(now-lastAltToggle<150)return;lastAltToggle=now;win.setMenuBarVisibility(!win.isMenuBarVisible());};
 ipcMain.on('menu-alt-used',event=>{if(event.sender===win.webContents)altUsed=true;});
 ipcMain.on('toggle-menu',event=>{if(event.sender===win.webContents)toggleMenu();});
 win.webContents.on('before-input-event',(event,input)=>{if(input.key==='Alt'){if(input.type==='keyDown'&&!input.isAutoRepeat)altUsed=false;if(input.type==='keyUp'&&!altUsed){event.preventDefault();toggleMenu();}}else if(input.alt&&input.type==='keyDown'){altUsed=true;win.setMenuBarVisibility(true);}});
 win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
 win.webContents.on('will-navigate',(e,url)=>{if(url!==win.webContents.getURL())e.preventDefault();});
 await require('./release-integrity150.cjs').prepareSession(win.webContents.session,app.getPath('userData'),releaseStatus150.buildId);
 win.loadFile(path.join(__dirname,'index.html'),{query:{build:releaseStatus150.buildId}});
 const savingWindow=win;
 savingWindow.on('close',event=>{
  if(!savingWindows.has(savingWindow.webContents))return;
  event.preventDefault();
  savingWindow.webContents.send('wait-for-drawing-save');
 });
 win.webContents.on('did-finish-load',()=>{if(detachedInitial){win.webContents.send('detached-session',detachedInitial);return;}rendererReady=true;acceptExternalFiles(process.argv);});
});
async function createAllplanOutputFolder(folder, axis, date = new Date()) {
 const pad = n => String(n).padStart(2, '0');
 const day = [date.getFullYear(), pad(date.getMonth()+1), pad(date.getDate())].join('-');
 const time = pad(date.getHours())+'h'+pad(date.getMinutes());
 const orientation = axis ? 'Axe '+axis : 'Orientation originale';
 const base = path.join(folder, 'Fonds Allplan - '+orientation+' - '+day+' '+time);
 for (let number=1; ; number++) {
  const candidate = number===1 ? base : base+' ('+number+')';
  try {
   await fs.promises.mkdir(candidate);
   return candidate;
  } catch (error) {
   if (error.code!=='EEXIST') throw error;
  }
 }
}
async function compareAllplanFiles(docId) {
 let folder=sources.has(docId)?path.dirname(sources.get(docId)):lastDialogFolder();
 async function pick(title,extension){
  const result=await dialog.showOpenDialog(win,{title,defaultPath:folder,filters:[{name:extension.toUpperCase(),extensions:[extension]}],properties:['openFile']});
  if(result.canceled)return null;
  return result.filePaths[0];
 }
 const arch=await pick('Choisir le DWG du RDC architecte','dwg');
 if(!arch)return;
 folder=path.dirname(arch);
 const steel=await pick('Choisir le DWG d’implantation charpente','dwg');
 if(!steel)return;
 folder=path.dirname(steel);
 const ifc=await pick('Choisir l’IFC charpente · Annuler pour continuer sans IFC','ifc');
 win.setProgressBar(2);
 const payload={arch,steel,ifc};
 const preview=await request({cmd:'allplan-compare-preview',...payload},600000);
 try {
  win.setProgressBar(-1);
  const rows=preview.gaps.map(([name,value])=>name+'  '+(value>0?'+':'')+value.toLocaleString('fr-FR')+' mm');
  const plateDetails=preview.plates?preview.plates+' contours IFC · '+preview.anchors+' correspondances avec IMP01 ou le DWG choisi.':preview.plateEntities?preview.plateEntities+' objets sur le calque de platines source.':'Aucune platine identifiée. Ajoutez l’IFC ou utilisez un DWG avec un calque de platines.';
  const anchorDetails=Object.entries(preview.anchorCounts||{}).map(([count,plates])=>
   count==='0' ? plates+' platine(s) sans tige identifiée' : plates+' platine(s) avec '+count+' tige(s) IFC');
  const review=await dialog.showMessageBox(win,{type:'question',message:'Écarts des axes après recalage',detail:'Rotation appliquée : '+preview.rotation.toLocaleString('fr-FR')+'°\n'+rows.join('  ·  ')+'\n\n'+plateDetails+(anchorDetails.length?'\n'+anchorDetails.join(' · ')+'\nPositions et diamètres issus de l’IFC, à vérifier sur le plan du charpentier.':''),buttons:['Exporter le DWG…','Annuler'],defaultId:1,cancelId:1,noLink:true});
  if(review.response!==0)return;
  const result=await dialog.showSaveDialog(win,{title:'Enregistrer le fond archi et charpente',defaultPath:path.join(path.dirname(arch),'RDC - Archi et charpente.dwg'),filters:[{name:'DWG',extensions:['dwg']}],properties:['showOverwriteConfirmation']});
  if(result.canceled)return;
  const target=path.extname(result.filePath)?result.filePath:result.filePath+'.dwg';
  if(path.extname(target).toLowerCase()!=='.dwg')throw Error('Choisissez un fichier DWG.');
  let expectedTargetHash=null;
  try {expectedTargetHash=await drawingDiskHash(target);}
  catch(error) {if(error.code!=='ENOENT')throw error;}
  win.setProgressBar(2);
  const published=await request({cmd:'allplan-compare-export',previewToken:preview.previewToken,target,expectedTargetHash},600000);
  if(published.recovery){
   await dialog.showMessageBox(win,{type:'warning',message:'Le DWG de destination est conservé',detail:'Copie de secours : '+published.path});
  }
  shell.showItemInFolder(published.path);
 } finally {
  await request({cmd:'allplan-compare-discard',previewToken:preview.previewToken},10000).catch(()=>{});
 }
}
function allplanAccessErrorMessage(error, reading = false, sourceFiles = []) {
 const message=error.message;
 // Engine replies carry the Python exception text without an error code.
 if (['EACCES','EPERM'].includes(error.code) ||
     /^(?:EACCES\b|EPERM\b|\[Errno 13\]|\[WinError 5\])/i.test(message)) {
  const errorPath=error.path || message;
  const normalized=errorPath.replaceAll('\\','/').toLowerCase();
  if (reading || sourceFiles.some(file=>normalized.includes(file.replaceAll('\\','/').toLowerCase()))) {
   return 'Impossible de lire le dossier ou le DWG source';
  }
  return 'Impossible d’écrire dans ce dossier';
 }
 return message;
}
let generatingFunds = false;
async function generateAllplanFolder(docId) {
 if (generatingFunds) return;
 generatingFunds = true;
 let accessContext=null;
 let sourceFiles=[];
 try {
  const mode=await dialog.showMessageBox(win,{type:'question',message:'Nettoyeur de fond de plans',buttons:['Nettoyer un dossier','Nettoyer un seul DWG…','Comparer archi et charpente','Annuler'],defaultId:0,cancelId:3,noLink:true});
  if(mode.response===3)return;
  if(mode.response===2){await compareAllplanFiles(docId);return;}
  const single=mode.response===1;

  const currentPath=drawingDiskVersions.get(docId)?.path || sources.get(docId);
  const currentFolder=currentPath && path.dirname(currentPath);
  const defaultPath=currentFolder && !internalDialogFolder(currentFolder)
   ? currentFolder : lastDialogFolder()||app.getPath('desktop');
  const pick = await dialog.showOpenDialog(win, single
   ? {title:'Choisir le DWG architecte',defaultPath,properties:['openFile'],filters:[{name:'Dessin DWG',extensions:['dwg']}]}
   : {title:'Choisir le dossier des DWG architecte',defaultPath,properties:['openDirectory']});
  if (pick.canceled) return;
  accessContext='read';
  if (single) {
   const source=validateFile(pick.filePaths[0],['.dwg']);
   const choice=await dialog.showMessageBox(win,{type:'question',message:'Orientation du fond',buttons:['Orientation d’origine','Mur principal sur X','Mur principal sur Y','Annuler'],defaultId:0,cancelId:3,noLink:true});
   if(choice.response===3)return;
   const {dir,name,base}=path.parse(source);
   const target=path.join(dir,name+' - nettoyé.dwg');
   accessContext='write';
   sourceFiles=[source];
   try {
    await fs.promises.lstat(target);
    throw Error('Une copie nettoyée existe déjà : '+target);
   } catch(error) {if(error.code!=='ENOENT')throw error;}
   win.setProgressBar(2);
   win.webContents.send('allplan-folder-progress',{done:0,total:1,current:base});
   await request({cmd:'allplan-fond',path:source,target,axis:[null,'X','Y'][choice.response]},600000);
   win.webContents.send('allplan-folder-progress',{done:1,total:1,current:'Traitement terminé'});
   await dialog.showMessageBox(win,{message:'Fond nettoyé',detail:target});
   shell.showItemInFolder(target);
   return;
  }
  const folder = pick.filePaths[0];
  const files = (await fs.promises.readdir(folder,{withFileTypes:true})).filter(e=>e.isFile() && /\.dwg$/i.test(e.name)).sort((a,b)=>a.name.localeCompare(b.name));
  if (!files.length) {await dialog.showMessageBox(win,{message:'Ce dossier ne contient aucun DWG.'});return;}
  const choice = await dialog.showMessageBox(win,{type:'question',message:'Orientation des fonds et des impacts',detail:'La longueur du bâtiment au niveau le plus bas sert de référence à tous les étages reconnus.',buttons:['Orientation d’origine','Mur principal sur X','Mur principal sur Y','Annuler'],defaultId:0,cancelId:3,noLink:true});
  if (choice.response === 3) return;
  const axis = [null,'X','Y'][choice.response];
  function levelOf(name) {
   const stem = path.parse(name).name.toUpperCase().trim();
   if (/(?:^|[ _-])RDC(?=$|[ _(-])/.test(stem)) return 0;
   const match = /(?:^|[ _-])(?:E|R\+)([1-9]\d*)(?=$|[ _(-])/.exec(stem);
   return match ? Number(match[1]) : null;
  }
  const levels = files.filter(f=>levelOf(f.name)!==null).sort((a,b)=>levelOf(a.name)-levelOf(b.name));
  const showProgress = (done, current) => {
   if (win.isDestroyed()) return;
   win.setProgressBar(done / files.length);
   win.webContents.send('allplan-folder-progress', {done,total:files.length,current});
  };
  showProgress(0, axis && levels.length ? 'Analyse de l’orientation du plan de référence…' : 'Préparation du dossier de sortie…');
  const reference = axis && levels.length ? await request({cmd:'allplan-orientation',path:path.join(folder,levels[0].name)},600000) : null;
  accessContext='write';
  const dest = await createAllplanOutputFolder(folder,axis);
  const errors = [];
  for (const [i,file] of files.entries()) {
   showProgress(i, file.name);
   const level = levelOf(file.name);
   const above = level === null ? [] : files.filter(f=>levelOf(f.name)===level+1);
   if (level===null && /(?:façades?|facades?|[ée]l[ée]vations?|coupes?|topo|plan de masse)/i.test(file.name)) {errors.push(file.name+' — Vue annexe.');continue;}
   const source=path.join(folder,file.name);
   const upper=above.length===1 ? path.join(folder,above[0].name) : null;
   try {await request({cmd:'allplan-fond',axis,reference:level===null?null:reference,path:source,upper,target:path.join(dest,file.name)},600000);}
   catch (error) {errors.push(file.name+' — '+allplanAccessErrorMessage(error,false,upper?[source,upper]:[source]));}
  }
  showProgress(files.length, 'Traitement terminé');
  await dialog.showMessageBox(win,{message:(files.length-errors.length)+' fond(s) généré(s) sur '+files.length,detail:[dest,...errors].join('\n')});
  if (errors.length < files.length) await shell.openPath(dest);
 } catch(error) {await dialog.showMessageBox(win,{type:'error',message:accessContext ? allplanAccessErrorMessage(error,accessContext==='read',sourceFiles) : error.message});}
 finally {
  generatingFunds=false;
  if (win && !win.isDestroyed()) {
   win.setProgressBar(-1);
   win.webContents.send('allplan-folder-progress', null);
  }
 }
}
ipcMain.handle('generate-allplan-folder', (event, docId) => {
 if (event.sender === win?.webContents) return generateAllplanFolder(docId);
});
ipcMain.handle('choose-open',async()=>{const r=await dialog.showOpenDialog(win,{title:'Ouvrir un dessin',buttonLabel:'Ouvrir',defaultPath:lastDialogFolder()||app.getPath('documents'),filters:[{name:'Plans DWG / DXF / PDF vectoriels / projets Alcide',extensions:['dwg','dxf','pdf','alcide']}],properties:['openFile']});if(r.canceled)return null;rememberDialogFolder(r.filePaths[0]);return r.filePaths[0];});
ipcMain.handle('choose-pdf',async()=>{const r=await dialog.showOpenDialog(win,{title:'Importer un PDF vectoriel',defaultPath:lastDialogFolder()||app.getPath('desktop'),filters:[{name:'Plans PDF',extensions:['pdf']}],properties:['openFile']});if(r.canceled)return null;rememberDialogFolder(r.filePaths[0]);return r.filePaths[0];});
ipcMain.handle('pdf-info',(_,file)=>request({cmd:'pdf-info',path:validateFile(file,['.pdf'])}));
ipcMain.handle('pdf-preview',(_,file,page)=>request({cmd:'pdf-preview',path:validateFile(file,['.pdf']),page}));
ipcMain.handle('pdf-import',async(_,data)=>{const source=validateFile(data.path,['.pdf']),dir=path.join(app.getPath('userData'),'pdf-imports',require('crypto').randomUUID()),name=cleanSuggestedName(source).replace(/\.pdf$/i,'')+' - page '+(Number(data.page)+1)+'.dxf',target=path.join(dir,name);const result=await request({cmd:'pdf-import',path:source,target,page:data.page,scale:data.scale,unit:data.unit,includeHidden:data.includeHidden});rememberDialogFolder(source);return {...result,source};});
async function readScene(r){if(!r.sceneFile)return r;const t=performance.now();const data=await fs.promises.readFile(r.sceneFile);return {sceneGzip:data.toString('base64'),cacheHit:r.cacheHit,docId:r.docId,openSeconds:r.openSeconds,loadTimings:r.loadTimings,transferSeconds:(performance.now()-t)/1000};}
ipcMain.handle('open-drawing',async(_,p,docId)=>{p=validateFile(p,['.dwg','.dxf']);const hash=await drawingDiskHash(p);const r=await request({cmd:'open',path:p,docId},openTimeout(p),docId);sources.set(docId,p);drawingDiskVersions.set(docId,{path:p,hash});if(path.extname(p).toLowerCase()==='.dwg')setTimeout(()=>{if(sources.get(docId)===p&&!pending.size)request({cmd:'warm-save-source',docId}).catch(()=>{});},2000).unref();return readScene(r);});
ipcMain.handle('viewport-preview',(_,data)=>request({...data,cmd:'viewport-preview'}));
ipcMain.handle('layout',async(_,layout,docId)=>readScene(await request({cmd:'layout',layout,docId})));
ipcMain.handle('close-drawing',async(_,docId)=>{const result=await request({cmd:'close',docId});baselineLifecycle.release(sources.get(docId));sources.delete(docId);frozenSaveSources.delete(docId);savedDrawingStats122.delete(docId);drawingDiskVersions.delete(docId);return result;});
ipcMain.handle('dimension-preview',async(_,docId,requests)=>{const result=await request({cmd:'dimension-preview',docId,requests});return {dimensionGzip:zlib.gzipSync(JSON.stringify(result),{level:1}).toString('base64')};});
ipcMain.handle('cad196',(event,docId,payload)=>{if(event.sender!==win?.webContents)throw Error('Fenêtre non autorisée.');return request({...(payload||{}),cmd:'cad196',docId});});
ipcMain.handle('cad196-save-dialog',async(_,data)=>{const dxf=data?.format==='dxf';const r=await dialog.showSaveDialog(win,{title:data?.title||'Écrire le bloc dans un fichier (WBLOC)',buttonLabel:'Enregistrer',defaultPath:path.join(lastDialogFolder()||app.getPath('desktop'),(String(data?.name||'Bloc').replace(/[<>:"/\\|?*]/g,'_')||'Bloc')+(dxf?'.dxf':'.dwg')),filters:[{name:'Dessin DWG 2018',extensions:['dwg']},{name:'Dessin DXF',extensions:['dxf']}]});return r.canceled?null:r.filePath;});
ipcMain.handle('hatch-preview',(_,docId,requests)=>request({cmd:'hatch-preview',docId,requests}));
ipcMain.handle('text-preview',(_,docId,requests)=>request({cmd:'text-preview',docId,requests}));
ipcMain.handle('fonts',()=>request({cmd:'fonts'}));
ipcMain.handle('cache-info',()=>request({cmd:'cache-info'}));
// 1.0.94 · ODA File Converter : détection à chaque demande, page officielle, installation en un clic.
const odaSetup194=require('./oda-installer194.cjs');let odaInstalling194=null;
ipcMain.handle('oda-status194',()=>request({cmd:'oda-status'}));
ipcMain.handle('oda-open-page194',()=>shell.openExternal(odaSetup194.PAGE));
ipcMain.handle('oda-install194',async event=>{
 if(odaInstalling194)return odaInstalling194;
 const sender=event.sender,send=p=>{try{if(!sender.isDestroyed())sender.send('oda-install-progress194',p);}catch{}};
 odaInstalling194=(async()=>{
  const before=await request({cmd:'oda-status'});if(before?.found)return {...before,already:true};
  const {net}=require('electron');
  const done=await odaSetup194.install({localAppData:process.env.LOCALAPPDATA||path.join(app.getPath('home'),'AppData','Local'),tempDir:app.getPath('temp'),onProgress:send,fetchImpl:(u,o)=>net.fetch(u,o)});
  send({phase:'check'});
  const after=await request({cmd:'oda-status'});
  if(!after?.found)throw Error('ODA File Converter reste introuvable après l’installation.');
  const test=await odaSetup194.selfTest(after.path);
  if(!test.ok)throw Error('ODA File Converter est installé mais ne convertit pas (code '+test.code+').');
  return {...after,method:done.method,version:done.version,selfTest:true};
 })();
 try{return await odaInstalling194;}finally{odaInstalling194=null;}
});
ipcMain.handle('clear-cache',()=>request({cmd:'clear-cache'}));
ipcMain.handle('read-lisp',(_,p)=>fs.readFileSync(validateFile(p,['.lsp']),'utf8'));
ipcMain.handle('choose-lisp',async()=>{const r=await dialog.showOpenDialog(win,{title:'Charger un fichier AutoLISP',buttonLabel:'Charger',filters:[{name:'AutoLISP',extensions:['lsp']}],properties:['openFile']});return r.canceled?null:r.filePaths[0];});
ipcMain.handle('save-project',async(_,data)=>{const source=sources.get(data.docId);if(!source)throw Error('Dessin fermé ou inconnu.');const {docId,projectPath,saveAs,...saved}=data;let target=projectPath;if(target&&path.extname(target).toLowerCase()!=='.alcide')throw Error('Enregistrer le projet demande un fichier .alcide.');if(saveAs||!target){const r=await dialog.showSaveDialog(win,{title:saveAs?'Enregistrer le projet sous…':'Enregistrer le projet',buttonLabel:'Enregistrer',defaultPath:dialogSavePath(target||(newDrawingSources.has(source)?path.join(app.getPath('documents'),'Dessin sans titre.alcide'):source.replace(/\.[^.]+$/,'.alcide'))),filters:[{name:'Projet ALCIDE',extensions:['alcide']}]});if(r.canceled)return null;target=r.filePath;if(path.extname(target).toLowerCase()!=='.alcide')target+='.alcide';}target=path.resolve(target);const tmp=target+'.'+Date.now()+'.tmp';try{baselineLifecycle.pin(source);fs.writeFileSync(tmp,JSON.stringify({format:'DWG-Alcide',version:1,source,...saved},null,2),'utf8');fs.renameSync(tmp,target);}finally{if(fs.existsSync(tmp))fs.unlinkSync(tmp);}rememberDialogFolder(target);return target;});
ipcMain.handle('read-project',(_,p)=>{const data=JSON.parse(fs.readFileSync(validateFile(p,['.alcide']),'utf8'));if(data.format!=='DWG-Alcide'||data.version!==1)throw new Error('Projet Alcide non reconnu.');return data;});
// DWG save and DXF export share one verified publisher; no legacy post-export dialog.
const frozenSaveSources=new Set();
const baselineLifecycle=require('./baseline-lifecycle128.cjs')(path.join(app.getPath('userData'),'save-baselines'));
async function freezeSaveSource(docId){
 const source=sources.get(docId);if(!source)throw Error('Dessin fermé ou inconnu.');
 if(frozenSaveSources.has(docId))return source;
 const baselineParent=path.join(app.getPath('userData'),'save-baselines'),root=path.join(baselineParent,require('crypto').randomUUID());fs.mkdirSync(root,{recursive:true});
 const frozen=path.join(root,path.basename(source));
 try{
  await fs.promises.copyFile(source,frozen);
  const opened=drawingDiskVersions.get(docId);
  if(opened&&diskPathKey(opened.path)===diskPathKey(source)&&await drawingDiskHash(frozen)!==opened.hash)throw externalDrawingError();
  await request({cmd:'freeze-source',docId,path:frozen});}catch(error){if(path.dirname(path.resolve(root))===path.resolve(baselineParent))fs.rmSync(root,{recursive:true,force:true});throw error;}
 baselineLifecycle.mark(frozen);sources.set(docId,frozen);frozenSaveSources.add(docId);return frozen;
}
const savedDrawingStats122=new Map(), drawingDiskVersions=new Map();
async function drawingDiskHash(file){
 const hash=require('node:crypto').createHash('sha256');
 for await(const chunk of fs.createReadStream(file))hash.update(chunk);
 return hash.digest('hex');
}
const diskPathKey=file=>path.resolve(file).toLowerCase();
const externalDrawingError=()=>Error('Le fichier sur disque a changé depuis son ouverture ou son dernier enregistrement. Utilisez Enregistrer sous avec un autre nom ou rouvrez le fichier.');

ipcMain.handle('drawing-save-current122',async(_,docId)=>{const prior=savedDrawingStats122.get(docId);if(!prior)return false;try{const stat=fs.statSync(prior.path),baseline=drawingDiskVersions.get(docId);return stat.size===prior.size&&stat.mtimeMs===prior.mtimeMs&&!!baseline&&await drawingDiskHash(prior.path)===baseline.hash;}catch{return false;}});
const savingWindows=new Set(), saveWorkerPriorities=new WeakMap();
async function saveFromWindow(event,data,dxf=false){
 const sender=event.sender;
 if(savingWindows.has(sender))throw Error('Un enregistrement est déjà en cours.');
 savingWindows.add(sender);
 try{return await saveDrawing(data,dxf);}finally{savingWindows.delete(sender);}
}
async function saveDrawing(data,dxf=false){
 const started=performance.now(),hostTimings={};let phase=started;const mark=name=>{const now=performance.now();hostTimings[name]=Math.round(now-phase)/1000;phase=now;};
 const source=sources.get(data.docId);if(!source)throw Error('Dessin fermé ou inconnu.');
 const current=data.drawingPath&&path.extname(data.drawingPath).toLowerCase()==='.dwg'?path.resolve(data.drawingPath):null;
 let target=!dxf&&!data.saveAs?current:null;
 if(!target){const ext=dxf?'dxf':'dwg',suggested=current||data.suggestedPath||source;const suggestedName=cleanSuggestedName(suggested).replace(/\.[^.]+$/,'.'+ext);
  const result=await dialog.showSaveDialog(win,{title:dxf?'Exporter en DXF':'Enregistrer sous',buttonLabel:'Enregistrer',defaultPath:dialogSavePath(newDrawingSources.has(source)?'Dessin sans titre.'+ext:suggestedName),filters:[{name:dxf?'Dessin DXF':'Dessin DWG 2018',extensions:[ext]}],properties:['showOverwriteConfirmation']});
  if(result.canceled)return null;target=result.filePath;if(!path.extname(target))target+='.'+ext;
 }
 const appendPresentation=data.presentation?.append===true&&!data.saveAs&&!dxf&&current&&diskPathKey(target)===diskPathKey(current);
 if(data.presentation && !data.presentation.viewport && !appendPresentation && (diskPathKey(target)===diskPathKey(source) || (current && diskPathKey(target)===diskPathKey(current))))throw Error('Choisissez un nouveau fichier DWG pour cette présentation.');
 target=path.resolve(target);if(path.extname(target).toLowerCase()!==(dxf?'.dxf':'.dwg'))throw Error(dxf?'Choisissez un fichier .dxf.':'Choisissez un fichier .dwg.');
 const baseline=drawingDiskVersions.get(data.docId);
 const expectedTargetHash=baseline&&diskPathKey(baseline.path)===diskPathKey(target)?baseline.hash:null;
 const presentationOnOriginal=Boolean(expectedTargetHash&&data.presentation&&!data.saveAs&&!dxf);
 const changed=expectedTargetHash&&await drawingDiskHash(target).catch(()=>null)!==expectedTargetHash;
 if(changed&&!presentationOnOriginal)throw externalDrawingError();
 let needsRecovery=Boolean(changed);
 mark('chooseTargetAndCheckDisk');
 if(!needsRecovery){
  try{
   await freezeSaveSource(data.docId);
   for(const [id,original] of sources)if(id!==data.docId&&diskPathKey(original)===diskPathKey(target))await freezeSaveSource(id);
  }catch(error){
   if(!presentationOnOriginal||!(['EBUSY','EACCES','EPERM','ENOENT'].includes(error.code)||error.message===externalDrawingError().message))throw error;
   needsRecovery=true;
  }
 }
 mark('freezeSource');
 const savingWorker=worker, os=require('node:os');
 let priorityState;
 if(process.platform==='win32'&&savingWorker?.pid){
  priorityState=saveWorkerPriorities.get(savingWorker);
  if(!priorityState){
   try{
    const previous=os.getPriority(savingWorker.pid);
    os.setPriority(savingWorker.pid,Math.max(previous,os.constants.priority.PRIORITY_BELOW_NORMAL));
    priorityState={previous,count:0};saveWorkerPriorities.set(savingWorker,priorityState);
   }catch{}
  }
  if(priorityState)priorityState.count++;
 }
 let result;
 try{
  if(!needsRecovery){
   try{result=await request({cmd:'export',...data,path:target,backup:!dxf,expectedTargetHash});}
   catch(error){
    if(!presentationOnOriginal||!error.message.includes('Le fichier sur disque a changé'))throw error;
    needsRecovery=true;
   }
  }
  if(needsRecovery){
   const root=path.join(process.env.LOCALAPPDATA||app.getPath('userData'),'DWG-Alcide','exports-secours');
   await fs.promises.mkdir(root,{recursive:true});
   const local=path.join(root,path.parse(target).name+'-'+require('crypto').randomUUID()+'.dwg');
   result=await request({cmd:'export',...data,path:local,presentation:{...data.presentation,fromOpenedSnapshot:true},backup:false});
   result={...result,recovery:true,requestedPath:target};
  }
 }
 finally{
  if(priorityState&&--priorityState.count===0){
   saveWorkerPriorities.delete(savingWorker);
   if(worker===savingWorker&&savingWorker.exitCode===null){
    try{os.setPriority(savingWorker.pid,priorityState.previous);}catch{}
   }
  }
 }
 mark('engineRpc');
 if(!result?.path||!result.verified||!fs.statSync(result.path).isFile()||!fs.statSync(result.path).size)throw Error('Le dessin enregistré est absent ou non vérifié.');
 if(!dxf&&!result.recovery){const stat=fs.statSync(result.path);drawingDiskVersions.set(data.docId,{path:result.path,hash:result.publishedHash||await drawingDiskHash(result.path)});savedDrawingStats122.set(data.docId,{path:result.path,size:stat.size,mtimeMs:stat.mtimeMs});await recoveryHistory.recordVerified(data.docId,result.path).catch(()=>{});}
 else if(dxf&&!result.recovery&&baseline&&diskPathKey(baseline.path)===diskPathKey(result.path))drawingDiskVersions.set(data.docId,{path:result.path,hash:await drawingDiskHash(result.path)});
 rememberDialogFolder(result.recovery?result.requestedPath:result.path);
 if(result.recovery)await dialog.showMessageBox(win,{type:'warning',title:'Copie locale de secours',message:needsRecovery?'Le DWG partagé a changé ou est inaccessible. Votre présentation a été enregistrée dans une copie locale.':'Le dossier demandé refuse l’écriture. Le fichier précédent est conservé.',detail:'Une copie vérifiée est disponible ici : '+result.path,buttons:['Fermer']});
 mark('recordVerifiedSave');hostTimings.total=Math.round(performance.now()-started)/1000;
 return {...result,hostTimings,sourceBase:sources.get(data.docId)};
}
ipcMain.handle('save-drawing',(event,data)=>saveFromWindow(event,data));
ipcMain.handle('export-dxf',(event,data)=>saveFromWindow(event,data,true));
ipcMain.handle('confirm-close',async()=>{const r=await dialog.showMessageBox(win,{type:'question',buttons:['Annuler','Continuer'],defaultId:0,cancelId:0,message:'Des modifications ne sont pas enregistrées.',detail:'Enregistrez le dessin DWG ou un projet ALCIDE pour conserver votre travail.'});return r.response===1;});
app.on('window-all-closed',()=>app.quit());app.on('before-quit',()=>{appQuitting=true;});app.on('will-quit',()=>{appQuitting=true;worker?.kill();});



ipcMain.handle('decompose-all',(_,data)=>request({cmd:'decompose-all',...data}));

ipcMain.handle('recognize-dimensions',(_,data)=>request({cmd:'recognize-dimensions',...data}));

ipcMain.handle('begin-block-edit',(_,data)=>request({cmd:'begin-block-edit',...data}));
ipcMain.handle('finish-block-edit',(_,data)=>request({cmd:'finish-block-edit',...data}));

ipcMain.handle('new-drawing',async()=>{const folder=path.join(app.getPath('userData'),'drawings',require('crypto').randomUUID()),target=path.join(folder,'Dessin sans titre.dxf');const result=await request({cmd:'new-drawing',path:target});newDrawingSources.add(result);return result;});

ipcMain.handle('open-coffee',()=>shell.openExternal('https://buymeacoffee.com/alcide'));

ipcMain.handle('open-default-apps',async()=>{if(process.platform!=='win32')throw Error('Cette option est disponible sous Windows.');try{await shell.openExternal('ms-settings:defaultapps?registeredAppUser=ALCIDE');}catch{await shell.openExternal('ms-settings:defaultapps');}return true;});

let helpWindow=null,helpWindowContent=null;
ipcMain.handle('open-help-window',async(event,data)=>{
 if(event.sender!==win?.webContents)throw Error('Fenêtre non autorisée.');
 if(!Array.isArray(data?.topics)||data.topics.length>500||JSON.stringify(data).length>2000000)throw Error('Aide indisponible.');
 helpWindowContent=data;
 if(helpWindow&&!helpWindow.isDestroyed()){if(helpWindow.isMinimized())helpWindow.restore();helpWindow.show();helpWindow.focus();helpWindow.webContents.reload();return true;}
 helpWindow=new BrowserWindow({width:1050,height:800,minWidth:560,minHeight:400,title:'Aide — ALCIDE',icon:path.join(__dirname,'app-icon.ico'),backgroundColor:'#1b2630',autoHideMenuBar:true,show:false,webPreferences:{preload:path.join(__dirname,'help-window-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 helpWindow.setMenu(null);helpWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));helpWindow.webContents.on('will-navigate',e=>e.preventDefault());
 helpWindow.on('closed',()=>{helpWindow=null;});helpWindow.once('ready-to-show',()=>helpWindow?.show());await helpWindow.loadFile(path.join(__dirname,'help-window.html'));return true;
});
ipcMain.handle('help-window-content',event=>{if(event.sender!==helpWindow?.webContents)throw Error('Fenêtre non autorisée.');return helpWindowContent;});
app.on('browser-window-created',(_,window)=>{if(window===helpWindow)return;window.on('closed',()=>{if(window===win&&helpWindow&&!helpWindow.isDestroyed())helpWindow.destroy();});});

ipcMain.handle('detach-tab',async(event,data)=>{
 if(event.sender!==win?.webContents||!data?.source||typeof data.inputPath!=='string')throw Error('Dessin indisponible.');validateFile(data.source,['.dwg','.dxf']);
 fs.mkdirSync(path.join(app.getPath('temp'),'ALCIDE-detached'),{recursive:true});const folder=fs.mkdtempSync(path.join(app.getPath('temp'),'ALCIDE-detached', 'session-')),file=path.join(folder,'session.json'),ack=file+'.ready',failure=file+'.error';
 const transfer={...data,isNew:newDrawingSources.has(data.source)};fs.writeFileSync(file,JSON.stringify(transfer),'utf8');
 const debug=process.env.ALCIDE_DEBUG_DETACHED==='1';const args=[...(debug?['--remote-debugging-port=0']:[]),'--alcide-detached-session='+file];
 // This is an explicitly requested GUI window; STARTF_USESHOWWINDOW/SW_HIDE
 // can suppress Electron's first native ShowWindow call on Windows.
 const child=spawn(process.execPath,args,{cwd:__dirname,detached:true,windowsHide:false,stdio:'ignore'});child.unref();
 return new Promise((resolve,reject)=>{let settled=false;const finish=(err)=>{if(settled)return;settled=true;clearInterval(timer);clearTimeout(timeout);if(err)reject(err);else resolve({pid:child.pid,folder});};child.once('error',finish);child.once('exit',code=>{if(!settled&&!fs.existsSync(ack))finish(Error('La nouvelle fenêtre n’a pas chargé le dessin (code '+code+').'));});const timer=setInterval(()=>{if(fs.existsSync(ack))finish();else if(fs.existsSync(failure))finish(Error(fs.readFileSync(failure,'utf8')));},150);const timeout=setTimeout(()=>finish(Error('La nouvelle fenêtre tarde à charger : l’onglet source est conservé.')),180000);});
});
ipcMain.handle('detached-ready',(event,result)=>{if(!detachedTransferFile||event.sender!==win?.webContents)return;if(result?.error){fs.writeFileSync(detachedTransferFile+'.error',result.error,'utf8');return;}if(!win||win.isDestroyed()){fs.writeFileSync(detachedTransferFile+'.error','La fenêtre détachée a été fermée.','utf8');return;}if(win.isMinimized())win.restore();win.show();win.focus();if(!win.isVisible()){fs.writeFileSync(detachedTransferFile+'.error','La fenêtre détachée n’est pas visible.','utf8');return;}if(detachedInitial.isNew&&result.docId)sources.get(result.docId)&&newDrawingSources.add(sources.get(result.docId));fs.writeFileSync(detachedTransferFile+'.ready',JSON.stringify({pid:process.pid,visible:win.isVisible(),bounds:win.getBounds(),...result}),'utf8');});

ipcMain.handle('detail-library-export',async(event,data)=>{const text=JSON.stringify(data,null,2);if(!data||data.format!=='ALCIDE-DETAIL-LIBRARY'||text.length>10000000)throw Error('Bibliothèque invalide ou trop volumineuse.');const owner=BrowserWindow.fromWebContents(event.sender)||win,r=await dialog.showSaveDialog(owner,{title:'Exporter la bibliothèque de détails',defaultPath:path.join(libraryStorage163.folder()||app.getPath('documents'),'Bibliotheque-ALCIDE.json'),filters:[{name:'Bibliothèque ALCIDE',extensions:['json']}]});if(r.canceled)return null;await fs.promises.writeFile(r.filePath,text,'utf8');return r.filePath;});
ipcMain.handle('detail-library-import',async(event)=>{const owner=BrowserWindow.fromWebContents(event.sender)||win,r=await dialog.showOpenDialog(owner,{title:'Importer une bibliothèque de détails',filters:[{name:'Bibliothèque ALCIDE',extensions:['json']}],properties:['openFile']});if(r.canceled)return null;const file=r.filePaths[0],stat=await fs.promises.stat(file);if(stat.size>10000000)throw Error('Bibliothèque trop volumineuse.');return JSON.parse(await fs.promises.readFile(file,'utf8'));});

ipcMain.handle('app-version',()=>app.getVersion());

// Print a prepared paper sheet in an isolated renderer, never the application UI.
ipcMain.handle('print-paper116',async(event,data)=>{
 if(data?.pdf&&(data.svg||data.sheets?.some(s=>s.svg))){if(event.sender!==win?.webContents)throw Error('Émetteur PDF invalide.');return require('./pdf-vector189.cjs').export({data,app,fs,dialog,BrowserWindow,win,lastDialogFolder,rememberDialogFolder});}
 if(data?.sheets){
 if(event.sender!==win?.webContents||!Array.isArray(data.sheets)||!data.sheets.length||data.sheets.length>20)throw Error('Lot de feuilles invalide.');
 let size=0;for(const s of data.sheets){if(!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(s?.image||'')||![s.width,s.height].every(v=>Number.isFinite(v)&&v>=50&&v<=2000))throw Error('Feuille invalide.');size+=s.image.length;}if(size>180000000)throw Error('Lot trop volumineux : réduisez la qualité.');
 const r=await dialog.showSaveDialog(win,{title:'Enregistrer les présentations PDF',defaultPath:path.join(lastDialogFolder()||app.getPath('desktop'),'Presentations-ALCIDE.pdf'),filters:[{name:'Document PDF',extensions:['pdf']}]});if(r.canceled)return null;
 const pw=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});try{const css=data.sheets.map((s,i)=>'@page sheet'+i+'{size:'+s.width+'mm '+s.height+'mm;margin:0} .sheet'+i+'{page:sheet'+i+';width:'+s.width+'mm;height:'+s.height+'mm;break-after:page}').join('');await pw.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<html><head><style>html,body{margin:0}img{display:block;width:100%;height:100%}section:last-child{break-after:auto}'+css+'</style></head><body>'+data.sheets.map((s,i)=>'<section class="sheet'+i+'"><img src="'+s.image+'"></section>').join('')+'</body></html>'));await pw.webContents.executeJavaScript('Promise.all(Array.from(document.images,i=>i.decode()))');const pdf=await pw.webContents.printToPDF({printBackground:true,preferCSSPageSize:true});await fs.promises.writeFile(r.filePath,pdf);rememberDialogFolder(r.filePath);return {path:r.filePath,pages:data.sheets.length};}finally{pw.destroy();}
 }
 if(event.sender!==win?.webContents||!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(data?.image||'')||data.image.length>80000000)throw Error('Feuille invalide.');
 const width=Number(data.width),height=Number(data.height);if(![width,height].every(v=>Number.isFinite(v)&&v>=50&&v<=2000))throw Error('Format papier invalide.');
 let target=null;if(data.pdf){const r=await dialog.showSaveDialog(win,{title:'Enregistrer la feuille PDF',defaultPath:path.join(lastDialogFolder()||app.getPath('desktop'),'Plan-ALCIDE.pdf'),filters:[{name:'Document PDF',extensions:['pdf']}]});if(r.canceled)return null;target=r.filePath;}
 const printWin=new BrowserWindow({show:false,webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}});
 try{await printWin.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent('<!doctype html><html><head><style>@page{size:'+width+'mm '+height+'mm;margin:0}html,body{margin:0;width:100%;height:100%}img{display:block;width:'+width+'mm;height:'+height+'mm}</style></head><body><img src="'+data.image+'"></body></html>'));await printWin.webContents.executeJavaScript('document.images[0].decode()');
 if(target){const pdf=await printWin.webContents.printToPDF({printBackground:true,preferCSSPageSize:true,pageSize:{width:width/25.4,height:height/25.4},margins:{top:0,bottom:0,left:0,right:0}});await fs.promises.writeFile(target,pdf);rememberDialogFolder(target);return {path:target};}
 return await new Promise(resolve=>printWin.webContents.print({silent:false,printBackground:true,color:true,margins:{marginType:'none'},pageSize:{width:Math.round(width*1000),height:Math.round(height*1000)}},(success,reason)=>resolve({success,reason})));
 }finally{printWin.destroy();}
});

require('./github-updates121.cjs').install({app,ipcMain,shell,getWindow:()=>win});

ipcMain.handle('reveal-drawing129',async(event,id)=>{if(event.sender!==win?.webContents)return false;const target=savedDrawingStats122.get(id)?.path;const source=sources.get(id);const file=target||(!frozenSaveSources.has(id)?source:null);if(typeof file!=='string'||!fs.existsSync(file))return false;shell.showItemInFolder(file);return true;});

ipcMain.handle('clipboard-copy131',async(event,data)=>{if(event.sender!==win?.webContents||!sources.has(data?.docId))throw Error('Dessin source indisponible.');const r=await request({...data,cmd:'clipboard-copy131'});await require('electron').clipboard.writeText('ALCIDE-CAD-131\n'+JSON.stringify({dxf:r.dxf,unit:data.clipboardUnit131||'cm'}));return {dxf:r.dxf,scene:r.scene};});

ipcMain.handle('clipboard-scale131',(event,data)=>{if(event.sender!==win?.webContents)throw Error('Fenêtre invalide.');return request({...data,cmd:'clipboard-scale131'});});

ipcMain.handle('clipboard-read131',async event=>{if(event.sender!==win?.webContents)return null;const b=await require('electron').clipboard.readText();if(!b.startsWith('ALCIDE-CAD-131\n')||b.length>45000000)return null;try{const v=JSON.parse(b.slice(15));return typeof v.dxf==='string'&&v.dxf.length<=40000000&&['mm','cm','m','in','ft'].includes(v.unit)?v:null;}catch{return null;}});

require('./palette-windows152.cjs').install({app,BrowserWindow,ipcMain,getWindow:()=>win});
