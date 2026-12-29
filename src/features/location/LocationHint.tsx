import { useEffect, useRef, useState } from 'react';
import { SYNC_URL } from '../../config';
import {
  detectPhone,
  lastPunchLocation,
  locationHint,
  type LocationPermission,
} from '../../core/location';
import { syncConfigured } from '../../core/sync';
import type { GeoResult } from '../../core/types';
import type { MessageKey } from '../../i18n';
import { useApp } from '../../store/appStore';
import { currentLocation } from '../../sync/geo';
import { Dialog } from '../../ui/components';
import { useSettings, useT } from '../../ui/hooks';

const STEPS: Record<ReturnType<typeof detectPhone>, MessageKey[]> = {
  ios: ['location.ios.1', 'location.ios.2', 'location.ios.3', 'location.ios.4'],
  android: ['location.android.1', 'location.android.2', 'location.android.3', 'location.android.4'],
  other: ['location.other.1', 'location.other.2'],
};

/** Follows the browser's location permission, also when it is changed in the phone settings. */
function useLocationPermission(): LocationPermission {
  const [state, setState] = useState<LocationPermission>('unknown');
  useEffect(() => {
    let alive = true;
    const read = () => {
      // Older iPhones do not know this question; the last punch decides there.
      navigator.permissions
        ?.query({ name: 'geolocation' })
        .then((p) => alive && setState(p.state))
        .catch(() => undefined);
    };
    const onVisible = () => document.visibilityState === 'visible' && read();
    read();
    // Coming back from the phone settings: look again.
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
  return state;
}

/** Says that the location is off, asks for it, or shows how to switch it on. Never blocks punching. */
export function LocationHint() {
  const t = useT();
  const settings = useSettings();
  const lastPunch = useApp((s) => lastPunchLocation(s.shifts));
  const toast = useApp((s) => s.toast);
  const permission = useLocationPermission();
  const [check, setCheck] = useState<GeoResult | null>(null);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState(false);
  const seen = useRef(lastPunch);

  // A punch that just failed to get the location: show the instructions right away.
  useEffect(() => {
    if (seen.current === lastPunch) return;
    seen.current = lastPunch;
    setCheck(null);
    if (!lastPunch || 'lat' in lastPunch) setOpen(false);
    else if (lastPunch.error !== 'timeout') setOpen(true);
  }, [lastPunch]);

  if (!syncConfigured(settings.company, SYNC_URL)) return null;
  const hint = locationHint(permission, lastPunch, check);
  if (hint === null && !open) return null;

  const test = async () => {
    setChecking(true);
    const result = await currentLocation();
    setChecking(false);
    setCheck(result);
    if ('lat' in result) {
      setOpen(false);
      toast(t('location.works'));
    } else if (result.error === 'timeout') {
      toast(t('location.noSignal'), 'error');
    } else {
      setOpen(true);
      if (open) toast(t('location.stillOff'), 'error');
    }
  };

  const testButton = (label: MessageKey, small = false) => (
    <button
      type="button"
      className={`btn btn-primary${small ? ' btn-small' : ''}`}
      onClick={() => void test()}
      disabled={checking}
    >
      {t(checking ? 'location.checking' : label)}
    </button>
  );

  return (
    <>
      {hint !== null && (
        <div className="banner banner-warn" role="status">
          <span>{t(hint === 'ask' ? 'location.ask' : 'location.off')}</span>
          {hint === 'ask' ? (
            testButton('location.allow', true)
          ) : (
            <button
              type="button"
              className="btn btn-small btn-primary"
              onClick={() => setOpen(true)}
            >
              {t('location.howTo')}
            </button>
          )}
        </div>
      )}
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        title={t('location.title')}
        footer={testButton('location.check')}
      >
        <p>{t('location.why')}</p>
        <ol className="steps">
          {STEPS[detectPhone(navigator.userAgent, navigator.maxTouchPoints)].map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ol>
      </Dialog>
    </>
  );
}
