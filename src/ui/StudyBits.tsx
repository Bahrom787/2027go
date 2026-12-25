import type { ReactNode } from 'react';
import { useStore } from '../state/store';

const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');

/** Where a rule or a catalogue comes from and when it was checked. */
export function Source({ urls, checked }: { urls: readonly string[]; checked: string }) {
  const { i18n } = useStore();
  return (
    <p className="hint">
      {i18n.t('st.source', { date: i18n.date(checked, { day: 'numeric', month: 'long', year: 'numeric' }) })}{' '}
      {urls.map((url, i) => (
        <span key={url}>
          {i > 0 && ', '}
          <a href={url} target="_blank" rel="noopener noreferrer">
            {host(url)}
          </a>
        </span>
      ))}
    </p>
  );
}

export function Block({ title, meta, children }: { title: string; meta?: string; children: ReactNode }) {
  return (
    <section className="panel study-block">
      <header>
        <h2>{title}</h2>
        {meta && <span className="muted">{meta}</span>}
      </header>
      {children}
    </section>
  );
}
