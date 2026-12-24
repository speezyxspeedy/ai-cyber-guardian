import {useCallback,useEffect,useState} from 'react'

export const API_BASE=(import.meta.env.VITE_API_URL??'').replace(/\/+$/,'')
export const apiUrl=(path:string)=>`${API_BASE}/api${path}`
export const docsUrl=()=>`${API_BASE}/docs`

export async function api<T>(path:string, options?:RequestInit):Promise<T>{
  const response = await fetch(apiUrl(path),options)
  if(!response.ok){
    const error = await response.json().catch(()=>({}))
    const detail = error.detail
    throw new Error(typeof detail==='string' ? detail : Array.isArray(detail) ? detail.map(e=>e.msg).join(' · ') : 'The local API is unavailable.')
  }
  return response.status===204 ? undefined as T : response.json()
}
export const write = <T,>(path:string,value:unknown,method='POST') => api<T>(path,{
  method,headers:{'Content-Type':'application/json'},body:JSON.stringify(value)
})
export function useData<T>(path:string|null,version=0){
  const [data,setData]=useState<T>()
  const [error,setError]=useState('')
  const [pending,setPending]=useState(Boolean(path))
  const [reload,setReload]=useState(0)
  useEffect(()=>{
    if(!path){setPending(false);setData(undefined);setError('');return}
    const controller=new AbortController()
    setPending(true)
    api<T>(path,{signal:controller.signal}).then(value=>{
      if(!controller.signal.aborted){setData(value);setError('')}
    }).catch(error=>{
      if(!controller.signal.aborted){setError(error.message);setData(undefined)}
    }).finally(()=>{if(!controller.signal.aborted)setPending(false)})
    return ()=>controller.abort()
  },[path,version,reload])
  return {data,error,pending,refresh:useCallback(()=>setReload(n=>n+1),[])}
}
export const fmt=(n:number|undefined|null)=>n==null?'—':n.toLocaleString(undefined,{maximumFractionDigits:2})
export const pct=(n:number|undefined|null)=>n==null?'—':(n*100).toFixed(1)+'%'
export const time=(s:string|undefined|null)=>s?new Date(s).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}):'—'
export const nameOf=(s:string)=>s.replaceAll('_',' ')
export const query=(fields:Record<string,string|number|boolean|undefined>)=>{
  const result=new URLSearchParams()
  Object.entries(fields).forEach(([key,value])=>{if(value!==undefined&&value!=='')result.set(key,String(value))})
  return result.size?'?'+result.toString():''
}

export type Count={name:string;count:number}
export type Model={ready:boolean;status:string;artifact_error?:string;metadata:null|{
  version:string;trained_at:string;dataset_version:string;classes:string[];features:string[];temperature:number;
  review_threshold:number;review_selection:string;subset_limit:number|null;limitations:string[]
}}
export type Health={status:string;database:string;mode:string;max_upload_bytes:number;max_rows:number;model:Model}
export type Analysis={id:string;upload_id:string|null;mode:string;status:string;created:string;version:string;total:number;processed:number;elapsed:number;speed?:number;result?:{labeled_rows:number;unsupported_labels:number;accuracy:number;false_positives:number;false_negatives:number}|null;summary?:Dashboard}
export type Flow={id:string;analysis_id:string;created:string;metadata_fields:Record<string,string>;classification:string;severity:string;risk:number;confidence:number;raw_confidence:number;malicious_probability:number;review:boolean;actual:string|null;model_version:string;recommendation:string;features?:Record<string,number|null>;packet_stats?:Record<string,number|null>;probabilities?:Record<string,number>}
export type Alert={id:string;classification:string;severity:string;created:string;priority:number}
export type Dashboard={total:number;benign:number;flagged:number;high_risk:number;unresolved:number;throughput:number|null;distribution:Count[];severity:Count[];incidents:Count[];activity:{time:string;total:number;benign:number;flagged:number}[];alerts:Alert[];model:Model;performance:Record<string,number>}
export type Upload={id:string;filename:string;created:string;valid:number;rejected:number;warnings:string[];drift:{feature:string;outside_fraction:number|null;upload_median:number|null;training_median:number;missing_increase:number}[];preview?:{values:(number|null)[];meta:Record<string,string>;actual:string|null}[];features?:string[]}
export type Attribution={feature:string;value:number|null;contribution:number}
export type Explanation={method:string;attributions:Attribution[];confidence:number;interpretation:string;comparison:{feature:string;value:number|null;quantiles:number[]}[]}
export type Settings={review_threshold:number|null;replay_speed:number;retention_days:number;appearance:'midnight'|'contrast';correlation_minutes:number}
export type Incident={id:string;flow_id:string;flow:Flow;status:string;assigned_to:string|null;created:string}
export type IncidentDetail=Incident&{notes:{id:string;text:string;created:string}[];history:{id:string;action:string;created:string}[]}
export type Curve={x:number;y:number}[]
export type Benchmark={accuracy:number;macro_precision:number;macro_recall:number;macro_f1:number;weighted_f1:number;fpr:number|null;fnr:number|null;roc_auc?:number;pr_auc?:number;latency_ms:number;flows_per_second:number;model_bytes:number;false_positives:number;false_negatives:number;confusion_matrix:number[][];classes:Record<string,{precision:number;recall:number;'f1-score':number;support:number}>;roc_curve?:Curve;pr_curve?:Curve}
export type Metrics={partition:string;test_rows:number;comparison:Record<string,Benchmark>;history:Record<string,number[]>;global_attribution_count:number;global_importance:{feature:string;importance:number}[];calibration:Record<string,{log_loss:number;ece:number;bins:{confidence:number;accuracy:number;count:number}[]}>;failures:{kind:string;test_row:number;actual:string;predicted:string;confidence:number;features:Record<string,number|null>}[];validation_ablations?:Record<string,{features:number;macro_f1:number}>;destination_port_audit?:{validation_macro_f1:number;recognized_port_fraction:number;validation_rows:number}|null;held_capture?:{capture:string;fit_rows:number;evaluated_rows:number;unsupported_rows:number;unsupported_classes:string[];macro_f1:number}|null}
export type Dataset={dataset_version:string;input_records:number;records:number;features:number;candidate_features:number;capture_files:string[];subset_limit:number|null;missing:Record<string,number>;invalid:Record<string,number>;infinite:Record<string,number>;attempted_excluded:number;unlabeled_excluded:number;conflicting_groups:number;conflicting_rows:number;duplicates_removed:number;class_distribution:Record<string,number>;exclusions:string[];constant_features:string[];split_strategy:string;splits:Record<string,{rows:number;captures:string[];classes:Record<string,number>}>;correlation:Record<string,Record<string,number|null>>;distributions:Record<string,{quantiles:number[];missing_fraction:number}>}
