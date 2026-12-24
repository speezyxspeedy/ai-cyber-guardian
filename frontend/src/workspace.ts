import {createContext,useContext} from 'react'
import type {Health} from './api'

export const Workspace=createContext<{version:number;health?:Health;refresh:()=>void}>({version:0,refresh:()=>{}})
export const useWorkspace=()=>useContext(Workspace)
