import type { SpaceDatabase } from '../database';
import type { IntegrationResult } from '../../shared/types';

export class ReminderService {
  private timer?: NodeJS.Timeout;
  constructor(private db: SpaceDatabase, private send: (title:string,body:string)=>IntegrationResult) {}
  tick(now = new Date()) {
    if(!this.db.settings().notifications) return 0;
    const items = this.db.db.prepare("SELECT 'task' AS kind,id,title,description,reminder_at FROM tasks WHERE completed=0 AND reminder_at IS NOT NULL UNION ALL SELECT 'event' AS kind,id,title,description,reminder_at FROM calendar_events WHERE reminder_at IS NOT NULL").all() as {kind:string;id:string;title:string;description:string;reminder_at:string}[];
    let count=0;
    for(const item of items) {
      const due=new Date(item.reminder_at).getTime(); if(!Number.isFinite(due)||due>now.getTime())continue;
      const key=`${item.kind}:${item.id}:${item.reminder_at}`;
      const claim=this.db.db.prepare('INSERT OR IGNORE INTO reminder_deliveries (key,delivered_at,title) VALUES (?,?,?)').run(key,now.toISOString(),item.title);
      if(!claim.changes)continue;
      try {
        const late=now.getTime()-due>60000?'Overdue reminder · ':'';
        const result=this.send(`${late}${item.title}`,item.description||`${item.kind==='task'?'Task':'Event'} scheduled for ${new Date(item.reminder_at).toLocaleString()}`);
        if(!result.ok)throw new Error(result.message);
        count++;
      } catch(error) { this.db.db.prepare('DELETE FROM reminder_deliveries WHERE key=?').run(key); console.error('[reminder]',error); }
      if(count>=5)break;
    }
    return count;
  }
  schedule() {
    this.stop(); this.tick(); if(!this.db.settings().notifications)return;
    const rows=this.db.db.prepare("SELECT 'task:'||id||':'||reminder_at AS key,reminder_at FROM tasks WHERE completed=0 AND reminder_at IS NOT NULL UNION ALL SELECT 'event:'||id||':'||reminder_at AS key,reminder_at FROM calendar_events WHERE reminder_at IS NOT NULL").all() as {key:string;reminder_at:string}[];
    let wait=60000;
    for(const r of rows) if(!this.db.db.prepare('SELECT 1 FROM reminder_deliveries WHERE key=?').get(r.key)) wait=Math.min(wait,Math.max(1000,new Date(r.reminder_at).getTime()-Date.now()));
    this.timer=setTimeout(()=>this.schedule(),wait);this.timer.unref();
  }
  stop(){if(this.timer)clearTimeout(this.timer);}
}
