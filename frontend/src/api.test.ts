import {afterEach,describe,expect,it,vi} from 'vitest'
import {api,apiUrl,fmt,pct,query,write} from './api'
afterEach(()=>vi.unstubAllGlobals())
describe('workspace API client',()=>{
  it('builds workspace API paths consistently',()=>{
    expect(apiUrl('/health')).toBe('/api/health')
  })
  it('preserves filters and encodes user input',()=>{
    expect(query({session_id:'',q:'A&B + C',review:false,page:2})).toBe('?q=A%26B+%2B+C&review=false&page=2')
  })
  it('renders missing, zero, and fraction values distinctly',()=>{
    expect([fmt(null),fmt(0),pct(.125)]).toEqual(['—','0','12.5%'])
  })
  it('submits structured JSON and passes through backend data',async()=>{
    const fetch=vi.fn().mockResolvedValue(new Response('{"status":"Running"}',{status:202}))
    vi.stubGlobal('fetch',fetch)
    expect(await write('/replay/start',{speed:.25})).toEqual({status:'Running'})
    expect(fetch.mock.calls[0][1].body).toBe('{"speed":0.25}')
  })
  it('surfaces server-side validation errors',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response('{"detail":[{"msg":"Missing required fields"}]}',{status:422})))
    await expect(api('/flows')).rejects.toThrow('Missing required fields')
  })
  it('handles deleted uploads with an empty response',async()=>{
    vi.stubGlobal('fetch',vi.fn().mockResolvedValue(new Response(null,{status:204})))
    await expect(api('/datasets/id',{method:'DELETE'})).resolves.toBeUndefined()
  })
})
