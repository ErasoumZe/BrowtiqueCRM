# Fase 3 · Etapa 3 — Automações

Aprovado pelo usuário em 07/12/2026.

- Tela "Automações" (só admin), tudo começa desligado. "Pausar tudo" de emergência.
- Regras de envio para as automáticas: janela de horário (padrão 08:00–20:00), teto por dia (150) e intervalo
  sorteado entre mensagens (25–75 s). Mensagens agendadas pela equipe saem na hora escolhida.
- Confirmação de horário: na véspera, no horário escolhido, para atendimentos "agendados". Texto com #servico, #diaSemana,
  #data, #hora, #profissional. Resposta "1"/sim → atendimento "confirmado" + agradecimento; "2"/remarcar → aviso amarelo
  na conversa para a equipe + resposta. O texto é montado na hora do envio (se o horário mudou ou foi cancelado, não vai).
- Aniversário: no dia, pela data de nascimento da ficha.
- Pós-atendimento: regras "X dias depois" (0 = no mesmo dia, depois de terminar), por serviço ou todos, texto ou resposta rápida.
- Follow-up do funil: cartão parado X horas na etapa sem resposta da cliente → manda e (opcional) move de etapa.
  Cancela sozinho se a cliente responder ou o cartão mudar de etapa antes do envio. Histórico do cartão mostra "follow-up automático".
- Mensagem agendada na conversa (texto ou resposta rápida), faixa com as agendadas e cancelamento.
- Fila única com histórico (enviada, falhou, cancelada + motivo) e chave contra repetição.
- Mensagens automáticas aparecem como "Automático" no chat e não "assumem" a conversa.
- Atenção: na API oficial da Meta, fora da janela de 24 h só modelos aprovados (pagos); nesse caso o envio fica "falhou".
