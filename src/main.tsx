import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/alegreya/index.css'
import '@fontsource/alegreya-sans/400.css'
import '@fontsource/alegreya-sans/500.css'
import '@fontsource/alegreya-sans/700.css'
import './styles.css'
import { App } from './App'
import { collectImages } from './lib/ops'

navigator.storage?.persist?.().catch(() => {})
setTimeout(() => collectImages().catch(console.error), 5000)

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
