import {useState} from 'react'
import {ChartNoAxesCombined,Database,ScanSearch} from 'lucide-react'
import {Bar,BarChart,CartesianGrid,Cell,Legend,Line,LineChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts'
import {fmt,nameOf,pct,time,useData,type Dataset,type Metrics,type Model} from './api'
import {Empty,ErrorLine,ModelEmpty,PageTitle,Panel,Pending,Select,Stat,Table,palette,tick,tooltip} from './ui'

function LinePlot({data,keys,x='epoch',fraction=false}:{data:Record<string,unknown>[];keys:string[];x?:string;fraction?:boolean}){
  return <div className="plot"><ResponsiveContainer width="100%" height="100%"><LineChart data={data} margin={{top:10,right:15,left:0,bottom:5}}>
    <CartesianGrid stroke="#27384a" strokeDasharray="3 4"/><XAxis dataKey={x} tick={tick} type="number" domain={fraction?[0,1]:['dataMin','dataMax']}/><YAxis tick={tick} domain={fraction?[0,1]:['auto','auto']}/>
    <Tooltip {...tooltip}/><Legend/>{keys.map((key,i)=><Line key={key} name={nameOf(key)} dataKey={key} stroke={palette[i]} dot={false} isAnimationActive={false}/>)}
  </LineChart></ResponsiveContainer></div>
}
function SplitTable({dataset}:{dataset:Dataset}){
  return <Table head={['Partition','Rows','Captures','Classes']}>{Object.entries(dataset.splits).map(([part,x])=>
    <tr key={part}><td>{part}</td><td>{fmt(x.rows)}</td><td><details><summary>{x.captures.length} captures</summary>{x.captures.join(', ')}</details></td><td><details><summary>{Object.keys(x.classes).length} classes</summary>{Object.entries(x.classes).map(([name,n])=><small key={name}>{name} · {fmt(n)}</small>)}</details></td></tr>)}</Table>
}
export function ModelPage(){
  const response=useData<{metrics:Metrics|null}>('/model/metrics')
  const info=useData<Model>('/model/info')
  const dataset=useData<{dataset:Dataset|null}>('/dataset/summary')
  const [model,setModel]=useState('TensorFlow')
  const m=response.data?.metrics
  const meta=info.data?.metadata
  const result=m?.comparison[model]
  const classes=result?Object.keys(result.classes):[]
  const history=(m?.history.loss??[]).map((_,i)=>Object.fromEntries([['epoch',i+1],...Object.entries(m!.history).map(([k,v])=>[k,v[i]])]))
  return <>
    <PageTitle title="Model Intelligence" description="Review benchmark results, calibration and held-out classification errors."/>
    <ErrorLine error={response.error||info.error||dataset.error}/>
    {response.pending&&!m?<Pending/>:!m||!result?<Panel title="Evaluation artifacts"><ModelEmpty/></Panel>:<>
      <div className="stat-grid">
        <Stat title="Held-out flows" value={m.test_rows} detail={meta?.subset_limit?'Development subset':'Supplied dataset files'} icon={Database}/>
        <Stat title="Macro F1 (%)" value={100*result.macro_f1} detail={model} icon={ChartNoAxesCombined}/>
        <Stat title="False positive rate (%)" value={result.fpr==null?null:100*result.fpr} detail={fmt(result.false_positives)+' false positives'} icon={ScanSearch} tone="amber"/>
        <Stat title="False negative rate (%)" value={result.fnr==null?null:100*result.fnr} detail={fmt(result.false_negatives)+' false negatives'} icon={ScanSearch} tone="red"/>
      </div>
      <div className="section-group-head"><h2>Benchmark Comparison</h2><p>TensorFlow model compared against baseline classifiers on the held-out test split</p></div>
      <Panel title="Model comparison" help={'Held-out test · '+(meta?.version??'Unknown version')+' · Trained '+time(meta?.trained_at)}
             action={<Select label="Benchmark model" value={model} onChange={setModel} options={Object.keys(m.comparison).map(n=>[n,n])}/>}>
        <div className="plot comparison-plot"><ResponsiveContainer width="100%" height="100%"><BarChart layout="vertical" data={Object.entries(m.comparison).map(([name,row])=>({name,macro_f1:row.macro_f1}))} margin={{right:18,left:4,top:7,bottom:4}}>
          <CartesianGrid horizontal={false} stroke="#27384a" strokeDasharray="3 4"/>
          <XAxis type="number" domain={[0,1]} tick={tick} tickFormatter={v=>Math.round(v*100)+'%'}/><YAxis type="category" dataKey="name" width={115} tick={tick}/>
          <Tooltip {...tooltip} formatter={value=>[pct(Number(value)),'Macro F1']}/><Bar dataKey="macro_f1" radius={3} isAnimationActive={false}>{Object.keys(m.comparison).map(name=><Cell key={name} fill={name===model?'#56dbe0':'#527796'}/>)}</Bar>
        </BarChart></ResponsiveContainer></div>
        <Table head={['Model','Accuracy','Macro P / R / F1','Weighted F1','ROC AUC','PR AUC','Latency','Flows/s','Size']}>{Object.entries(m.comparison).map(([name,b])=><tr key={name} className={name===model?'highlight':''}><td><button className="text-link" onClick={()=>setModel(name)}>{name}</button></td><td>{pct(b.accuracy)}</td><td>{pct(b.macro_precision)} / {pct(b.macro_recall)} / {pct(b.macro_f1)}</td><td>{pct(b.weighted_f1)}</td><td>{fmt(b.roc_auc)}</td><td>{fmt(b.pr_auc)}</td><td>{fmt(b.latency_ms)} ms</td><td>{fmt(b.flows_per_second)}</td><td>{fmt(b.model_bytes/1024)} KiB</td></tr>)}</Table>
      </Panel>
      <div className="section-group-head"><h2>Learning Curves & Detection Trade-offs</h2><p>Epoch training stability alongside ROC and Precision–Recall curves</p></div>
      <div className="section-grid"><Panel title="Training and validation accuracy"><LinePlot data={history} keys={['accuracy','val_accuracy']}/></Panel><Panel title="Training and validation loss"><LinePlot data={history} keys={['loss','val_loss']}/></Panel></div>
      <div className="section-grid" style={{marginTop:15}}>
        <Panel title="Binary ROC curve" help={'False positive rate → True positive rate · '+model}>{result.roc_curve?<LinePlot data={result.roc_curve} keys={['y']} x="x" fraction/>:<Empty title="ROC unavailable" detail="Both benign and malicious test labels are required."/>}</Panel>
        <Panel title="Precision–recall curve" help={'Recall → Precision · '+model}>{result.pr_curve?<LinePlot data={result.pr_curve} keys={['y']} x="x" fraction/>:<Empty title="PR curve unavailable" detail="Both benign and malicious test labels are required."/>}</Panel>
      </div>
      <div className="section-group-head"><h2>Error Matrix & Per-Class Scores</h2><p>Exact misclassifications and precision/recall breakdown by traffic category</p></div>
      <div className="section-grid">
        <Panel title="Confusion matrix" help={'Rows are actual classes, columns are predictions · '+model}>
          <Table head={['Actual ↓ / Predicted →',...classes]}>{result.confusion_matrix.map((row,i)=><tr key={i}><th scope="row">{classes[i]}</th>{row.map((value,j)=><td key={j} className={i===j?'highlight':''}>{fmt(value)}</td>)}</tr>)}</Table>
        </Panel><Panel title="Per-class performance" help={model}>
          <Table head={['Class','Precision','Recall','F1','Support']}>{Object.entries(result.classes).map(([label,v])=><tr key={label}><td>{label}</td><td>{pct(v.precision)}</td><td>{pct(v.recall)}</td><td>{pct(v['f1-score'])}</td><td>{fmt(v.support)}</td></tr>)}</Table>
        </Panel>
      </div>
      <div className="section-group-head"><h2>Confidence Calibration & Robustness</h2><p>Temperature scaling reliability, dataset splits, and feature-selection checks</p></div>
      <div className="section-grid">
        <Panel title="TensorFlow confidence calibration" help={'Temperature '+fmt(meta?.temperature)+' · Review threshold '+pct(meta?.review_threshold)}>
          <Table head={['Probabilities','Test log loss','Expected calibration error']}>{Object.entries(m.calibration).map(([key,row])=><tr key={key}><td>{key}</td><td>{row.log_loss.toFixed(4)}</td><td>{pct(row.ece)}</td></tr>)}</Table>
          <p className="muted">{meta?.review_selection}</p>
          <Table head={['Calibrated bin confidence','Observed accuracy','Test flows']}>{m.calibration.calibrated.bins.map((b,i)=><tr key={i}><td>{pct(b.confidence)}</td><td>{pct(b.accuracy)}</td><td>{fmt(b.count)}</td></tr>)}</Table>
        </Panel><Panel title="Dataset split and limitations" help={dataset.data?.dataset?.split_strategy}>
          {dataset.data?.dataset&&<SplitTable dataset={dataset.data.dataset}/>}
          <ul className="muted">{meta?.limitations.map(text=><li key={text}>{text}</li>)}</ul>
        </Panel>
      </div>
      {m.validation_ablations&&<div className="section-grid">
        <Panel title="Class weighting and feature selection" help="Logistic regression ablation on the primary validation set">
          <Table head={['Configuration','Features','Macro F1']}>{Object.entries(m.validation_ablations).map(([name,row])=><tr key={name}><td>{name}</td><td>{row.features}</td><td>{pct(row.macro_f1)}</td></tr>)}</Table>
          {m.destination_port_audit&&<p className="callout">A destination-port-only lookup achieved {pct(m.destination_port_audit.validation_macro_f1)} validation macro F1 and recognized ports in {pct(m.destination_port_audit.recognized_port_fraction)} of validation rows. The deployed feature schema excludes ports.</p>}
        </Panel>
        <Panel title="Held-capture robustness" help="Separate logistic regression fit on other captures">
          {m.held_capture?<dl className="details"><dt>Capture</dt><dd>{m.held_capture.capture}</dd><dt>Fit rows</dt><dd>{fmt(m.held_capture.fit_rows)}</dd><dt>Evaluated rows</dt><dd>{fmt(m.held_capture.evaluated_rows)}</dd><dt>Unsupported labels</dt><dd>{fmt(m.held_capture.unsupported_rows)} rows {m.held_capture.unsupported_classes.join(', ')}</dd><dt>Macro F1</dt><dd>{pct(m.held_capture.macro_f1)}</dd></dl>:
          <Empty title="No eligible held capture" detail="The robustness experiment requires at least two supported labels in one held-out file."/>}
        </Panel>
      </div>}
    </>}
  </>
}
export function DatasetPage(){
  const response=useData<{dataset:Dataset|null}>('/dataset/summary')
  const [feature,setFeature]=useState('')
  const d=response.data?.dataset
  const features=Object.keys(d?.distributions??{})
  const selected=feature||features[0]||''
  const distribution=d?.distributions[selected]
  const correlated=Object.entries(d?.correlation[selected]??{}).filter(([key,v])=>key!==selected&&v!=null).sort((a,b)=>Math.abs(b[1]??0)-Math.abs(a[1]??0))
  return <>
    <PageTitle title="Dataset Explorer" description="Inspect CIC-IDS2017 provenance, class coverage, cleaning and training feature distributions."/>
    <ErrorLine error={response.error}/>
    {response.pending&&!d?<Pending/>:!d?<Panel title="Dataset statistics"><ModelEmpty/></Panel>:<>
      <div className="stat-grid">
        <Stat title="CSV input records" value={d.input_records} icon={Database} detail={d.dataset_version}/>
        <Stat title="Deduplicated records" value={d.records} icon={Database} detail={d.subset_limit?'Development subset':'All supplied CSV rows'}/>
        <Stat title="Model input features" value={d.features} icon={ScanSearch} detail={d.candidate_features+' before constant removal'}/>
        <Stat title="Conflicting rows" value={d.conflicting_rows} icon={ScanSearch} tone="amber" detail={fmt(d.conflicting_groups)+' duplicate groups with conflicting labels'}/>
      </div>
      <div className="section-group-head"><h2>Class Balance & Data Cleaning</h2><p>Label coverage and train/validation/test partitioning</p></div>
      <div className="section-grid">
        <Panel title="Class distribution" help="Deduplicated benchmark records before split exclusions"><Table head={['Label','Rows','Share']}>{Object.entries(d.class_distribution).sort((a,b)=>b[1]-a[1]).map(([label,n])=><tr key={label}><td>{label}</td><td>{fmt(n)}</td><td>{pct(n/d.records)}</td></tr>)}</Table></Panel>
        <Panel title="Cleaning and split" help={d.split_strategy}><SplitTable dataset={d}/><dl className="details"><dt>Duplicate rows removed</dt><dd>{fmt(d.duplicates_removed)}</dd><dt>Attempted excluded</dt><dd>{fmt(d.attempted_excluded)}</dd><dt>Unlabeled excluded</dt><dd>{fmt(d.unlabeled_excluded)}</dd><dt>Rare classes excluded</dt><dd>{d.exclusions.join(', ')||'None'}</dd><dt>Constant features removed</dt><dd>{fmt(d.constant_features.length)}</dd></dl></Panel>
      </div>
      <div className="section-group-head"><h2>Feature Quality & Correlations</h2><p>Missing/invalid input rates and training quantile distributions</p></div>
      <div className="section-grid">
        <Panel title="Missing and invalid values" help="Counts across supplied CSV rows"><Table head={['Feature','Missing','Invalid','Infinite']}>{Object.entries(d.missing).map(([field,n])=><tr key={field}><td>{nameOf(field)}</td><td>{fmt(n)}</td><td>{fmt(d.invalid[field])}</td><td>{fmt(d.infinite[field])}</td></tr>)}</Table></Panel>
        <Panel title="Feature distributions and correlations" help="Reference statistics fitted to training data">
          <Select label="Dataset feature" value={selected} onChange={setFeature} options={features.map(f=>[f,nameOf(f)])}/>
          {distribution&&<Table head={['Statistic','Recorded value']}>{['5th percentile','25th percentile','Median','75th percentile','95th percentile'].map((label,i)=><tr key={label}><td>{label}</td><td>{fmt(distribution.quantiles[i])}</td></tr>)}<tr><td>Missing fraction</td><td>{pct(distribution.missing_fraction)}</td></tr></Table>}
          <h3>Strongest Pearson correlations</h3><Table head={['Feature','Correlation']}>{correlated.slice(0,10).map(([k,v])=><tr key={k}><td>{nameOf(k)}</td><td>{v?.toFixed(3)}</td></tr>)}</Table>
        </Panel>
      </div>
    </>}
    <Panel title="Dataset provenance"><p className="muted">UNB CIC-IDS2017 and the WTMC 2021 final regenerated edition are separate training inputs. Observe the selected release’s attribution and usage terms.</p><div className="controls">
      <a className="button" href="https://www.unb.ca/cic/datasets/ids-2017.html" target="_blank" rel="noreferrer">UNB original release</a><a className="button" href="https://intrusion-detection.distrinet-research.be/WTMC2021/tools_datasets.html" target="_blank" rel="noreferrer">WTMC corrected release</a>
    </div></Panel>
  </>
}
export function Failures(){
  const metrics=useData<{metrics:Metrics|null}>('/model/metrics')
  const [filter,setFilter]=useState('')
  const rows=metrics.data?.metrics?.failures??[]
  return <>
    <PageTitle title="Failure Inspector" description="Review held-out false alarms, missed detections, uncertain predictions and minority-class errors."/>
    <div className="helper-banner"><strong>Diagnostic view:</strong> Filter stored test-set mistakes by category to compare what the model predicted versus the ground-truth label and inspect the underlying traffic values.</div>
    <ErrorLine error={metrics.error}/>
    <Panel title="Held-out error examples" help="Up to 30 test examples per error category">
      <Select label="Failure type" value={filter} onChange={setFilter} options={ [['','All error types'],...Array.from(new Set(rows.map(r=>r.kind))).map(k=>[k,k] as [string,string])] }/>
      {metrics.pending?<Pending/>:metrics.data?.metrics?rows.length?<Table head={['Error type','Test row','Expected','Prediction','Confidence','Features']}>{rows.filter(row=>!filter||row.kind===filter).map(row=><tr key={row.kind+row.test_row}><td>{row.kind}</td><td>{row.test_row}</td><td>{row.actual}</td><td>{row.predicted}</td><td>{pct(row.confidence)}</td><td><details><summary>Recorded values</summary>{Object.entries(row.features).map(([k,v])=><small key={k}>{nameOf(k)} · {fmt(v)}</small>)}</details></td></tr>)}</Table>:<Empty title="No failure examples in this artifact" detail="Inspect the full benchmark to review the evaluated classes and sample size."/>:<ModelEmpty/>}
    </Panel>
  </>
}
