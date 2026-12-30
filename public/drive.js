// Página a la que vuelve Google tras dar permiso. Entrega la respuesta a la aplicación y desaparece.
(() => {
  const all = new URLSearchParams(location.hash.slice(1) || location.search.slice(1)), answer = {}
  for (const k of ['state', 'access_token', 'expires_in', 'error']) if (all.get(k)) answer[k] = all.get(k)
  history.replaceState(null, '', location.pathname)
  const port = (answer.state || '').split('.')[1]
  if (/^\d{4,5}$/.test(port || '')) {
    // Programa de Windows o Mac: escucha en este mismo ordenador y comprueba que la petición era suya.
    const form = Object.assign(document.createElement('form'), { method: 'post', action: `http://127.0.0.1:${port}/` })
    for (const k in answer) form.append(Object.assign(document.createElement('input'), { type: 'hidden', name: k, value: answer[k] }))
    document.body.append(form)
    form.submit()
    return
  }
  localStorage.setItem('drive-vuelta', JSON.stringify(answer))
  close()
  setTimeout(() => location.replace('/#/ajustes'), 600)
})()
