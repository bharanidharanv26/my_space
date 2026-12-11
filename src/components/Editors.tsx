import { useEffect,useRef,useState,type ReactNode } from 'react';
import type { Task,CalendarEvent,Note } from '../../shared/types';
import { run,useSpace } from '../store/useSpace';
import { dateKey } from '../utils/dates';

export function Modal({title,onClose,children}:{title:string;onClose():void;children:ReactNode}){
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const d=ref.current!;d.showModal();return()=>d.close();},[]);
  return <dialog ref={ref} aria-label={title} onCancel={onClose}><div className="dialog-head"><h2>{title}</h2><button aria-label="Close dialog" onClick={onClose}>×</button></div>{children}</dialog>;
}
export type Editor={kind:'task';item?:Task;date?:string}|{kind:'event';item?:CalendarEvent;date?:string}|{kind:'note';item?:Note;date?:string};
export function EntryEditor({editor,onClose}:{editor:Editor;onClose():void}){
  const item=editor.item;
  const [title,setTitle]=useState(item?.title||'');const [content,setContent]=useState(editor.kind==='note'?editor.item?.content||'':editor.item?.description||'');
  const [date,setDate]=useState(editor.kind==='task'?editor.item?.due_date||editor.date||'':editor.kind==='note'?editor.item?.date||editor.date||'':editor.date||dateKey());
  const [priority,setPriority]=useState<Task['priority']>(editor.kind==='task'?editor.item?.priority||useSpace.getState().settings.defaultPriority:'Medium');
  const [start,setStart]=useState(editor.kind==='event'?editor.item?.start_date||`${date}T09:00`:'');
  const [end,setEnd]=useState(editor.kind==='event'?editor.item?.end_date||`${date}T10:00`:'');
  const [reminder,setReminder]=useState(editor.kind!=='note'?editor.item?.reminder_at||'':'');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  async function save(){
    setBusy(true);setError('');
    try{
      if(editor.kind==='task')await window.space.saveTask({id:item?.id,title,description:content,due_date:date||null,priority,completed:editor.item?.completed||false,reminder_at:reminder||null});
      else if(editor.kind==='event')await window.space.saveEvent({id:item?.id,title,description:content,start_date:start,end_date:end,reminder_at:reminder||null});
      else await window.space.saveNote({id:item?.id,title,content,date:date||null});
      await useSpace.getState().reload();onClose();
    }catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}
  }
  return <Modal title={`${item?'EDIT':'NEW'} ${editor.kind.toUpperCase()}`} onClose={onClose}><form onSubmit={e=>{e.preventDefault();void save();}}>
    <label>Title<input autoFocus required maxLength={250} value={title} onChange={e=>setTitle(e.target.value)}/></label>
    <label>{editor.kind==='note'?'Content':'Description'}<textarea rows={5} maxLength={editor.kind==='note'?200000:20000} value={content} onChange={e=>setContent(e.target.value)}/></label>
    {editor.kind!=='event'&&<label>{editor.kind==='task'?'Due date':'Date (empty for quick note)'}<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>}
    {editor.kind==='task'&&<label>Priority<select aria-label="Priority" value={priority} onChange={e=>setPriority(e.target.value as Task['priority'])}>{['Low','Medium','High'].map(p=><option key={p}>{p}</option>)}</select></label>}
    {editor.kind==='event'&&<><label>Starts<input type="datetime-local" required value={start} onChange={e=>setStart(e.target.value)}/></label><label>Ends<input type="datetime-local" required min={start} value={end} onChange={e=>setEnd(e.target.value)}/></label></>}
    {editor.kind!=='note'&&<label>Reminder (local time)<input type="datetime-local" value={reminder} onChange={e=>setReminder(e.target.value)}/></label>}
    {error&&<p role="alert" className="error">{error}</p>}
    <div className="actions"><button type="button" onClick={onClose}>Cancel</button><button className="primary" disabled={busy} type="submit">{busy?'Saving…':'Save'}</button></div>
  </form></Modal>;
}
export function Confirm({title,onConfirm,onClose}:{title:string;onConfirm():Promise<unknown>;onClose():void}){
  const [busy,setBusy]=useState(false);
  return <Modal title="CONFIRM DELETE" onClose={onClose}><p>Delete “{title}” permanently?</p><div className="actions"><button onClick={onClose}>Cancel</button><button className="danger" disabled={busy} onClick={()=>run(async()=>{setBusy(true);try{await onConfirm();await useSpace.getState().reload();onClose();}finally{setBusy(false);}})}>Delete</button></div></Modal>;
}
