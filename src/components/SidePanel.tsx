import { useEffect,useState } from 'react';
import { ChevronLeft,ChevronRight,Plus,Check,Undo2,Pencil,Trash2,Bell } from 'lucide-react';
import type { Task,WidgetId } from '../../shared/types';
import { dateKey,monthCells } from '../utils/dates';
import { run,useSpace } from '../store/useSpace';
import { Modal,type Editor,EntryEditor,Confirm } from './Editors';

export function Clock(){
  const s=useSpace(v=>v.settings);const [now,setNow]=useState(new Date());
  useEffect(()=>{const tick=()=>setNow(new Date());tick();const t=setInterval(tick,s.clockSeconds?1000:10000);return()=>clearInterval(t);},[s.clockSeconds]);
  const parts=new Intl.DateTimeFormat(undefined,{hour:'2-digit',minute:'2-digit',second:s.clockSeconds?'2-digit':undefined,hour12:!s.clock24}).formatToParts(now);
  return <section className="clock" aria-label="Current time and date" style={{textAlign:s.clockAlign,color:s.clockColor,fontFamily:`'${s.clockFont}', Consolas, monospace`}}>
    <div className="eyebrow">LOCAL SYSTEM TIME</div><div className="clock-time" style={{fontSize:`min(${s.clockSize}px, 11cqw)`,justifyContent:s.clockAlign==='left'?'flex-start':s.clockAlign==='right'?'flex-end':'center'}}><span data-testid="clock-time">{parts.filter(p=>p.type!=='dayPeriod').map(p=>p.value).join('').trim()}</span><small>{parts.find(p=>p.type==='dayPeriod')?.value}</small></div>
    <div className="clock-day">{now.toLocaleDateString(undefined,{weekday:'long'}).toUpperCase()}</div><div className="muted">{now.toLocaleDateString(undefined,{month:'long',day:'numeric',year:'numeric'}).toUpperCase()}</div>
  </section>;
}
function TaskRow({task,edit,remove}:{task:Task;edit():void;remove():void}){
  const overdue=!task.completed&&task.due_date&&task.due_date<dateKey();
  return <div className={`entry task-row ${overdue?'overdue':''}`} role="listitem"><button className="check" aria-label={`${task.completed?'Restore':'Complete'} ${task.title}`} onClick={()=>run(()=>useSpace.getState().toggleTask(task))}>{task.completed?<Undo2 size={13}/>:<span/>}</button><button className="entry-main" onClick={edit}><span className={task.completed?'completed':''}>{task.title}</span><small>{task.priority==='High'?'! HIGH · ':''}{overdue?'OVERDUE · ':''}{task.due_date||''}{task.reminder_at?' · ◷':''}</small></button><button className="icon muted" aria-label={`Delete ${task.title}`} onClick={remove}><Trash2 size={12}/></button></div>;
}
export function SidePanel({editLayout=false,focus}:{editLayout?:boolean;focus:string}){
  const {tasks,notes,events,settings:s}=useSpace();
  const [editor,setEditor]=useState<Editor|null>(null);const [deleting,setDeleting]=useState<{title:string;action():Promise<unknown>}|null>(null);
  const [month,setMonth]=useState(new Date());const [selected,setSelected]=useState<string|null>(null);
  const [tab,setTab]=useState('pending');const [query,setQuery]=useState('');const [filter,setFilter]=useState('all');const [title,setTitle]=useState('');const [adding,setAdding]=useState(false);
  useEffect(()=>{if(focus==='tasks')document.getElementById('quick-task')?.focus();if(focus==='calendar')document.getElementById('calendar-widget')?.scrollIntoView();},[focus]);
  const today=dateKey();const monthLabel=month.toLocaleDateString(undefined,{month:'long',year:'numeric'});
  const cells=monthCells(month);if(s.weekStart==='sunday'){const start=new Date(cells[0]);start.setDate(start.getDate()-1);for(let i=0;i<cells.length;i++){const d=new Date(start);d.setDate(d.getDate()+i);cells[i]=d;}}
  const matches=tasks.filter(t=>t.completed===(tab==='completed')&&`${t.title} ${t.description}`.toLowerCase().includes(query.toLowerCase())&&(filter==='all'||filter==='overdue'&&!!t.due_date&&t.due_date<today||filter===t.priority));
  const deleteTask=(t:Task)=>setDeleting({title:t.title,action:()=>window.space.deleteTask(t.id)});
  function reorder(id:WidgetId,delta:number){const order=[...s.widgetOrder];const i=order.indexOf(id);const j=i+delta;if(j<0||j>=order.length)return;[order[i],order[j]]=[order[j],order[i]];run(()=>useSpace.getState().saveSettings({widgetOrder:order}));}
  const widgets:Partial<Record<WidgetId,React.ReactNode>>={
    clock:<Clock/>,
    calendar:<section aria-label="Calendar" id="calendar-widget"><div className="section-title"><h2>[ CALENDAR.SYS ]</h2><button className="text-button" onClick={()=>setMonth(new Date())}>TODAY</button></div><div className="month-bar"><button aria-label="Previous month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}><ChevronLeft size={15}/></button><b data-testid="calendar-month">{monthLabel.toUpperCase()}</b><button aria-label="Next month" onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}><ChevronRight size={15}/></button></div><div className="calendar-grid" role="grid" aria-label={monthLabel}>
      {(s.weekStart==='monday'?['M','T','W','T','F','S','S']:['S','M','T','W','T','F','S']).map((d,i)=><span className="weekday" role="columnheader" key={i}>{d}</span>)}
      {cells.map(d=>{const key=dateKey(d);const marked=events.some(e=>e.start_date.slice(0,10)<=key&&e.end_date.slice(0,10)>=key)||notes.some(n=>n.date===key)||tasks.some(t=>t.due_date===key&&!t.completed);return <button role="gridcell" key={key} aria-label={key} aria-selected={selected===key} aria-current={today===key?'date':undefined} className={`day ${d.getMonth()!==month.getMonth()?'outside':''} ${today===key?'today':''} ${selected===key?'selected':''}`} onClick={()=>setSelected(key)}>{d.getDate()}{marked&&<i/>}</button>;})}
    </div></section>,
    tasks:<section aria-label="Tasks"><div className="section-title"><h2>[ TASKS.TXT ]</h2><button className="icon" aria-label="New detailed task" onClick={()=>setEditor({kind:'task'})}><Plus size={15}/></button></div><div className="tabs"><button aria-pressed={tab==='pending'} onClick={()=>setTab('pending')}>Pending {tasks.filter(t=>!t.completed).length}</button><button aria-pressed={tab==='completed'} onClick={()=>setTab('completed')}>Completed {tasks.filter(t=>t.completed).length}</button></div>
      {tab==='pending'&&<form className="quick-add" onSubmit={e=>{e.preventDefault();if(adding||!title.trim())return;setAdding(true);run(async()=>{try{await useSpace.getState().addTask(title);setTitle('');}finally{setAdding(false);}});}}><span>&gt;</span><input id="quick-task" aria-label="Add a task" placeholder="Type a task…" maxLength={250} value={title} onChange={e=>setTitle(e.target.value)}/><button aria-label="Add task" disabled={adding||!title.trim()}><Plus size={14}/></button></form>}
      <div className="task-tools"><input aria-label="Search tasks" placeholder="/ search" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Filter tasks" value={filter} onChange={e=>setFilter(e.target.value)}>{['all','overdue','High','Medium','Low'].map(v=><option key={v} value={v}>{v==='all'?'All priorities':v}</option>)}</select></div>
      <div className="entry-list" role="list">{matches.length?matches.map(t=><TaskRow key={t.id} task={t} edit={()=>setEditor({kind:'task',item:t})} remove={()=>deleteTask(t)}/>):<p className="empty">{tab==='pending'?'> No pending tasks.':'> No completed tasks.'}</p>}</div>
      {tab==='completed'&&tasks.some(t=>t.completed)&&<button className="text-button danger" onClick={()=>run(async()=>{await window.space.clearCompleted();await useSpace.getState().reload();})}>Clear completed…</button>}
    </section>,
    notes:<section aria-label="Notes"><div className="section-title"><h2>[ NOTES.LOG ]</h2><div className="actions"><button className="text-button" onClick={()=>setEditor({kind:'note',date:today})}>DAILY</button><button className="icon" aria-label="New quick note" onClick={()=>setEditor({kind:'note'})}><Plus size={15}/></button></div></div><div className="entry-list notes-list">{notes.filter(n=>!n.date||n.date===today).map(n=><div className="entry" key={n.id}><button className="entry-main" onClick={()=>setEditor({kind:'note',item:n})}><span>{n.title||'Untitled'}</span><small>{n.date?'TODAY · ':''}{n.content.slice(0,90)}</small></button><button className="icon muted" aria-label={`Delete note ${n.title}`} onClick={()=>setDeleting({title:n.title,action:()=>window.space.deleteNote(n.id)})}><Trash2 size={12}/></button></div>)}{!notes.some(n=>!n.date||n.date===today)&&<p className="empty">&gt; Capture a thought. Keep it local.</p>}</div></section>,
  };
  const reminders=[...tasks.filter(t=>!t.completed&&t.reminder_at).map(t=>({id:t.id,title:t.title,time:t.reminder_at!,open:()=>setEditor({kind:'task',item:t})})),...events.filter(e=>e.reminder_at).map(e=>({id:e.id,title:e.title,time:e.reminder_at!,open:()=>setEditor({kind:'event',item:e})}))].sort((a,b)=>a.time.localeCompare(b.time));
  widgets.reminders=<section className="reminders"><div className="section-title"><h2>[ REMINDERS ]</h2><Bell size={12}/></div>{reminders.length?<div className="entry-list">{reminders.map(r=><button className="entry-main reminder" key={r.id} onClick={r.open}><span>{r.title}</span><small>{new Date(r.time).toLocaleString()}</small></button>)}</div>:<p className="empty">&gt; No reminders scheduled.</p>}<div className="muted tiny">{s.notifications?'● BACKGROUND NOTIFICATIONS ENABLED':'○ NOTIFICATIONS DISABLED'}</div></section>;
  return <>
    {s.widgetOrder.filter(id=>s.visible[id]&&widgets[id]).map(id=><div className="widget" key={id}>{editLayout&&<div className="layout-tools"><span>{id.toUpperCase()}</span><button aria-label={`Move ${id} up`} onClick={()=>reorder(id,-1)}>↑</button><button aria-label={`Move ${id} down`} onClick={()=>reorder(id,1)}>↓</button><button onClick={()=>run(()=>useSpace.getState().saveSettings({visible:{...s.visible,[id]:false}}))}>Hide</button></div>}{widgets[id]}</div>)}
    {selected&&!editor&&<Modal title={`SELECTED DATE · ${selected}`} onClose={()=>setSelected(null)}><div className="actions wrap"><button onClick={()=>setEditor({kind:'task',date:selected})}>+ Task</button><button onClick={()=>setEditor({kind:'note',date:selected})}>+ Note</button><button onClick={()=>setEditor({kind:'event',date:selected})}>+ Event</button></div>
      <h3>Tasks</h3>{tasks.filter(t=>t.due_date===selected).map(t=><TaskRow key={t.id} task={t} edit={()=>setEditor({kind:'task',item:t})} remove={()=>deleteTask(t)}/>)}
      <h3>Notes</h3>{notes.filter(n=>n.date===selected).map(n=><div className="entry" key={n.id}><button className="entry-main" onClick={()=>setEditor({kind:'note',item:n})}>{n.title}<small>{n.content.slice(0,100)}</small></button><button aria-label={`Delete note ${n.title}`} onClick={()=>setDeleting({title:n.title,action:()=>window.space.deleteNote(n.id)})}><Trash2 size={12}/></button></div>)}
      <h3>Events</h3>{events.filter(e=>e.start_date.slice(0,10)<=selected&&e.end_date.slice(0,10)>=selected).map(e=><div className="entry" key={e.id}><button className="entry-main" onClick={()=>setEditor({kind:'event',item:e})}>{e.title}<small>{e.start_date.slice(11)} → {e.end_date.slice(11)}</small></button><button aria-label={`Delete event ${e.title}`} onClick={()=>setDeleting({title:e.title,action:()=>window.space.deleteEvent(e.id)})}><Trash2 size={12}/></button></div>)}
      {!tasks.some(t=>t.due_date===selected)&&!notes.some(n=>n.date===selected)&&!events.some(e=>e.start_date.slice(0,10)<=selected&&e.end_date.slice(0,10)>=selected)&&<p className="empty">No entries. Add a task, note or event above.</p>}
    </Modal>}
    {editor&&<EntryEditor key={`${editor.kind}-${editor.item?.id||'new'}`} editor={editor} onClose={()=>setEditor(null)}/>}
    {deleting&&<Confirm title={deleting.title} onConfirm={deleting.action} onClose={()=>setDeleting(null)}/>}
  </>;
}
