import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/jost/wght.css'
import '@fontsource-variable/jost/wght-italic.css'
import '@fontsource/libertinus-serif/400.css'
import '@fontsource/libertinus-serif/400-italic.css'
import '@fontsource/libertinus-serif/700.css'
import '@fontsource/cormorant-garamond/latin-400.css'
import '@fontsource/cormorant-garamond/latin-ext-400.css'
import '@fontsource/cormorant-garamond/latin-400-italic.css'
import '@fontsource/cormorant-garamond/latin-ext-400-italic.css'
import '@fontsource/cormorant-garamond/latin-600.css'
import '@fontsource/cormorant-garamond/latin-ext-600.css'
import '@fontsource/cormorant-garamond/latin-700.css'
import '@fontsource/cormorant-garamond/latin-ext-700.css'
import './styles.css'
import './palettes.css'
import { App } from './App'
import { collectImages } from './lib/ops'
import { purgeOld } from './lib/safety'
import { startAutoCopy } from './lib/folder'
import { startSync } from './lib/sync'
import { startDrive } from './lib/drive'
import { startUpdates } from './lib/update'
import { listenInstall } from './lib/install'

listenInstall()

navigator.storage?.persist?.().catch(() => {})
setTimeout(() => purgeOld().then(() => collectImages()).catch(console.error), 5000)
startAutoCopy()
startSync()
startDrive().catch(console.error)
startUpdates()

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
