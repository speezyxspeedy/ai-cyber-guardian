import type {ReactNode} from 'react'
import {ArrowDownToLine, CircleAlert, ChevronDown, Database, Inbox, type LucideIcon} from 'lucide-react'
import {Link} from 'react-router-dom'
import {apiUrl,fmt} from './api'

export const palette=['#40d8d9','#6a93fd','#e9aa60','#a598fc','#59ca9f','#ec8190','#85a4bc']
export const severityColors:Record<string,string>={Informational:'#7393ad',Low:'#43cda5',Medium:'#edb465',High:'#fb866b',Critical:'#f56f88'}
const chartFont='"Times New Roman", Times, Georgia, serif'
export const tooltip={contentStyle:{background:'#0b1629',border:'1px solid #355e82',borderRadius:8,color:'#eef7fb',fontFamily:chartFont},labelStyle:{color:'#d7e5ef',fontFamily:chartFont},itemStyle:{color:'#d7e5ef',fontFamily:chartFont}}
export const tick={fill:'#97aec6',fontSize:12,fontFamily:chartFont}
export function ButtonLink({to,children,primary=false}:{to:string;children:ReactNode;primary?:boolean}){
  return <Link className={'button '+(primary?'primary':'')} to={to}>{children}</Link>
}
export function Download({href,children}:{href:string;children:ReactNode}){
  return <a className="button" href={apiUrl(href)}><ArrowDownToLine size={15}/>{children}</a>
}
export function PageTitle({title,description,children}:{title:string;description:string;children?:ReactNode}){
  return <header className="page-title"><div><h1>{title}</h1><p>{description}</p></div>{children&&<div className="controls">{children}</div>}</header>
}
export function Panel({title,help,action,children,className=''}:{title:string;help?:string;action?:ReactNode;children:ReactNode;className?:string}){
  return <section className={'panel '+className}><div className="panel-head"><div><h2>{title}</h2>{help&&<p>{help}</p>}</div>{action}</div>{children}</section>
}
export function Empty({title,detail,children,icon:Icon=Inbox}:{title:string;detail:string;children?:ReactNode;icon?:LucideIcon}){
  return <div className="empty"><span className="empty-icon"><Icon size={23}/></span><strong>{title}</strong><p>{detail}</p>{children}</div>
}
export function ErrorLine({error}:{error?:string}){
  return error?<div className="error" role="alert"><CircleAlert size={17}/><span>{error}</span></div>:null
}
export function Pending(){return <div className="pending" role="status">Loading workspace data…</div>}
export function ModelEmpty(){return <Empty title="Model artifacts unavailable" detail="Train a CIC-IDS2017 model and load its artifact bundle to populate this workspace." icon={Database}><ButtonLink to="/settings">System settings</ButtonLink></Empty>}
export function Badge({value}:{value:string}){
  return <span className={'badge '+value.toLowerCase().replaceAll(' ','-')}><i/>{value}</span>
}
export function Select({label,value,onChange,options}:{label:string;value:string;onChange:(s:string)=>void;options:[string,string][]}){
  return <label className="select"><span className="sr-only">{label}</span><select value={value} onChange={e=>onChange(e.target.value)}>{options.map(([v,t])=><option key={v} value={v}>{t}</option>)}</select><ChevronDown size={14}/></label>
}
export function Stat({title,value,detail,icon:Icon,tone='cyan'}:{title:string;value:number|null|undefined;detail:string;icon:LucideIcon;tone?:string}){
  return <section className={'stat '+tone}><div className="stat-top"><span>{title}</span><span className="stat-icon"><Icon size={17}/></span></div><strong>{fmt(value)}</strong><p>{detail}</p></section>
}
export function Table({head,children}:{head:string[];children:ReactNode}){
  return <div className="table-scroll"><table><thead><tr>{head.map((h,i)=><th key={i} scope="col">{h}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
export function Progress({count,total}:{count:number;total:number}){
  return <div className="progress-wrap"><progress max={Math.max(1,total)} value={count}/><span>{fmt(count)} / {fmt(total)}</span></div>
}
