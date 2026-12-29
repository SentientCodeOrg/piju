/**
 * BugReportHost — Tier B modal for reporting a bug, or suggesting a
 * feature, from any React shell page.
 *
 * ⚠️ NO FLOATING BUTTON ANY MORE: fixed bottom-right, it sat on every row's
 * own actions. The account menu's row opens this (`UserMenuView.tsx`), and
 * draws only while a host is mounted — `useBugReportHost()` below says so,
 * which is how the desktop, mounting this only with a `reportBug`, hides it.
 *
 * Owns the portal modal (existing `bug-report.css`
 * classes for visual parity with the Blade widget), client-side validation,
 * context capture, and the multipart POST to `/bug-reports`.
 *
 * ⚠️ AND IT IS AN OVERLAY LIKE EVERY OTHER ONE NOW, WHICH IT HAD NEVER BEEN
 * TOLD IT WAS. This host is mounted from `web/chrome/Shell.tsx` on EVERY
 * React page in the product, and until round 5 its portal root wore
 * `class="uk-modal bug-report-modal uk-open"` and nothing else — no
 * `data-piju-overlay`, no `data-piju-confirm`, no place in
 * `overlayInert.ts`'s open-overlay stack, and no `inert` sweep. Three
 * consequences, all of them live:
 *
 *   - The five fences that ask "is a dialog drawn over the page"
 *     (`web/shortcuts.ts`'s `covered()` and `drawerOnTop()`,
 *     `web/cursor/row.ts`'s `elsewhereIsOpen()` and its `click` listener,
 *     `web/menu/row.ts`'s `current.modal`) saw this dialog through the
 *     `.uk-modal.uk-open` arm of `DIALOG_OVER_PAGE` and through nothing else.
 *     That arm was the last thing in the product still standing for a UIkit
 *     modal, and round 5 retired it — so the mark below is what those five
 *     fences read INSTEAD, and it had to land before the arm went or all five
 *     would have gone blind to the one React dialog on every page. That is
 *     the round 4b-i failure exactly: the Blade search box stopped being a
 *     `uk-modal`, five fences stopped seeing it, and `q` threw quick add open
 *     as an inert-blocked second box over it.
 *   - `isOverlayExempt()` tested the bare ATTRIBUTE `uk-modal`; this root wore
 *     it as a CLASS. So the two functions disagreed about whether this dialog
 *     was an overlay at all, and any OTHER host's sweep running while this
 *     one was up would have marked it `inert` — painted over the page and
 *     unanswerable, which is the very defect `[uk-modal]` was added for. (That
 *     clause is retired too, later in round 5 and only once its own subject —
 *     `#tasks-merge-modal`, the one bare-attribute node left — was deleted.
 *     The mark below is what spares this root now.)
 *   - `aria-modal="true"` claimed the page behind was unavailable while
 *     nothing enforced it. See the sweep effect below.
 *
 * ⚠️ THE `uk-modal` / `uk-open` CLASSES STAY, AND THEY ARE PRESENTATION ONLY.
 * UIkit's own stylesheet is what fixes this root to the viewport, paints the
 * backdrop and centres the dialog; `bug-report.css` styles
 * `.bug-report-modal .uk-modal-dialog` inside it. No UIkit COMPONENT is
 * attached (there is no `uk-modal` attribute, so the `Class` mixin never
 * connects, and nothing calls `UIkit.modal(…)` on it) — React owns the
 * `display` through the inline style. Nothing fences on those classes any
 * more; a reader who greps for them here is looking at a stylesheet hook.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import '../../../css/bug-report.css';
import { OVERLAY_ATTR, openOverlay, releaseInert, sweepInert } from '../chrome/overlayInert';
import { t } from '../t';
import { closeBugReport, useBugReportHost, useBugReportOpen } from './useBugReportOpen';

const MAX_FILES = 3;
const MAX_FILE_MB = 5;
const ACCEPT =
  'image/png,image/jpeg,image/gif,image/webp,application/pdf,text/plain,.log';
const SUBMIT_TIMEOUT_MS = 60000;
const ENDPOINT = '/bug-reports';

type Severity = 'low' | 'normal' | 'high' | 'critical';

const SEVERITIES: Severity[] = ['low', 'normal', 'high', 'critical'];

type Kind = 'bug' | 'feature';

const KINDS: Kind[] = ['bug', 'feature'];

function csrfToken(): string {
  if (typeof document === 'undefined') return '';
  return (
    document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ??
    document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ??
    ''
  );
}

function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(ms);
  }
  if (typeof AbortController === 'function') {
    const controller = new AbortController();
    window.setTimeout(() => controller.abort(), ms);
    return controller.signal;
  }
  return undefined;
}

function captureContext(): {
  page_url: string;
  page_title: string;
  viewport: string;
  route_name: string;
} {
  const routeFromDom =
    typeof document !== 'undefined'
      ? document.documentElement.getAttribute('data-route-name') ??
        document.body.getAttribute('data-route-name') ??
        ''
      : '';

  return {
    page_url: typeof location !== 'undefined' ? location.href : '',
    page_title: typeof document !== 'undefined' ? document.title : '',
    viewport:
      typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : '',
    route_name: routeFromDom,
  };
}

interface Labels {
  modalTitle: string;
  intro: string;
  fieldTitle: string;
  fieldTitlePlaceholder: string;
  fieldDescription: string;
  fieldDescriptionPlaceholder: string;
  fieldSeverity: string;
  fieldAttachments: string;
  attachmentsDrop: string;
  attachmentsChoose: string;
  attachmentsHint: string;
  contextNotice: string;
  submit: string;
  submitting: string;
  cancel: string;
  close: string;
  submittedTitle: string;
  submittedMessage: string;
  severityLow: string;
  severityNormal: string;
  severityHigh: string;
  severityCritical: string;
  errorGeneric: string;
  errorTitle: string;
  errorDescription: string;
  errorTooManyFiles: string;
  errorFileTooLarge: string;
  kindLabel: string;
  kindBug: string;
  kindFeature: string;
  featureModalTitle: string;
  featureIntro: string;
  featureFieldTitle: string;
  featureFieldTitlePlaceholder: string;
  featureFieldDescriptionPlaceholder: string;
  featureErrorDescription: string;
  featureSubmittedMessage: string;
}

function buildLabels(): Labels {
  return {
    modalTitle: t('bugreport_modal_title'),
    intro: t('bugreport_modal_intro'),
    fieldTitle: t('bugreport_field_title'),
    fieldTitlePlaceholder: t('bugreport_field_title_placeholder'),
    fieldDescription: t('bugreport_field_description'),
    fieldDescriptionPlaceholder: t('bugreport_field_description_placeholder'),
    fieldSeverity: t('bugreport_field_severity'),
    fieldAttachments: t('bugreport_field_attachments'),
    attachmentsDrop: t('bugreport_attachments_drop'),
    attachmentsChoose: t('bugreport_attachments_choose'),
    attachmentsHint: t('bugreport_attachments_hint', { count: MAX_FILES, size: MAX_FILE_MB }),
    contextNotice: t('bugreport_context_notice'),
    submit: t('bugreport_submit'),
    submitting: t('bugreport_submitting'),
    cancel: t('bugreport_cancel'),
    close: t('bugreport_close'),
    submittedTitle: t('bugreport_submitted_title'),
    submittedMessage: t('bugreport_submitted_message'),
    severityLow: t('bugreport_severity_low'),
    severityNormal: t('bugreport_severity_normal'),
    severityHigh: t('bugreport_severity_high'),
    severityCritical: t('bugreport_severity_critical'),
    errorGeneric: t('bugreport_error_generic'),
    errorTitle: t('bugreport_error_title_required'),
    errorDescription: t('bugreport_error_description_required'),
    errorTooManyFiles: t('bugreport_error_too_many_files', { count: MAX_FILES }),
    errorFileTooLarge: t('bugreport_error_file_too_large', { size: MAX_FILE_MB }),
    kindLabel: t('bugreport_kind_label'),
    kindBug: t('bugreport_kind_bug'),
    kindFeature: t('bugreport_kind_feature'),
    featureModalTitle: t('bugreport_feature_modal_title'),
    featureIntro: t('bugreport_feature_modal_intro'),
    featureFieldTitle: t('bugreport_feature_field_title'),
    featureFieldTitlePlaceholder: t('bugreport_feature_field_title_placeholder'),
    featureFieldDescriptionPlaceholder: t('bugreport_feature_field_description_placeholder'),
    featureErrorDescription: t('bugreport_feature_error_description_required'),
    featureSubmittedMessage: t('bugreport_feature_submitted_message'),
  };
}

function severityLabel(labels: Labels, value: Severity): string {
  switch (value) {
    case 'low':
      return labels.severityLow;
    case 'high':
      return labels.severityHigh;
    case 'critical':
      return labels.severityCritical;
    default:
      return labels.severityNormal;
  }
}

export function BugReportHost({ submit }: { submit?: (form: FormData) => Promise<{ status: number; body: { ok?: boolean; success?: boolean; error?: string } }> } = {}): React.ReactElement {
  const isOpen = useBugReportOpen();
  useBugReportHost();
  const labels = useMemo(() => buildLabels(), []);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [severity, setSeverity] = useState<Severity>('normal');
  const [kind, setKind] = useState<Kind>('bug');
  const feature = kind === 'feature';
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const inertedRef = useRef<HTMLElement[]>([]);
  const dragDepthRef = useRef(0);

  const reset = useCallback(() => {
    setTitle('');
    setDescription('');
    setSeverity('normal');
    setKind('bug');
    setFiles([]);
    setError('');
    setBusy(false);
    setDone(false);
    setDragOver(false);
    dragDepthRef.current = 0;
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, []);

  useEffect(() => {
    if (!isOpen) {
      reset();
      return;
    }

    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const raf = requestAnimationFrame(() => {
      titleInputRef.current?.focus();
    });

    return () => {
      cancelAnimationFrame(raf);
      document.body.style.overflow = originalOverflow;
    };
  }, [isOpen, reset]);

  /**
   * ⚠️ A `useCallback` WITH NO CHANGING DEPENDENCY, WHICH `openOverlay()`
   * REQUIRES RATHER THAN PREFERS. The stack captures `onEscape` once, when
   * the overlay opens; a callback whose identity changed on a keystroke would
   * release the entry and push a fresh one, i.e. jump this dialog back to the
   * top of the stack over whatever had opened above it. Every other host in
   * the chrome passes exactly this shape.
   */
  const onClose = useCallback(() => {
    closeBugReport();
  }, []);

  /**
   * Escape, and this dialog's place at the top of the overlay stack for as
   * long as it is up.
   *
   * ⚠️ THIS REPLACES A HAND-ROLLED `document`-CAPTURE LISTENER, and the three
   * differences are the whole reason `overlayInert.ts` owns this. (1) The
   * listener is on `window`, which precedes `document` on the capture path,
   * so no `document`-capture host — `PlanWithAiHost.tsx`, `PlanCloseHost.tsx`,
   * `PlanWeekHost.tsx`, `TaskSurface` — can pre-empt it. (2) It answers only
   * while it is the TOP of the stack, so a dialog opened over this one takes
   * its own Escape instead of both closing at once; the old handler took
   * every Escape it saw. (3) `stopImmediatePropagation()`, not
   * `stopPropagation()` — the latter does not stop a sibling listener on the
   * same target, which is precisely how one press used to close two dialogs.
   *
   * ⚠️ AND IT STANDS DOWN WHILE A ROW MENU IS UP, which the old handler did
   * not. `web/menu/row.ts` draws its panel on `<body>` and binds its own
   * Escape on `document` in capture; under the Blade era UIkit registered a
   * modal's Escape at SHOW, always later, so the menu won every time and one
   * press closed one layer. `openOverlay()` restates that, so a menu opened
   * over this dialog closes itself and leaves the dialog standing.
   *
   * ⚠️ AND THE ROOT IS PASSED, which is what lets something OUTSIDE React put
   * this dialog away: `web/menu/row.ts`'s `leaveModal()` resolves the overlay
   * a ⋯ was pressed inside and asks `closeOverlayAround()` to run the host's
   * own close — the scroll lock comes off, the sweep below is released, and
   * the host stops rendering. Hiding the node by hand would do none of the
   * three.
   */
  useEffect(() => {
    if (!isOpen) return;

    return openOverlay(onClose, backdropRef.current);
  }, [isOpen, onClose]);

  /**
   * Everything outside this dialog is `inert` while it is up.
   *
   * ⚠️ THE DELIBERATE ANSWER TO "SHOULD IT?", AND IT IS YES, FOR THREE
   * REASONS THIS HOST IS NOT FREE TO IGNORE. First, the root already declares
   * `aria-modal="true"`: that is a promise to assistive technology that
   * nothing outside is available, and until this effect existed the promise
   * was false for the pointer and for Tab. Second, this host has no focus
   * trap of its own — `ConfirmDialogHost.tsx` walks first/last on Tab and
   * this one never did — so without `inert` Tab left the form on the third
   * press, through the FAB and into the page behind, and the next character
   * of the reader's bug report was typed into a list they could not see.
   * Third, it already locks body scroll two effects up, which is the same
   * claim made with half the mechanism.
   *
   * ⚠️ AND IT IS NOT `[data-task-panel]`'s CASE. The one overlay in this
   * product that deliberately leaves the page live is the task panel in its
   * DOCKED (`split`) placement, where the list beside it is the reader's next
   * click — which is why `overlayInert.ts` keeps that selector out of
   * `OVERLAY_ROOTS` and every fence reads its VALUE. This dialog has one
   * placement, centred over everything, and nothing behind it is meant to be
   * reachable while it is up.
   *
   * `sweepInert()` spares this root (passed as `keep`), anything already
   * `inert` for somebody else's reason, and everything `isOverlayExempt()`
   * names — so a confirm or a row menu raised from inside this form is
   * still answerable. `releaseInert()` is given back exactly what was
   * marked, never a re-query: a sibling another overlay's sweep is still
   * holding must not be freed by this one's cleanup.
   */
  useEffect(() => {
    if (!isOpen) return;

    inertedRef.current = sweepInert(backdropRef.current);

    return () => {
      releaseInert(inertedRef.current);
      inertedRef.current = [];
    };
  }, [isOpen]);

  const validateFiles = useCallback(
    (next: File[]): string | null => {
      if (next.length > MAX_FILES) return labels.errorTooManyFiles;
      const limit = MAX_FILE_MB * 1024 * 1024;
      for (const file of next) {
        if (file.size > limit) return labels.errorFileTooLarge;
      }
      return null;
    },
    [labels],
  );

  const takeFiles = useCallback(
    (incoming: File[]) => {
      if (incoming.length === 0) return;
      setFiles((prev) => {
        const next = [...prev, ...incoming].slice(0, MAX_FILES);
        const problem = validateFiles(next);
        setError(problem ?? '');
        return next;
      });
    },
    [validateFiles],
  );

  const onFileChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const next = event.target.files ? Array.from(event.target.files) : [];
      takeFiles(next);
      event.target.value = '';
    },
    [takeFiles],
  );

  const onDragEnter = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    dragDepthRef.current += 1;
    setDragOver(true);
  }, []);

  const onDragOver = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }, []);

  const onDragLeave = useCallback((event: React.DragEvent) => {
    if (!event.dataTransfer?.types?.includes('Files')) return;
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) setDragOver(false);
  }, []);

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      if (!event.dataTransfer?.types?.includes('Files')) return;
      event.preventDefault();
      dragDepthRef.current = 0;
      setDragOver(false);
      if (busy) return;
      takeFiles(Array.from(event.dataTransfer.files ?? []));
    },
    [busy, takeFiles],
  );

  const onSubmit = useCallback(
    (event: React.FormEvent) => {
      event.preventDefault();
      setError('');

      if (title.trim() === '') {
        setError(labels.errorTitle);
        return;
      }
      if (description.trim() === '') {
        setError(feature ? labels.featureErrorDescription : labels.errorDescription);
        return;
      }
      const fileProblem = validateFiles(files);
      if (fileProblem) {
        setError(fileProblem);
        return;
      }

      const formData = new FormData();
      formData.append('title', title.trim());
      formData.append('description', description.trim());
      formData.append('kind', kind);
      if (!feature) formData.append('severity', severity);
      const context = captureContext();
      formData.append('page_url', context.page_url);
      formData.append('page_title', context.page_title);
      formData.append('viewport', context.viewport);
      formData.append('route_name', context.route_name);
      files.forEach((file) => formData.append('attachments[]', file));

      setBusy(true);

      const csrf = csrfToken();
      const headers: Record<string, string> = {
        Accept: 'application/json',
        ...(csrf ? { 'X-CSRF-TOKEN': csrf } : {}),
      };

      (submit ? submit(formData).then(answer => ({ httpOk: answer.status >= 200 && answer.status < 300, body: answer.body })) : fetch(ENDPOINT, {
        method: 'POST',
        headers,
        body: formData,
        signal: timeoutSignal(SUBMIT_TIMEOUT_MS),
      })
        .then((res) =>
          res.json().catch(() => ({ ok: false })).then((body: { ok?: boolean; success?: boolean; error?: string }) => ({
            httpOk: res.ok,
            body,
          })),
        ))
        .then(({ httpOk, body }) => {
          const accepted = httpOk && (body.ok === true || body.success === true);
          if (!accepted) {
            setError(
              typeof body.error === 'string' && body.error !== ''
                ? body.error
                : labels.errorGeneric,
            );
            setBusy(false);
            return;
          }
          setDone(true);
          setBusy(false);
        })
        .catch(() => {
          setError(labels.errorGeneric);
          setBusy(false);
        });
    },
    [title, description, severity, kind, feature, files, labels, validateFiles, submit],
  );

  const modal =
    isOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={backdropRef}
            // ⚠️ THE MARK EVERY FENCE IN THE PRODUCT READS — see this file's
            // own docblock. Spread rather than written as a literal attribute
            // because the name lives in `overlayInert.ts` as `OVERLAY_ATTR`
            // and a second spelling here is a fence that goes quiet the day
            // that constant changes; this is the shape all eleven other hosts
            // use.
            {...{ [OVERLAY_ATTR]: '' }}
            className="uk-modal bug-report-modal uk-open"
            style={{ display: 'block' }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="bug-report-modal-title"
            data-testid="bug-report-modal"
            onClick={(event) => {
              if (event.target === event.currentTarget) closeBugReport();
            }}
          >
            <div className="uk-modal-dialog uk-modal-body" ref={dialogRef}>
              <button
                className="uk-modal-close-default"
                type="button"
                aria-label={labels.close}
                onClick={() => closeBugReport()}
              >
                <i className="fa-solid fa-xmark" aria-hidden="true" />
              </button>

              <h2 className="uk-modal-title" id="bug-report-modal-title" style={{ fontSize: '1.25rem' }}>
                <i className={feature ? 'fa-solid fa-lightbulb' : 'fa-solid fa-bug'} aria-hidden="true" />{' '}
                {feature ? labels.featureModalTitle : labels.modalTitle}
              </h2>

              {!done ? (
                <form onSubmit={onSubmit} noValidate data-testid="bug-report-form">
                  <div className="bug-report-field">
                    <div className="bug-report-severity" role="radiogroup" aria-label={labels.kindLabel}>
                      {KINDS.map((value) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="kind"
                            value={value}
                            checked={kind === value}
                            onChange={() => setKind(value)}
                            disabled={busy}
                          />
                          <span>{value === 'feature' ? labels.kindFeature : labels.kindBug}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  <p className="bug-report-intro">{feature ? labels.featureIntro : labels.intro}</p>

                  {error !== '' && (
                    <div className="bug-report-error" role="alert">
                      {error}
                    </div>
                  )}

                  <div className="bug-report-field">
                    <label htmlFor="bug-report-title">{feature ? labels.featureFieldTitle : labels.fieldTitle}</label>
                    <input
                      ref={titleInputRef}
                      className="uk-input"
                      type="text"
                      id="bug-report-title"
                      name="title"
                      maxLength={200}
                      required
                      placeholder={feature ? labels.featureFieldTitlePlaceholder : labels.fieldTitlePlaceholder}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      disabled={busy}
                    />
                  </div>

                  <div className="bug-report-field">
                    <label htmlFor="bug-report-description">{labels.fieldDescription}</label>
                    <textarea
                      className="uk-textarea"
                      id="bug-report-description"
                      name="description"
                      maxLength={5000}
                      required
                      placeholder={
                        feature ? labels.featureFieldDescriptionPlaceholder : labels.fieldDescriptionPlaceholder
                      }
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      disabled={busy}
                    />
                  </div>

                  {!feature && (
                  <div className="bug-report-field">
                    <span className="bug-report-field-label">{labels.fieldSeverity}</span>
                    <div className="bug-report-severity" role="radiogroup" aria-label={labels.fieldSeverity}>
                      {SEVERITIES.map((value) => (
                        <label key={value}>
                          <input
                            type="radio"
                            name="severity"
                            value={value}
                            checked={severity === value}
                            onChange={() => setSeverity(value)}
                            disabled={busy}
                          />
                          <span>{severityLabel(labels, value)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  )}

                  <div className="bug-report-field">
                    <span className="bug-report-field-label">{labels.fieldAttachments}</span>
                    <div
                      className={
                        'bug-report-dropzone' + (dragOver ? ' is-dragover' : '') + (busy ? ' is-busy' : '')
                      }
                      onDragEnter={onDragEnter}
                      onDragOver={onDragOver}
                      onDragLeave={onDragLeave}
                      onDrop={onDrop}
                      onClick={() => {
                        if (!busy) fileInputRef.current?.click();
                      }}
                      onKeyDown={(event) => {
                        if (busy) return;
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          fileInputRef.current?.click();
                        }
                      }}
                      role="button"
                      tabIndex={busy ? -1 : 0}
                      aria-label={`${labels.attachmentsDrop}. ${labels.attachmentsChoose}`}
                      data-testid="bug-report-dropzone"
                    >
                      <i className="fa-solid fa-cloud-arrow-up" aria-hidden="true" />
                      <span className="bug-report-dropzone-lead">{labels.attachmentsDrop}</span>
                      <span className="bug-report-dropzone-choose">{labels.attachmentsChoose}</span>
                      <input
                        ref={fileInputRef}
                        className="bug-report-dropzone-input"
                        type="file"
                        id="bug-report-files"
                        name="attachments[]"
                        multiple
                        accept={ACCEPT}
                        onChange={onFileChange}
                        disabled={busy}
                        tabIndex={-1}
                      />
                    </div>
                    <span className="bug-report-files-hint">{labels.attachmentsHint}</span>
                    {files.length > 0 && (
                      <ul className="bug-report-file-list">
                        {files.map((file, index) => (
                          <li key={`${file.name}-${file.size}-${file.lastModified}-${index}`}>
                            <i className="fa-solid fa-paperclip" aria-hidden="true" />
                            <span>{file.name}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <span className="bug-report-context-notice">
                    <i className="fa-solid fa-circle-info" aria-hidden="true" /> {labels.contextNotice}
                  </span>

                  <div className="uk-margin-top uk-text-right">
                    <button
                      className="uk-button uk-button-default"
                      type="button"
                      onClick={() => closeBugReport()}
                      disabled={busy}
                    >
                      {labels.cancel}
                    </button>{' '}
                    <button className="uk-button uk-button-primary" type="submit" disabled={busy}>
                      {busy ? labels.submitting : labels.submit}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="bug-report-done" data-testid="bug-report-done">
                  <i className="fa-solid fa-circle-check" aria-hidden="true" />
                  <h3>{labels.submittedTitle}</h3>
                  <p>{feature ? labels.featureSubmittedMessage : labels.submittedMessage}</p>
                  <div className="uk-margin-top">
                    <button
                      className="uk-button uk-button-default"
                      type="button"
                      onClick={() => closeBugReport()}
                    >
                      {labels.close}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )
      : null;

  return <>{modal}</>;
}
