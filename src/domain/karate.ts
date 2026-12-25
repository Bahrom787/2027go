/** Shapes of the karate encyclopedia imported from the owner's KARATE repository, and ways to look through it. */

export type ArticleStatus = 'verified' | 'partial' | 'draft';
export type StyleTag = 'shotokan' | 'kyokushin' | 'general';

export interface ArticleMeta {
  section: string;
  slug: string;
  title: string;
  titleJa?: string;
  kana?: string;
  romaji?: string;
  translation?: string;
  summary: string;
  style?: StyleTag[];
  aliases?: string[];
  status: ArticleStatus;
  updated: string;
  order?: number;
  kataStyle?: 'shotokan' | 'kyokushin' | 'both';
  movements?: string;
  level?: string;
  rank?: string;
  family?: string;
  born?: string;
  died?: string;
  birthplace?: string;
  nameJa?: string;
  founded?: string;
  founder?: string;
  website?: string;
  /** Books of the library: who wrote it, when, and in which language. */
  author?: string;
  year?: string;
  language?: string;
  bookType?: string;
}

export interface SourceRef {
  title: string;
  author?: string;
  year?: string;
  publisher?: string;
  url?: string;
  accessed?: string;
  pages?: string;
  note?: string;
}

/** A block of an article: heading, paragraph, list, table or a note. Text keeps light markup for emphasis, links and references. */
export type Block =
  | ['h', 2 | 3, string]
  | ['p', string]
  | ['ul' | 'ol', string[]]
  | ['t', string[], string[][]]
  | ['c', 'disputed' | 'info' | 'legend' | 'todo' | 'warning', string, Block[]];

export interface ArticleBody {
  body: Block[];
  sources: SourceRef[];
  infobox: [string, string][];
  related: string[];
}

export interface KarateIndex {
  repository: string;
  commit: string;
  sections: { id: string; title: string; summary: string }[];
  articles: ArticleMeta[];
}

export interface Term {
  id: string;
  kanji?: string;
  kana?: string;
  romaji: string;
  ru: string;
  ruAlt?: string[];
  literal?: string;
  meaning: string;
  context?: string;
  category: string;
  related?: string[];
  sources: SourceRef[];
}

export interface TimelineEvent {
  year: number;
  date?: string;
  title: string;
  text: string;
  certainty: 'fact' | 'disputed' | 'legend';
  link?: string;
  sources: SourceRef[];
}

export const articleKey = (a: Pick<ArticleMeta, 'section' | 'slug'>) => `${a.section}/${a.slug}`;
export const termKey = (t: Pick<Term, 'id'>) => `term:${t.id}`;

/** Lower case, "ё" as "е", long vowels and apostrophes dropped, so that "Сётокан", "шотокан" and "shōtōkan" can be found by typing plainly. */
export function fold(text: string): string {
  return text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ё/g, 'е').replace(/й/g, 'и').replace(/['’`-]/g, ' ').replace(/\s+/g, ' ').trim();
}

const has = (query: string, ...fields: (string | undefined)[]) => fields.some((f) => f && fold(f).includes(query));

export interface ArticleFilter {
  query: string;
  section: string | 'all';
  style: StyleTag | 'all';
  verifiedOnly: boolean;
}

/** Articles that match the filters, section intros left out. With a query the best matches (by title) come first. */
export function findArticles(index: KarateIndex, filter: ArticleFilter): ArticleMeta[] {
  const query = fold(filter.query);
  const list = index.articles.filter(
    (a) =>
      a.slug !== '_index' &&
      (filter.section === 'all' || a.section === filter.section) &&
      (filter.style === 'all' || (a.style ?? ['general']).includes(filter.style)) &&
      (!filter.verifiedOnly || a.status === 'verified') &&
      (!query || has(query, a.title, a.titleJa, a.kana, a.romaji, a.translation, a.summary, a.nameJa, ...(a.aliases ?? []))),
  );
  const rank = (a: ArticleMeta) => (query && has(query, a.title, a.romaji, ...(a.aliases ?? [])) ? 0 : 1);
  return list.sort((a, b) => rank(a) - rank(b) || (a.order ?? 999) - (b.order ?? 999) || a.title.localeCompare(b.title, 'ru'));
}

export function findTerms(terms: Term[], query: string, category: string | 'all'): Term[] {
  const q = fold(query);
  return terms.filter((t) => (category === 'all' || t.category === category) && (!q || has(q, t.ru, t.romaji, t.kanji, t.kana, t.literal, t.meaning, ...(t.ruAlt ?? []))));
}

const plain = (block: Block): string => {
  if (block[0] === 'h') return block[2];
  if (block[0] === 'p') return block[1];
  if (block[0] === 'ul' || block[0] === 'ol') return block[1].join(' ');
  if (block[0] === 't') return [block[1], ...block[2]].flat().join(' ');
  const [, , title, inner] = block as ['c', string, string, Block[]];
  return `${title} ${inner.map(plain).join(' ')}`;
};

/** Keys of the articles of one section whose text contains the query. */
export function findInBodies(section: string, bodies: Record<string, ArticleBody>, query: string): string[] {
  const q = fold(query);
  if (q.length < 2) return [];
  return Object.entries(bodies)
    .filter(([slug, article]) => slug !== '_index' && fold(article.body.map(plain).join(' ')).includes(q))
    .map(([slug]) => `${section}/${slug}`);
}

export type Inline =
  | { kind: 'text' | 'bold' | 'italic'; text: string }
  | { kind: 'ref'; n: number }
  /** A link: inside the encyclopedia (`to` is an article key) or to the web. */
  | { kind: 'link'; text: string; to?: string; href?: string };

const TOKEN = /(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[\^\d+\]|\[[^\]]+\]\([^)\s]+\))/;

/** Splits a line of an article into plain text, emphasis, source references and links. Anything unknown stays as text. */
export function parseInline(text: string): Inline[] {
  return text
    .split(TOKEN)
    .filter(Boolean)
    .map((part): Inline => {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) return { kind: 'bold', text: part.slice(2, -2) };
      const ref = /^\[\^(\d+)\]$/.exec(part);
      if (ref) return { kind: 'ref', n: Number(ref[1]) };
      const link = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(part);
      if (link) {
        const [, label, target] = link as unknown as [string, string, string];
        if (/^https?:\/\//.test(target)) return { kind: 'link', text: label, href: target };
        const inner = /^\/([a-z]+)\/([\w-]+)/.exec(target);
        return inner ? { kind: 'link', text: label, to: `${inner[1]}/${inner[2]}` } : { kind: 'text', text: label };
      }
      if (part.startsWith('*') && part.endsWith('*') && part.length > 2) return { kind: 'italic', text: part.slice(1, -1) };
      return { kind: 'text', text: part };
    });
}

/** Minutes of training in a month (`YYYY-MM`) and the number of sessions: plain sums, nothing to live up to. */
export function trainingInMonth(log: { date: string; minutes: number }[], month: string): { sessions: number; minutes: number } {
  const of = log.filter((e) => e.date.startsWith(month));
  return { sessions: of.length, minutes: of.reduce((sum, e) => sum + e.minutes, 0) };
}
