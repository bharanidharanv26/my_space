import { app, dialog, ipcMain, screen, Notification, shell, type BrowserWindow } from 'electron';
import { z } from 'zod';
import { promises as fs } from 'node:fs';
import { desktopItemIdSchema,idSchema,taskSchema,eventSchema,noteSchema,settingsSchema,layoutsSchema } from '../../shared/validation';
import type { SpaceDatabase } from '../database';
import type { IntegrationResult } from '../../shared/types';
import { importWallpaper,importWallpapers,wallpaperFile } from '../services/files';
import { backup,restore } from '../services/backup';
import { notify,openPersonalization,personalize,setStartup,startupEnabled } from '../services/windows';
import { weather } from '../services/weather';
import { listDesktopItems,openDesktopItem } from '../services/desktop';
import { resolveTheme } from '../services/theme';

type Controls={settingsChanged():Promise<void>;dataChanged():void;visibility(value:boolean):Promise<void>;applyWallpaper(id:string):Promise<IntegrationResult>;status():Promise<Record<string,unknown>>};
export function registerIPC(db:SpaceDatabase,getWindow:()=>BrowserWindow,trustedURL:(url:string)=>boolean,shortcut:()=>boolean,moveDisplay:(id:number)=>Promise<void>,refreshWallpaper:()=>Promise<IntegrationResult>,controls:Controls){
  let fileOperation=false;
  const exclusive=async<T>(fn:()=>Promise<T>)=>{if(fileOperation)throw new Error('Finish the current file operation first.');fileOperation=true;try{return await fn();}finally{fileOperation=false;}};
  function handle(channel:string,handler:(...args:any[])=>unknown){
    ipcMain.handle(`space:${channel}`,async(event,...args:unknown[])=>{
      try{const w=getWindow();if(event.sender!==w.webContents||event.senderFrame!==w.webContents.mainFrame||!trustedURL(event.senderFrame.url))throw new Error('Request is not allowed.');return{ok:true,value:await handler(...args)};}
      catch(error){console.error(`[IPC:${channel}]`,error);return{ok:false,error:error instanceof z.ZodError?error.issues[0]?.message||'Invalid input.':error instanceof Error?error.message:'Operation failed.'};}
    });
  }
  handle('load',()=>db.snapshot());
  handle('task-save',input=>{const t=db.saveTask(taskSchema.parse(input));controls.dataChanged();return t;});
  handle('task-delete',id=>{db.deleteTask(idSchema.parse(id));controls.dataChanged();});
  handle('tasks-clear',async()=>{const answer=await dialog.showMessageBox(getWindow(),{type:'question',title:'Clear completed tasks',message:'Permanently delete all completed tasks?',detail:'Pending tasks will be retained.',buttons:['Cancel','Clear completed'],defaultId:0,cancelId:0,noLink:true});if(answer.response!==1)return false;db.clearCompleted();return true;});
  handle('event-save',input=>{const e=db.saveEvent(eventSchema.parse(input));controls.dataChanged();return e;});
  handle('event-delete',id=>{db.deleteEvent(idSchema.parse(id));controls.dataChanged();});
  handle('note-save',input=>db.saveNote(noteSchema.parse(input)));handle('note-delete',id=>db.deleteNote(idSchema.parse(id)));
  handle('settings-save',async input=>{const s=settingsSchema.parse(input);db.wallpaper(s.wallpaperId);s.startup=db.settings().startup;const saved=db.saveSettings(await resolveTheme(db,s));await controls.settingsChanged();return saved;});
  handle('layout-save',(name,layouts)=>db.saveLayout(z.string().trim().min(1).max(80).parse(name),layoutsSchema.parse(layouts)));handle('layout-delete',id=>db.deleteLayout(idSchema.parse(id)));
  handle('wallpaper-import',()=>exclusive(()=>importWallpapers(db,getWindow())));
  handle('wallpaper-apply',id=>exclusive(()=>controls.applyWallpaper(idSchema.parse(id))));
  handle('wallpaper-category',(id,category)=>db.categoryWallpaper(idSchema.parse(id),z.string().trim().min(1).max(100).parse(category)));
  handle('wallpaper-favorite',(id,favorite)=>db.favoriteWallpaper(idSchema.parse(id),z.boolean().parse(favorite)));
  handle('wallpaper-remove',id=>exclusive(async()=>{const key=idSchema.parse(id);const item=db.wallpaper(key);if(item.bundled)throw new Error('Bundled wallpapers cannot be removed.');const file=wallpaperFile(db,key);if(db.settings().wallpaperId===key){const result=await controls.applyWallpaper('bundled-alpine');if(!result.ok)throw new Error(result.message);}db.removeWallpaper(key);await fs.unlink(file).catch(console.error);}));
  handle('wallpaper-choose',()=>exclusive(async()=>{const w=await importWallpaper(db,getWindow());if(!w)return null;return{wallpaper:w,desktop:await controls.applyWallpaper(w.id),lockscreen:{ok:false,message:'Lock screen is managed in Windows Settings.'}};}));
  handle('wallpaper-refresh',refreshWallpaper);
  handle('backup',()=>exclusive(()=>backup(db,getWindow())));
  handle('restore',()=>exclusive(async()=>{const ok=await restore(db,getWindow());if(ok){await controls.settingsChanged();await refreshWallpaper();}return ok;}));
  handle('system-info',()=>({version:app.getVersion(),platform:process.platform,dataPath:db.directory,packaged:app.isPackaged,startup:startupEnabled(),notifications:Notification.isSupported(),shortcutRegistered:shortcut(),displays:screen.getAllDisplays().map(d=>({id:d.id,label:d.label,width:d.size.width,height:d.size.height,primary:d.id===screen.getPrimaryDisplay().id}))}));
  handle('integration-status',controls.status);
  handle('window',async input=>{const command=z.enum(['hide','quit','escape','minimize','maximize','fullscreen']).parse(input);if(command==='quit')app.quit();else if(command==='hide'||command==='minimize')await controls.visibility(false);else if(command==='escape')await controls.visibility(true);else throw new Error('The desktop sidebar does not use fullscreen windows.');});
  handle('display',input=>moveDisplay(z.number().int().parse(input)));
  handle('startup',input=>{const enabled=setStartup(z.boolean().parse(input));db.setSetting('startupChoice',enabled);db.saveSettings({...db.settings(),startup:enabled});return enabled;});
  handle('notify',()=>db.settings().notifications?notify('MY SPACE · Test notification','Desktop reminders are ready.'):{ok:false,message:'Enable notifications first.'});
  handle('personalize',(id,target)=>exclusive(()=>personalize(db,idSchema.parse(id),z.enum(['desktop','lockscreen']).parse(target))));
  handle('personalization-open',openPersonalization);handle('wallpaper-reveal',id=>shell.showItemInFolder(wallpaperFile(db,idSchema.parse(id))));
  handle('desktop-items',listDesktopItems);handle('desktop-open',id=>openDesktopItem(desktopItemIdSchema.parse(id)));handle('weather',()=>weather(db));
}
