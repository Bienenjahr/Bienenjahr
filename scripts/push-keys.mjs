// Erzeugt das Schlüsselpaar für Push-Mitteilungen: npm run push-keys
const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign'])
const pub = Buffer.from(await crypto.subtle.exportKey('raw', publicKey)).toString('base64url')
const { d } = await crypto.subtle.exportKey('jwk', privateKey)
console.log(`In die Datei .env (öffentlich):
VITE_VAPID_PUBLIC_KEY=${pub}

Als Secrets bei Supabase (der private Schlüssel bleibt geheim):
VAPID_PUBLIC_KEY=${pub}
VAPID_PRIVATE_KEY=${d}`)
