/**
 * "This workspace is due to be deleted on …", above every page of a
 * workspace being wound up.
 *
 * The markup of `app/partials/workspace-deletion-banner.blade.php`. The
 * `uk-alert` attribute is UIkit's and it is harmless here: the component
 * only ever adds a close behaviour, and this alert has no close.
 */

import React from 'react';

import type { ChromeBanner } from './types';

export function Banner({ banner }: { banner: ChromeBanner }): React.ReactElement {
  return (
    // ⚠️ THE PADDING IS HERE: `.uk-alert`'s came from UIkit's own sheet, which a
    // React screen never loads, so the sentence sat on the window's edge.
    <div className="uk-alert-warning uk-margin" id="workspace-going" style={{ padding: '10px 16px' }}>
      <p style={{ margin: 0 }}>
        <i className="fa-solid fa-triangle-exclamation" /> {banner.text} <a href={banner.linkHref}>{banner.linkLabel}</a>
      </p>
    </div>
  );
}
