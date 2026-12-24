import {useEffect,useRef,useState,type FormEvent} from 'react'
import {ArrowRight,ChevronLeft,ChevronRight,FileUp,ListFilter,Pause,Play,Radio,RotateCcw,Search,ShieldAlert,Square,UploadCloud,X} from 'lucide-react'
import {Link,useSearchParams} from 'react-router-dom'
import {Bar,BarChart,CartesianGrid,Cell,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {api,fmt,nameOf,pct,query,time,useData,write,type Analysis,type Attribution,type Explanation,type Flow,type Incident,type IncidentDetail,type Model,type Metrics,type Settings,type Upload} from './api'
import {Badge,ButtonLink,Download,Empty,ErrorLine,ModelEmpty,PageTitle,Panel,Pending,Progress,Select,Table,tick,tooltip} from './ui'
import {useWorkspace} from './workspace'

type FlowListing={items:Flow[];total:number;page:number;size:number}
type AlertRow={flow_id:string;priority:number;created:string;flow:Flow}
const noFlow='Choose an analyzed flow to view model confidence, feature contributions, and defensive guidance.'

function FeatureChart({attributions}:{attributions:Attribution[]}){
  return <>
    <div className="plot tall"><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={attributions.map(a=>({...a,label:nameOf(a.feature)}))} margin={{right:20,left:10}}>
      <CartesianGrid horizontal={false} stroke="#26384c"/><XAxis type="number" tick={tick} unit=""/><YAxis type="category" dataKey="label" width={145} tick={tick}/>
      <Tooltip {...tooltip} formatter={value=>[Number(value).toFixed(5),'Contribution']}/><Bar dataKey="contribution" isAnimationActive={false} radius={3}>{attributions.map(a=><Cell key={a.feature} fill={a.contribution>=0?'#4dced4':'#e7a16b'}/>)}</Bar>
    </BarChart></ResponsiveContainer></div>
    <Table head={['Feature','Recorded value','Contribution']}>{attributions.map(a=><tr key={a.feature}><td>{nameOf(a.feature)}</td><td>{fmt(a.value)}</td><td className="mono">{a.contribution.toFixed(5)}</td></tr>)}</Table>
  </>
}
function FlowDetail({id,withExplanation=true}:{id:string;withExplanation?:boolean}){
  const flow=useData<Flow>('/flows/'+id)
  const explain=useData<Explanation>(withExplanation?'/explain/'+id:null)
  const row=flow.data
  const [notice,setNotice]=useState('')
  const [failure,setFailure]=useState('')
  const [busy,setBusy]=useState(false)
  const {refresh}=useWorkspace()
  useEffect(()=>{setNotice('');setFailure('')},[id])
  async function sendFeedback(opinion:string){
    setBusy(true);setNotice('');setFailure('')
    try{await write('/flows/'+id+'/feedback',{opinion});setNotice('Feedback saved.')}
    catch(e){setFailure((e as Error).message)}finally{setBusy(false)}
  }
  async function create(){
    setBusy(true);setNotice('');setFailure('')
    try{const record=await write<Incident>('/incidents',{flow_id:id});setNotice('Investigation '+record.id.slice(0,8)+' is open in the queue.');refresh()}
    catch(e){setFailure((e as Error).message)}finally{setBusy(false)}
  }
  return <><ErrorLine error={flow.error}/>{flow.pending&&!row&&<Pending/>}{row&&<>
    <div className="controls"><Badge value={row.classification}/><Badge value={row.severity}/>{row.review&&<Badge value="Requires Review"/>}</div>
    <div className="mini-grid">
      <div><small>Calibrated confidence</small><strong>{pct(row.confidence)}</strong></div>
      <div><small>Malicious probability</small><strong>{pct(row.malicious_probability)}</strong></div>
      <div><small>Threat risk</small><strong>{fmt(row.risk)}/100</strong></div>
    </div>
    <dl className="details">
      <dt>Detection ID</dt><dd className="mono">{row.id}</dd><dt>Analyzed</dt><dd>{time(row.created)}</dd>
      <dt>Model version</dt><dd className="mono">{row.model_version}</dd><dt>Raw confidence</dt><dd>{pct(row.raw_confidence)}</dd>
      {row.actual&&<><dt>Reference label</dt><dd>{row.actual}</dd></>}
      {Object.entries(row.metadata_fields).map(([key,value])=><div className="pair" key={key}><dt>{nameOf(key)}</dt><dd>{value}</dd></div>)}
    </dl>
    <p className="callout">{row.recommendation}</p>
    {withExplanation&&<><h3>Prediction explanation</h3><ErrorLine error={explain.error}/>{explain.pending&&!explain.data&&<Pending/>}{explain.data&&<><p className="muted">{explain.data.interpretation}</p><FeatureChart attributions={explain.data.attributions}/><details className="data-details"><summary>Compare with training distributions</summary><Table head={['Feature','Recorded value','Training 5th pct.','Training median','Training 95th pct.']}>{explain.data.comparison.map(f=><tr key={f.feature}><td>{nameOf(f.feature)}</td><td>{fmt(f.value)}</td><td>{fmt(f.quantiles[0])}</td><td>{fmt(f.quantiles[2])}</td><td>{fmt(f.quantiles[4])}</td></tr>)}</Table></details></>}</>}
    {row.features&&<details className="data-details"><summary>Recorded model feature values</summary><Table head={['Feature','Value']}>{Object.entries(row.features).map(([name,value])=><tr key={name}><td>{nameOf(name)}</td><td>{fmt(value)}</td></tr>)}</Table></details>}
    <div className="controls"><button className="button primary" disabled={busy} onClick={create}><ShieldAlert size={16}/> Open investigation</button><ButtonLink to={'/assistant?flow='+id}>Ask assistant</ButtonLink></div>
    <div className="controls feedback"><span>Analyst feedback</span>{['Likely correct','False positive','Uncertain'].map(opinion=><button className="button compact" type="button" key={opinion} disabled={busy} onClick={()=>sendFeedback(opinion)}>{opinion}</button>)}</div>
    {notice&&<div className="success" role="status">{notice}</div>}<ErrorLine error={failure}/>
  </>}</>
}
function Drawer({id,close}:{id:string;close:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{dialog.current?.showModal()},[])
  return <dialog className="drawer" ref={dialog} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===dialog.current)close()}} aria-label="Flow investigation">
    <div className="drawer-body"><div className="drawer-head"><h2>Flow investigation</h2><button className="icon-button" onClick={close} aria-label="Close flow details"><X size={20}/></button></div><FlowDetail id={id}/></div>
  </dialog>
}

export function Traffic(){
  const {version,health,refresh}=useWorkspace()
  const [params,setParams]=useSearchParams()
  const [search,setSearch]=useState('')
  const [severity,setSeverity]=useState('')
  const [classification,setClass]=useState('')
  const [review,setReview]=useState('')
  const [sort,setSort]=useState('recent')
  const [start,setStart]=useState('')
  const [end,setEnd]=useState('')
  const [page,setPage]=useState(1)
  const [error,setError]=useState('')
  const session=params.get('session')??''
  const flow=params.get('flow')
  const replay=useData<Analysis|null>('/replay',version)
  const sessions=useData<Analysis[]>('/analyses',version)
  const fields={session_id:session,q:search,severity,classification,review,start,end}
  const data=useData<FlowListing>('/flows'+query({...fields,sort,page}),version)
  const change=(key:string,value:string)=>{const next=new URLSearchParams(params);if(value)next.set(key,value);else next.delete(key);setParams(next)}
  async function toggleReplay(){
    if(!replay.data)return
    setError('')
    try{await write('/replay/'+(replay.data.status==='Paused'?'resume':'pause'),{analysis_id:replay.data.id});refresh()}
    catch(e){setError((e as Error).message)}
  }
  return <>
    <PageTitle title="Traffic Monitor" description="Search, filter, and inspect saved network-flow predictions across Benign and attack classes.">
      {replay.data&&['Running','Paused'].includes(replay.data.status)&&<button className="button" onClick={toggleReplay}>{replay.data.status==='Paused'?<Play size={16}/>:<Pause size={16}/>} {replay.data.status==='Paused'?'Resume replay':'Pause replay'}</button>}
      <Download href={'/flows/export'+query(fields)}>Export CSV</Download>
    </PageTitle>
    <div className="helper-banner"><strong>How to inspect detections:</strong> Filter by severity, attack class, or analysis session, then click <strong>Inspect</strong> on any row to view calibrated probabilities, Integrated Gradients feature explanations, and open an analyst case.</div>
    <ErrorLine error={error||data.error||sessions.error}/>
    <Panel title="Network flows" help={data.data?fmt(data.data.total)+' matching predictions':'Recorded predictions'}>
      <div className="filter-bar">
        <label className="search"><Search size={16}/><input type="search" aria-label="Search network flows" placeholder="Search flow ID, IP, or classification" value={search} onChange={e=>{setPage(1);setSearch(e.target.value)}} maxLength={120}/></label>
        <ListFilter size={17} className="muted"/>
        <Select label="Severity" value={severity} onChange={s=>{setPage(1);setSeverity(s)}} options={ [['','All severities'],...['Informational','Low','Medium','High','Critical'].map(s=>[s,s] as [string,string])] }/>
        <Select label="Classification" value={classification} onChange={s=>{setPage(1);setClass(s)}} options={ [['','All classes'],...(health?.model.metadata?.classes??[]).map(s=>[s,s] as [string,string])] }/>
        <Select label="Review status" value={review} onChange={s=>{setPage(1);setReview(s)}} options={ [['','Any review status'],['true','Requires review'],['false','Above threshold']] }/>
        <Select label="Sort order" value={sort} onChange={s=>{setPage(1);setSort(s)}} options={ [['recent','Newest first'],['risk','Highest risk'],['confidence','Highest confidence']] }/>
        <Select label="Analysis session" value={session} onChange={s=>{setPage(1);change('session',s)}} options={ [['','All sessions'],...(sessions.data??[]).map(a=>[a.id,a.mode+' · '+time(a.created)] as [string,string])] }/>
        <details className="advanced-filters"><summary>Analysis dates</summary><div className="controls report-form"><label>From<input type="date" value={start} max={end||undefined} onChange={e=>{setPage(1);setStart(e.target.value)}}/></label><label>Through<input type="date" value={end} min={start||undefined} onChange={e=>{setPage(1);setEnd(e.target.value)}}/></label></div></details>
      </div>
      {data.pending&&!data.data?<Pending/>:data.data?.items.length?<Table head={['Flow / recorded time','Source → destination','Protocol','Packets fwd / bwd','Classification','Risk','Confidence','']}>{data.data.items.map(f=>
        <tr key={f.id}><td><b className="mono">{f.metadata_fields.flow_id??f.id.slice(0,12)}</b><small>{f.metadata_fields.timestamp??'—'}</small></td><td>{f.metadata_fields.source_ip??'—'} → {f.metadata_fields.destination_ip??'—'}</td><td>{f.metadata_fields.protocol??'—'}</td><td>{fmt(f.packet_stats?.total_fwd_packets)} / {fmt(f.packet_stats?.total_backward_packets)}</td><td>{f.classification}{f.review&&<small>Requires review</small>}</td><td><Badge value={f.severity}/></td><td>{pct(f.confidence)}</td><td><button className="button compact" onClick={()=>change('flow',f.id)}>Inspect <ChevronRight size={14}/></button></td></tr>)}</Table>:
        <Empty title="No matching flows" detail="Analyze recorded traffic or adjust the filters." icon={Search}><ButtonLink to="/lab">Detection Lab</ButtonLink></Empty>}
      {data.data&&data.data.total>0&&<div className="pagination"><span>Page {page} of {Math.ceil(data.data.total/data.data.size)}</span><button className="icon-button" aria-label="Previous page" onClick={()=>setPage(p=>p-1)} disabled={page===1}><ChevronLeft size={17}/></button><button className="icon-button" aria-label="Next page" onClick={()=>setPage(p=>p+1)} disabled={page*data.data.size>=data.data.total}><ChevronRight size={17}/></button></div>}
    </Panel>
    {flow&&<Drawer key={flow} id={flow} close={()=>change('flow','')}/>}
  </>
}

export function Lab(){
  const {version,health,refresh}=useWorkspace()
  const [file,setFile]=useState<File>()
  const [upload,setUpload]=useState<Upload>()
  const [job,setJob]=useState('')
  const [busy,setBusy]=useState(false)
  const [drag,setDrag]=useState(false)
  const [error,setError]=useState('')
  const input=useRef<HTMLInputElement>(null)
  const latest=useData<Analysis>(job?'/analyses/'+job:null,version)
  function choose(value?:File){setFile(value);setUpload(undefined);setJob('');setError('')}
  async function validate(){
    if(!file)return
    setBusy(true);setError('')
    try{const fields=new FormData();fields.set('file',file);setUpload(await api<Upload>('/datasets/upload',{method:'POST',body:fields}));refresh()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function loadSample(){
    setBusy(true);setError('');setJob('');setFile(undefined)
    try{setUpload(await write<Upload>('/datasets/sample',{}));refresh()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function analyze(){
    if(!upload)return
    setBusy(true);setError('')
    try{const result=await write<Analysis>('/analyses',{upload_id:upload.id});setJob(result.id);refresh()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <PageTitle title="Detection Lab" description="Validate a recorded network-flow CSV and analyze it with the loaded TensorFlow model."><ButtonLink to="/traffic">Traffic Monitor <ArrowRight size={15}/></ButtonLink></PageTitle>
    <div className="step-bar" aria-label="Detection workflow steps">
      <div className={'step-item '+(!file&&!upload?'is-active':'is-done')}><small>Step 1</small><strong>Select or Load CSV</strong></div>
      <div className={'step-item '+((file&&!upload)?'is-active':upload?'is-done':'')}><small>Step 2</small><strong>Validate Schema</strong></div>
      <div className={'step-item '+((upload&&!job)?'is-active':job?'is-done':'')}><small>Step 3</small><strong>Run AI Inference</strong></div>
      <div className={'step-item '+(latest.data?.status==='Complete'?'is-done':job?'is-active':'')}><small>Step 4</small><strong>Inspect Detections</strong></div>
    </div>
    <div className="helper-banner"><strong>Quick testing tip:</strong> Upload a CIC-IDS2017 / WTMC-2021 flow CSV below, or click <strong>Load Demo Sample (500 flows)</strong> to load held-out benchmark traffic immediately and test TensorFlow threat detection.</div>
    <ErrorLine error={error||latest.error}/>
    {health&&!health.model.ready&&<div className="callout"><strong>Model Not Trained.</strong> The lab needs a trained feature schema and model bundle. <Link to="/settings">Check model readiness</Link></div>}
    <div className="section-grid">
      <Panel title="Upload network flows" help={health?'CSV only · Up to '+fmt(health.max_rows)+' rows · '+fmt(health.max_upload_bytes/1048576)+' MB max':'CSV only'}>
        <div className={'dropzone '+(drag?'dragging':'')} onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)} onDrop={e=>{e.preventDefault();setDrag(false);choose(e.dataTransfer.files[0])}}>
          <UploadCloud size={32}/><strong>{file?.name??(upload?upload.filename:'Drop a CSV file here')}</strong><p>{file?fmt(file.size/1024)+' KB selected':upload?fmt(upload.valid)+' validated flows ready':'Use an authorized recording or click Load Demo Sample below.'}</p>
          <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={e=>choose(e.target.files?.[0])}/>
          <div className="controls">
            <button type="button" className="button" disabled={busy} onClick={()=>input.current?.click()}>Browse files</button>
            <button type="button" className="button" disabled={busy||!health?.model.ready} onClick={loadSample}>Load Demo Sample (500 flows)</button>
          </div>
        </div>
        <div className="controls"><button className="button primary" disabled={!file||busy||!health?.model.ready} onClick={validate}><FileUp size={16}/>{busy&&!upload?'Validating…':'Validate CSV'}</button>
          <button className="button" disabled={!upload||busy||Boolean(job)} onClick={analyze}><Play size={16}/>Run inference</button></div>
      </Panel>
      <Panel title="Analysis status" help="Schema validation and inference progress">
        {upload?<><div className="mini-grid"><div><small>Valid rows</small><strong>{fmt(upload.valid)}</strong></div><div><small>Rejected rows</small><strong>{fmt(upload.rejected)}</strong></div></div>
          {upload.warnings.length>0&&<details className="data-details"><summary>Row validation messages</summary><ul>{upload.warnings.map((w,i)=><li key={`${i}-${w}`}>{w}</li>)}</ul></details>}
          {latest.data&&<><Badge value={latest.data.status}/><Progress count={latest.data.processed} total={latest.data.total}/>
          {latest.data.summary&&<p>{fmt(latest.data.summary.benign)} benign · {fmt(latest.data.summary.flagged)} potentially malicious</p>}
          {latest.data.result&&<p>{pct(latest.data.result.accuracy)} accuracy on {fmt(latest.data.result.labeled_rows)} supported reference labels · {fmt(latest.data.result.unsupported_labels)} unsupported labels</p>}
          <div className="controls"><ButtonLink to={'/traffic?session='+job}>Inspect results</ButtonLink><Download href={'/flows/export?session_id='+job}>Download results</Download></div></>}
          {!latest.data&&<p className="muted">Ready to run inference.</p>}
        </>:<Empty title="No file validated" detail="Upload a CSV to see row validity and model compatibility."/>}
      </Panel>
    </div>
    {upload?.preview&&<Panel title="Dataset preview" help="First valid rows in model feature order"><Table head={['Row',...(upload.features??[]).map(nameOf), 'Reference label']}>{upload.preview.map((row,i)=><tr key={i}><td>{i+1}</td>{row.values.map((v,j)=><td key={j}>{fmt(v)}</td>)}<td>{row.actual??'—'}</td></tr>)}</Table></Panel>}
    {upload&&<Panel title="Distribution shift" help="Screening against training quantiles for uploads with at least 30 valid rows">
      {upload.drift.length?<Table head={['Feature','Outside training 5th–95th pct.','Training median','Upload median','Missing increase']}>{upload.drift.map(d=><tr key={d.feature}><td>{nameOf(d.feature)}</td><td>{pct(d.outside_fraction)}</td><td>{fmt(d.training_median)}</td><td>{fmt(d.upload_median)}</td><td>{pct(d.missing_increase)}</td></tr>)}</Table>:
        <p className="muted">{upload.valid<30?'At least 30 valid rows are needed for drift screening.':'No features exceeded the configured shift criteria.'}</p>}
    </Panel>}
  </>
}

export function Replay(){
  const {version,refresh,health}=useWorkspace()
  const source=useData<Upload[]>('/datasets',version)
  const replay=useData<Analysis|null>('/replay',version)
  const preferences=useData<Settings>('/settings')
  const [upload,setUpload]=useState('')
  const [speed,setSpeed]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const row=replay.data
  const active=Boolean(row&&['Running','Paused'].includes(row.status))
  const currentSpeed=Number(speed||row?.speed||preferences.data?.replay_speed||1)
  async function action(command:string,override?:number){
    setBusy(true);setError('')
    try{
      await write('/replay/'+command,command==='start'?{upload_id:upload,speed:override??currentSpeed}:{analysis_id:row?.id,speed:override??currentSpeed})
      refresh()
    }catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  return <>
    <PageTitle title="Recorded Traffic Replay" description="Offline simulation from authorized recorded flow CSVs."><ButtonLink to="/lab"><UploadCloud size={16}/> Upload recording</ButtonLink></PageTitle>
    <div className="helper-banner"><strong>How replay works:</strong> Select a previously validated CSV from Detection Lab and stream rows step-by-step at your chosen playback speed to watch Command Center charts and alerts update in real time.</div>
    <ErrorLine error={error||source.error||replay.error}/>
    <div className="section-grid">
      <Panel title="Playback controls" help="Configure dataset and speed" action={<Badge value={row?.status??'Idle'}/>}>
        <div className="replay-control">
          <div className="controls"><Select label="Recorded dataset" value={upload} onChange={setUpload} options={ [['','Select a validated CSV'],...(source.data??[]).map(s=>[s.id,s.filename+' · '+fmt(s.valid)+' flows'] as [string,string])] }/>
            <Select label="Playback speed" value={String(currentSpeed)} onChange={value=>{setSpeed(value);if(active)void action('speed',Number(value))}} options={ Array.from(new Set([.25,.5,1,2,4,8,currentSpeed])).sort((a,b)=>a-b).map(s=>[String(s),s+'× speed']) }/></div>
          <div className="controls">
            <button className="button primary" disabled={busy||active||!upload||!health?.model.ready} onClick={()=>action('start')}><Play size={16}/>Start</button>
            <button className="button" disabled={busy||row?.status!=='Running'} onClick={()=>action('pause')}><Pause size={16}/>Pause</button>
            <button className="button" disabled={busy||row?.status!=='Paused'} onClick={()=>action('resume')}><Play size={16}/>Resume</button>
            <button className="button" disabled={busy||!active} onClick={()=>action('stop')}><Square size={15}/>Stop</button>
            <button className="button" disabled={busy||active||!row?.upload_id} onClick={()=>action('reset')}><RotateCcw size={16}/>Reset and restart</button>
          </div>
        </div>
      </Panel>
      <Panel title="Replay progress" help="Live session telemetry">
        {row?<><Progress count={row.processed} total={row.total}/><div className="controls"><ButtonLink to={'/traffic?session='+row.id}>View replay flows <ArrowRight size={15}/></ButtonLink></div></>:
         <Empty title="Replay is idle" detail="Upload and validate a recording, then select it to start playback." icon={Radio}/>}
      </Panel>
    </div>
  </>
}

export function Investigation(){
  const {version,refresh}=useWorkspace()
  const [params,setParams]=useSearchParams()
  const [tab,setTab]=useState('queue')
  const [selected,setSelected]=useState('')
  const [note,setNote]=useState('')
  const [assignee,setAssignee]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const alerts=useData<AlertRow[]>('/alerts',version)
  const cases=useData<Incident[]>('/incidents',version)
  const caseData=useData<IncidentDetail>(selected?'/incidents/'+selected:null,version)
  const timeline=useData<{timeline:Flow[];groups:{destination:string;classification:string;start:string;end:string;flows:string[]}[];window_minutes:number}>(tab==='timeline'?'/timeline':null,version)
  const flow=params.get('flow')
  function inspect(id:string){setParams(id?{flow:id}:{})}
  async function update(action:string){
    setBusy(true);setError('')
    try{await write('/incidents/'+selected,{action,assigned_to:action==='assign'?assignee:undefined},'PATCH');refresh()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  async function addNote(event:FormEvent){
    event.preventDefault();setBusy(true);setError('')
    try{await write('/incidents/'+selected+'/notes',{text:note});setNote('');caseData.refresh()}
    catch(e){setError((e as Error).message)}finally{setBusy(false)}
  }
  const record=caseData.data
  const closed=record&&['Resolved','False positive'].includes(record.status)
  return <>
    <PageTitle title="Threat Investigations" description="Prioritize detections, document review decisions, and examine recorded event timelines."/>
    <div className="helper-banner"><strong>Triage workflow:</strong> Inspect any prioritized alert on the left to open an investigation case, then assign an analyst, update status, and record review notes below.</div>
    <div className="segmented standalone"><button aria-pressed={tab==='queue'} onClick={()=>setTab('queue')}>Alerts and cases</button><button aria-pressed={tab==='timeline'} onClick={()=>setTab('timeline')}>Threat timeline</button></div>
    <ErrorLine error={error||alerts.error||cases.error||timeline.error||caseData.error}/>
    {tab==='queue'?<>
      <div className="section-grid">
        <Panel title="Alert queue" help="Priority uses policy risk, confidence, and recorded repetition">
          {alerts.pending&&!alerts.data?<Pending/>:alerts.data?.length?<Table head={['Detection','Severity','Priority','']}>{alerts.data.map(a=><tr key={a.flow_id}><td><b>{a.flow.classification}</b><small>{time(a.created)}</small></td><td><Badge value={a.flow.severity}/></td><td>{fmt(a.priority)}</td><td><button className="button compact" onClick={()=>inspect(a.flow_id)}>Inspect</button></td></tr>)}</Table>:<Empty title="No alerts in the queue" detail="Alerts appear for potentially malicious or uncertain predictions." icon={ShieldAlert}/>}
        </Panel>
        <Panel title="Case inventory" help="Persisted investigation status and ownership">
          {cases.pending&&!cases.data?<Pending/>:cases.data?.length?<Table head={['Detection','Status','Assignee','']}>{cases.data.map(c=><tr key={c.id}><td>{c.flow.classification}<small className="mono">{c.id.slice(0,8)}</small></td><td><Badge value={c.status}/></td><td>{c.assigned_to??'Unassigned'}</td><td><button className="button compact" onClick={()=>{setSelected(c.id);setNote('');setAssignee(c.assigned_to??'')}}>Manage</button></td></tr>)}</Table>:<Empty title="No investigations" detail="Open a case from the details of any analyzed flow."/>}
        </Panel>
      </div>
      {record&&<Panel title={'Investigation '+record.id.slice(0,8)} help={'Opened '+time(record.created)} action={<button className="icon-button" aria-label="Close investigation editor" onClick={()=>setSelected('')}><X size={17}/></button>}>
        <div className="controls"><Badge value={record.status}/><button className="button" onClick={()=>inspect(record.flow_id)}>Inspect associated flow</button>
          {closed?<button className="button" disabled={busy} onClick={()=>update('reopen')}>Reopen</button>:<>
          <button className="button" disabled={busy} onClick={()=>update('acknowledge')}>Acknowledge</button><button className="button" disabled={busy} onClick={()=>update('false_positive')}>Mark false positive</button><button className="button" disabled={busy} onClick={()=>update('resolve')}>Resolve</button></>}
        </div>
        {!closed&&<div className="controls form-block"><label>Assign for review<input value={assignee} placeholder="Analyst name" maxLength={100} onChange={e=>setAssignee(e.target.value)}/></label><button className="button" disabled={busy||!assignee.trim()} onClick={()=>update('assign')}>Assign</button></div>}
        <form className="form-block" onSubmit={addNote}><label>Investigation note<textarea required rows={3} value={note} maxLength={2000} onChange={e=>setNote(e.target.value)}/></label><button className="button primary" disabled={busy||!note.trim()}>Save note</button></form>
        <div className="section-grid"><div><h3>Notes</h3>{record.notes.length?record.notes.map(n=><p className="note" key={n.id}>{n.text}<small>{time(n.created)}</small></p>):<p className="muted">No notes recorded.</p>}</div>
          <div><h3>Event history</h3>{record.history.map(a=><p className="note" key={a.id}>{a.action}<small>{time(a.created)}</small></p>)}</div></div>
      </Panel>}
    </>:<>
      <Panel title="Correlated groups" help={'Heuristic destination and class matches within '+(timeline.data?.window_minutes??'the configured')+' minutes'}>
        {timeline.data?.groups.length?<Table head={['Destination','Classification','Recorded window','Flows']}>{timeline.data.groups.map(g=><tr key={`${g.flows[0]}-${g.start}`}><td>{g.destination}</td><td>{g.classification}</td><td>{time(g.start)} – {time(g.end)}</td><td><button className="button compact" onClick={()=>inspect(g.flows[0])}>{g.flows.length} · Inspect first</button></td></tr>)}</Table>:<Empty title="No correlated groups" detail="Groups require destination metadata and timezone-aware recorded timestamps."/>}
      </Panel>
      <Panel title="Recorded threat timeline" help="Up to 200 timestamped alerts ordered by capture time">
        {timeline.data?.timeline.length?<Table head={['Recorded UTC','Classification','Severity','']}>{timeline.data.timeline.map(f=><tr key={f.id}><td>{f.metadata_fields.recorded_utc}</td><td>{f.classification}</td><td><Badge value={f.severity}/></td><td><button className="button compact" onClick={()=>inspect(f.id)}>Inspect</button></td></tr>)}</Table>:<Empty title="No timestamped alerts" detail="The timeline requires an ISO recorded timestamp with an explicit timezone."/>}
      </Panel>
    </>}
    {flow&&<Drawer key={flow} id={flow} close={()=>inspect('')}/>}
  </>
}

export function Explain(){
  const {version}=useWorkspace()
  const flows=useData<FlowListing>('/flows?size=100',version)
  const metrics=useData<{metrics:Metrics|null}>('/model/metrics')
  const model=useData<Model>('/model/info')
  const [id,setId]=useState('')
  const global=metrics.data?.metrics
  return <>
    <PageTitle title="Explainable AI" description="Inspect signed feature contributions and compare them with global held-out attribution."/>
    <div className="helper-banner"><strong>Reading attributions:</strong> Cyan bars show features pushing toward the predicted class; amber bars push against it, measured with Integrated Gradients relative to training-mean traffic.</div>
    <ErrorLine error={flows.error||metrics.error||model.error}/>
    <div className="section-grid">
      <Panel title="Global feature importance" help={global?'Mean absolute Integrated Gradients across '+global.global_attribution_count+' held-out flows':'Integrated Gradients'}>
        {global?<Table head={['Feature','Mean absolute contribution']}>{global.global_importance.slice(0,15).map((f,i)=><tr key={f.feature}><td>{i+1}. {nameOf(f.feature)}</td><td className="mono">{f.importance.toFixed(5)}</td></tr>)}</Table>:<ModelEmpty/>}
        <p className="muted">Attributions measure sensitivity relative to a training-mean input. Review independent evidence before confirming an incident.</p>
        {model.data?.metadata?.limitations&&<ul className="muted">{model.data.metadata.limitations.map(l=><li key={l}>{l}</li>)}</ul>}
      </Panel>
      <Panel title="Selected flow" help="Select from the 100 most recent analyzed flows">
        <Select label="Analyzed flow" value={id} onChange={setId} options={ [['','Select a flow'],...(flows.data?.items??[]).map(f=>[f.id,f.classification+' · '+f.id.slice(0,8)] as [string,string])] }/>
        {id?<FlowDetail key={id} id={id}/>:<Empty title="Select a prediction" detail={noFlow}/>}
      </Panel>
    </div>
  </>
}
