import type { Conversation } from '@browtique/shared';
import { formatPhone } from '@browtique/shared';
import { UserRound } from 'lucide-react';
import { useState } from 'react';
import { Initials } from '../ui';

export const displayName = (c: Conversation) => c.client?.name ?? c.contactName ?? formatPhone(c.phone);

type AvatarProps = {
  conversation: Conversation;
  className?: string;
  /** false quando a conexão não fornece foto (evita pedidos inúteis). */
  enabled?: boolean;
};

/** Foto de perfil do WhatsApp; sem foto (ou escondida), mostra as iniciais. */
export function ConversationAvatar(props: AvatarProps) {
  // A chave por conversa faz a tentativa de foto recomeçar ao trocar de conversa.
  return <AvatarImage key={props.conversation.id} {...props} />;
}

function AvatarImage({
  conversation,
  className = 'size-11 text-[14px]',
  enabled = true,
}: AvatarProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  // Sem nome (só o número): ícone de pessoa em vez de iniciais estranhas como "(3".
  const fallback =
    !conversation.client && !conversation.contactName ? (
      <span className={`${className} flex shrink-0 items-center justify-center rounded-full bg-tinta/[0.08] text-tinta/40`} aria-hidden>
        <UserRound className="size-[55%]" strokeWidth={1.6} />
      </span>
    ) : (
      <Initials name={displayName(conversation)} className={className} />
    );
  if (!enabled || failed) return fallback;
  // Enquanto a foto carrega (ou se não vier), aparecem as iniciais: nunca o ícone de imagem quebrada.
  return (
    <span className={`relative block shrink-0 ${className}`}>
      {!loaded && <span className="absolute inset-0 [&>*]:size-full">{fallback}</span>}
      <img
        src={`/api/whatsapp/conversations/${conversation.id}/avatar`}
        alt=""
        loading="lazy"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`relative size-full rounded-full object-cover transition-opacity ${loaded ? 'opacity-100' : 'opacity-0'}`}
      />
    </span>
  );
}
