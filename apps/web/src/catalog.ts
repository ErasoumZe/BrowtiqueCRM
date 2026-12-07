import type { HoursView, Professional, Service } from '@browtique/shared';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';

export interface Catalog {
  services: Service[];
  professionals: Professional[];
  hours: HoursView;
}

/** Carrega serviços, profissionais e expediente juntos. */
export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const [services, professionals, hours] = await Promise.all([
        api<Service[]>('/services'),
        api<Professional[]>('/professionals'),
        api<HoursView>('/hours'),
      ]);
      setCatalog({ services, professionals, hours });
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { catalog, error, reload, setCatalog };
}

const longDate = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const shortDate = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'short',
  day: '2-digit',
  month: '2-digit',
  timeZone: 'UTC',
});
const numericDate = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC' });

const asUtc = (date: string) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!));
};

export const formatLongDate = (date: string) => longDate.format(asUtc(date));
export const formatShortDate = (date: string) => shortDate.format(asUtc(date));
export const formatNumericDate = (date: string) => numericDate.format(asUtc(date));
