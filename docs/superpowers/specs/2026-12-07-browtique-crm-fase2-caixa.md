# Browtique CRM — Fase 2A: Caixa

**Data:** 07/12/2026
**Status:** em implementação. Comissões, metas e estoque ficam para a fase 2B, que depende de decisões do studio.

## Objetivo

Saber quanto entrou e quanto saiu em cada dia e em cada mês, por forma de pagamento, com o recebimento ligado ao atendimento da agenda.

## Regras

**Permissão nova:** tela `financeiro`, com o rótulo "Caixa". Entra na grade de permissões desligada para todas; a Admin vê sempre.

**Recebimento**
- Campos: valor em centavos (> 0), forma de pagamento (`pix`, `dinheiro`, `debito`, `credito`), data e descrição.
- Pode ser ligado a um atendimento:
  - herda a cliente;
  - a descrição padrão passa a ser o serviço;
  - não pode ser ligado a atendimento cancelado.
- Um atendimento aceita mais de um recebimento, para pagamento dividido (parte no Pix e parte em dinheiro, por exemplo).
- O atendimento passa a informar o total pago (`paidCents`).

**Despesa**
- Campos: descrição, categoria, valor, forma de pagamento e data.
- Categorias: produtos, aluguel, contas, marketing, pessoal, manutenção, outros.

**Lançamentos não se editam.** Lançou errado: a Admin exclui e lança de novo. Toda criação e exclusão fica registrada na auditoria.

**Resumo de um período (até 92 dias)**
- Entradas, saídas e saldo.
- Entradas por forma de pagamento.
- Lista de recebimentos e lista de despesas.

**Datas:** todas no fuso de São Paulo, gravadas como `date` (dia do caixa), sem hora.

## Telas

**Caixa (`/caixa`)**
- Visão Dia ou Mês, com navegação de datas.
- Cartões de Entradas, Saídas e Saldo.
- Divisão por forma de pagamento.
- Listas de recebimentos e de despesas.
- Ações "Novo recebimento" e "Nova despesa".
- Valores com máscara de reais ao digitar.

**Agenda:** quem tem a permissão Caixa vê, no horário aberto, uma seção "Pagamento" com:
- o total pago e o que falta, comparando com o preço do serviço;
- o botão para registrar o pagamento, já com o valor restante preenchido.

## Fora desta etapa (fase 2B)

- Comissão ou repasse por profissional.
- Metas.
- Estoque e venda de cosméticos.
- Taxas de cartão.
- Fechamento de caixa com conferência de gaveta.
