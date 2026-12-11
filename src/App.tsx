import { useEffect,useState,type CSSProperties } from 'react';
import { Settings,Image,Minus,SlidersHorizontal,ArrowLeft,X } from 'lucide-react';
import { SidePanel } from './components/SidePanel';
import { Gallery,SettingsPanel } from './components/SettingsPanel';
import { useSpace,run } from './store/useSpace';

export default function App(){
  const {loaded,settings,error,message}=useSpace();const [page,setPage]=useState('home');const [editing,setEditing]=useState(false);const [focus,setFocus]=useState('');
  useEffect(()=>{void useSpace.getState().reload();const off=window.space.onChanged(()=>void useSpace.getState().reload());const nav=window.space.onNavigate(p=>{if(p==='tasks'||p==='calendar'){setPage('home');setFocus(`${p}`);}else setPage(p);});return()=>{off();nav();};},[]);
  useEffect(()=>{if(!message)return;const t=setTimeout(()=>useSpace.getState().dismiss(),5000);return()=>clearTimeout(t);},[message]);
  if(!loaded)return <div className="loading-screen"><h1>MY SPACE_</h1><p>{error||'CONNECTING TO LOCAL SYSTEM…'}</p>{error&&<button onClick={()=>void useSpace.getState().reload()}>Retry</button>}</div>;
  return <main className="sidebar" style={{'--accent':settings.accent,'--opacity':settings.opacity/100,'--radius':`${settings.radius}px`,fontFamily:`'${settings.fontFamily}', Consolas, monospace`,fontSize:settings.fontSize} as CSSProperties}>
    <header className="app-header"><div><h1>MY SPACE<span>_</span></h1><div className="system-status"><i/> SYSTEM STATUS: ONLINE</div></div><div className="actions"><button className="icon" aria-label="Hide My Space" onClick={()=>run(()=>window.space.window('hide'))}><Minus size={16}/></button></div></header>
    <nav className="toolbar">{page!=='home'?<button onClick={()=>setPage('home')}><ArrowLeft size={13}/> Desktop</button>:<button aria-pressed={editing} onClick={()=>setEditing(!editing)}><SlidersHorizontal size={13}/>{editing?'Done editing':'Edit layout'}</button>}<div className="actions"><button className="icon" aria-label="Wallpaper Gallery" title="Wallpaper Gallery" onClick={()=>setPage('gallery')}><Image size={15}/></button><button className="icon" aria-label="Open Settings" title="Settings" onClick={()=>setPage('settings')}><Settings size={15}/></button></div></nav>
    <div className="scroll-content">{page==='settings'?<SettingsPanel initial={editing?'Widget Layout':'General'}/>:page==='gallery'?<Gallery/>:<SidePanel editLayout={editing} focus={focus}/>}</div>
    <footer><span>LOCAL // PRIVATE // YOURS</span><span className="online">●</span></footer>
    {(error||message)&&<div className={`notice ${error?'error':''}`} role={error?'alert':'status'}><span>{error||message}</span><button className="icon" aria-label="Dismiss message" onClick={()=>useSpace.getState().dismiss()}><X size={14}/></button></div>}
  </main>;
}
