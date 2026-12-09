'use client';

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

/** Reloads the page data every few seconds. Rendered only while a search or its website checks are running. */
export function AutoRefresh({ seconds = 3 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
