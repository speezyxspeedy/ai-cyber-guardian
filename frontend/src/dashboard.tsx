import {useId,useState,type PointerEvent} from 'react'
import {motion,useReducedMotion} from 'framer-motion'
import {Activity,ArrowRight,CalendarDays,ChevronRight,Cpu,FileUp,Layers3,Radar,Radio,ShieldAlert,ShieldCheck,Siren,TriangleAlert} from 'lucide-react'
import {Link} from 'react-router-dom'
import {Area,AreaChart,CartesianGrid,Cell,Pie,PieChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {type Analysis,type Dashboard,fmt,pct,query,time,useData} from './api'
import {HeroBanner3D} from './HeroBanner3D'
import {Badge,ButtonLink,Empty,ErrorLine,Panel,Pending,Select,Stat,palette,severityColors,tick,tooltip} from './ui'
import {useWorkspace} from './workspace'

export function DashboardPage(){
  const {version,health}=useWorkspace()
  const [range,setRange]=useState('')
  const [session,setSession]=useState('')
  const [tab,setTab]=useState('class')
  const [pointer,setPointer]=useState({x:0,y:0})
  const start=range?new Date(Date.now()-(Number(range)-1)*86400000).toISOString().slice(0,10):''
  const sessions=useData<Analysis[]>('/analyses',version)
  const {data,error,pending}=useData<Dashboard>('/dashboard'+query({session_id:session,start}),version)
  const colors=tab==='class'?palette:(data?.severity??[]).map(row=>severityColors[row.name]??'#85a4bc')
  const distribution=(tab==='class'?data?.distribution:data?.severity)??[]
  const model=data?.model??health?.model
  const id=useId().replace(/:/g,'')
  const reducedMotion=Boolean(useReducedMotion())
  function onHeroPointer(event:PointerEvent<HTMLElement>){
    if(reducedMotion)return
    const rect=event.currentTarget.getBoundingClientRect()
    const x=((event.clientX-rect.left)/Math.max(1,rect.width)-0.5)*2
    const y=((event.clientY-rect.top)/Math.max(1,rect.height)-0.5)*2
    setPointer({x,y})
  }
  return <>
    <section className="hero" onPointerMove={onHeroPointer} onPointerLeave={()=>setPointer({x:0,y:0})}>
      <div className="hero-texture" aria-hidden="true"/>
      <div className="hero-sheen" aria-hidden="true"/>
      <HeroBanner3D reducedMotion={reducedMotion} pointer={pointer}/>
      <div className="hero-scrim" aria-hidden="true"/>
      <motion.div className="hero-content" initial={reducedMotion?false:{opacity:.8,y:6}} animate={{opacity:1,y:0}} transition={{duration:.28}}>
        <span className="hero-eyebrow"><Radar size={15}/> AI-POWERED NETWORK INTRUSION DETECTION</span>
        <h1>Command Center</h1>
        <p className="hero-lead">Detect, explain, and investigate cyberattacks inside recorded network traffic.</p>
        <p>AI Cyber Guardian evaluates network-flow logs with a calibrated TensorFlow neural network across Benign traffic and 6 attack classes (DDoS, DoS, Botnet, Brute Force, Port Scan, Web Attack), scoring threat risk and surfacing Integrated Gradients feature explanations.</p>
        <div className="controls">
          <ButtonLink to="/lab" primary><FileUp size={16}/> Analyze CSV</ButtonLink>
          <ButtonLink to="/replay"><Radio size={16}/> Recorded Replay</ButtonLink>
          <Link className="text-link" to="/model">Explore AI Benchmarks <ArrowRight size={14}/></Link>
        </div>
        <div className="capability-pills" aria-label="Core capabilities">
          <span>TensorFlow Deep Neural Network</span>
          <span>7 Traffic Classifications</span>
          <span>55 Flow Telemetry Features</span>
          <span>Integrated Gradients XAI</span>
        </div>
      </motion.div>
      <div className="hero-status"><Badge value={model?.status??'Checking model'}/></div>
      <div className="hero-hud" aria-label="Workspace telemetry">
        <div><small>Inference Engine</small><strong>{model?.metadata?.version?'v'+model.metadata.version:'Awaiting bundle'}</strong></div>
        <div><small>Input Schema</small><strong>{model?.metadata?.features.length?fmt(model.metadata.features.length)+' features':'Pending'}</strong></div>
        <div><small>Detection Scope</small><strong>{model?.metadata?.classes.length?fmt(model.metadata.classes.length)+' classes':'7 classes'}</strong></div>
      </div>
    </section>
    <div className="section-group-head">
      <h2>What This Platform Does &amp; How To Use It</h2>
      <p>Follow these four stages to scan network-flow logs, inspect AI reasoning, and export audit reports</p>
    </div>
    <section className="workflow-guide" aria-label="Workspace workflow guide">
      <div className="guide-card">
        <div>
          <span className="guide-step">Step 1 · Ingest</span>
          <strong>Upload or Load Sample CSV</strong>
          <p>Validate 55 packet and timing features in Detection Lab (or load the built-in 500-flow sample in one click).</p>
        </div>
        <Link className="text-link" to="/lab">Open Detection Lab <ArrowRight size={14}/></Link>
      </div>
      <div className="guide-card">
        <div>
          <span className="guide-step">Step 2 · Detect</span>
          <strong>TensorFlow Threat Scoring</strong>
          <p>Classify Benign vs. 6 cyberattack families, assign 0–100 threat risk, and flag uncertain predictions for review.</p>
        </div>
        <Link className="text-link" to="/traffic">View Traffic Monitor <ArrowRight size={14}/></Link>
      </div>
      <div className="guide-card">
        <div>
          <span className="guide-step">Step 3 · Explain</span>
          <strong>Inspect Feature Drivers</strong>
          <p>See exactly which packet lengths, flags, and inter-arrival times drove each prediction via Integrated Gradients.</p>
        </div>
        <Link className="text-link" to="/explain">Open Explainable AI <ArrowRight size={14}/></Link>
      </div>
      <div className="guide-card">
        <div>
          <span className="guide-step">Step 4 · Respond</span>
          <strong>Investigate &amp; Export Reports</strong>
          <p>Triage high-risk alerts into analyst cases, record review notes, and download structured PDF and CSV reports.</p>
        </div>
        <Link className="text-link" to="/reports">Open Incident Reports <ArrowRight size={14}/></Link>
      </div>
    </section>
    <div className="section-top"><div><h2>Operations overview</h2><p>Recorded and uploaded traffic · Analysis timestamps in UTC</p></div><div className="controls">
      <CalendarDays size={15} className="muted"/><Select label="Analysis date range" value={range} onChange={setRange} options={ [['','All time'],['1','Today (UTC)'],['7','Last 7 days'],['30','Last 30 days']] }/>
      <Select label="Analysis session" value={session} onChange={setSession} options={ [['','All sessions'],...(sessions.data??[]).map(a=>[a.id,a.mode+' · '+time(a.created)] as [string,string])] }/>
    </div></div>
    <ErrorLine error={error||sessions.error}/>
    {pending&&!data&&<Pending/>}
    <div className="stat-grid">
      <Stat title="Analyzed flows" value={data?.total} detail="Recorded predictions" icon={Layers3}/>
      <Stat title="Benign traffic" value={data?.benign} detail="Classified as benign" tone="green" icon={ShieldCheck}/>
      <Stat title="Potential threats" value={data?.flagged} detail="Classified as potentially malicious" tone="amber" icon={TriangleAlert}/>
      <Stat title="High-risk alerts" value={data?.high_risk} detail="High or critical severity" tone="red" icon={Siren}/>
    </div>
    <div className="dashboard-grid">
      <Panel title="Network flow activity" help="Predictions over time" action={<span className="panel-chip">UTC</span>}>
        {data?.activity.length?<><div className="plot"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data.activity} margin={{top:12,right:16,bottom:0,left:-12}}>
          <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#43d5db" stopOpacity={.3}/><stop offset="100%" stopColor="#43d5db" stopOpacity={.02}/></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="#233549" strokeDasharray="3 5"/><XAxis dataKey="time" tickFormatter={v=>String(v??'').slice(11)} tick={tick}/><YAxis allowDecimals={false} tick={tick}/><Tooltip {...tooltip}/>
          <Area type="monotone" dataKey="benign" name="Benign" stroke="#45dbe0" fill={'url(#'+id+')'} dot={data.activity.length===1} stackId="x" isAnimationActive={false}/>
          <Area type="monotone" dataKey="flagged" name="Potential threats" stroke="#f2a877" fill="#f2a87732" dot={data.activity.length===1} stackId="x" isAnimationActive={false}/>
        </AreaChart></ResponsiveContainer></div><div className="inline-legend"><span><i/>Benign</span><span><i/>Potential threats</span></div></>:
        <div className="empty-plot"><Empty icon={Activity} title="No flow activity yet" detail="Analyze a CSV or run a recorded replay to see traffic activity here."/></div>}
      </Panel>
      <Panel title="Traffic breakdown" help="Distribution of analyzed flows">
        <div className="segmented" aria-label="Breakdown type"><button aria-pressed={tab==='class'} onClick={()=>setTab('class')}>Classification</button><button aria-pressed={tab==='risk'} onClick={()=>setTab('risk')}>Risk level</button></div>
        {distribution.length?<><div className="donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={distribution} dataKey="count" nameKey="name" innerRadius="58%" outerRadius="82%" paddingAngle={3} isAnimationActive={false}>{distribution.map((v,i)=><Cell key={v.name} fill={colors[i%colors.length]} stroke="none"/>)}</Pie><Tooltip {...tooltip}/></PieChart></ResponsiveContainer><strong>{fmt(data?.total)}<small>FLOWS</small></strong></div><div className="legend">{distribution.map((d,i)=><div key={d.name}><span><i style={{background:colors[i%colors.length]}}/>{d.name}</span><b>{fmt(d.count)}</b></div>)}</div></>:
          <Empty icon={Radar} title={tab==='class'?'No classifications yet':'No severity levels yet'} detail="Distributions appear after the first analysis."/>}
      </Panel>
    </div>
    <div className="dashboard-grid dashboard-lower">
      <Panel title="Recent alerts" help="Detections that may need analyst review" action={<Link className="text-link" to="/investigations">Investigations <ArrowRight size={14}/></Link>}>
        {data?.alerts.length?<div className="alert-list">{data.alerts.map(alert=><Link key={alert.id} to={'/investigations?flow='+alert.id}><ShieldAlert size={19}/><span><b>{alert.classification}</b><small>{time(alert.created)} · Priority {fmt(alert.priority)}</small></span><Badge value={alert.severity}/><ChevronRight size={15}/></Link>)}</div>:<Empty icon={ShieldCheck} title="No alerts to review" detail="Suspicious and uncertain predictions will appear here."/>}
      </Panel>
      <Panel title="System and readiness" help="Model and investigation status"><div className="readiness">
        <div><Cpu size={18}/><span><b>TensorFlow engine</b><small>{model?.metadata?.version?'Model '+model.metadata.version:'Inference requires a trained bundle'}</small></span><Badge value={model?.status??'Checking'}/></div>
        <div><ShieldAlert size={18}/><span><b>Unresolved incidents</b><small>{data?.incidents.map(s=>s.name+' '+s.count).join(' · ')||'Investigation queue'}</small></span><strong>{fmt(data?.unresolved)}</strong></div>
        <div><Activity size={18}/><span><b>Inference throughput</b><small>Processing time across selected sessions</small></span><strong>{fmt(data?.throughput)}{data?.throughput!=null&&' flows/s'}</strong></div>
        <div><Radar size={18}/><span><b>Held-out macro F1</b><small>{data?.performance.fpr!=null?'False-positive rate '+pct(data.performance.fpr):'Evaluation artifact required'}</small></span><strong>{pct(data?.performance.macro_f1)}</strong></div>
      </div><Link className="text-link panel-link" to="/model">Explore model intelligence <ArrowRight size={14}/></Link></Panel>
    </div>
  </>
}
