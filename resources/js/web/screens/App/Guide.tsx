/**
 * `App/Guide` — the container for GET /guide and /guide/{page}. `GuideView`
 * (Tier A) draws the contents, title and pager; the page itself is the
 * server's own `TaskMarkdown` HTML, printed here because Tier A cannot.
 * `GuideController` built every sentence. dev-docs/2026-10-08-onboarding-guide-and-demo-account.md §D8
 */

import { router } from '@inertiajs/react';
import React from 'react';

import { GuideView, type GuideHeading, type GuideLabels, type GuideLink, type GuidePage } from '@piju/ui/components/app/GuideView';
import { AppBarPage } from '../../chrome/AppBarPage';
import { useChrome } from '../../chrome/useChrome';
import type { AppScreenProps } from '../../app/types';
import { useFlash } from '../../system/useFlash';

interface Props extends AppScreenProps {
  pages: GuidePage[];
  page: { key: string; title: string; html: string; headings: GuideHeading[] };
  prev: GuideLink | null;
  next: GuideLink | null;
  labels: GuideLabels;
  websiteUrl: string;
}

export default function Guide({ title, url, flash, pages, page, prev, next, labels, websiteUrl }: Props): React.ReactElement {
  useChrome(url, title, 'guide');
  useFlash(flash);

  const visit = (href: string): void => router.visit(href);

  // A link inside the prose to another guide page stays an Inertia visit.
  const onProseClick = (event: React.MouseEvent<HTMLDivElement>): void => {
    const anchor = (event.target as HTMLElement).closest('a');
    const href = anchor?.getAttribute('href') ?? '';

    if (anchor !== null && /^\/guide(\/|$)/.test(href) && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
      event.preventDefault();
      visit(href);
    }
  };

  const body = (
    // eslint-disable-next-line react/no-danger
    <div className="tasks-markdown" onClick={onProseClick} dangerouslySetInnerHTML={{ __html: page.html }} />
  );

  return (
    <>
      <AppBarPage title={labels.title} />

      <div className="tasks-shell tasks-shell--page">
        <div className="tasks-pane tasks-pane--stack">
          <GuideView
            pages={pages}
            page={page}
            prev={prev}
            next={next}
            labels={labels}
            websiteUrl={websiteUrl}
            body={body}
            onNavigate={visit}
            onHeading={(id) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })}
            onOpenWebsite={(target) => window.open(target, '_blank', 'noopener')}
          />
        </div>
      </div>
    </>
  );
}
