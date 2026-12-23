import { LuExternalLink } from 'react-icons/lu'
import type { News } from '../lib/types'
import { cx } from './ui'

const external = { target: '_blank', rel: 'noopener noreferrer' }

/** Text und Links einer Nachricht. Webadressen im Text werden antippbar. */
export function NewsBody({ item, short }: { item: News; short?: boolean }) {
  return (
    <>
      <p className={cx('mt-2 max-w-prose whitespace-pre-line [overflow-wrap:anywhere]', short && 'line-clamp-4')}>
        {item.body.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]])/i).map((part, i) => (i % 2
          ? <a key={i} href={part} {...external} className="font-bold underline decoration-honey-500 decoration-2 underline-offset-4">{part}</a>
          : part))}
      </p>
      {item.links.length > 0 && (
        <ul className="mt-3 grid gap-2">
          {item.links.map((l, i) => (
            <li key={i}>
              <a href={l.url} {...external} className="flex min-h-12 items-center gap-3 rounded-xl bg-honey-100 px-3 py-2 font-bold hover:bg-honey-200">
                <LuExternalLink className="size-5 shrink-0" aria-hidden /> <span className="min-w-0 [overflow-wrap:anywhere]">{l.label}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
