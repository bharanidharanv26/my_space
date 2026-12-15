import {afterEach,describe,it,expect,vi} from 'vitest';
import {mkdtempSync,rmSync,mkdirSync} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {SpaceDatabase} from '../../electron/database';
import {ReminderService} from '../../electron/services/reminders';
import {imageAccent,readableAccent} from '../../electron/services/theme';
import sharp from 'sharp';
import {defaultSettings} from '../../shared/defaults';
import {taskSchema} from '../../shared/validation';
const temp=os.tmpdir();
let directory='',db:SpaceDatabase|undefined;
function open(){directory=mkdtempSync(path.join(temp,'sidebar-'));mkdirSync(path.join(directory,'wallpapers'));return db=new SpaceDatabase(directory,path.resolve('public'));}
afterEach(()=>{db?.close();if(directory)rmSync(directory,{recursive:true,force:true});db=undefined;directory='';});
const task={title:'Remember',description:'',due_date:null,priority:'High' as const,completed:false};
describe('desktop sidebar persistence',()=>{
  it('migrates version 2 notes and completed tasks without losing records',()=>{let d=open();d.db.exec("INSERT INTO notes VALUES ('legacy-note','Old note','Retained','2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'); DROP TABLE quick_notes; DROP TABLE calendar_notes; DROP TABLE reminder_deliveries; DROP INDEX task_reminders; ALTER TABLE tasks DROP COLUMN reminder_at; ALTER TABLE tasks DROP COLUMN completed_at; ALTER TABLE calendar_events DROP COLUMN reminder_at; PRAGMA user_version=2;");d.db.prepare('INSERT INTO tasks VALUES (?,?,?,?,?,?,?,?)').run('legacy-task','Old task','',null,'Medium',1,'2026-01-01T00:00:00.000Z','2026-01-02T00:00:00.000Z');d.close();db=d=new SpaceDatabase(directory,path.resolve('public'));expect(d.snapshot().notes[0]).toMatchObject({id:'legacy-note',content:'Retained',date:null});expect(d.snapshot().tasks[0]).toMatchObject({completed:true,completed_at:'2026-01-02T00:00:00.000Z'});expect(d.setting('wallpaperApplied',false)).toBe(true);});
  it('records completion time, retains it on edits, clears it when restored',()=>{const d=open();const t=d.saveTask(task);const done=d.saveTask({...task,id:t.id,completed:true});expect(done.completed_at).toBeTruthy();const edited=d.saveTask({...task,id:t.id,title:'Edited',completed:true});expect(edited.completed_at).toBe(done.completed_at);const restored=d.saveTask({...task,id:t.id,completed:false});expect(restored.completed_at).toBeNull();d.clearCompleted();expect(d.snapshot().tasks).toHaveLength(1);});
  it('keeps calendar-specific and quick notes distinct, including moving a note',()=>{const d=open();const n=d.saveNote({title:'Dated',content:'One',date:'2026-12-11'});expect(d.snapshot().notes[0].date).toBe('2026-12-11');d.saveNote({id:n.id,title:'Quick',content:'Two',date:null});expect(d.snapshot().notes).toHaveLength(1);expect(d.snapshot().notes[0]).toMatchObject({title:'Quick',date:null});d.deleteNote(n.id);expect(d.snapshot().notes).toEqual([]);});
  it('rejects malformed local reminder timestamps',()=>{expect(taskSchema.safeParse({...task,reminder_at:'2026-02-30T10:00'}).success).toBe(false);expect(taskSchema.safeParse({...task,reminder_at:'2026-01-01T25:00'}).success).toBe(false);});
});
describe('reminder delivery',()=>{
  it('delivers overdue reminders only once across restarts and rearms changed times',()=>{let d=open();const t=d.saveTask({...task,reminder_at:'2026-12-11T10:00'});const send=vi.fn((_title:string,_body:string)=>({ok:true,message:'Accepted'}));let service=new ReminderService(d,send);expect(service.tick(new Date(2026,11,11,11))).toBe(1);expect(service.tick(new Date(2026,11,11,12))).toBe(0);expect(send.mock.calls[0][0]).toContain('Overdue');d.close();db=d=new SpaceDatabase(directory,path.resolve('public'));service=new ReminderService(d,send);expect(service.tick(new Date(2026,11,11,13))).toBe(0);d.saveTask({...task,id:t.id,reminder_at:'2026-12-11T12:00'});expect(service.tick(new Date(2026,11,11,13))).toBe(1);});
  it('skips completed and future reminders; honors notification preference',()=>{const d=open();d.saveTask({...task,completed:true,reminder_at:'2026-12-10T10:00'});d.saveTask({...task,reminder_at:'2026-12-12T10:00'});const send=vi.fn(()=>({ok:true,message:''}));const s=new ReminderService(d,send);expect(s.tick(new Date(2026,11,11))).toBe(0);d.saveSettings({...defaultSettings,notifications:false});expect(s.tick(new Date(2026,11,15))).toBe(0);expect(send).not.toHaveBeenCalled();});
  it('retries rejected submissions rather than marking them delivered',()=>{const d=open();d.saveTask({...task,reminder_at:'2026-12-10T10:00'});const error=vi.spyOn(console,'error').mockImplementation(()=>{});try{const send=vi.fn().mockReturnValueOnce({ok:false,message:'Unavailable'}).mockReturnValue({ok:true,message:'OK'});const s=new ReminderService(d,send);expect(s.tick(new Date(2026,11,11))).toBe(0);expect(s.tick(new Date(2026,11,11))).toBe(1);expect(s.tick(new Date(2026,11,11))).toBe(0);}finally{error.mockRestore();}});
});
describe('dominant wallpaper colors',()=>{
  it('keeps green, blue, red, purple, cyan and amber accents readable',async()=>{open();for(const color of ['#008800','#0033BB','#BB0000','#7700BB','#008888','#BB8800']){const file=path.join(directory,`${color.slice(1)}.png`);await sharp({create:{width:32,height:32,channels:3,background:color}}).png().toFile(file);const accent=await imageAccent(file);expect(accent).toMatch(/^#[0-9A-F]{6}$/);expect(readableAccent(accent)).toBe(accent);const input=[1,3,5].map(i=>parseInt(color.slice(i,i+2),16));const output=[1,3,5].map(i=>parseInt(accent.slice(i,i+2),16));expect(output.indexOf(Math.max(...output))).toBe(input.indexOf(Math.max(...input)));}});
  it('uses green for neutral images and lifts dark custom colors',async()=>{open();const file=path.join(directory,'gray.png');await sharp({create:{width:20,height:20,channels:3,background:'#333333'}}).png().toFile(file);expect(await imageAccent(file)).toBe('#39FF88');expect(readableAccent('#000000')).not.toBe('#000000');});
});
