CREATE TABLE clients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  search_name text NOT NULL,
  phone text NOT NULL,
  cpf text,
  anonymized_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX clients_phone_key ON clients (phone);
CREATE UNIQUE INDEX clients_cpf_key ON clients (cpf) WHERE cpf IS NOT NULL;
CREATE INDEX clients_search_name_idx ON clients (search_name);
