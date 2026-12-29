import { ExternalLink } from 'lucide-react'
import type { Topic } from '../../lib/types'

export function TopicItem({ topic, notes = true }: { topic: Topic; notes?: boolean }) {
  return (
    <article className="border-b border-hairline py-3.5 text-[14px] leading-snug">
      <h2 className="text-[15px] font-semibold">{topic.title}</h2>
      <p className="mt-1 text-soft">{topic.because}</p>
      <p className="mt-1.5">Ask: “{topic.ask}”</p>
      {notes && topic.note && <p className="mt-1.5 text-[#fcd34d]">{topic.note}</p>}
      <p className="mt-1.5 text-[13px] text-soft">
        {topic.see}.{' '}
        <a
          href={topic.source.url}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-signal hover:underline"
        >
          {topic.source.title} <ExternalLink className="size-3" aria-hidden />
        </a>
      </p>
    </article>
  )
}
