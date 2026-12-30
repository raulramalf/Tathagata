import { useEffect, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { KeyRound, RefreshCw } from 'lucide-react'
import { BUILT_IN, askGoogle, driveClient, driveNow, driveStatus, leaveDrive, onDrive, renewDrive, setDrivePassword } from './lib/drive'
import { Field, fail } from './ui'

const HOME = 'https://tathagata-seven.vercel.app'
const when = (iso: string) => new Date(iso).toLocaleString('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Password({ label, onSave }: { label: string; onSave: (p: string) => Promise<void> }) {
  const [value, setValue] = useState(''), [busy, setBusy] = useState(false)
  return <form className="row" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onSave(value); setValue('') } catch { /* el motivo sale en el estado */ } finally { setBusy(false) } }}>
    <input type="password" aria-label="Contraseña de la biblioteca" placeholder="Contraseña" minLength={8} required autoComplete="off" value={value} onChange={(e) => setValue(e.target.value)} />
    <button className="btn" disabled={busy || value.length < 8}><KeyRound />{label}</button></form>
}

export function DriveSection() {
  const [, tick] = useState(0), info = useLiveQuery(driveClient), [client, setClient] = useState('')
  useEffect(() => onDrive(() => tick((n) => n + 1)), [])
  const s = driveStatus()
  if (!info) return null
  const id = (client || info.client).trim()
  const go = () => { try { askGoogle(id) } catch (e) { fail(e) } }
  const status = s.text && <p role="status" className={['error', 'clave', 'permiso'].includes(s.state) ? 'danger' : 'muted'}>{s.text}{s.state === 'listo' && s.at ? `, ${new Date(s.at).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}` : ''}</p>
  return (
    <section className="set" id="drive"><h2>Google Drive</h2>
      {info.on ? <>
        <p>Conectada. Tu biblioteca está en la carpeta «Tathagata» de tu Drive, y se une con la de tus otros dispositivos al abrir la aplicación y tras cada cambio.</p>
        {status}
        {s.state === 'clave' ? <Password label="Abrir" onSave={setDrivePassword} /> : null}
        <div className="row"><button className="btn" disabled={s.state === 'trabajando'} onClick={() => (s.state === 'permiso' || s.state === 'esperando' ? renewDrive().catch(fail) : driveNow().then(() => { if (driveStatus().state === 'permiso') void renewDrive().catch(fail) }, () => {}))}><RefreshCw />Sincronizar ahora</button>
          <button className="btn ghost" onClick={() => confirm('¿Desconectar este dispositivo? Tu biblioteca se queda aquí y también en Drive.') && leaveDrive()}>Desconectar</button></div>
        {!!s.devices?.length && <ul className="devices" aria-label="Dispositivos">{s.devices.map((d) => <li key={d.name + d.at}><b>{d.own ? `${d.name} (este)` : d.name}</b><span className="muted">{when(d.at)}</span></li>)}</ul>}
        {info.sealed ? <p className="muted">Protegida con contraseña: Google no puede leerla.</p> : s.state !== 'clave' && <details><summary>Proteger con contraseña</summary>
          <p>Lo que se guarda en Drive queda cifrado. Tendrás que escribir la misma contraseña en cada dispositivo. <b>Si la olvidas no se puede recuperar</b>, aunque tu biblioteca seguirá en los dispositivos que ya la tengan.</p>
          <Password label="Proteger" onSave={setDrivePassword} /></details>}
      </> : <>
        <p>Es opcional. Guarda tu biblioteca en tu Google Drive y la mantiene igual en todos los dispositivos que conectes. Tathagata solo ve los archivos que ella misma crea, no el resto de tu Drive.</p>
        {!BUILT_IN && <details><summary>Cómo prepararlo (una sola vez)</summary><ol className="steps">
          <li>Entra en <a href="https://console.cloud.google.com/projectcreate" target="_blank" rel="noreferrer">Google Cloud</a> y crea un proyecto llamado «Tathagata». Es gratis y no pide tarjeta.</li>
          <li>Abre <a href="https://console.cloud.google.com/apis/library/drive.googleapis.com" target="_blank" rel="noreferrer">Google Drive API</a> y pulsa <b>Habilitar</b>.</li>
          <li>En <a href="https://console.cloud.google.com/auth/overview" target="_blank" rel="noreferrer">Google Auth Platform</a>, pulsa <b>Comenzar</b>. Pon el nombre «Tathagata» y tu correo, y elige <b>Usuarios externos</b>.</li>
          <li>En <a href="https://console.cloud.google.com/auth/audience" target="_blank" rel="noreferrer">Público</a>, pulsa <b>Publicar aplicación</b>. Solo tú tendrás el identificador.</li>
          <li>En <a href="https://console.cloud.google.com/auth/clients/create" target="_blank" rel="noreferrer">Clientes</a>, crea uno de tipo <b>Aplicación web</b>. En «URIs de redireccionamiento autorizados» añade <code>{HOME}/drive.html</code></li>
          <li>Copia el <b>ID de cliente</b> y pégalo aquí. En los demás dispositivos solo tienes que repetir este paso.</li></ol></details>}
        <form className="stack wide" onSubmit={(e) => { e.preventDefault(); go() }}>
          {!BUILT_IN && <Field label="ID de cliente"><input value={client || info.client} placeholder="….apps.googleusercontent.com" autoComplete="off" autoCapitalize="none" spellCheck={false} onChange={(e) => setClient(e.target.value)} /></Field>}
          {status}
          <div className="row"><button className="btn primary" disabled={!id}>Conectar con Google Drive</button></div></form>
        <p className="muted">Usa Drive o GitHub, no hace falta conectar los dos.</p>
      </>}
    </section>
  )
}
