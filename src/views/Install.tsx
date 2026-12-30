import { useState, useSyncExternalStore, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Check, Download, Laptop, Monitor, Smartphone, Tablet, type LucideIcon } from 'lucide-react'
import { canPrompt, isDesktopApp, isInstalled, onPrompt, promptInstall, system, type System } from '../lib/install'

const FILES = 'https://github.com/raulramalf/Tathagata/releases/latest/download/'
const Get = ({ file, children }: { file: string; children: ReactNode }) => <a className="btn primary" href={FILES + file} target="_blank" rel="noreferrer"><Download />{children}</a>
const Steps = ({ children }: { children: ReactNode }) => <ol className="steps">{children}</ol>

/** Botón que instala desde el propio navegador, si este lo permite. */
function Direct() {
  const ready = useSyncExternalStore(onPrompt, canPrompt)
  return ready ? <button className="btn primary" onClick={() => promptInstall()}><Download />Instalar ahora</button> : null
}

const DEVICES: { id: System; label: string; icon: LucideIcon; body: ReactNode }[] = [
  { id: 'windows', label: 'Windows', icon: Monitor, body: <>
    <Get file="Tathagata-Windows.exe">Descargar para Windows</Get>
    <Steps>
      <li>Abre el archivo descargado. Se instala solo y aparece en el menú Inicio.</li>
      <li>Si sale «Windows protegió su PC», pulsa <strong>Más información</strong> y después <strong>Ejecutar de todas formas</strong>.</li>
    </Steps>
    <p className="muted">El aviso sale porque el programa no lleva una firma de pago. Para Windows 10 u 11 de 64 bits. Las versiones nuevas se instalan solas al cerrarlo.</p></> },
  { id: 'mac', label: 'Mac', icon: Laptop, body: <>
    <Get file="Tathagata-Mac.dmg">Descargar para Mac</Get>
    <Steps>
      <li>Abre el archivo y arrastra Tathagata a la carpeta <strong>Aplicaciones</strong>.</li>
      <li>Ábrela. La primera vez, el Mac la bloqueará: cierra el aviso sin enviarla a la papelera.</li>
      <li>Entra en <strong>Ajustes del Sistema → Privacidad y seguridad</strong>, baja hasta «Seguridad» y pulsa el botón para abrirla igualmente.</li>
    </Steps>
    <p className="muted">El bloqueo sale porque el programa no lleva la firma de pago de Apple. Sirve para Mac con Intel y con chip de Apple. Te avisará cuando haya una versión nueva.</p></> },
  { id: 'ipad', label: 'iPad y iPhone', icon: Tablet, body: <>
    <p>Apple no permite descargar aplicaciones fuera de su tienda como en un ordenador. Se instala desde Safari, y queda con su icono y a pantalla completa:</p>
    <Steps>
      <li>Abre <strong>tathagata-seven.vercel.app</strong> en Safari.</li>
      <li>Pulsa <strong>Compartir</strong>, el cuadrado con una flecha hacia arriba.</li>
      <li>Elige <strong>Añadir a pantalla de inicio</strong> y pulsa <strong>Añadir</strong>.</li>
    </Steps>
    <p className="muted">Ábrela una vez con conexión. Después funciona también sin ella.</p></> },
  { id: 'android', label: 'Android', icon: Smartphone, body: <>
    <p>Lo más sencillo es instalarla desde Chrome:</p>
    <Direct />
    <Steps>
      <li>Abre <strong>tathagata-seven.vercel.app</strong> en Chrome.</li>
      <li>Pulsa el menú de los tres puntos y elige <strong>Instalar aplicación</strong> o <strong>Añadir a pantalla de inicio</strong>.</li>
    </Steps>
    <details><summary>Prefiero el archivo de instalación (APK)</summary>
      <Steps>
        <li><a href={`${FILES}Tathagata-Android.apk`} target="_blank" rel="noreferrer">Descarga el archivo</a> y ábrelo.</li>
        <li>Permite instalar aplicaciones de esa procedencia cuando Android lo pregunte.</li>
      </Steps>
      <p className="muted">Necesita tener Chrome. Algunos móviles ponen más trabas a las aplicaciones de fuera de Google Play; si te pasa, usa la opción de Chrome.</p></details></> },
]

export function Install() {
  const mine = system(), [at, setAt] = useState<System>(mine === 'otro' ? 'windows' : mine), shown = DEVICES.find((d) => d.id === at)!
  return (
    <main className="page narrow">
      <header className="head"><h1>Instalar la aplicación</h1></header>
      <p className="lead">Tathagata con su propio icono, en su propia ventana y sin conexión.</p>
      {isInstalled() && <p className="note-ok"><Check />Ahora mismo estás usando la aplicación instalada.</p>}
      <div className="seg install-seg" role="group" aria-label="Dispositivo">{DEVICES.map((d) => <button key={d.id} className={d.id === at ? 'on' : ''} aria-pressed={d.id === at} onClick={() => setAt(d.id)}><d.icon />{d.label}</button>)}</div>
      <div className="duo"><div><section className="set install"><h2>{shown.label}{shown.id === mine && !isDesktopApp() && <small className="muted"> · este dispositivo</small>}</h2>{shown.body}</section>
      </div><div><section className="set"><h2>Llevar tu biblioteca</h2>
        <p>{at === 'android' ? 'En Android, la aplicación usa la misma biblioteca que Chrome en ese dispositivo, así que no tienes que pasar nada.' : `En ${shown.label}, la aplicación instalada empieza vacía, porque no comparte los datos con el navegador. Para pasar lo que ya tienes:`}</p>
        {at !== 'android' && <Steps>
          <li>Donde tienes tus páginas, entra en <strong>Ajustes</strong> y pulsa <strong>Descargar copia</strong>.</li>
          <li>En la aplicación instalada, entra en <strong>Ajustes</strong> y pulsa <strong>Importar y fusionar</strong>.</li>
        </Steps>}
        <p>Si quieres que todos tus dispositivos se mantengan iguales, activa <Link to="/ajustes">Usar en varios dispositivos</Link> en cada uno.</p></section></div></div>
    </main>
  )
}
