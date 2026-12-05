import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import client from '../../api/client';
import { getAccount } from '../../api/accountApi';

function useDetectedCity() {
  const [city, setCity] = useState('');
  useEffect(() => {
    let active = true;
    let permission: PermissionStatus | undefined;
    let lookup: AbortController | undefined;

    function syncLocation() {
      lookup?.abort();
      if (permission?.state !== 'granted') {
        setCity('');
        return;
      }
      const request = new AbortController();
      lookup = request;
      navigator.geolocation.getCurrentPosition(async ({ coords }) => {
        if (request.signal.aborted || coords.accuracy > 3000) return;
        try {
          const { data } = await client.post<{ city: string | null }>(
            '/api/public/discovery/catalogue-city',
            { latitude: coords.latitude, longitude: coords.longitude },
            { signal: request.signal }
          );
          if (!request.signal.aborted) setCity(data.city?.trim() || '');
        } catch { /* The account city or the general selection is already on screen. */ }
      }, () => {}, { maximumAge: 60000, timeout: 8000 });
    }

    if (navigator.geolocation && navigator.permissions) {
      void navigator.permissions.query({ name: 'geolocation' }).then(status => {
        if (!active) return;
        permission = status;
        status.addEventListener?.('change', syncLocation);
        syncLocation();
      }).catch(() => {});
    }
    return () => {
      active = false;
      lookup?.abort();
      permission?.removeEventListener?.('change', syncLocation);
    };
  }, []);
  return city;
}

export function useHomepageCity(userId?: string) {
  const detected = useDetectedCity();
  const account = useQuery({ queryKey: ['featured-home-city', userId], enabled: !!userId,
    queryFn: async () => (await getAccount()).homeCity?.trim() || '' });
  return detected || account.data || '';
}
