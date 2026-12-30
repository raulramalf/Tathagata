/** Programa de escritorio: sirve la aplicación incluida, sin conexión ni servidor. */
const { app, BrowserWindow, Menu, dialog, net, protocol, session, shell } = require('electron')
const crypto = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const { pathToFileURL } = require('node:url')

const HOME = 'https://tathagata-seven.vercel.app', RELEASES = 'https://github.com/raulramalf/Tathagata/releases/latest'
// La biblioteca depende de esta dirección: si cambia, parecería vacía.
const ORIGIN = 'app://tathagata'
const WEB = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, '..', 'dist')
const CHECK = process.argv.includes('--comprobar')
if (process.env.TATHAGATA_DATOS) app.setPath('userData', process.env.TATHAGATA_DATOS)

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true, allowServiceWorkers: true } }])

const settings = () => path.join(app.getPath('userData'), 'ventana.json')
const read = () => { try { return JSON.parse(fs.readFileSync(settings(), 'utf8')) } catch { return {} } }
const write = (x) => { try { fs.writeFileSync(settings(), JSON.stringify({ ...read(), ...x })) } catch { /* no es imprescindible */ } }

const outside = (url) => { if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url) }
let win = null

// Las mismas protecciones que la web: solo se ejecuta el código incluido y solo se conecta a los servicios conocidos.
const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data: https://*.wikimedia.org https://*.wikipedia.org https://server.arcgisonline.com https://tile.openstreetmap.org https://s3.amazonaws.com; connect-src 'self' blob: data: https://*.wikimedia.org https://*.wikipedia.org https://nominatim.openstreetmap.org https://tile.openstreetmap.org https://server.arcgisonline.com https://s3.amazonaws.com https://api.github.com https://www.googleapis.com https://content.googleapis.com; font-src 'self' data:; media-src 'self' blob: data:; frame-src blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
}

/**
 * Permiso de Google Drive. Google exige una página web para volver, así que se abre en el navegador; esa página
 * entrega la respuesta a este ordenador. Solo se acepta una respuesta, y con el código secreto de esta petición.
 */
let asking = null
function google({ client, state }) {
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client) || !/^[\w-]{8,64}$/.test(state)) return Promise.reject(new Error('petición no válida'))
  asking?.()
  return new Promise((ok, no) => {
    const secret = crypto.randomBytes(24).toString('base64url')
    const server = http.createServer((req, res) => {
      let body = ''
      req.on('data', (d) => { body += d; if (body.length > 20_000) req.destroy() })
      req.on('end', () => {
        const a = Object.fromEntries(new URLSearchParams(body)), [id, , key] = String(a.state).split('.')
        const good = req.method === 'POST' && id === state && key === secret
        res.writeHead(good ? 200 : 400, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'", Connection: 'close' })
        res.end(`<!doctype html><title>Tathagata</title><p style="font:18px system-ui;text-align:center;margin-top:30vh">${good ? 'Listo. Ya puedes cerrar esta pestaña y volver a Tathagata.' : 'Petición no válida.'}</p>`)
        if (!good) return
        end()
        win?.focus()
        ok({ ...a, state })
      })
    })
    const end = () => { clearTimeout(timer); server.close(); asking = null }
    const timer = setTimeout(() => { end(); no(new Error('sin respuesta')) }, 5 * 60_000)
    asking = () => { end(); no(new Error('sustituida')) }
    server.on('error', (e) => { end(); no(e) })
    server.listen(0, '127.0.0.1', () => outside(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client, redirect_uri: `${HOME}/drive.html`, response_type: 'token', scope: 'https://www.googleapis.com/auth/drive.file', state: `${state}.${server.address().port}.${secret}` })}`))
  })
}

function serve() {
  protocol.handle('app', async (req) => {
    const url = new URL(req.url)
    if (url.host === 'tathagata' && url.pathname === '/__google' && req.method === 'POST') {
      try { return Response.json(await google(await req.json())) } catch { return new Response('', { status: 400 }) }
    }
    const file = path.normalize(path.join(WEB, decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname)))
    if (url.host !== 'tathagata' || !file.startsWith(WEB + path.sep) || !fs.existsSync(file)) return new Response('No encontrado', { status: 404 })
    const r = await net.fetch(pathToFileURL(file).toString()), headers = new Headers(r.headers)
    for (const k in HEADERS) headers.set(k, HEADERS[k])
    return new Response(r.body, { status: r.status, headers })
  })
}

function open() {
  const { bounds, max } = read()
  win = new BrowserWindow({
    width: 1320, height: 860, ...bounds, minWidth: 380, minHeight: 480, show: false, title: 'Tathagata', backgroundColor: '#ffffff',
    ...(process.platform === 'linux' && { icon: path.join(__dirname, 'build', 'icon.png') }),
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false, spellcheck: true },
  })
  if (max) win.maximize()
  win.once('ready-to-show', () => { if (!CHECK) win.show() })
  win.on('close', () => write({ max: win.isMaximized(), bounds: win.getNormalBounds() }))
  win.on('closed', () => { win = null })
  const { webContents: page } = win
  page.setWindowOpenHandler(({ url }) => {
    // Un PDF de la propia biblioteca se abre en otra ventana; todo lo demás, en el navegador.
    if (url.startsWith(`blob:${ORIGIN}/`)) return { action: 'allow', overrideBrowserWindowOptions: { webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } } }
    outside(url)
    return { action: 'deny' }
  })
  page.on('will-navigate', (e) => { if (!e.url.startsWith(`${ORIGIN}/`)) { e.preventDefault(); outside(e.url) } })
  page.on('context-menu', (_e, p) => {
    const items = [
      ...p.dictionarySuggestions.slice(0, 5).map((s) => ({ label: s, click: () => page.replaceMisspelling(s) })),
      ...(p.dictionarySuggestions.length ? [{ type: 'separator' }] : []),
      ...(p.isEditable ? [{ label: 'Cortar', role: 'cut', enabled: p.editFlags.canCut }] : []),
      ...(p.isEditable || p.selectionText ? [{ label: 'Copiar', role: 'copy', enabled: p.editFlags.canCopy }] : []),
      ...(p.isEditable ? [{ label: 'Pegar', role: 'paste', enabled: p.editFlags.canPaste }, { label: 'Seleccionar todo', role: 'selectAll' }] : []),
      ...(p.mediaType === 'image' ? [{ label: 'Copiar imagen', click: () => page.copyImageAt(p.x, p.y) }] : []),
    ]
    if (items.length) Menu.buildFromTemplate(items).popup({ window: win })
  })
  void win.loadURL(`${ORIGIN}/`)
}

function menu() {
  const mac = process.platform === 'darwin'
  return Menu.buildFromTemplate([
    ...(mac ? [{ label: 'Tathagata', submenu: [{ label: 'Acerca de Tathagata', role: 'about' }, { type: 'separator' }, { label: 'Ocultar', role: 'hide' }, { type: 'separator' }, { label: 'Salir de Tathagata', role: 'quit' }] }] : []),
    { label: 'Archivo', submenu: [{ label: 'Imprimir…', accelerator: 'CmdOrCtrl+P', click: () => win?.webContents.print() }, { type: 'separator' }, mac ? { label: 'Cerrar ventana', role: 'close' } : { label: 'Salir', role: 'quit' }] },
    { label: 'Edición', submenu: [{ label: 'Deshacer', role: 'undo' }, { label: 'Rehacer', role: 'redo' }, { type: 'separator' }, { label: 'Cortar', role: 'cut' }, { label: 'Copiar', role: 'copy' }, { label: 'Pegar', role: 'paste' }, { label: 'Seleccionar todo', role: 'selectAll' }] },
    { label: 'Ver', submenu: [{ label: 'Atrás', accelerator: mac ? 'Cmd+[' : 'Alt+Left', click: () => win?.webContents.navigationHistory.goBack() }, { label: 'Adelante', accelerator: mac ? 'Cmd+]' : 'Alt+Right', click: () => win?.webContents.navigationHistory.goForward() }, { label: 'Volver a cargar', role: 'reload' }, { type: 'separator' }, { label: 'Ampliar', role: 'zoomIn' }, { label: 'Reducir', role: 'zoomOut' }, { label: 'Tamaño normal', role: 'resetZoom' }, { type: 'separator' }, { label: 'Pantalla completa', role: 'togglefullscreen' }] },
    { label: 'Ayuda', submenu: [{ label: 'Guía de uso', click: () => win?.webContents.executeJavaScript("location.hash = '#/guia'") }, { label: 'Buscar una versión nueva', click: () => check(true) }, { label: 'Abrir la web', click: () => outside(HOME) }] },
  ])
}

const newer = (a, b) => { const [x, y] = [a, b].map((v) => v.replace(/^v/, '').split('.').map(Number)); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); return false }
/** En Windows se actualiza sola al cerrar. En Mac, sin firma de Apple, solo puede avisar. */
async function check(asked) {
  const say = (message, detail, buttons = ['Aceptar']) => dialog.showMessageBox(win, { type: 'info', message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1 })
  try {
    if (process.platform === 'win32') {
      const { autoUpdater } = require('electron-updater')
      autoUpdater.logger = null
      autoUpdater.removeAllListeners('update-downloaded')
      autoUpdater.on('update-downloaded', () => say('Hay una versión nueva preparada', 'Se instalará al cerrar Tathagata. Tu biblioteca no se toca.'))
      const r = await autoUpdater.checkForUpdates()
      if (asked) say(r?.isUpdateAvailable ? 'Se está descargando la versión nueva' : 'Tienes la última versión')
      return
    }
    const r = await net.fetch('https://api.github.com/repos/raulramalf/Tathagata/releases/latest')
    if (!r.ok) throw new Error(String(r.status))
    const { tag_name } = await r.json()
    if (newer(tag_name, app.getVersion())) { if (asked || read().avisada !== tag_name) { write({ avisada: tag_name }); if ((await say('Hay una versión nueva', 'Descárgala y sustituye la aplicación. Tu biblioteca no se toca.', ['Descargar', 'Más tarde'])).response === 0) outside(RELEASES) } }
    else if (asked) say('Tienes la última versión')
  } catch { if (asked) say('No se ha podido comprobar', 'Revisa la conexión e inténtalo de nuevo.') }
}

/** Vigila que el programa entero no pase de 2 GB: antes de llegar, pide a la página que suelte imágenes guardadas. */
const CEILING = 1500
function watchMemory() {
  setInterval(() => {
    const mb = app.getAppMetrics().reduce((n, p) => n + p.memory.workingSetSize, 0) / 1024
    if (win && mb > CEILING) win.webContents.executeJavaScript("dispatchEvent(new Event('poca-memoria'))").catch(() => {})
  }, 15_000)
}

/** Arranque de prueba en los equipos que generan los instaladores: la aplicación debe pintarse y poder guardar. */
async function verify() {
  const js = `new Promise(async (ok) => { for (let i = 0; i < 100 && !document.querySelector('main h1'); i++) await new Promise((r) => setTimeout(r, 200));
    const dbs = (await indexedDB.databases()).map((d) => d.name); ok({ title: document.querySelector('main h1')?.textContent, dbs, origin: location.origin }) })`
  const r = await win.webContents.executeJavaScript(js)
  console.log(JSON.stringify({ ...r, version: app.getVersion(), platform: process.platform, arch: process.arch }))
  app.exit(r.title && r.dbs.length && r.origin === ORIGIN ? 0 : 1)
}

if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus() } })
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
  app.whenReady().then(async () => {
    const s = session.defaultSession, allowed = new Set(['fileSystem', 'fullscreen', 'clipboard-sanitized-write', 'persistent-storage', 'window-management'])
    s.setPermissionRequestHandler((_w, name, done) => done(allowed.has(name)))
    s.setPermissionCheckHandler((_w, name) => allowed.has(name))
    // Los mapas de OpenStreetMap piden saber qué aplicación los solicita.
    s.webRequest.onBeforeSendHeaders({ urls: ['https://tile.openstreetmap.org/*', 'https://nominatim.openstreetmap.org/*'] }, (d, next) => next({ requestHeaders: { ...d.requestHeaders, Referer: `${HOME}/` } }))
    // Al actualizar el programa se descarta la copia guardada de la versión anterior; la biblioteca no se toca.
    if (read().version !== app.getVersion()) { await s.clearStorageData({ storages: ['serviceworkers', 'cachestorage'] }); write({ version: app.getVersion() }) }
    if (process.platform !== 'darwin') s.setSpellCheckerLanguages(['es'])
    serve()
    Menu.setApplicationMenu(menu())
    open()
    watchMemory()
    app.on('activate', () => { if (!win) open() })
    if (CHECK) { setTimeout(() => { console.error('Sin respuesta'); app.exit(1) }, 60_000); verify().catch((e) => { console.error(e); app.exit(1) }) }
    else if (app.isPackaged) setTimeout(() => check(false), 8000)
  })
}
