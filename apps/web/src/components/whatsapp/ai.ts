import type { AiStatus } from '@browtique/shared';
import { useEffect, useState } from 'react';
import { api } from '../../api';

let cached: Promise<AiStatus> | null = null;

/** A IA está pronta para usar (chave no servidor e ligada pela admin)? Consulta uma vez por carregamento. */
export function useAiAvailable(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    cached ??= api<AiStatus>('/ai/status').catch(() => ({ configured: false, enabled: false }));
    let alive = true;
    void cached.then((s) => alive && setOn(s.configured && s.enabled));
    return () => {
      alive = false;
    };
  }, []);
  return on;
}
