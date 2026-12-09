import path from 'node:path';
import type { Config } from '../../config';
import { createBaileysProvider } from './baileys';
import { createEvolutionProvider } from './evolution';
import { createMetaProvider } from './meta';
import { createSimulatorProvider, type WhatsAppProvider } from './provider';

/** Escolhe a conexão pelo WHATSAPP_PROVIDER. Trocar de uma para outra não muda nada nas telas. */
export function createProviderFromConfig(config: Config): WhatsAppProvider {
  const wa = config.whatsapp;
  switch (wa.provider) {
    case 'baileys':
      return createBaileysProvider({ authDir: wa.baileysAuthDir, lockFile: path.join(path.dirname(wa.baileysAuthDir), 'whatsapp.lock') });
    case 'meta':
      return createMetaProvider(wa.meta!);
    case 'evolution':
      return createEvolutionProvider(wa.evolution!);
    default:
      return createSimulatorProvider();
  }
}
