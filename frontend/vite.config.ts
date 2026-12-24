import {defineConfig} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
const apiTarget = process.env.VITE_API_TARGET ?? 'http://127.0.0.1:8000'
export default defineConfig({
  plugins:[react(),tailwind()],
  server:{proxy:{'/api':apiTarget,'/docs':apiTarget,'/openapi.json':apiTarget}},
  build:{rollupOptions:{output:{manualChunks(id){
    if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react'
    if (/\/node_modules\/(recharts|victory-vendor|d3-[^/]+|es-toolkit)\//.test(id)) return 'charts'
    if (/\/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return 'motion'
  }}}}
})
