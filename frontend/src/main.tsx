import {StrictMode,useEffect,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,NavLink,Route,Routes,Link,useLocation} from 'react-router-dom'
import {Activity,AudioLines,BookOpen,ChartNoAxesCombined,ChevronRight,CircleHelp,Cpu,Database,FileText,FlaskConical,LayoutDashboard,Menu,Network,Radio,ScanLine,Settings2,Shield,ShieldAlert,Sparkles,Monitor, X} from 'lucide-react'
import {MotionConfig} from 'framer-motion'
import {apiUrl,docsUrl,useData,type Settings,type Health} from './api'
import {Workspace} from './workspace'
import {DashboardPage} from './dashboard'
import {Investigation, Traffic, Lab, Replay, Explain} from './workflow'
import {DatasetPage, ModelPage, Failures} from './research'
import {Assistant, Reports, System} from './support'
import '@fontsource-variable/inter/wght.css'
import '@fontsource-variable/space-grotesk/wght.css'
import './style.css'

const navigation=[
  {name:'OPERATIONS',links:[
    {to:'/',label:'Command Center',icon:LayoutDashboard},{to:'/traffic',label:'Traffic Monitor',icon:Network},
    {to:'/lab',label:'Detection Lab',icon:FlaskConical},{to:'/replay',label:'Traffic Replay',icon:AudioLines},
    {to:'/investigations',label:'Investigations',icon:ShieldAlert}]},
  {name:'INTELLIGENCE',links:[
    {to:'/explain',label:'Explainable AI',icon:ScanLine},{to:'/model',label:'Model Intelligence',icon:ChartNoAxesCombined},
    {to:'/dataset',label:'Dataset Explorer',icon:Database},{to:'/failures',label:'Failure Inspector',icon:Activity},
    {to:'/assistant',label:'Security Assistant',icon:Sparkles}]},
  {name:'WORKSPACE',links:[{to:'/reports',label:'Incident Reports',icon:FileText},{to:'/settings',label:'Settings',icon:Settings2}]}
]
function App(){
  const location=useLocation()
  const active=navigation.flatMap(group=>group.links).find(item=>item.to===location.pathname)
  const [menu,setMenu]=useState(false)
  const [version,setVersion]=useState(0)
  const [stream,setStream]=useState(false)
  const refresh=()=>setVersion(v=>v+1)
  const health=useData<Health>('/health')
  const config=useData<Settings>('/settings',version)
  useEffect(()=>{
    const events=new EventSource(apiUrl('/events'))
    events.onopen=()=>setStream(true)
    events.onmessage=refresh
    events.onerror=()=>setStream(false)
    const timer=window.setInterval(health.refresh,12000)
    return ()=>{events.close();clearInterval(timer)}
  },[health.refresh])
  useEffect(()=>{setMenu(false);window.scrollTo(0,0)},[location.pathname])
  useEffect(()=>{document.documentElement.dataset.appearance=config.data?.appearance??'midnight'},[config.data?.appearance])
  const isLocal=['127.0.0.1','localhost','::1'].includes(window.location.hostname)
  const apiConnected=!health.error&&(stream||Boolean(health.data))
  return <Workspace.Provider value={{version,health:health.data,refresh}}><MotionConfig reducedMotion="user">
    <a className="skip" href="#main">Skip to content</a>
    <div className="shell">
      {menu&&<button className="scrim" onClick={()=>setMenu(false)} aria-label="Close navigation"/>}
      <aside className={'sidebar '+(menu?'open':'')}>
        <Link className="brand" to="/"><span className="brand-logo"><Shield size={25}/><Activity className="brand-line" size={15}/></span><span><strong>AI CYBER<span className="brand-accent"> GUARDIAN</span></strong><small>INTRUSION DETECTION SOC</small></span></Link>
        <button className="icon-button close-menu" onClick={()=>setMenu(false)} aria-label="Close menu"><X size={20}/></button>
        <nav aria-label="Main navigation">{navigation.map(group=><div className="nav-group" key={group.name}><h2>{group.name}</h2>{group.links.map(({to,label,icon:Icon})=>
          <NavLink end={to==='/'} to={to} key={to}><Icon size={17}/><span>{label}</span></NavLink>)}</div>)}</nav>
        <div className="sidebar-footer"><span className="system-glyph"><Radio size={16}/></span><div><b>{isLocal?'Local workspace':'Cloud SOC workspace'}</b><small>{health.error?'API unavailable':stream?'API connected':'Connecting to API'}</small></div><span className={'status-dot '+(stream?'online':'')}/></div>
      </aside>
      <div className="body">
        <div className="topbar">
          <div className="breadcrumb"><button className="icon-button menu-toggle" onClick={()=>setMenu(true)} aria-label="Open navigation"><Menu size={20}/></button><Monitor size={15}/><span>Workspace</span><ChevronRight size={13}/><strong>{active?.label??'Workspace'}</strong></div>
          <div className="top-actions"><span className="offline-label"><span className={'status-dot '+(apiConnected?'online':'')}/> {isLocal?'Offline environment':health.error?'API unreachable':apiConnected?'Live SOC connected':'Connecting to SOC'}</span><Link className="icon-button" to="/settings" aria-label="System health" title="System health"><Cpu size={17}/></Link><a className="icon-button" href={docsUrl()} target="_blank" rel="noreferrer" aria-label="API documentation" title="API documentation"><BookOpen size={17}/></a></div>
        </div>
        <main id="main" tabIndex={-1}><Routes>
          <Route path="/" element={<DashboardPage/>}/><Route path="/traffic" element={<Traffic/>}/><Route path="/lab" element={<Lab/>}/><Route path="/replay" element={<Replay/>}/>
          <Route path="/investigations" element={<Investigation/>}/><Route path="/explain" element={<Explain/>}/><Route path="/model" element={<ModelPage/>}/><Route path="/dataset" element={<DatasetPage/>}/>
          <Route path="/failures" element={<Failures/>}/><Route path="/assistant" element={<Assistant/>}/><Route path="/reports" element={<Reports/>}/><Route path="/settings" element={<System/>}/>
          <Route path="*" element={<div className="empty"><CircleHelp/>Page not found <Link to="/">Return to Command Center</Link></div>}/>
        </Routes></main>
        <footer className="footer"><span>AI Cyber Guardian</span><span>Detect. Understand. Defend.</span></footer>
      </div>
    </div>
  </MotionConfig></Workspace.Provider>
}
createRoot(document.getElementById('root')!).render(<StrictMode><BrowserRouter><App/></BrowserRouter></StrictMode>)
