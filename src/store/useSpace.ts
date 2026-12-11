import { create } from 'zustand';
import { defaultSettings } from '../../shared/defaults';
import type { Settings,Task,Snapshot,WallpaperChange } from '../../shared/types';

type Store=Snapshot & {loaded:boolean;message:string;error:string;busy:boolean;reload():Promise<void>;saveSettings(patch:Partial<Settings>):Promise<void>;addTask(title:string,date?:string|null):Promise<void>;toggleTask(task:Task):Promise<void>;removeTask(id:string):Promise<void>;changeWallpaper():Promise<WallpaperChange|null>;report(message:string):void;fail(error:unknown):void;dismiss():void;};
export const useSpace=create<Store>((set,get)=>({
  tasks:[],events:[],notes:[],wallpapers:[],layouts:[],settings:structuredClone(defaultSettings),loaded:false,message:'',error:'',busy:false,
  reload:async()=>{try{const snapshot=await window.space.load();set({...snapshot,loaded:true});}catch(error){get().fail(error);}},
  saveSettings:async patch=>{const settings=await window.space.saveSettings({...get().settings,...patch});set({settings});},
  addTask:async(title,date=null)=>{if(!title.trim())return;const task=await window.space.saveTask({title:title.trim(),description:'',due_date:date,priority:get().settings.defaultPriority,completed:false,reminder_at:null});set(s=>({tasks:[task,...s.tasks]}));},
  toggleTask:async task=>{
    // Move immediately; roll back to persisted data if saving fails.
    set(s=>({tasks:s.tasks.map(t=>t.id===task.id?{...t,completed:!t.completed}:t)}));
    try{const next=await window.space.saveTask({id:task.id,title:task.title,description:task.description,due_date:task.due_date,priority:task.priority,reminder_at:task.reminder_at,completed:!task.completed});set(s=>({tasks:s.tasks.map(t=>t.id===next.id?next:t)}));}catch(error){await get().reload();throw error;}
  },
  removeTask:async id=>{await window.space.deleteTask(id);set(s=>({tasks:s.tasks.filter(t=>t.id!==id)}));},
  changeWallpaper:async()=>{const result=await window.space.chooseWallpaper();await get().reload();return result;},
  report:message=>set({message,error:''}),fail:error=>set({error:error instanceof Error?error.message:String(error),message:''}),dismiss:()=>set({error:'',message:''}),
}));
export function run(action:()=>Promise<unknown>){void action().catch(useSpace.getState().fail);}
