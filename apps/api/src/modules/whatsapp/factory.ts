import type { Config } from '../../config';
import { createEvolutionProvider } from './evolution';
import { createSimulatorProvider, type WhatsAppProvider } from './provider';

export function createProviderFromConfig(config: Config): WhatsAppProvider {
  const wa = config.whatsapp;
  if (wa.provider === 'evolution' && wa.evolution) return createEvolutionProvider(wa.evolution);
  return createSimulatorProvider();
}
