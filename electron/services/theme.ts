import sharp from 'sharp';
import type { Settings } from '../../shared/types';
import { wallpaperFile } from './files';
import type { SpaceDatabase } from '../database';

export function readableAccent(hex: string): string {
  let rgb = [1,3,5].map(i => parseInt(hex.slice(i,i+2),16));
  const luminance = (c: number[]) => c.map(v => v / 255).map(v => v <= .04045 ? v/12.92 : ((v+.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
  // 4.5:1 against the darkest opaque fallback panel (#101813).
  while ((luminance(rgb)+.05)/(.0082+.05) < 4.5) rgb=rgb.map(v=>Math.min(255,v+8));
  return '#'+rgb.map(v=>Math.round(v).toString(16).padStart(2,'0')).join('').toUpperCase();
}
export async function imageAccent(file: string): Promise<string> {
  const { data, info } = await sharp(file).resize(64,64,{fit:'inside'}).removeAlpha().raw().toBuffer({resolveWithObject:true});
  const buckets = new Map<number,{score:number;rgb:number[];n:number}>();
  for(let i=0;i<data.length;i+=info.channels) {
    const rgb=[data[i],data[i+1],data[i+2]]; const max=Math.max(...rgb),min=Math.min(...rgb);
    if(max<30 || min>235 || max-min<20) continue;
    const key=(rgb[0]>>5)*64+(rgb[1]>>5)*8+(rgb[2]>>5);
    const b=buckets.get(key)||{score:0,rgb:[0,0,0],n:0}; b.score+=(max-min)/255+.15; b.rgb=b.rgb.map((v,j)=>v+rgb[j]); b.n++;buckets.set(key,b);
  }
  const dominant=[...buckets.values()].sort((a,b)=>b.score-a.score)[0];
  if(!dominant) return '#39FF88';
  const rgb=dominant.rgb.map(v=>Math.round(v/dominant.n)); const max=Math.max(...rgb);
  return readableAccent('#'+rgb.map(v=>Math.round(v/max*240).toString(16).padStart(2,'0')).join(''));
}
export async function resolveTheme(db: SpaceDatabase, settings: Settings): Promise<Settings> {
  return { ...settings, appearance:'dark', fullScreen:false, accent:settings.themeMode==='classic'?'#39FF88':settings.themeMode==='automatic'?await imageAccent(wallpaperFile(db,settings.wallpaperId)):readableAccent(settings.accent) };
}
