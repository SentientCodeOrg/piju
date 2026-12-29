import { useEffect, useRef, useState } from 'react';
import type { SignInProvider } from '../session/handoff';
import { t as PijuT } from '../../../../resources/js/lang/store.js';
import mark from '../../../../public/assets/img/logo-square.svg';
import { AppleIcon, GoogleIcon } from '../../../../resources/js/web/icons/BrandIcons';

export interface SignInProps {
  onSignIn(provider?: SignInProvider): Promise<void>;
  onFailure?(): void;
  failed?: boolean;
  /** An update is installing: signing in waits for it. */
  disabled?: boolean;
}

/** The hosted browser owns credentials; this view receives only callbacks and status. */
export function SignIn({ onSignIn, onFailure, failed = false, disabled = false }: SignInProps) {
  const [stage, setStage] = useState<'idle' | 'opening' | 'waiting'>('idle');
  const [openingFailed, setOpeningFailed] = useState(false);
  const busy = useRef(false);
  useEffect(() => {
    if (failed) { busy.current = false; setStage('idle'); }
  }, [failed]);

  async function begin(provider?: SignInProvider): Promise<void> {
    if (busy.current) return;
    busy.current = true;
    setOpeningFailed(false);
    setStage('opening');
    try {
      if (provider === undefined) await onSignIn();
      else await onSignIn(provider);
      setStage('waiting');
    } catch {
      busy.current = false;
      setStage('idle');
      setOpeningFailed(true);
      onFailure?.();
    }
  }

  return (
    <main className="desktop-sign-in">
      <section className="sign-in-card" aria-labelledby="sign-in-title">
        <div className="sign-in-brand"><img src={mark} alt="" /><h1>PiJu</h1></div>
        <h2 id="sign-in-title">{PijuT('desktop_sign_in_welcome')}</h2>
        <p>{PijuT('desktop_sign_in_intro')}</p>
        <p>{PijuT('desktop_sign_in_existing_session')}</p>
        {(failed || openingFailed) && <p className="sign-in-error" role="alert">{PijuT('desktop_sign_in_error')}</p>}
        <div className="sign-in-actions">
          <button className="sign-in-primary" type="button" disabled={disabled || stage !== 'idle'} onClick={() => void begin()}>
            {PijuT('desktop_sign_in_browser')}
          </button>
          <button type="button" disabled={disabled || stage !== 'idle'} onClick={() => void begin('google')}>
            <GoogleIcon />
            {PijuT('desktop_sign_in_google')}
          </button>
          <button type="button" disabled={disabled || stage !== 'idle'} onClick={() => void begin('apple')}>
            <AppleIcon />
            {PijuT('desktop_sign_in_apple')}
          </button>
        </div>
        {stage !== 'idle' && <div className="sign-in-status">
          <p role="status"><strong>{PijuT('desktop_sign_in_waiting')}</strong><br />{PijuT('desktop_sign_in_instructions', { app: 'PiJu' })}</p>
          <button type="button" disabled={stage === 'opening'} onClick={() => { busy.current = false; setStage('idle'); }}>
            {PijuT('desktop_sign_in_cancel')}
          </button>
        </div>}
        <p className="sign-in-note">{PijuT('desktop_sign_in_pairing')}</p>
      </section>
    </main>
  );
}
