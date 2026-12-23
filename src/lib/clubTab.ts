/** Zuletzt geöffneter Reiter im Vereinsbereich, damit man dorthin zurückkommt */
export type ClubTab = 'termine' | 'schwarm' | 'bestellungen' | 'kontakte' | 'links' | 'nachrichten'
export const clubTab: { current: ClubTab } = { current: 'termine' }
