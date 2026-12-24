import {mkdtempSync} from 'node:fs'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {spawn} from 'node:child_process'

const data=mkdtempSync(resolve(tmpdir(),'guardian-browser-'))
const port=process.env.GUARDIAN_PORT??'8000'
const python=process.platform==='win32'?'.venv/Scripts/python.exe':'.venv/bin/python'
const child=spawn(process.env.GUARDIAN_PYTHON??resolve(python),['-m','uvicorn','backend.app.main:app','--host','127.0.0.1','--port',port],{
  stdio:'inherit',
  env:{...process.env,TF_CPP_MIN_LOG_LEVEL:'2',TF_NUM_INTEROP_THREADS:'2',TF_NUM_INTRAOP_THREADS:'2',
    GUARDIAN_ORIGINS:process.env.GUARDIAN_ORIGINS??`http://127.0.0.1:${port},http://localhost:${port},http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:5174,http://localhost:5174`,
    GUARDIAN_DATABASE_URL:'sqlite:///'+resolve(data,'browser.sqlite').replaceAll('\\','/'),
    GUARDIAN_ARTIFACTS:process.env.GUARDIAN_BROWSER_ARTIFACTS??resolve(data,'empty')}
})
child.on('exit',code=>process.exit(code??0))
process.on('SIGINT',()=>child.kill('SIGINT'))
process.on('SIGTERM',()=>child.kill('SIGTERM'))
