/**
 * The footer: one row, the software first, the rights holder after it.
 *
 * The markup of `components/admin-footer.blade.php`, whose notes explain the
 * two `<p>`s and the CSS-drawn separator; the rules are
 * `resources/css/admin-footer.css`.
 */

import React from 'react';

import type { ChromeFooter } from './types';

export function Footer({ footer }: { footer: ChromeFooter }): React.ReactElement {
  return (
    <footer className="page-footer">
      <div className="footer-content">
        <div className="footer-bottom-row">
          <p className="footer-software">{footer.name}</p>
          <p className="footer-copyright">
            &copy; {footer.year}{' '}
            <a href={footer.website} target="_blank" rel="noopener" className="external-link">
              {footer.holder}
            </a>
            .
          </p>
        </div>
      </div>
    </footer>
  );
}
