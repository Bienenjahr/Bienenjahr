/** QR-Code für kurze Texte wie Webadressen, Fehlerkorrektur M, bis 106 Zeichen. Liefert Zeilen aus dunkel (true) und hell. */
const SIZES = [[16, 10, 1], [28, 16, 1], [44, 26, 1], [64, 18, 2], [86, 24, 2], [108, 16, 4]] // Daten, Korrektur je Block, Blöcke

const EXP: number[] = [], LOG: number[] = []
for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x > 255) x ^= 0x11d }
const mul = (a: number, b: number) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0)

function correction(data: number[], length: number) {
  let gen = [1]
  for (let i = 0; i < length; i++) {
    const next = Array<number>(gen.length + 1).fill(0)
    gen.forEach((g, j) => { next[j] ^= g; next[j + 1] ^= mul(g, EXP[i]) })
    gen = next
  }
  const rest = [...data, ...Array<number>(length).fill(0)]
  for (let i = 0; i < data.length; i++) { const f = rest[i]; if (f) gen.forEach((g, j) => { rest[i + j] ^= mul(g, f) }) }
  return rest.slice(data.length)
}

const MASKS: ((r: number, c: number) => boolean)[] = [
  (r, c) => (r + c) % 2 === 0, (r) => r % 2 === 0, (_, c) => c % 3 === 0, (r, c) => (r + c) % 3 === 0,
  (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0, (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0, (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
]

export function qrCode(text: string): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)]
  const v = SIZES.findIndex(([data]) => bytes.length + 2 <= data) + 1
  if (!v) throw new Error('Text zu lang für den QR-Code')
  const [total, ec, count] = SIZES[v - 1], n = 17 + 4 * v
  // Kennung, Länge, Text, Ende: um vier Bit verschoben
  const head = [4, bytes.length >> 4, bytes.length & 15, ...bytes.flatMap((b) => [b >> 4, b & 15]), 0]
  const data = Array.from({ length: head.length / 2 }, (_, i) => (head[2 * i] << 4) | head[2 * i + 1])
  for (let i = 0; data.length < total; i++) data.push(i % 2 ? 0x11 : 0xec)
  const per = total / count, blocks = Array.from({ length: count }, (_, i) => data.slice(i * per, (i + 1) * per)), codes = blocks.map((b) => correction(b, ec))
  const stream = [blocks, codes].flatMap((set) => set[0].flatMap((_, i) => set.map((b) => b[i])))

  const cells = Array.from({ length: n }, () => Array<boolean>(n).fill(false)), fixed = cells.map((r) => [...r])
  const put = (r: number, c: number, on: boolean) => { if (r >= 0 && c >= 0 && r < n && c < n) { cells[r][c] = on; fixed[r][c] = true } }
  const square = (r: number, c: number, radius: number, light: number[]) => {
    for (let y = -radius; y <= radius; y++) for (let x = -radius; x <= radius; x++) put(r + y, c + x, !light.includes(Math.max(Math.abs(y), Math.abs(x))))
  }
  for (let i = 8; i < n - 8; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0) }
  square(3, 3, 4, [2, 4]); square(3, n - 4, 4, [2, 4]); square(n - 4, 3, 4, [2, 4])
  if (v > 1) square(n - 7, n - 7, 2, [1])
  const format = (mask: number) => {
    let rest = mask << 10
    for (let i = 14; i >= 10; i--) if ((rest >> i) & 1) rest ^= 0x537 << (i - 10)
    const bits = ((mask << 10) | rest) ^ 0x5412, on = (i: number) => ((bits >> i) & 1) === 1
    for (let i = 0; i < 15; i++) {
      put(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, on(i))
      put(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, on(i))
    }
    put(n - 8, 8, true)
  }
  format(0)
  let bit = 0
  for (let right = n - 1, up = true; right > 0; right -= 2, up = !up) {
    if (right === 6) right--
    for (let k = 0; k < n; k++) for (const c of [right, right - 1]) {
      const r = up ? n - 1 - k : k
      if (!fixed[r][c]) { cells[r][c] = ((stream[bit >> 3] ?? 0) >> (7 - (bit & 7)) & 1) === 1; bit++ }
    }
  }
  const free = fixed.map((r) => r.map((x) => !x))
  const flip = (mask: number) => free.forEach((row, r) => row.forEach((x, c) => { if (x && MASKS[mask](r, c)) cells[r][c] = !cells[r][c] }))
  let best = 0, least = Infinity
  for (let mask = 0; mask < 8; mask++) {
    flip(mask); format(mask)
    const score = penalty(cells)
    if (score < least) { least = score; best = mask }
    flip(mask)
  }
  flip(best); format(best)
  return cells
}

/** Je gleichmäßiger das Muster, desto sicherer liest es die Kamera */
function penalty(cells: boolean[][]) {
  const n = cells.length
  let score = 0, dark = 0
  for (const lines of [cells, cells.map((_, i) => cells.map((r) => r[i]))]) for (const line of lines) {
    const s = line.map(Number).join('')
    for (const run of s.match(/0{5,}|1{5,}/g) ?? []) score += run.length - 2
    for (let i = 0; i + 11 <= n; i++) { const part = s.slice(i, i + 11); if (part === '10111010000' || part === '00001011101') score += 40 }
  }
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (cells[r][c]) dark++
    if (r + 1 < n && c + 1 < n && cells[r][c] === cells[r][c + 1] && cells[r][c] === cells[r + 1][c] && cells[r][c] === cells[r + 1][c + 1]) score += 3
  }
  return score + Math.floor(Math.abs((dark / (n * n)) * 20 - 10)) * 10
}
