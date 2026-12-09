# Relatório de testes da produção — 09/12/2026

Sistema: **https://browtique.54.21.42.215.sslip.io** (AWS São Paulo + Coolify, fase de aprovação).
Testado no navegador, logado como José Henrique (administradora), em computador (1366 px), tablet (768 px) e celular (375 px).

**Regras do teste, para não ter efeito na produção:** nenhuma mensagem de WhatsApp enviada, nenhum horário marcado
(as automações mandariam mensagem para a cliente), nenhuma configuração alterada. O que foi criado para testar
(1 cliente e 1 recebimento de R$ 10) foi apagado no fim: a produção voltou a 0 clientes e 0 recebimentos.

## Resumo

- **Tudo o que existe abriu e funcionou**, sem erro no navegador nem no servidor.
- **Gravação no banco testada de ponta a ponta:** cadastro de cliente, perfil, ficha clínica, recebimento no caixa
  e exclusão.
- **4 detalhes pequenos encontrados** (nenhum impede o uso), listados abaixo.
- **O que falta depende de você** (chave Pix, equipe, maquininha, valores) ou é pago (IA, transcrição).

## Tela por tela

| Tela | O que tem | Resultado |
|---|---|---|
| Início | Saudação, guia "Para começar" (1 de 3: WhatsApp conectado), filtros por período e profissional, 11 widgets (hoje, sem resposta, vendas, próximos agendamentos, equipe, funil, aniversários, galeria, mais vendidos, estoque baixo, atalhos) | ✅ Editar painel: tamanhos P/M/G, tirar widget, "Padrão" e "Concluído" funcionam |
| Agenda | Dia com as 5 profissionais lado a lado, 30 em 30 min das 07:00 às 20:00, fora do expediente em cinza, linha da hora atual; Semana por profissional com "folga" no domingo e na segunda | ✅ "Novo horário" mostra só os serviços da profissional escolhida (Yara: 5, com Brow Lamination); "Bloquear horário" com "Todas as profissionais" e repetição |
| Clientes | Lista, busca, importar e exportar planilha, cadastro (nome, telefone, nascimento, CPF, e-mail, cidade, como conheceu) | ✅ Cadastro e perfil (idade, origem, histórico, remoção LGPD) |
| Ficha clínica | Autorização de imagem, anamnese com 6 perguntas + observações e confirmação, fotos de antes e depois | ✅ Abre e mostra o formulário (não salvei: anamnese salva não pode ser alterada) |
| Serviços e horários | 9 serviços, 5 profissionais com os serviços de cada uma, expediente do studio e de cada profissional | ✅ Igual ao local; Design R$ 50 (R$ 52 no cartão), demais "sob consulta" |
| Caixa | Entradas, taxas das maquininhas, saídas, saldo, totais por forma de pagamento, repasses, chave Pix | ✅ Recebimento de teste entrou no saldo e foi excluído; cartão sem maquininha avisa e oferece "Cadastrar maquininha" |
| Pagamentos | Maquininhas e taxas por bandeira, simulador, valor no cartão por serviço | ✅ Abre; nenhuma maquininha cadastrada ainda |
| Estoque | Produtos, venda pelo carrinho | ✅ Abre; nenhum produto ainda |
| WhatsApp | Conexão direta conectada, filtros, pastas do funil, etiquetas, avisos, respostas rápidas, nova conversa | ✅ Conectado ("Conexão direta"). Há 1 conversa: a mensagem foi enviada **pelo próprio celular conectado**, por isso não entrou no funil (correto) |
| Respostas rápidas | 5 respostas em 5 categorias (preços, boas-vindas, endereço, Design em 3 partes, início) | ✅ Igual ao local |
| Funil | Quadro com 8 etapas, relatório, exportar, selecionar vários, funis | ✅ Abre; vazio |
| Atendimento | Esperando resposta, sem atendente, desempenho por atendente, regras da equipe (assinatura, encerramento) | ✅ Abre; só você aparece (equipe ainda não convidada) |
| Automações | Regras de envio, ao agendar, lembrete da véspera, aniversário, mensagens prontas, pós-atendimento, follow-up, fila | ✅ Igual ao local: ao agendar **ligado**, confirmação **ligada**, aniversário desligado |
| Robô | Quando atende, menu, palavras-chave, IA, outras mensagens | ✅ Igual ao local: robô **desligado** (pronto para ligar) |
| Campanhas | Envio para várias clientes com intervalo e SAIR | ✅ Abre; nenhuma campanha |
| Integrações | Baixar dados, webhooks, API própria, Meta Pixel | ✅ Todas as rotas respondem (ver abaixo) |
| Usuárias | Cadastro com perfil e convite, link de senha | ✅ Só você cadastrado |
| Permissões | Telas por pessoa | ✅ Aguardando a equipe |

## Responsividade

| Tamanho | Resultado |
|---|---|
| Computador (1366 px) | ✅ Menu lateral completo, telas sem cortes |
| Tablet (768 px) | ✅ Menu em faixa de ícones; agenda rola de lado para mostrar as 5 profissionais; caixa em 2 colunas |
| Celular (375 px) | ✅ Barra de abas embaixo + "Mais"; botões do topo dividem a linha; formulários em folha que sobe |

## Integrações

| Integração | Situação | O que falta |
|---|---|---|
| WhatsApp (conexão direta por QR Code) | ✅ Conectado | Testar uma mensagem **chegando** de outro celular |
| Backup completo (JSON) | ✅ Funciona | — |
| Contatos para o Google Contatos (.vcf) | ✅ Funciona | — |
| Clientes em planilha (CSV) | ✅ Funciona | — |
| Webhooks (Zapier, Make, n8n…) | ✅ Pronto | Só se você quiser ligar a algum outro sistema |
| API própria com chave | ✅ Pronta | Idem |
| Backup automático diário no servidor | ✅ Todo dia às 03:00, 14 dias | Cópia fora do servidor (Google Drive ou seu computador), grátis, se quiser |
| Chave Pix (cobrar pelo chat) | ⚙️ Pronta, sem chave | Cadastrar a chave do studio em Caixa › Chave Pix |
| Maquininha e taxas | ⚙️ Pronta, sem maquininha | Loren cadastra em Pagamentos |
| Meta Pixel | ⚙️ Pronto, desligado | Só quando houver anúncio (ID do Pixel e token da conta Meta) |
| API oficial da Meta (WhatsApp) | ⏸️ Fica para depois | Quando a Loren aprovar |
| Domínio + Cloudflare + Resend (e-mails) | ⏸️ Fica para depois | Quando a Loren aprovar (domínio ≈ R$ 40/ano) |
| IA (sugerir resposta, resumo, responder sozinha) | 💲 Desligada (paga por uso) | Chave da Anthropic, se decidirem usar |
| Transcrição de áudio | 💲 Desligada (serviço pago) | — |

## Detalhes encontrados (pequenos) — ✅ corrigidos e publicados no mesmo dia

1. **Iniciais da cliente:** um nome com parênteses, como "TESTE Sistema (apagar)", virou "T(" no círculo. Deveria
   usar só letras.
2. **Agenda no celular:** mostra o dia em lista ("Nenhum horário."), não a grade de horários. Para marcar, usa
   "Novo horário".
3. **Filtro de período no celular (Início):** "Esta semana / Este mês / Últimos 30 dias / Este ano" quebram em duas
   linhas. Só estética.
4. **Texto no feminino para você:** "Administradora" e "vê tudo como administradora" aparecem para o José. O sistema
   foi escrito para a equipe do studio (todas mulheres).

## O que não testei, e por quê

- **Enviar mensagem, reagir ou apagar no WhatsApp:** sairia de verdade pelo chip.
- **Marcar horário:** a automação "ao agendar" mandaria mensagem para a cliente.
- **Salvar anamnese:** depois de salva não pode ser apagada pela tela.
- **Enviar foto, importar planilha, criar campanha, cadastrar produto:** criariam dados reais que teriam de ser
  apagados à mão.

Esses fluxos são cobertos pelos testes automáticos (266 testes da API e 14 de ponta a ponta), que passaram no
último ciclo.

## Checklist

### Feito e funcionando ✅
- [x] Sistema no ar com HTTPS
- [x] Login e conta de administradora
- [x] Configuração igual à do computador (serviços, profissionais, expediente, respostas rápidas, funil, automações, anamnese)
- [x] WhatsApp conectado por QR Code
- [x] Todas as telas abrindo, sem erros
- [x] Cadastro de cliente, perfil e ficha clínica
- [x] Caixa registrando e excluindo
- [x] Responsivo em computador, tablet e celular
- [x] Exportações e integrações prontas
- [x] Backup automático diário

### Com você 🙋
- [ ] Mandar uma mensagem **de outro celular para o chip** e ver chegar em tempo real (e entrar no funil em "Novo contato")
- [ ] Cadastrar a **chave Pix** do studio (Caixa › Chave Pix)
- [ ] Convidar a **equipe** em Usuárias: Loren, Julya, Raissa, Yara, Elisângela (mandar o link pelo WhatsApp)
- [ ] Ajustar as **permissões** de cada uma
- [ ] Loren: **valores** dos 8 serviços "sob consulta" e a **maquininha** com as taxas
- [ ] Decidir se liga o **robô** (hoje desligado, igual ao local)
- [ ] Instalar o sistema no celular de cada uma (no navegador: "Adicionar à tela inicial")

### Para eu fazer (se você quiser)
- [x] Corrigir os 4 detalhes pequenos acima (iniciais só com letras; agenda do celular em grade, uma profissional por vez, com "Ver lista"; período em uma linha; perfil "Admin")
- [x] Cópia do backup fora do servidor: computador (30 dias) + OneDrive (7 dias), todo dia às 09:00 e ao ligar o PC
- [ ] Atualização automática ao publicar no GitHub

### Quando a Loren aprovar ⏸️
- [ ] Domínio (Hostinger) + Cloudflare
- [ ] Resend (e-mail de senha e convites)
- [ ] API oficial da Meta no WhatsApp
