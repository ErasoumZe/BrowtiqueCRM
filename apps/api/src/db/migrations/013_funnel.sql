-- Funil de vendas (kanban): funis, etapas, cartões (um por contato em cada funil) e histórico de etapas.
CREATE TABLE funnels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  position int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Só um funil padrão (é nele que as conversas novas entram).
CREATE UNIQUE INDEX funnels_one_default ON funnels (is_default) WHERE is_default;

CREATE TABLE funnel_stages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funnel_id uuid NOT NULL REFERENCES funnels (id) ON DELETE CASCADE,
  name text NOT NULL,
  color text NOT NULL DEFAULT 'rosa',
  kind text NOT NULL DEFAULT 'normal' CHECK (kind IN ('entrada', 'normal', 'agendada', 'ganha', 'perdida')),
  position int NOT NULL DEFAULT 0
);
CREATE INDEX funnel_stages_funnel_idx ON funnel_stages (funnel_id, position);

-- Cartão: o contato (pelo telefone, que liga ficha da cliente e conversa do WhatsApp).
CREATE TABLE deals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  funnel_id uuid NOT NULL REFERENCES funnels (id) ON DELETE CASCADE,
  stage_id uuid NOT NULL REFERENCES funnel_stages (id),
  phone text NOT NULL,
  name text NOT NULL DEFAULT '',
  value_cents int CHECK (value_cents >= 0),
  service_id uuid REFERENCES services (id) ON DELETE SET NULL,
  assigned_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  notes text NOT NULL DEFAULT '',
  stage_entered_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (funnel_id, phone)
);
CREATE INDEX deals_stage_idx ON deals (stage_id, stage_entered_at);
CREATE INDEX deals_phone_idx ON deals (phone);

CREATE TABLE deal_stage_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  deal_id uuid NOT NULL REFERENCES deals (id) ON DELETE CASCADE,
  from_stage_id uuid REFERENCES funnel_stages (id) ON DELETE SET NULL,
  to_stage_id uuid REFERENCES funnel_stages (id) ON DELETE SET NULL,
  reason text NOT NULL DEFAULT 'manual' CHECK (reason IN ('manual', 'conversa', 'agenda', 'caixa', 'criado')),
  by_user_id uuid REFERENCES users (id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX deal_stage_history_deal_idx ON deal_stage_history (deal_id, at);
CREATE INDEX deal_stage_history_stage_idx ON deal_stage_history (to_stage_id, at);

-- Funil padrão com as etapas que o studio usava no WaSeller.
WITH f AS (
  INSERT INTO funnels (name, is_default) VALUES ('Atendimento', true) RETURNING id
)
INSERT INTO funnel_stages (funnel_id, name, color, kind, position)
SELECT f.id, s.name, s.color, s.kind, s.position
  FROM f, (VALUES
    ('Novo contato', 'azul', 'entrada', 0),
    ('Em conversa', 'rosa-claro', 'normal', 1),
    ('Orçamento enviado', 'dourado', 'normal', 2),
    ('1º follow-up', 'rosa', 'normal', 3),
    ('2º follow-up', 'rosa', 'normal', 4),
    ('Agendada', 'bordo', 'agendada', 5),
    ('Atendida', 'verde', 'ganha', 6),
    ('Perdida', 'cinza', 'perdida', 7)
  ) AS s (name, color, kind, position);
