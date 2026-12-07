import type { WhatsAppEvent } from '@browtique/shared';

/** Avisa as telas abertas (Server-Sent Events) quando algo muda na caixa de entrada. */
export class EventHub {
  private listeners = new Set<(event: WhatsAppEvent) => void>();

  subscribe(listener: (event: WhatsAppEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  emit(event: WhatsAppEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // Uma tela que caiu não impede as outras de receber.
      }
    }
  }

  get size(): number {
    return this.listeners.size;
  }
}
