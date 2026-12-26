import { useEffect, useState } from 'react';
import { GhError, githubLimit, repoSnapshot, type GhSnapshot } from '../integrations/github';
import { loadSnapshot, loadToken, saveSnapshot } from '../integrations/githubStore';
import type { Key } from '../i18n';
import { useStore } from '../state/store';
import { Block } from './StudyBits';

/** A link to a page of GitHub. An answer without a proper address is shown as plain text. */
export function GhLink({ url, children }: { url: string; children: React.ReactNode }) {
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{children}</a> : <span>{children}</span>;
}

export const ghErrorKey = (error: unknown): Key => `gh.err.${error instanceof GhError ? error.kind : 'network'}` as Key;

/** What GitHub says about the repository of a project. Nothing is requested until the person presses the button. */
export function GithubPanel({ repo }: { repo: string }) {
  const { data, i18n, go } = useStore();
  const { t } = i18n;
  const [snapshot, setSnapshot] = useState<GhSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<Key | null>(null);
  const { enabled } = data.dev.github;
  useEffect(() => {
    let live = true;
    void loadSnapshot(repo).then((cached) => live && setSnapshot(cached));
    return () => {
      live = false;
    };
  }, [repo]);
  const when = (iso: string) => (iso ? new Date(iso).toLocaleString(i18n.locale === 'ru' ? 'ru-RU' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: data.settings.timeFormat === '12', timeZone: data.settings.timeZone }) : '');
  const refresh = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await repoSnapshot(repo, { enabled, token: await loadToken() });
      await saveSnapshot(repo, next);
      setSnapshot(next);
    } catch (problem) {
      setError(ghErrorKey(problem));
    } finally {
      setBusy(false);
    }
  };
  const limit = githubLimit();
  const runTone = (conclusion: string, status: string) => (status !== 'completed' ? 'run-wait' : conclusion === 'success' ? 'run-ok' : conclusion === 'failure' ? 'run-bad' : 'run-wait');
  const runText = (conclusion: string, status: string) => (status !== 'completed' ? t('gh.run.running') : conclusion === 'success' ? t('gh.run.success') : conclusion === 'failure' ? t('gh.run.failure') : conclusion || status);

  if (!enabled) {
    return (
      <Block title="GitHub">
        <p className="muted">{t('gh.off')}</p>
        <div className="actions"><button type="button" className="button small" onClick={() => go('settings')}>{t('gh.toSettings')}</button></div>
        {snapshot && <p className="hint">{t('gh.cachedOff', { date: when(snapshot.fetchedAt) })}</p>}
      </Block>
    );
  }
  return (
    <div className="stack">
      <Block title="GitHub" meta={repo}>
        <div className="actions">
          <button type="button" className="button primary small" disabled={busy} onClick={() => void refresh()}>{t(busy ? 'gh.loading' : snapshot ? 'gh.refresh' : 'gh.load')}</button>
          {snapshot && <span className="muted">{t('gh.fetched', { date: when(snapshot.fetchedAt) })}</span>}
        </div>
        {error && <p className="notice error" role="alert">{t(error)}</p>}
        {limit && <p className="hint">{t('gh.limit', { remaining: limit.remaining, limit: limit.limit })}</p>}
        {!snapshot && !error && <p className="muted">{t('gh.nothingYet')}</p>}
        {snapshot && (
          <ul className="facts">
            <li><span className="muted">{t('gh.repo')}</span><GhLink url={snapshot.repo.url}>{snapshot.repo.fullName}</GhLink></li>
            <li><span className="muted">{t('gh.visibility')}</span><span>{t(snapshot.repo.private ? 'gh.private' : 'gh.public')}{snapshot.repo.archived ? ` · ${t('gh.repoArchived')}` : ''}</span></li>
            {snapshot.repo.description && <li><span className="muted">{t('gh.description')}</span><span>{snapshot.repo.description}</span></li>}
            <li><span className="muted">{t('gh.branch')}</span><span>{snapshot.repo.defaultBranch}</span></li>
            {snapshot.repo.language && <li><span className="muted">{t('gh.language')}</span><span>{snapshot.repo.language}</span></li>}
            <li><span className="muted">{t('gh.pushed')}</span><span>{when(snapshot.repo.pushedAt)}</span></li>
            <li><span className="muted">{t('gh.counts')}</span><span>{t('gh.countsN', { stars: snapshot.repo.stars, forks: snapshot.repo.forks, issues: snapshot.repo.openIssues })}</span></li>
          </ul>
        )}
        <p className="hint">{t('gh.readOnly')}</p>
      </Block>
      {snapshot && (
        <div className="study-grid">
          <Block title={t('gh.runs')} meta={String(snapshot.runs.length)}>
            {snapshot.runs.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="rows">
                {snapshot.runs.map((run) => (
                  <li key={run.id}>
                    <span className="grow">
                      <GhLink url={run.url}>{run.title || run.name}</GhLink>
                      <span className="muted">{[run.name, run.branch, when(run.createdAt)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className={`run ${runTone(run.conclusion, run.status)}`}>{runText(run.conclusion, run.status)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('gh.pulls')} meta={String(snapshot.pulls.length)}>
            {snapshot.pulls.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="rows">
                {snapshot.pulls.map((pull) => (
                  <li key={pull.number}>
                    <span className="grow">
                      <GhLink url={pull.url}>#{pull.number} {pull.title}</GhLink>
                      <span className="muted">{[`${pull.head} → ${pull.base}`, pull.author, when(pull.updatedAt)].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="muted">{t(`gh.pull.${pull.state}`)}{pull.draft ? ` · ${t('gh.draft')}` : ''}</span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('gh.issues')} meta={String(snapshot.issues.length)}>
            {snapshot.issues.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="rows">
                {snapshot.issues.map((issue) => (
                  <li key={issue.number}>
                    <span className="grow">
                      <GhLink url={issue.url}>#{issue.number} {issue.title}</GhLink>
                      <span className="muted">{[issue.author, when(issue.createdAt), ...issue.labels].filter(Boolean).join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('gh.commits')} meta={String(snapshot.commits.length)}>
            {snapshot.commits.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="rows">
                {snapshot.commits.map((commit) => (
                  <li key={commit.sha}>
                    <span className="grow">
                      <GhLink url={commit.url}>{commit.message}</GhLink>
                      <span className="muted">{[commit.sha.slice(0, 7), commit.author, when(commit.date)].filter(Boolean).join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('gh.releases')} meta={String(snapshot.releases.length)}>
            {snapshot.releases.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="rows">
                {snapshot.releases.map((release) => (
                  <li key={release.tag}>
                    <span className="grow">
                      <GhLink url={release.url}>{release.name || release.tag}</GhLink>
                      <span className="muted">{[release.tag, when(release.publishedAt), release.prerelease ? t('gh.prerelease') : ''].filter(Boolean).join(' · ')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Block>
          <Block title={t('gh.branches')} meta={String(snapshot.branches.length)}>
            {snapshot.branches.length === 0 ? <p className="muted">{t('gh.none')}</p> : (
              <ul className="facts">
                {snapshot.branches.map((branch) => (
                  <li key={branch.name}><span>{branch.name}{branch.name === snapshot.repo.defaultBranch ? ` · ${t('gh.default')}` : ''}</span><span className="muted">{branch.sha.slice(0, 7)}{branch.protected ? ` · ${t('gh.protected')}` : ''}</span></li>
                ))}
              </ul>
            )}
          </Block>
        </div>
      )}
    </div>
  );
}
