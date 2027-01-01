import { createRoot } from 'react-dom/client'
import { App } from './App'
import '@fontsource/line-seed-jp/400.css'
import '@fontsource/line-seed-jp/700.css'
import '@fontsource/line-seed-jp/800.css'
import './style.css'

createRoot(document.getElementById('root')!).render(<App />)
