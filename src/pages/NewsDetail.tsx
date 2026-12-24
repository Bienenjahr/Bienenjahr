import { q, useLoad } from '../lib/data'
import { fmtDate } from '../lib/format'
import { cached } from '../lib/offline'
import { navigate } from '../lib/router'
import { supabase } from '../lib/supabase'
import type { News } from '../lib/types'
import { NewsBody } from '../components/NewsBody'
import { Poll } from '../components/Poll'
import { Button, Card, Empty, Loaded } from '../components/ui'
import { Page } from '../components/Layout'

/** Eine einzelne Nachricht, zum Beispiel aus einer Mitteilung heraus geöffnet */
export function NewsDetail({ id }: { id: string }) {
  const state = useLoad(() => cached(`news-one/${id}`, async () => ({ item: await q<News | null>(supabase.from('news').select('*').eq('id', id).maybeSingle()) })), [id])
  return (
    <Page title="Nachricht" back={{ to: '/', label: 'Start' }}>
      <Loaded state={state} text="Nachricht wird geladen …">
        {({ item }) => item ? (
          <Card>
            <h2 className="text-xl font-extrabold [overflow-wrap:anywhere]">{item.title}</h2>
            <time className="text-sm text-ink-soft">{fmtDate(item.created_at)}</time>
            <NewsBody item={item} />
            {item.poll && <Poll item={item} />}
          </Card>
        ) : (
          <Empty title="Nachricht nicht mehr da" text="Sie wurde gelöscht oder ist abgelaufen.">
            <Button onClick={() => navigate('/')}>Zur Startseite</Button>
          </Empty>
        )}
      </Loaded>
    </Page>
  )
}
