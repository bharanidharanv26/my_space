import {test,expect,_electron as electron,chromium,type ElectronApplication,type Page} from '@playwright/test';
import {mkdir,readFile,writeFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {execFile,spawn} from 'node:child_process';
import {promisify} from 'node:util';
import {createInterface} from 'node:readline';
import sharp from 'sharp';
import Database from 'better-sqlite3';
import {createServer} from 'node:net';

test.describe.configure({mode:'serial'});
const exec=promisify(execFile);let app:ElectronApplication,page:Page,profile:string,executable:string|undefined;let original:{path:string;style:string;tile:string};
const errors:string[]=[];let importedId='';
let recoveryPort=0;
const native=async(action:string,extra:string[]=[])=>exec('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',path.resolve('tests/integration/windows-check.ps1'),'-Action',action,...extra],{windowsHide:true,timeout:30000});
async function hit(x:number,y:number){
  const child=spawn(path.resolve('dist-electron/DesktopHost.exe'),[],{windowsHide:true});
  const lines=createInterface({input:child.stdout});
  const result=await new Promise<any>((resolve,reject)=>{const t=setTimeout(()=>{child.kill();reject(new Error('Native hit-test timed out'));},5000);child.once('error',reject);lines.once('line',line=>{clearTimeout(t);resolve(JSON.parse(line).value);});child.stdin.end(JSON.stringify({id:1,action:'hit',x:Math.round(x),y:Math.round(y)})+'\n');});
  lines.close();return result;
}
async function launch(){
  const env={...process.env,MY_SPACE_DATA_DIR:profile,MY_SPACE_RECOVERY_DEBUG_PORT:String(recoveryPort)} as Record<string,string>;delete env.ELECTRON_RUN_AS_NODE;delete env.VITE_DEV_SERVER_URL;delete env.MY_SPACE_DISABLE_WALLPAPER;
  app=await electron.launch({args:executable?[]:['.'],executablePath:executable,cwd:process.cwd(),env,timeout:30000});
  app.process().stderr?.on('data',b=>{if(String(b).includes('Startup failed')||String(b).includes('[desktop'))console.error(String(b));});
  page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await expect(page.getByTestId('clock-time')).toBeAttached();
  await expect.poll(()=>page.evaluate(()=>window.space.integrationStatus().then(s=>Object.keys(s.shortcuts as object).length)),{timeout:15000}).toBe(4);
}
async function reload(){await page.reload();await expect(page.getByTestId('clock-time')).toBeAttached();}
async function choose(file:string){await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);}
async function confirm(response=1){await app.evaluate(({dialog},response)=>{dialog.showMessageBox=async()=>({response,checkboxChecked:false});},response);}
async function screenshotDesktop(file:string){const png=await app.evaluate(async({desktopCapturer})=>(await desktopCapturer.getSources({types:['screen'],thumbnailSize:{width:1920,height:1080}}))[0].thumbnail.toPNG().toString('base64'));await writeFile(file,Buffer.from(png,'base64'));}
async function realInput(x:number,y:number,text:string){
  const dir=path.resolve('.test-data','native-input');await mkdir(dir,{recursive:true});
  const exe=path.join(dir,'InputTest.exe');await exec(`${process.env.SystemRoot||'C:\\Windows'}\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe`,['/nologo','/target:exe','/platform:x64',`/out:${exe}`,path.resolve('tests/integration/input-test.cs')],{windowsHide:true,timeout:30000});
  return exec(exe,[String(Math.round(x)),String(Math.round(y)),text],{windowsHide:true,timeout:20000});
}

test.beforeAll(async({},info)=>{
  recoveryPort=await new Promise<number>(resolve=>{const server=createServer();server.listen(0,'127.0.0.1',()=>{const port=(server.address() as {port:number}).port;server.close(()=>resolve(port));});});
  profile=path.resolve('.test-data',`${info.config.metadata.packaged?'packaged':'sidebar'}-${Date.now()}`);await mkdir(profile,{recursive:true});
  executable=info.config.metadata.packaged?process.env.MY_SPACE_EXE||path.resolve('dist/win-unpacked/My Space.exe'):undefined;
  original=JSON.parse((await native('get-wallpaper')).stdout);await launch();
});
test.afterAll(async()=>{if(app)await Promise.race([app.close().catch(()=>{}),new Promise(r=>setTimeout(r,10000))]);await exec('powershell.exe',['-NoProfile','-Command',"Get-CimInstance Win32_Process -Filter \"Name='electron.exe'\" | Where-Object {$_.CommandLine -like '*--recovered*'} | ForEach-Object {Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue}"],{windowsHide:true}).catch(()=>{});if(original?.path)await native('restore-wallpaper',['-Wallpaper',original.path,'-Style',original.style,'-Tile',original.tile]).catch(console.error);await exec('powershell.exe',['-NoProfile','-Command','(New-Object -ComObject Shell.Application).UndoMinimizeALL()'],{windowsHide:true}).catch(()=>{});});

test('native desktop parent, real screen, icon/taskbar hit tests and foreground occlusion',async({},info)=>{
  const status=await page.evaluate(()=>window.space.integrationStatus());expect(status).toMatchObject({attached:true,visible:true,iconsVisible:true,taskbarVisible:true,topmost:false,mode:'native-desktop-child'});expect(['Progman','WorkerW']).toContain(status.parentClass);
  const security=await app.evaluate(({BrowserWindow})=>{const w=BrowserWindow.getAllWindows()[0];const p=(w.webContents as any).getLastWebPreferences();return{isolated:p.contextIsolation,node:p.nodeIntegration,sandbox:p.sandbox,full:w.isFullScreen()};});expect(security).toEqual({isolated:true,node:false,sandbox:true,full:false});
  expect(await page.evaluate(()=>typeof(window as any).require)).toBe('undefined');
  await exec('powershell.exe',['-NoProfile','-Command','(New-Object -ComObject Shell.Application).MinimizeAll()'],{windowsHide:true});
  await page.waitForTimeout(1000);
  const point={x:Number(status.x)+100,y:Number(status.y)+100};const atSidebar=await hit(point.x,point.y);expect(atSidebar.root).toBe(status.host);expect(atSidebar.cls).toBe('Chrome_RenderWidgetHostHWND');
  const left=await hit(30,45);expect(['SysListView32','SHELLDLL_DefView','WorkerW','Progman']).toContain(left.cls);
  const monitor=await app.evaluate(({screen})=>({bounds:screen.dipToScreenRect(null,screen.getPrimaryDisplay().bounds),area:screen.dipToScreenRect(null,screen.getPrimaryDisplay().workArea)}));
  if(monitor.bounds.height>monitor.area.height){const bar=await hit(monitor.bounds.width/2,monitor.bounds.height-15);expect(bar.root).not.toBe(status.host);}
  await screenshotDesktop(info.outputPath('actual-desktop.png'));await page.screenshot({path:info.outputPath('sidebar.png')});
  const normal=await app.evaluate(async({BrowserWindow,screen})=>{const a=screen.getPrimaryDisplay().workArea;const w=new BrowserWindow({x:a.width-450,y:20,width:440,height:550,title:'MY SPACE occlusion verification',webPreferences:{sandbox:true}});await w.loadURL('data:text/html,<h1>Normal application window</h1>');w.show();w.focus();return w.id;});
  await page.waitForTimeout(700);const above=await hit(point.x,point.y);expect(above.root).not.toBe(status.host);
  await app.evaluate(({BrowserWindow},id)=>BrowserWindow.fromId(id)?.destroy(),normal);
});
test('clock updates and 24-hour/seconds settings work',async()=>{
  const before=await page.getByTestId('clock-time').textContent();await expect(page.getByTestId('clock-time')).not.toHaveText(before!);
  await page.getByRole('button',{name:'Open Settings',exact:true}).click();await page.getByLabel('24-hour clock').check();await page.getByLabel('Show seconds').uncheck();await page.getByRole('button',{name:'Apply settings',exact:true}).click();
  await page.getByRole('button',{name:'Desktop',exact:true}).click();await expect(page.getByTestId('clock-time')).toHaveText(/^\d{2}:\d{2}$/);
  await page.evaluate(async()=>{const s=(await window.space.load()).settings;await window.space.saveSettings({...s,clockSeconds:true});});await reload();
});
test('actual native mouse click and keystrokes reach the hosted quick-add field',async()=>{
  test.skip(!process.env.MY_SPACE_REAL_INPUT,'This automated session cannot inject OS input; run with MY_SPACE_REAL_INPUT=1 on an interactive desktop.');
  test.setTimeout(60000);
  await exec('powershell.exe',['-NoProfile','-Command','(New-Object -ComObject Shell.Application).MinimizeAll()'],{windowsHide:true});
  await page.waitForTimeout(1000);
  const status=await page.evaluate(()=>window.space.integrationStatus());
  const box=await page.getByRole('textbox',{name:'Add a task',exact:true}).boundingBox();
  const scale=await page.evaluate(()=>devicePixelRatio);
  if(!box)throw new Error('Quick-add field is not visible');
  const result=await realInput(Number(status.x)+(box.x+box.width/2)*scale,Number(status.y)+(box.y+box.height/2)*scale,'QATEST');
  expect(result.stdout).toContain('INPUT_SENT');
  await expect(page.getByRole('textbox',{name:'Add a task',exact:true})).toHaveValue('QATEST',{timeout:10000});
  await page.getByRole('textbox',{name:'Add a task',exact:true}).fill('');
});
test('task add, edit, search, overdue filter, completion, restore and confirmed clear',async()=>{
  await page.getByRole('textbox',{name:'Add a task',exact:true}).fill('Study DSA');await page.getByRole('button',{name:'Add task',exact:true}).click();
  await page.getByRole('button',{name:'Study DSA',exact:true}).click();await page.getByLabel('Description',{exact:true}).fill('Trees and graphs');await page.getByLabel('Due date',{exact:true}).fill('2026-01-02');await page.getByLabel('Priority',{exact:true}).selectOption('High');await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('combobox',{name:'Filter tasks'}).selectOption('overdue');await expect(page.getByRole('button',{name:'Complete Study DSA',exact:true})).toBeVisible();
  await page.getByRole('textbox',{name:'Search tasks'}).fill('absent');await expect(page.getByRole('button',{name:'Complete Study DSA',exact:true})).toHaveCount(0);await page.getByRole('textbox',{name:'Search tasks'}).fill('');
  await page.getByRole('button',{name:'Complete Study DSA',exact:true}).click();await expect(page.getByRole('button',{name:'Complete Study DSA',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:/^Completed /}).click();await page.getByRole('button',{name:'Restore Study DSA',exact:true}).click();
  await page.getByRole('button',{name:/^Pending /}).click();await page.getByRole('button',{name:'Complete Study DSA',exact:true}).click();await page.getByRole('button',{name:/^Completed /}).click();
  await confirm(0);await page.getByRole('button',{name:'Clear completed…'}).click();expect((await page.evaluate(()=>window.space.load())).tasks).toHaveLength(1);
  await confirm();await page.getByRole('button',{name:'Clear completed…'}).click();await expect.poll(()=>page.evaluate(()=>window.space.load().then(d=>d.tasks.length))).toBe(0);
  await page.getByRole('button',{name:/^Pending /}).click();await page.getByRole('combobox',{name:'Filter tasks'}).selectOption('all');
});
test('calendar navigation, dated notes and event CRUD',async()=>{
  const month=await page.getByTestId('calendar-month').textContent();await page.getByRole('button',{name:'Next month'}).click();await expect(page.getByTestId('calendar-month')).not.toHaveText(month!);await page.getByRole('button',{name:'Previous month'}).click();await expect(page.getByTestId('calendar-month')).toHaveText(month!);
  const today=page.locator('[aria-current="date"]');const key=await today.getAttribute('aria-label');await today.click();
  await page.getByRole('button',{name:'+ Note',exact:true}).click();await page.getByLabel('Title',{exact:true}).fill('Daily log');await page.getByLabel('Content',{exact:true}).fill('Build a real desktop sidebar.');await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.getByRole('dialog')).toContainText('Daily log');await page.getByRole('button',{name:'+ Event',exact:true}).click();await page.getByLabel('Title',{exact:true}).fill('Code review');await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('dialog').getByRole('button',{name:/^Code review/}).click();await page.getByLabel('Title',{exact:true}).fill('Architecture review');await page.getByRole('button',{name:'Save',exact:true}).click();
  await page.getByRole('button',{name:'Delete event Architecture review',exact:true}).click();await page.getByRole('button',{name:'Delete',exact:true}).click();await expect(page.getByRole('dialog')).not.toContainText('Architecture review');
  expect((await page.evaluate(()=>window.space.load())).notes[0].date).toBe(key);
  await page.getByRole('button',{name:'Close dialog',exact:true}).click();await page.getByRole('button',{name:'New quick note',exact:true}).click();await page.getByLabel('Title',{exact:true}).fill('Quick idea');await page.getByLabel('Content',{exact:true}).fill('Keep data local');await page.getByRole('button',{name:'Save',exact:true}).click();expect((await page.evaluate(()=>window.space.load())).notes).toHaveLength(2);
});
test('real Windows wallpaper, JPEG/PNG/WebP import, favorites, categories and adaptive themes',async()=>{
  test.setTimeout(120000);
  for(const format of ['jpeg','png','webp'] as const){const file=path.join(profile,`blue.${format}`);await sharp({create:{width:480,height:300,channels:3,background:'#184ab0'}}).toFormat(format).toFile(file);await choose(file);const imported=await page.evaluate(()=>window.space.importWallpapers());expect(imported).toHaveLength(1);importedId=imported[0].id;}
  await page.evaluate(async id=>{const s=(await window.space.load()).settings;await window.space.saveSettings({...s,themeMode:'automatic'});await window.space.favoriteWallpaper(id,true);await window.space.categoryWallpaper(id,'Blue test');},importedId);
  const result=await page.evaluate(id=>window.space.applyWallpaper(id),importedId);expect(result.ok).toBe(true);
  const data=await page.evaluate(()=>window.space.load());expect(data.settings.wallpaperId).toBe(importedId);expect(data.settings.accent).not.toBe('#39FF88');expect(data.wallpapers.find(w=>w.id===importedId)).toMatchObject({is_favorite:true,category:'Blue test'});
  const actual=JSON.parse((await native('get-wallpaper')).stdout);expect(actual.path.toLowerCase()).toBe(path.join(profile,'personalization','desktop.jpg').toLowerCase());
  await page.getByRole('button',{name:'Wallpaper Gallery',exact:true}).click();await expect(page.getByRole('button',{name:'Preview blue',exact:true})).toHaveCount(3);await page.getByRole('button',{name:'Preview blue',exact:true}).first().click();await expect(page.getByRole('dialog').locator('img')).toBeVisible();await page.getByRole('button',{name:'Close dialog',exact:true}).click();
  const extra=data.wallpapers.find(w=>!w.bundled&&w.id!==importedId)!;await page.evaluate(id=>window.space.removeWallpaper(id),extra.id);await reload();
});
test('all theme accents, custom color, classic mode and layout persistence',async()=>{
  for(const accent of ['#39FF88','#00FF41','#55AAFF','#FF5868','#C38BFF','#39E5EC','#FFBF47','#5577A0']){const actual=await page.evaluate(async accent=>{const s=(await window.space.load()).settings;return window.space.saveSettings({...s,themeMode:'manual',accent});},accent);expect(actual.themeMode).toBe('manual');expect(actual.accent).toMatch(/^#[0-9A-F]{6}$/);}
  await page.evaluate(async()=>{const s=(await window.space.load()).settings;await window.space.saveSettings({...s,themeMode:'classic',sidebarWidth:25,sidebarHeight:92,offsetX:22,offsetY:16,widgetOrder:['clock','tasks','calendar','notes']});await window.space.saveLayout('Focus',s.layouts);});
  await expect.poll(()=>page.evaluate(()=>getComputedStyle(document.querySelector('main')!).getPropertyValue('--accent'))).toBe('#39FF88');
  const s=await page.evaluate(()=>window.space.load());expect(s.layouts).toHaveLength(1);expect(JSON.parse(s.layouts[0].layout_json).sidebarWidth).toBe(25);
  await app.close();await launch();expect((await page.evaluate(()=>window.space.load())).settings).toMatchObject({sidebarWidth:25,sidebarHeight:92,offsetX:22});expect((await page.evaluate(()=>window.space.load())).notes).toHaveLength(2);
  await page.evaluate(async()=>{const s=(await window.space.load()).settings;await window.space.saveSettings({...s,sidebarWidth:22,sidebarHeight:97,offsetX:10,offsetY:10,widgetOrder:['clock','calendar','tasks','notes']});});
});
test('scheduled hidden reminders are recorded once and survive restart',async()=>{
  await page.evaluate(async()=>{const d=new Date(Date.now()-120000);const pad=(n:number)=>String(n).padStart(2,'0');const time=`${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;await window.space.window('hide');await window.space.saveTask({title:'Hidden reminder verification',description:'Scheduled notification from MY SPACE',due_date:null,priority:'Medium',completed:false,reminder_at:time});});
  const deliveries=()=>{const db=new Database(path.join(profile,'my-space.sqlite'),{readonly:true});try{return db.prepare('SELECT * FROM reminder_deliveries').all();}finally{db.close();}};
  await expect.poll(deliveries).toHaveLength(1);expect((await page.evaluate(()=>window.space.integrationStatus())).visible).toBe(false);
  await app.close();await launch();await expect.poll(deliveries).toHaveLength(1);expect((await page.evaluate(()=>window.space.integrationStatus())).visible).toBe(false);await page.evaluate(()=>window.space.window('escape'));expect((await page.evaluate(()=>window.space.load())).settings.sidebarVisible).toBe(true);
});
test('backup/restore preserves data, images, layouts and reminder ledger',async()=>{
  const file=path.join(profile,'test.myspace');await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:file});},file);
  const before=await page.evaluate(()=>window.space.load());expect(await page.evaluate(()=>window.space.backup())).toBe(file);expect((await stat(file)).size).toBeGreaterThan(1000);
  await page.evaluate(()=>window.space.saveTask({title:'Discard on restore',description:'',due_date:null,priority:'Low',completed:false}));
  await choose(file);await confirm();expect(await page.evaluate(()=>window.space.restore())).toBe(true);
  const after=await page.evaluate(()=>window.space.load());expect(after.tasks.map(t=>t.title)).toEqual(before.tasks.map(t=>t.title));expect(after.notes).toEqual(before.notes);expect(after.layouts).toEqual(before.layouts);expect(after.wallpapers.filter(w=>!w.bundled)).toHaveLength(before.wallpapers.filter(w=>!w.bundled).length);expect(after.settings.sidebarVisible).toBe(true);
});
test('host recovers after actual Explorer restart',async({},info)=>{
  test.setTimeout(90000);const before=await page.evaluate(()=>window.space.integrationStatus());expect(before.visible).toBe(true);expect((await page.evaluate(()=>window.space.load())).settings.sidebarVisible).toBe(true);
  await exec('taskkill.exe',['/F','/IM','explorer.exe'],{windowsHide:true});
  await exec('powershell.exe',['-NoProfile','-Command','Start-Process explorer.exe'],{windowsHide:true});
  await expect.poll(async()=>{try{return(await fetch(`http://127.0.0.1:${recoveryPort}/json/version`)).ok;}catch{return false;}},{timeout:45000,intervals:[1000,2500]}).toBe(true);
  const recovered=await chromium.connectOverCDP(`http://127.0.0.1:${recoveryPort}`);
  try{
    page=recovered.contexts()[0].pages()[0];await expect(page.getByTestId('clock-time')).toBeAttached();
    await expect.poll(()=>page.evaluate(()=>window.space.integrationStatus().then(s=>s.attached&&s.visible)),{timeout:15000}).toBe(true);
    const after=await page.evaluate(()=>window.space.integrationStatus());expect(after.iconsVisible).toBe(true);expect(after.taskbarVisible).toBe(true);expect(after.host).not.toBe(before.host);
    await page.getByRole('textbox',{name:'Add a task',exact:true}).fill('After Explorer recovery');await page.getByRole('button',{name:'Add task',exact:true}).click();await expect(page.getByRole('button',{name:'Complete After Explorer recovery',exact:true})).toBeAttached();await page.screenshot({path:info.outputPath('recovered.png')});
    await page.evaluate(()=>window.space.window('quit')).catch(()=>{});
  }finally{await recovered.close().catch(()=>{});}
  await expect.poll(async()=>{try{return!(await fetch(`http://127.0.0.1:${recoveryPort}/json/version`)).ok;}catch{return true;}},{timeout:15000,intervals:[500]}).toBe(true);
  await new Promise(resolve=>setTimeout(resolve,1000));await launch();
});
test('invalid IPC and network requests are rejected; renderer stays healthy',async()=>{
  const messages=await page.evaluate(async()=>{const results:string[]=[];for(const f of [()=>window.space.saveTask({title:'',description:'',due_date:null,priority:'High',completed:false}),()=>window.space.removeWallpaper('bundled-alpine'),()=>window.space.openDesktopItem('../../Windows/system.ini'),()=>window.space.saveSettings({...({} as any),accent:'url(https://example.com)'})]){try{await f();results.push('unsafe success');}catch(e){results.push(String(e));}}return results;});expect(messages).not.toContain('unsafe success');
  expect(await page.evaluate(async()=>{try{await fetch('https://example.com');return false;}catch{return true;}})).toBe(true);expect(errors).toEqual([]);
});
