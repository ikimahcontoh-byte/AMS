import { useCallback, useEffect, useRef, useState } from 'react';
import { isDrivePhotoRef, isSafeImageSrc } from '../utils/formatters';
import { fetchPrivateMeterPhoto } from '../utils/photoLoader';
import { getOfflineMeterPhoto, isOfflinePhotoRef } from '../utils/offlinePhotoStore';

type ResolvePhase = 'idle' | 'private' | 'done' | 'failed';

export interface ResolvedMeterPhoto {
  src?: string;
  isLoading: boolean;
  error: string;
  handleImageError: () => void;
}

/**
 * Resolves a meter photo reference into a displayable <img> src.
 *
 * Drive references (full URLs and legacy drive:<fileId>) MUST be fetched
 * through the authenticated GAS endpoint so the server can validate the
 * current Drive parent path before returning image bytes.
 *
 * Offline IndexedDB references remain local-only. Data URLs and non-Drive
 * HTTPS image references retain their existing behavior.
 */
export function useResolvedMeterPhoto(
  ref: string | null | undefined,
  webAppUrl?: string,
  authToken?: string,
  enabled = true
): ResolvedMeterPhoto {
  const cleanRef = enabled && ref ? ref.trim() : '';
  const isDrive = Boolean(cleanRef && isDrivePhotoRef(cleanRef));
  const isOfflineIdb = Boolean(cleanRef && isOfflinePhotoRef(cleanRef));

  const [src, setSrc] = useState<string | undefined>(() => {
    if (!cleanRef || isDrive || isOfflineIdb) return undefined;
    return isSafeImageSrc(cleanRef);
  });
  const [isLoading, setIsLoading] = useState<boolean>(Boolean(cleanRef && (isDrive || isOfflineIdb)));
  const [error, setError] = useState<string>('');
  const [retryToken, setRetryToken] = useState<number>(0);
  const phaseRef = useRef<ResolvePhase>('idle');
  const triedPrivateRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const fetchViaServer = useCallback(
    (targetRef: string) => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      phaseRef.current = 'private';
      triedPrivateRef.current = true;
      setIsLoading(true);
      setError('');
      setSrc(undefined);

      fetchPrivateMeterPhoto(targetRef, webAppUrl, authToken, controller.signal)
        .then((dataUrl) => {
          if (controller.signal.aborted) return;
          phaseRef.current = 'done';
          setSrc(dataUrl);
          setIsLoading(false);
        })
        .catch((err: any) => {
          if (err?.name === 'AbortError' || controller.signal.aborted) return;
          phaseRef.current = 'failed';
          setSrc(undefined);
          setError(err?.message || 'Gagal memuat foto meter melalui server.');
          setIsLoading(false);
        });
    },
    [webAppUrl, authToken]
  );

  useEffect(() => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    triedPrivateRef.current = false;

    if (!cleanRef) {
      phaseRef.current = 'idle';
      setSrc(undefined);
      setIsLoading(false);
      setError('');
      return;
    }

    if (isOfflineIdb) {
      let cancelled = false;
      phaseRef.current = 'idle';
      setSrc(undefined);
      setIsLoading(true);
      setError('');
      getOfflineMeterPhoto(cleanRef)
        .then((dataUrl) => {
          if (cancelled) return;
          if (dataUrl) {
            phaseRef.current = 'done';
            setSrc(isSafeImageSrc(dataUrl));
            setIsLoading(false);
            setError('');
          } else {
            phaseRef.current = 'failed';
            setSrc(undefined);
            setIsLoading(false);
            setError('Foto offline tidak ditemukan di penyimpanan lokal.');
          }
        })
        .catch(() => {
          if (cancelled) return;
          phaseRef.current = 'failed';
          setSrc(undefined);
          setIsLoading(false);
          setError('Gagal memuat foto offline dari penyimpanan lokal.');
        });
      return () => {
        cancelled = true;
      };
    }

    if (!isDrive) {
      phaseRef.current = 'done';
      setSrc(isSafeImageSrc(cleanRef));
      setIsLoading(false);
      setError('');
      return;
    }

    // No direct Drive thumbnail/lh3 fallback: the server must validate
    // that this file is still inside the configured staging photo tree.
    fetchViaServer(cleanRef);

    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
      }
    };
  }, [cleanRef, isDrive, isOfflineIdb, fetchViaServer, retryToken]);

  useEffect(() => {
    if (!cleanRef || !isDrive) return;

    const handleOnline = () => {
      if (phaseRef.current === 'failed') {
        setRetryToken((prev) => prev + 1);
      }
    };

    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [cleanRef, isDrive]);

  const handleImageError = useCallback(() => {
    if (!cleanRef || !isDrive) return;

    if (!triedPrivateRef.current) {
      fetchViaServer(cleanRef);
      return;
    }

    phaseRef.current = 'failed';
    setSrc(undefined);
    setIsLoading(false);
    setError('Foto gagal ditampilkan dari server. Periksa koneksi atau muat ulang tampilan.');
  }, [cleanRef, isDrive, fetchViaServer]);

  return { src, isLoading, error, handleImageError };
}
