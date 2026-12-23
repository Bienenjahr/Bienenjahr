import { fmtNum } from './format'
import { HIVE_ITEMS } from './types'
import type { HiveChange } from './types'

export const changeText = (c: HiveChange) => {
  const { one, many, unit } = HIVE_ITEMS[c.item] ?? HIVE_ITEMS.sonstiges
  const name = c.item === 'sonstiges' ? c.note : c.qty === 1 ? one : many
  return `${fmtNum(c.qty)}${unit === 'kg' ? ' kg' : ''} ${name}${c.item !== 'sonstiges' && c.note ? ` (${c.note})` : ''}`
}
