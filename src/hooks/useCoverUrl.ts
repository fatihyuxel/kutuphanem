// Dexie kapak Blob'unu canlı izler ve güvenli bir Object URL döndürür.
// Object URL her zaman effect temizliğinde serbest bırakılır.
import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db/database';

export function useCoverUrl(coverBlobId?: string, coverUrl?: string): string | null {
  const blob = useLiveQuery(
    async () => {
      if (!coverBlobId) return null;
      const asset = await db.covers.get(coverBlobId);
      return asset?.blob ?? null;
    },
    [coverBlobId],
  );

  const [objectUrl, setObjectUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setObjectUrl(null);
      return;
    }
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [blob]);

  return objectUrl ?? coverUrl ?? null;
}
