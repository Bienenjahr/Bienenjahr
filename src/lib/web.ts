import { UserError } from './format'

/** Ergänzt fehlendes https:// und lässt nur Webadressen durch */
export function webAddress(text: string) {
  const raw = text.trim()
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) && !/^[^/:]+:\d/.test(raw) ? raw : `https://${raw}`)
    if (/^https?:$/.test(url.protocol) && url.hostname.includes('.') && !/\s/.test(raw)) return url.href
  } catch { /* unlesbar */ }
  throw new UserError('Diese Adresse ist ungültig. Kopiere sie am besten aus dem Browser, zum Beispiel https://www.beispiel.de')
}
