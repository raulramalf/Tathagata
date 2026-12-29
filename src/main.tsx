import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/libertinus-serif/400.css'
import '@fontsource/libertinus-serif/400-italic.css'
import '@fontsource/libertinus-serif/700.css'
import './styles.css'
import { App } from './App'
import { collectImages } from './lib/ops'

navigator.storage?.persist?.().catch(() => {})
setTimeout(() => collectImages().catch(console.error), 5000)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
