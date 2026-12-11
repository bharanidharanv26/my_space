import { app, BrowserWindow, dialog, globalShortcut, Menu, nativeImage, powerMonitor, protocol, screen, session, Tray } from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { SpaceDatabase } from './database';
import { registerIPC } from './ipc';
import { wallpaperFile } from './services/files';
import { idSchema } from '../shared/validation';
import { WallpaperService } from './services/wallpaper';
import { notify, setStartup } from './services/windows';
import { DesktopHost, type HostStatus } from './services/desktop-host';
import { ReminderService } from './services/reminders';
import { resolveTheme } from './services/theme';

app.setName('My Space');
app.setPath('userData', process.env.MY_SPACE_DATA_DIR || path.join(app.getPath('appData'), 'My Space'));
app.setAppUserModelId('com.myspace.desktop');
protocol.registerSchemesAsPrivileged([{ scheme: 'space', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);
const gotLock=app.requestSingleInstanceLock(); if(!gotLock)app.quit();
let window: BrowserWindow | null=null, tray: Tray | null=null, database: SpaceDatabase, host: DesktopHost, wallpaper: WallpaperService, reminders: ReminderService;
let quitting=false, recovering=false, status: HostStatus | undefined, integrationError='';
const shortcutResults: Record<string,boolean>={};
const assets=path.join(app.getAppPath(),'dist-renderer');
const devURL=!app.isPackaged?process.env.VITE_DEV_SERVER_URL:undefined;
const indexURL=pathToFileURL(path.join(assets,'index.html')).href;
const trustedURL=(url:string)=>devURL?url===`${devURL}/`||url===devURL:url===indexURL;

function bounds() {
  const s=database.settings();const d=screen.getAllDisplays().find(d=>d.id===s.monitorId)||screen.getPrimaryDisplay();const a=d.workArea;
  const width=Math.min(a.width-16,Math.max(290,Math.round(a.width*s.sidebarWidth/100)));
  const height=Math.min(a.height-16,Math.max(300,Math.round(a.height*s.sidebarHeight/100)));
  return {width,height,x:a.x+Math.max(8,a.width-width-Math.min(s.offsetX,a.width-width-8)),y:a.y+Math.max(8,Math.min(s.offsetY,a.height-height-8))};
}
function changed(){if(window&&!window.isDestroyed())window.webContents.send('space:changed');}
async function visibility(visible:boolean, persist=true) {
  if(persist)database.saveSettings({...database.settings(),sidebarVisible:visible});
  if(!window||window.isDestroyed())return;
  if(visible) {window.showInactive(); await host.request('visible',{value:true});} else {window.hide();await host.request('visible',{value:false});}
  changed();
}
function navigate(page='home'){void visibility(true).then(()=>window?.webContents.send('space:navigate',page)).catch(console.error);}
async function createSidebar() {
  const w=new BrowserWindow({...bounds(),minWidth:280,minHeight:300,show:false,frame:false,transparent:true,backgroundColor:'#00000000',hasShadow:false,roundedCorners:false,resizable:false,maximizable:false,minimizable:false,fullscreenable:false,skipTaskbar:true,title:'My Space',icon:path.join(assets,'icons','app.ico'),webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false,spellcheck:false,backgroundThrottling:false}});
  window=w;
  w.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  w.webContents.on('will-navigate',e=>e.preventDefault());w.webContents.on('will-attach-webview',e=>e.preventDefault());
  w.webContents.on('render-process-gone',()=>{if(!quitting){w.destroy();window=null;void recover();}});
  w.on('close',event=>{if(!quitting){event.preventDefault();void visibility(false,false).catch(console.error);}});
  w.on('closed',()=>{if(window===w)window=null;});
  if(devURL)await w.loadURL(devURL);else await w.loadFile(path.join(assets,'index.html'));
  status=await host.attach(w,bounds());integrationError='';
  await host.request('blur',{value:database.settings().blur});
  await visibility(database.settings().sidebarVisible,false);
}
async function recover(){
  if(quitting||recovering)return;recovering=true;
  try {if(!window||window.isDestroyed())await createSidebar();else{status=await host.attach(window,bounds());await visibility(database.settings().sidebarVisible,false);}integrationError='';}
  catch(error){integrationError=String(error);console.error('[desktop recovery]',error);}
  finally{recovering=false;}
}
async function applySettings(){
  status=await host.position(bounds());await host.request('blur',{value:database.settings().blur});
  await visibility(database.settings().sidebarVisible,false);reminders.schedule();wallpaper.start();changed();
}
function makeTray(){
  tray=new Tray(nativeImage.createFromPath(path.join(assets,'icons','app.png')).resize({width:24,height:24}));
  tray.setToolTip('MY SPACE · Desktop sidebar');
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Show My Space',click:()=>navigate()},
    {label:'Hide My Space',click:()=>{void visibility(false).catch(console.error);}},
    {type:'separator'},{label:'Open Settings',click:()=>navigate('settings')},{label:'Wallpaper Gallery',click:()=>navigate('gallery')},
    {type:'separator'},{label:'Exit',click:()=>app.quit()},
  ]));tray.on('click',()=>navigate());
}
app.on('second-instance',()=>navigate());app.on('activate',()=>navigate());app.on('window-all-closed',()=>{});
app.on('before-quit',()=>{quitting=true;wallpaper?.stop();reminders?.stop();});
app.on('will-quit',()=>{globalShortcut.unregisterAll();host?.stop();tray?.destroy();database?.close();});
if(gotLock)app.whenReady().then(async()=>{
  try {
    Menu.setApplicationMenu(null);fs.mkdirSync(path.join(app.getPath('userData'),'wallpapers'),{recursive:true});
    database=new SpaceDatabase(app.getPath('userData'),app.isPackaged?process.resourcesPath:assets);
    if(app.isPackaged&&!process.env.MY_SPACE_DATA_DIR){
      const optionsFile=path.join(process.resourcesPath,'installer-options.json');
      if(fs.existsSync(optionsFile)){
        const stamp=fs.statSync(optionsFile).mtimeMs;
        if(database.setting('installerOptionsStamp',0)!==stamp){
          const options=JSON.parse(fs.readFileSync(optionsFile,'utf8'));
          if(typeof options.startup==='boolean')database.saveSettings({...database.settings(),startup:options.startup});
          database.setSetting('installerOptionsStamp',stamp);
        }
      }
    }
    if(process.argv.includes('--recovered'))database.setSetting('desktopRecoveries',database.setting('desktopRecoveries',0)+1);
    database.saveSettings(await resolveTheme(database,database.settings()));
    if(process.argv.includes('--hidden'))database.saveSettings({...database.settings(),sidebarVisible:false});
    protocol.handle('space',async request=>{
      try{const url=new URL(request.url);if(url.hostname!=='wallpaper'||request.method!=='GET')return new Response('Not allowed',{status:403});const id=idSchema.parse(decodeURIComponent(url.pathname.slice(1)));return new Response(new Uint8Array(await fs.promises.readFile(wallpaperFile(database,id))),{headers:{'Content-Type':'image/jpeg','Cache-Control':'private, max-age=3600'}});}catch{return new Response('Image not found',{status:404});}
    });
    session.defaultSession.setPermissionRequestHandler((_wc,_permission,callback)=>callback(false));session.defaultSession.setPermissionCheckHandler(()=>false);
    session.defaultSession.webRequest.onBeforeRequest((details,callback)=>{
      try{const url=new URL(details.url);let allowed=['space:','data:'].includes(url.protocol);if(url.protocol==='file:'){const relative=path.relative(assets,fileURLToPath(url));allowed=!relative.startsWith('..')&&!path.isAbsolute(relative);}if(devURL&&(url.origin===devURL||(url.protocol==='ws:'&&url.host==='127.0.0.1:5173')))allowed=true;callback({cancel:!allowed});}catch{callback({cancel:true});}
    });
    host=new DesktopHost();wallpaper=new WallpaperService(database,changed);reminders=new ReminderService(database,notify);
    registerIPC(database,()=>{if(!window)throw new Error('Desktop sidebar is recovering.');return window;},trustedURL,()=>!!shortcutResults['Control+Shift+Space'],async id=>{const display=screen.getAllDisplays().find(d=>d.id===id);if(!display)throw new Error('Display is not connected.');database.saveSettings({...database.settings(),monitorId:id,offsetX:10,offsetY:10});await applySettings();},()=>wallpaper.refresh(),{
      settingsChanged:applySettings, dataChanged:()=>reminders.schedule(), visibility, applyWallpaper:id=>wallpaper.apply(id),
      status:async()=>{status=await host.request<HostStatus>('probe');return {...status,error:integrationError,shortcuts:shortcutResults,mode:'native-desktop-child'};},
    });
    await createSidebar();makeTray();host.watch(recover);
    for(const [key,page] of [['Control+Shift+Space','toggle'],['Control+Shift+T','tasks'],['Control+Shift+C','calendar'],['Control+Shift+S','settings']])shortcutResults[key]=globalShortcut.register(key,()=>{if(page==='toggle')void visibility(!database.settings().sidebarVisible).catch(console.error);else navigate(page);});
    const displayChanged=()=>{void applySettings().catch(()=>recover());};
    screen.on('display-added',displayChanged);screen.on('display-removed',displayChanged);screen.on('display-metrics-changed',displayChanged);
    powerMonitor.on('resume',()=>{reminders.schedule();void recover();});
    if(app.isPackaged&&!process.env.MY_SPACE_DATA_DIR){try{setStartup(database.settings().startup);}catch(error){console.error('[startup]',error);}}
    reminders.schedule();wallpaper.start();
    if(database.setting('wallpaperApplied',false))void wallpaper.refresh().catch(console.error);
  }catch(error){console.error('Startup failed:',error);dialog.showErrorBox('MY SPACE could not start',`${error instanceof Error?error.message:error}\n\nYour local data has been retained.`);app.quit();}
});
