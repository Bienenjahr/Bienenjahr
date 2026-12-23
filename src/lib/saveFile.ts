export async function saveFile(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
const asFile = (name: string, blob: Blob) => new File([blob], name, { type: blob.type })
export const canShare = (name: string, blob: Blob) => {
  try { return Boolean(navigator.canShare?.({ files: [asFile(name, blob)] })) } catch { return false }
}
/** Öffnet das Teilen-Menü des Geräts (Mail, Messenger, Dateien, Drucken) */
export async function shareFile(name: string, blob: Blob) {
  try {
    await navigator.share({ files: [asFile(name, blob)], title: name })
  } catch (e) {
    if ((e as Error).name !== 'AbortError') throw e // Abbrechen ist kein Fehler
  }
}
