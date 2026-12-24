export type Role = 'standard' | 'pay' | 'pay2' | 'unlimited' | 'club' | 'admin' | 'global_admin'

export interface Profile {
  id: string
  email: string
  full_name: string
  federal_state: string | null
  membership_number: string | null
  vet_office_number: string | null
  avatar_path: string | null
  notify_news: boolean
  notify_events: boolean
  notify_feed_orders: boolean
  notify_answers: boolean
  notify_questions: boolean
  notify_swarms: boolean
  status: 'active' | 'blocked'
  created_at: string
}
export interface Notice { id: string; title: string; body: string; path: string; read_at: string | null; created_at: string }
export interface Club { id: string; name: string; short: string }
export interface NewsLink { label: string; url: string }
/** An eine Nachricht angehängte Abstimmung. Stimmen verweisen auf die Stelle in options. */
export interface PollData { options: string[]; multiple: boolean; named: boolean; ends_on: string | null }
export interface PollResult {
  news_id: string
  /** null: noch nicht sichtbar */
  counts: number[] | null
  voters: number
  members: number | null
  mine: number[] | null
  can_vote: boolean
  is_open: boolean
  /** Geheime Abstimmung mit weniger als drei Stimmen */
  waiting: boolean
}
export interface News { poll?: PollData | null; club_id?: string; id: string; title: string; body: string; links: NewsLink[]; valid_until: string | null; notified_at: string | null; created_at: string }
export interface Colony {
  id: string
  created_at: string
  owner_id: string
  name: string
  boxes: number
  honey_supers: number
  queen_excluder: boolean
  bee_escape: boolean
  queen_excluder_since: string | null
  bee_escape_since: string | null
  /** Tag, an dem aus dem Ableger ein Wirtschaftsvolk wurde */
  promoted_on: string | null
  /** Volk, in dem dieses nach dem Vereinigen aufgegangen ist */
  merged_into: string | null
  queen_year: number | null
  is_split: boolean
  parent_colony_id: string | null
  apiary_id: string | null
  formation_type: string | null
  status: 'active' | 'archived'
  archive_reason: string | null
  archived_at: string | null
  last_inspection_on: string | null
}
export interface Apiary { id: string; name: string; notes: string | null }
export interface Reminder { id: string; colony_id: string | null; title: string; due_on: string }
export interface SwarmReport {
  id: string
  reporter_id: string | null
  reporter_name: string
  location: string
  contact_name: string
  phone: string
  details: string | null
  taken_by: string | null
  taken_name: string | null
  taken_at: string | null
  created_at: string
}
export interface Inspection {
  created_by?: string | null
  id: string
  colony_id: string
  inspected_on: string
  weather: string | null
  queen_seen: boolean
  eggs_seen: boolean
  brood_seen: boolean
  brood_pattern: string | null
  food_stores_kg: number | null
  colony_strength: string | null
  temperament: string | null
  comb_occupancy: number | null
  swarm_mood: string | null
  varroa_per_day: number | null
  varroa_treatment: string | null
  actions: string | null
  notes: string | null
  photos: string[]
  changes: HiveChange[]
}
export interface MiteCount { id: string; colony_id: string; counted_on: string; mites: number; days: number; note: string | null; created_by?: string | null }
export type Acid = 'ameisensaeure' | 'oxalsaeure'
export interface MiteTreatment {
  id: string; colony_id: string; kind: Acid; product: string; treated_on: string; ended_on: string | null; amount: number; unit: string; method: string | null
  waiting_days: number | null; batch: string | null; supplier: string | null; note: string | null; created_by?: string | null
}
/** Auswahl der gängigen Mittel, Stand Dezember 2026. Zulassungen ändern sich, deshalb geht immer auch ein anderer Name. */
export const ACIDS: Record<Acid, { name: string; products: string[]; methods: string[] }> = {
  ameisensaeure: {
    name: 'Ameisensäure', products: ['Ameisensäure 60 % ad us. vet.', 'Ameisensäure 60 Bernburg', 'Formivar 60 % ad us. vet.', 'Formicpro', 'VarroMed'],
    methods: ['Nassenheider Verdunster', 'Liebig-Dispenser', 'Schwammtuch', 'Streifen', 'Träufeln', 'Sonstiges'],
  },
  oxalsaeure: {
    name: 'Oxalsäure', products: ['Oxalsäuredihydrat-Lösung 3,5 % ad us. vet.', 'Oxalsäure Bernburg 40 mg/ml', 'Oxuvar', 'Oxuvar 5,7 %', 'Oxybee', 'VarroMed'],
    methods: ['Träufeln', 'Sprühen', 'Verdampfen', 'Sonstiges'],
  },
}
export interface QueenChange { id: string; colony_id: string; changed_on: string; queen_year: number | null; origin: string | null; note: string | null; created_by?: string | null }
export interface HiveChange { dir: 'in' | 'out'; item: string; qty: number; note: string | null }
export interface Harvest {
  created_by?: string | null
  id: string
  colony_id: string
  harvested_on: string
  amount_kg: number
  honey_type: string | null
  water_content: number | null
  harvested_combs: number | null
  harvested_supers: number | null
}
export interface InventoryItem { id: string; name: string; category: string; quantity: number; unit: string; min_stock: number }
export interface ShoppingItem { id: string; name: string; quantity: number; unit: string; done: boolean; inventory_item_id: string | null }
export interface ClubEvent {
  id: string
  title: string
  event_date: string
  event_time: string | null
  location: string | null
  description: string | null
}
export interface Rsvp { event_id: string; user_id: string; status: 'attending' | 'not_attending' }
export interface Contact { id: string; name: string; position: string; phone: string | null; email: string | null; photo_path: string | null }
export interface ClubLink { id: string; title: string; url: string; description: string | null; category: string; status: 'pending' | 'approved'; suggested_by: string | null }
export interface FeedOrder { id: string; title: string; description: string | null; deadline: string; status: 'open' | 'closed' }
export interface FeedProduct { id: string; order_id: string; name: string; unit: string; price: number }
export interface FeedItem { product_id: string; user_id: string; quantity: number }
export interface Question {
  id: string
  author_id: string | null
  category: string
  title: string
  body: string
  best_answer_id: string | null
  created_at: string
}
export interface Answer { id: string; question_id: string; author_id: string | null; body: string; created_at: string }
export interface Suggestion {
  id: string
  author_id: string | null
  title: string
  body: string | null
  status: string
  vote_count: number
  created_at: string
}

export const STATES = [
  'Baden-Württemberg', 'Bayern', 'Berlin', 'Brandenburg', 'Bremen', 'Hamburg', 'Hessen', 'Mecklenburg-Vorpommern',
  'Niedersachsen', 'Nordrhein-Westfalen', 'Rheinland-Pfalz', 'Saarland', 'Sachsen', 'Sachsen-Anhalt',
  'Schleswig-Holstein', 'Thüringen',
]
/**
 * Stufen Imker, Imker Plus und Unlimited anbieten? Zum Wiedereinschalten auf true setzen.
 * Datenbank und Serverfunktionen kennen die Stufen weiterhin, sie sind nur nirgends mehr auswählbar.
 */
export const TIERS: boolean = false
/** Rollen ohne festen Verein. Jeder Verein bringt über sein Kürzel zwei weitere mit, siehe roleOptions. */
const BASE_ROLES = { standard: 'Standard', pay: 'Imker', pay2: 'Imker Plus', unlimited: 'Unlimited' }
/** Alle vergebbaren Rollen, Vereinsrollen als "club:<Vereins-ID>" und "admin:<Vereins-ID>" */
export const roleOptions = (clubs: Club[], tiers = TIERS): Record<string, string> => ({
  ...(tiers ? BASE_ROLES : { standard: BASE_ROLES.standard }), ...Object.fromEntries(clubs.flatMap((c) => [[`club:${c.id}`, c.short], [`admin:${c.id}`, `Admin ${c.short}`]])), global_admin: 'Global Admin',
})
export const roleKey = (role: Role, club: string | null) => (role === 'club' || role === 'admin' ? `${role}:${club}` : role)
export const splitRole = (key: string) => { const [role, club] = key.split(':'); return { role: role as Role, club: club ?? null } }
export const roleName = (role: Role, club: string | null, clubs: Club[]) =>
  roleOptions(clubs, true)[roleKey(role, club)] ?? 'Verein'
/** Höchstzahl aktiver Völker pro Person, null = unbegrenzt. Verbindlich prüft das die Datenbank (private.colony_limit). */
const LIMITS: Record<Role, number | null> = { standard: 5, pay: 30, pay2: 65, unlimited: null, club: 60, admin: 60, global_admin: null }
export const colonyLimit = (role: Role) => LIMITS[role]
/** So viele weitere Personen dürfen die Stockkarten mit ausfüllen. Verbindlich ist private.share_limit in der Datenbank. */
export const helperLimit = (role: Role) => (role === 'unlimited' || role === 'global_admin' ? 5 : role === 'pay2' ? 2 : 1)
/** Preise pro Monat in Euro, nur zur Anzeige */
export const PRICES = { standard: 0, pay: 2, pay2: 4, unlimited: 20 } as const
export const FORMATION: Record<string, string> = { kunstschwarm: 'Kunstschwarm', gefangener_schwarm: 'Gefangener Schwarm' }
export const REASONS: Record<string, string> = { dissolved: 'Aufgelöst', lost: 'Verlust', merged: 'Vereinigt' }
/** Was gerade im Volk liegt und bei Bedarf an- und abgewählt wird */
export const INSERTS = { queen_excluder: 'Absperrgitter', bee_escape: 'Bienenflucht' } as const
/** Feste Farbe je Einlage, überall gleich */
export const INSERT_TONE = { queen_excluder: 'water', bee_escape: 'peach' } as const
export const INSERT_COLOR = { queen_excluder: 'bg-water text-water-ink ring-2 ring-inset ring-water-ink', bee_escape: 'bg-peach text-peach-ink ring-2 ring-inset ring-peach-ink' } as const
export type Insert = keyof typeof INSERTS
export const SINCE = { queen_excluder: 'queen_excluder_since', bee_escape: 'bee_escape_since' } as const
export const insertsOf = (c: Pick<Colony, Insert>) => (Object.keys(INSERTS) as Insert[]).filter((k) => c[k]).map((k) => INSERTS[k])
export const BROOD: Record<string, string> = { geschlossen: 'Geschlossen', lueckenhaft: 'Lückenhaft', keine_brut: 'Keine Brut' }
export const STRENGTH: Record<string, string> = { schwach: 'Schwach', mittel: 'Mittel', stark: 'Stark' }
export const TEMPER: Record<string, string> = { sanft: 'Sanft', ruhig: 'Ruhig', unruhig: 'Unruhig', stechlustig: 'Stechlustig' }
export const SWARM: Record<string, string> = {
  keine: 'Keine', spielnaepfchen: 'Spielnäpfchen', schwarmzellen: 'Schwarmzellen', nachschaffungszellen: 'Nachschaffungszellen',
}
/** Was bei der Durchsicht hinzukommt oder entnommen wird: Einzahl, Mehrzahl, Einheit */
export const HIVE_ITEMS: Record<string, { one: string; many: string; unit: 'Stück' | 'kg' }> = {
  zargen: { one: 'Zarge', many: 'Zargen', unit: 'Stück' },
  honigraeume: { one: 'Honigraum', many: 'Honigräume', unit: 'Stück' },
  mittelwaende: { one: 'Mittelwand', many: 'Mittelwände', unit: 'Stück' },
  leerwaben: { one: 'Leerwabe', many: 'Leerwaben', unit: 'Stück' },
  brutwaben: { one: 'Brutwabe', many: 'Brutwaben', unit: 'Stück' },
  futterwaben: { one: 'Futterwabe', many: 'Futterwaben', unit: 'Stück' },
  honigwaben: { one: 'Honigwabe', many: 'Honigwaben', unit: 'Stück' },
  drohnenrahmen: { one: 'Drohnenrahmen', many: 'Drohnenrahmen', unit: 'Stück' },
  futter: { one: 'Futter', many: 'Futter', unit: 'kg' },
  bienen: { one: 'Bienen', many: 'Bienen', unit: 'kg' },
  koenigin: { one: 'Königin', many: 'Königinnen', unit: 'Stück' },
  absperrgitter: { one: 'Absperrgitter', many: 'Absperrgitter', unit: 'Stück' },
  sonstiges: { one: 'Sonstiges', many: 'Sonstiges', unit: 'Stück' },
}
export const INVENTORY_CATEGORIES = ['Beuten', 'Zargen', 'Rähmchen', 'Mittelwände', 'Futter', 'Medikamente', 'Sonstiges']
export const UNITS = ['Stück', 'kg', 'Liter', 'Packung']
export const LINK_CATEGORIES = ['Verein', 'Verbände', 'Behörden und Recht', 'Wissen', 'Sonstiges']
export const QUESTION_CATEGORIES = ['Varroa', 'Fütterung', 'Schwarm', 'Ausrüstung', 'Recht', 'Sonstiges']
export const SUGGESTION_STATUS: Record<string, string> = { new: 'Neu', planned: 'Geplant', implemented: 'Umgesetzt', rejected: 'Abgelehnt' }
