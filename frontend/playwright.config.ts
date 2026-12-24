import {defineConfig} from '@playwright/test'
import {resolve} from 'node:path'

const port=process.env.GUARDIAN_PORT??'8000'
export default defineConfig({
  testDir:'./e2e',
  workers:1,
  use:{baseURL:process.env.GUARDIAN_TEST_URL??`http://127.0.0.1:${port}`,channel:process.env.GUARDIAN_BROWSER??'chrome'},
  webServer:process.env.GUARDIAN_TEST_URL?undefined:{
    command:'node frontend/e2e/start-backend.mjs',
    cwd:resolve(process.cwd(),'..'),
    url:`http://127.0.0.1:${port}/api/health`,
    reuseExistingServer:false,
    timeout:60000
  }
})
