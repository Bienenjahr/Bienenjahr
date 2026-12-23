// Fängt den seltenen Fall ab, dass die App kurz nach einer Aktualisierung nicht startet: einmal frisch laden, sonst einen Hinweis zeigen.
(function () {
  var KEY = 'neustart', done = false
  function empty() { var r = document.getElementById('root'); return !r || !r.firstChild }
  function last() { try { return Number(sessionStorage.getItem(KEY)) || 0 } catch (e) { return Date.now() } }
  function hint() {
    var box = document.createElement('div'), text = document.createElement('p'), button = document.createElement('button')
    box.style.cssText = 'max-width:26rem;margin:20vh auto 0;padding:1.5rem;font:1.1rem/1.5 system-ui,sans-serif;color:#192e0f;text-align:center'
    text.textContent = 'Die App konnte nicht geladen werden. Prüfe dein Internet und versuche es noch einmal.'
    button.textContent = 'Neu laden'
    button.style.cssText = 'min-height:3rem;padding:0 1.5rem;border:0;border-radius:.75rem;background:#dcb45a;color:#192e0f;font:inherit;font-weight:700'
    button.onclick = function () { location.reload() }
    box.append(text, button)
    document.getElementById('root').replaceChildren(box)
  }
  function recover() {
    if (done || !empty()) return
    done = true
    if (Date.now() - last() < 60000) return hint()
    try { sessionStorage.setItem(KEY, String(Date.now())) } catch (e) { return hint() }
    setTimeout(function () { location.reload() }, 1500)
  }
  window.addEventListener('error', function (e) { var t = e.target; if (t && t.tagName === 'SCRIPT' && /\/assets\//.test(t.src)) recover() }, true)
  // Nach dem Laden der Seite zeigt die App sofort etwas an, und sei es „Wird geladen“. Bleibt sie leer, ist etwas schiefgegangen.
  function later() { setTimeout(recover, 1500) }
  if (document.readyState === 'complete') later()
  else window.addEventListener('load', later)
})()
