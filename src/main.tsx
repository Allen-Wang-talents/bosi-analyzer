import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Analytics } from '@vercel/analytics/react'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* 只在 Vercel 构建里挂载 —— 镜像站是本地 build 后手动部署的,没有这个环境变量 */}
    {import.meta.env.VERCEL ? <Analytics /> : null}
  </StrictMode>,
)
