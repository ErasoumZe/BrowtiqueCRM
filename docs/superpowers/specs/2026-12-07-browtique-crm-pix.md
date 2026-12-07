# Pagamento pelo chat — parte A: Pix copia e cola

Aprovado pelo usuário em 07/12/2026 ("Sim, Pix agora").

- Chave Pix do studio (CPF, CNPJ, celular, e-mail ou aleatória), nome do recebedor e cidade: só a admin, em Caixa › Chave Pix.
- BR Code estático (padrão EMV do Banco Central) gerado no próprio sistema, com valor e identificador; sem taxa e sem conta de pagamento.
- No chat: anexos › "Cobrar com Pix". Escolhe um atendimento da agenda ainda não pago (valor em aberto) ou outro valor/serviço.
  A cliente recebe a imagem do QR Code com a explicação e, em seguida, só o código copia e cola.
- Cobrança fica "aguardando" numa faixa acima do campo de digitar e no caixa. "Recebido" (confirmação manual) lança no caixa
  como Pix (abatendo do atendimento, se houver), move o funil para "Atendida" e, se ligado, manda "Pagamento confirmado ✅".
- Confirmação numa transação: dois cliques ao mesmo tempo não lançam duas vezes.
- Parte B (depois, precisa de conta de pagamento): link de pagamento e confirmação automática.
