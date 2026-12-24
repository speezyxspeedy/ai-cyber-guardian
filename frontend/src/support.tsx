import {useEffect,useState,type FormEvent} from 'react'
import {Database,FileText,Send,Server,ShieldCheck,Sparkles,Trash2} from 'lucide-react'
import {useSearchParams} from 'react-router-dom'
import {api,fmt,query,time,useData,write,type Analysis,type Dashboard,type Flow,type Settings,type Upload} from './api'
import {Badge,Download,Empty,ErrorLine,PageTitle,Panel,Pending,Select,Table} from './ui'
import {useWorkspace} from './workspace'

export function Assistant(){
  const {version}=useWorkspace()
  const [params]=useSearchParams()
  const [flow,setFlow]=useState(params.get('flow')??'')
  const [question,setQuestion]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const [history,setHistory]=useState<{question:string;answer:string;source:string}[]>([])
  const listing=useData<{items:Flow[]}>('/flows?size=100',version)
  const selected=useData<Flow>(flow?'/flows/'+flow:null)
  const options=(listing.data?.items??[]).map(f=>[f.id,f.classification+' · '+f.id.slice(0,8)] as [string,string])
  if(flow&&!options.some(([id])=>id===flow))options.unshift([flow,selected.data?.classification??flow.slice(0,8)])
  const prompts=['What is the difference between DoS and DDoS?','How is the model evaluated?','Why was this flow classified this way?','What are the system limitations?']
  async function ask(value:string){
    if(!value.trim()||busy)return
    setError('');setBusy(true)
    try{
      const result=await write<{answer:string;source:string}>('/assistant/query',{question:value,flow_id:flow||null})
      setHistory(h=>[...h,{question:value,...result}]);setQuestion('')
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <PageTitle title="Security Assistant" description="Ask about model results, selected flows, and defensive investigation guidance."/>
    <ErrorLine error={error||listing.error||selected.error}/>
    <Panel title="Local analyst assistant" help="Uses workspace records and a curated offline knowledge base">
      <Select label="Context flow" value={flow} onChange={setFlow} options={ [['','General questions'],...options] }/>
      <div className="conversation" aria-live="polite">
        {history.length?history.map((message,i)=><div key={i} className="exchange"><p className="question">{message.question}</p><div className="answer"><Sparkles size={18}/><div><p>{message.answer}</p><small>{message.source}</small></div></div></div>):
          <Empty title="Start with a question" detail="Select a flow for a grounded explanation or ask about the model and its limitations." icon={Sparkles}/>}
      </div>
      <div className="controls prompts">{prompts.map(p=><button key={p} className="button compact" disabled={busy} onClick={()=>ask(p)}>{p}</button>)}</div>
      <form className="composer" onSubmit={(e:FormEvent)=>{e.preventDefault();void ask(question)}}><input aria-label="Ask a security question" value={question} maxLength={1000} placeholder="Ask a security question…" onChange={e=>setQuestion(e.target.value)}/><button className="button primary" disabled={busy||!question.trim()}><Send size={17}/>{busy?'Working…':'Send'}</button></form>
    </Panel>
  </>
}
type Report={id:string;created:string;snapshot:Pick<Dashboard,'total'|'high_risk'> & {period:string;version:string}}
export function Reports(){
  const {version}=useWorkspace()
  const reports=useData<Report[]>('/reports')
  const sessions=useData<Analysis[]>('/analyses',version)
  const [session,setSession]=useState('')
  const [start,setStart]=useState('')
  const [end,setEnd]=useState('')
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const [busy,setBusy]=useState(false)
  async function generate(e:FormEvent){
    e.preventDefault();setBusy(true);setMessage('');setError('')
    try{
      const value=await write<Report>('/reports',{session_id:session||null,start:start||null,end:end||null})
      setMessage('Report '+value.id.slice(0,10)+' generated.');reports.refresh()
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <PageTitle title="Incident Reports" description="Export a snapshot of analyzed traffic, alert severity, investigation status and available model metrics."/>
    <ErrorLine error={error||reports.error||sessions.error}/>
    <Panel title="Generate report" help="Choose an optional UTC date range and analysis session">
      <form className="controls report-form" onSubmit={generate}>
        <label>From<input type="date" value={start} max={end||undefined} onChange={e=>setStart(e.target.value)}/></label>
        <label>Through<input type="date" value={end} min={start||undefined} onChange={e=>setEnd(e.target.value)}/></label>
        <Select label="Report session" value={session} onChange={setSession} options={ [['','All analysis sessions'],...(sessions.data??[]).map(a=>[a.id,a.mode+' · '+time(a.created)] as [string,string])] }/>
        <button className="button primary" disabled={busy}><FileText size={16}/>{busy?'Generating…':'Generate report'}</button>
      </form>
      {message&&<p className="success" role="status">{message}</p>}
    </Panel>
    <Panel title="Report archive">
      {reports.pending&&!reports.data?<Pending/>:reports.data?.length?<Table head={['Report ID','Generated','Analysis period','Flows','High-risk','Downloads']}>{reports.data.map(row=><tr key={row.id}><td className="mono">{row.id.slice(0,10)}</td><td>{time(row.created)}</td><td>{row.snapshot.period}</td><td>{fmt(row.snapshot.total)}</td><td>{fmt(row.snapshot.high_risk)}</td><td><div className="controls"><Download href={'/reports/'+row.id+query({format:'pdf'})}>PDF</Download><Download href={'/reports/'+row.id+query({format:'csv'})}>CSV</Download></div></td></tr>)}</Table>:
        <Empty title="No reports generated yet" detail="Create a report to add a downloadable PDF and CSV to the archive." icon={FileText}/>}
    </Panel>
  </>
}
export function System(){
  const {version,refresh,health}=useWorkspace()
  const preferences=useData<Settings>('/settings',version)
  const uploads=useData<Upload[]>('/datasets',version)
  const [form,setForm]=useState<Settings>()
  const [confirm,setConfirm]=useState('')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  const config=form??preferences.data
  function field<K extends keyof Settings>(key:K,value:Settings[K]){
    if(config)setForm({...config,[key]:value})
  }
  useEffect(()=>{setNotice('');setError('')},[])
  async function save(e:FormEvent){
    e.preventDefault();if(!config)return
    setBusy(true);setError('');setNotice('')
    try{await write('/settings',config,'PATCH');setForm(undefined);preferences.refresh();refresh();setNotice('Workspace preferences saved.')}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function remove(id?:string){
    setBusy(true);setError('');setNotice('')
    try{
      if(id){await api('/datasets/'+id,{method:'DELETE'});setNotice('Upload deleted.');setConfirm('')}
      else {const result=await write<{deleted:number}>('/settings/purge',{});setNotice(fmt(result.deleted)+' expired uploads removed.')}
      uploads.refresh()
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <PageTitle title="Settings and System Health" description="Manage local analysis settings, model readiness, and uploaded data."/>
    <ErrorLine error={error||preferences.error||uploads.error}/>
    {notice&&<div className="success" role="status">{notice}</div>}
    <div className="section-grid">
      <Panel title="System health" help="Local service connectivity and loaded artifact version">
        <div className="readiness">
          <div><Server size={18}/><span><b>FastAPI backend</b><small>Local workspace</small></span><Badge value={health?'Connected':'Unavailable'}/></div>
          <div><Database size={18}/><span><b>Database</b><small>Persistent workspace records</small></span><Badge value={health?.database?'Connected':'Unavailable'}/></div>
          <div><ShieldCheck size={18}/><span><b>TensorFlow model</b><small>{health?.model.metadata?.version??'Trained artifact bundle required'}</small></span><Badge value={health?.model.status??'Unavailable'}/></div>
        </div>
        {health?.model.artifact_error&&<p className="muted">Artifact loading failed ({health.model.artifact_error}). Check the bundle and local TensorFlow installation.</p>}
        {health?.model.metadata?<dl className="details"><dt>Dataset edition</dt><dd>{health.model.metadata.dataset_version}</dd><dt>Training date</dt><dd>{time(health.model.metadata.trained_at)}</dd><dt>Supported classes</dt><dd>{health.model.metadata.classes.join(', ')}</dd><dt>Training sample limit</dt><dd>{fmt(health.model.metadata.subset_limit)}</dd></dl>:
        <div className="callout"><b>Train and load a trusted model</b><p>Extract one CIC-IDS2017 CSV edition and run the training command from the repository root. Restart the backend after exporting the artifact bundle.</p><code>python -m ml.train --data data/raw/original --version cic-original --output ml/artifacts</code></div>}
      </Panel>
      <Panel title="Workspace preferences">
        {config?<form className="settings-form" onSubmit={save}>
          <label>Review threshold <small>Leave blank to use the model’s validation-selected setting.</small><input type="number" min=".05" max="1" step=".01" value={config.review_threshold??''} onChange={e=>field('review_threshold',e.target.value?Number(e.target.value):null)}/></label>
          <label>Default replay speed <input type="number" required min=".25" max="8" step=".25" value={config.replay_speed} onChange={e=>field('replay_speed',Number(e.target.value))}/></label>
          <label>Correlation window (minutes) <input type="number" required min="1" max="120" value={config.correlation_minutes} onChange={e=>field('correlation_minutes',Number(e.target.value))}/></label>
          <label>Upload retention (days) <input type="number" required min="1" max="365" value={config.retention_days} onChange={e=>field('retention_days',Number(e.target.value))}/></label>
          <label>Appearance <select value={config.appearance} onChange={e=>field('appearance',e.target.value as Settings['appearance'])}><option value="midnight">Midnight</option><option value="contrast">High contrast</option></select></label>
          <button className="button primary" disabled={busy}>Save preferences</button>
        </form>:<Pending/>}
      </Panel>
    </div>
    <Panel title="Uploaded datasets" help="Retention applies to uploaded rows. Analysis history is stored separately."
      action={<button className="button" disabled={busy} onClick={()=>remove()}><Trash2 size={16}/> Purge expired uploads</button>}>
      {uploads.data?.length?<Table head={['Filename','Uploaded','Valid rows','Rejected','']}>{uploads.data.map(row=><tr key={row.id}><td>{row.filename}</td><td>{time(row.created)}</td><td>{fmt(row.valid)}</td><td>{fmt(row.rejected)}</td><td>{confirm===row.id?<div className="controls"><button className="button danger" disabled={busy} onClick={()=>remove(row.id)}>Confirm delete</button><button className="button" onClick={()=>setConfirm('')}>Cancel</button></div>:<button className="button compact" onClick={()=>setConfirm(row.id)}><Trash2 size={15}/> Delete</button>}</td></tr>)}</Table>:<Empty title="No uploaded datasets" detail="Validated CSV uploads appear here." icon={Database}/>}
    </Panel>
  </>
}
