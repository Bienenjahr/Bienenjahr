import { useMe } from '../lib/auth'
import { Select } from './ui'

/** Nur für Global Admins mit mehreren Vereinen: bestimmt, welcher Vereinsbereich angezeigt und verwaltet wird */
export function ClubSwitch() {
  const { isGlobal, clubs, club, setClub } = useMe()
  if (!isGlobal || clubs.length < 2 || !club) return null
  return <Select label="Verein" options={Object.fromEntries(clubs.map((c) => [c.id, c.name]))} value={club.id} onChange={setClub} />
}
