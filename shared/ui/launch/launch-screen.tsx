'use client';

import { useEffect, useRef } from 'react';
import { useStoreHydrated } from '@/shared/hooks/use-store-hydrated';
import { AppLogo } from '@/shared/ui/app-logo';
import styles from './launch-screen.module.css';

export function LaunchScreen() {
  const hydrated = useStoreHydrated();
  const screen = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = screen.current;
    if (!hydrated || !element || !document.documentElement.hasAttribute('data-standalone')) return;

    // If hydration was slow, the entrance has already ended. Don't start another delay.
    const entrance = element.querySelector('strong')?.getAnimations?.() ?? [];
    let cancelled = false;
    void Promise.allSettled(entrance.map(animation => animation.finished)).then(() => {
      if (!cancelled) element.dataset.ready = 'true';
    });
    return () => { cancelled = true; };
  }, [hydrated]);

  return (
    <div className={styles.screen} ref={screen} aria-hidden="true">
      <div className={styles.mark}>
        <AppLogo size={88} />
      </div>
      <strong>Forma</strong>
      <div className={styles.track} />
    </div>
  );
}
