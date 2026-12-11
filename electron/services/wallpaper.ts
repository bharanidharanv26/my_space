import type { SpaceDatabase } from '../database';
import { personalize } from './windows';
import { resolveTheme } from './theme';
import type { IntegrationResult } from '../../shared/types';

export class WallpaperService {
  private timer?: NodeJS.Timeout;
  private queue: Promise<unknown> = Promise.resolve();
  constructor(private db: SpaceDatabase, private changed: () => void) {}
  apply(id: string): Promise<IntegrationResult> {
    const operation = this.queue.then(async () => {
      this.db.wallpaper(id);
      const settings=await resolveTheme(this.db,{...this.db.settings(),wallpaperId:id});
      const result=process.env.MY_SPACE_DISABLE_WALLPAPER==='1'?{ok:true,message:'Wallpaper application disabled in this test profile.'}:await personalize(this.db,id,'desktop');
      if(!result.ok) return result;
      this.db.saveSettings({...this.db.settings(),wallpaperId:id,appearance:settings.appearance,fullScreen:settings.fullScreen,accent:settings.accent});
      this.db.setSetting('wallpaperApplied',true); this.changed(); return result;
    });
    this.queue=operation.catch(()=>{}); return operation;
  }
  refresh(){return this.apply(this.db.settings().wallpaperId);}
  start(){
    this.stop(); const s=this.db.settings(); if(!s.rotation)return;
    this.timer=setTimeout(async()=>{
      const all=this.db.wallpapers(); const favorites=all.filter(w=>w.is_favorite);const pool=favorites.length?favorites:all;
      const next=pool[(pool.findIndex(w=>w.id===this.db.settings().wallpaperId)+1)%pool.length];
      try{if(next)await this.apply(next.id);}catch(error){console.error('[wallpaper rotation]',error);}finally{this.start();}
    },s.rotationMinutes*60000);this.timer.unref();
  }
  stop(){if(this.timer)clearTimeout(this.timer);}
}
