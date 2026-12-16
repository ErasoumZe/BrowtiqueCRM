import {
  formatCents,
  isLowStock,
  sellableQuantity,
  todaySp,
  type PaymentMethod,
  type Product,
} from '@browtique/shared';
import { Minus, Package, PackagePlus, Plus, ShoppingBag } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage } from '../api';
import { MethodPicker, MoneyField } from '../components/finance/EntryDialogs';
import { Modal } from '../components/Modal';
import { Alert, Button, Empty, Field, PageTitle, Segmented, Switch } from '../components/ui';
import { centsToMoney, moneyToCents } from '../masks';

function useAction(action: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(e?: FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

function ProductDialog({ product, onClose, onSaved }: { product?: Product; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(product?.name ?? '');
  const [price, setPrice] = useState(product ? centsToMoney(product.priceCents) : '');
  const [trackStock, setTrackStock] = useState(product?.trackStock ?? false);
  // Quantidade em estoque: no cadastro, a inicial; na edição, a contagem atual (só vai se mudar ou ao ligar o controle).
  const [count, setCount] = useState(product?.trackStock ? String(product.stock) : '0');
  const [minStock, setMinStock] = useState(String(product?.minStock ?? 2));
  const [active, setActive] = useState(product?.active ?? true);
  const { busy, error, run } = useAction(async () => {
    const base = { name, priceCents: moneyToCents(price), minStock: Number(minStock), trackStock };
    if (product) {
      const countChanged = trackStock && (!product.trackStock || Number(count) !== product.stock);
      await api(`/products/${product.id}`, {
        method: 'PATCH',
        body: { ...base, active, ...(countChanged ? { stockCount: Number(count) } : {}) },
      });
    } else await api('/products', { method: 'POST', body: { ...base, initialStock: trackStock ? Number(count) : 0 } });
    onSaved();
  });
  return (
    <Modal title={product ? product.name : 'Novo produto'} onClose={onClose}>
      <form onSubmit={run}>
        {error && <Alert>{error}</Alert>}
        <Field label="Nome do produto" required value={name} onChange={(e) => setName(e.target.value)} />
        <MoneyField label="Preço de venda" value={price} onChange={setPrice} />
        <div className="mb-4 rounded-xl bg-fundo px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm">
              <b className="font-medium">Controlar estoque</b>
              <span className="block text-tinta/55">
                {trackStock
                  ? 'Cada venda baixa o estoque; zerado, não deixa vender; avisa quando chega no mínimo.'
                  : 'Vende à vontade: a venda fica registrada (caixa e relatórios), mas não mexe no estoque.'}
              </span>
            </span>
            <Switch checked={trackStock} label="Controlar estoque" onChange={() => setTrackStock(!trackStock)} />
          </div>
          {trackStock && (
            <div className="mt-3 grid gap-x-3 sm:grid-cols-2">
              <Field
                label="Quantidade em estoque"
                type="number"
                min={0}
                required
                value={count}
                onChange={(e) => setCount(e.target.value)}
                hint={product?.trackStock ? 'mudar aqui ajusta a contagem' : 'unidades que tem agora'}
              />
              <Field
                label="Avisar quando chegar a"
                type="number"
                min={0}
                value={minStock}
                onChange={(e) => setMinStock(e.target.value)}
                hint="unidades (estoque mínimo)"
              />
            </div>
          )}
        </div>
        {product && (
          <div className="mb-5 flex items-center justify-between rounded-xl bg-fundo px-4 py-3">
            <span className="text-sm">Produto ativo (aparece nas vendas)</span>
            <Switch checked={active} label="Produto ativo" onChange={() => setActive(!active)} />
          </div>
        )}
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Salvar produto
        </Button>
      </form>
    </Modal>
  );
}

function StockDialog({ product, onClose, onSaved }: { product: Product; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<'entrada' | 'ajuste'>('entrada');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction(async () => {
    await api(`/products/${product.id}/stock`, { method: 'POST', body: { kind, quantity: Number(quantity), note } });
    onSaved();
  });
  return (
    <Modal title={`Estoque · ${product.name}`} onClose={onClose}>
      <form onSubmit={run}>
        {error && <Alert>{error}</Alert>}
        <p className="mb-4 text-sm text-tinta/55">Hoje: {product.stock} un.</p>
        <div className="mb-4">
          <Segmented
            label="Tipo"
            value={kind}
            onChange={setKind}
            options={[
              { value: 'entrada', label: 'Entrada' },
              { value: 'ajuste', label: 'Ajuste de contagem' },
            ]}
          />
        </div>
        <Field
          label={kind === 'entrada' ? 'Quantidade que chegou' : 'Ajuste (use − para tirar)'}
          type="number"
          required
          value={quantity}
          onChange={(e) => setQuantity(e.target.value)}
        />
        <Field label="Observação (opcional)" placeholder="Nota fiscal, perda, brinde…" value={note} onChange={(e) => setNote(e.target.value)} />
        <Button type="submit" size="lg" className="w-full" disabled={busy}>
          Salvar
        </Button>
      </form>
    </Modal>
  );
}

function SaleDialog({ products, onClose, onSaved }: { products: Product[]; onClose: () => void; onSaved: () => void }) {
  const available = products.filter((p) => p.active && sellableQuantity(p) > 0);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [method, setMethod] = useState<PaymentMethod>('pix');
  const [date, setDate] = useState(todaySp());
  const total = available.reduce((sum, p) => sum + p.priceCents * (cart[p.id] ?? 0), 0);
  const items = Object.entries(cart)
    .filter(([, q]) => q > 0)
    .map(([productId, quantity]) => ({ productId, quantity }));
  const setQty = (p: Product, q: number) => setCart({ ...cart, [p.id]: Math.max(0, Math.min(sellableQuantity(p), q)) });
  const { busy, error, run } = useAction(async () => {
    await api('/products/sales', { method: 'POST', body: { items, method, date } });
    onSaved();
  });

  return (
    <Modal title="Nova venda" onClose={onClose}>
      <form onSubmit={run}>
        {error && <Alert>{error}</Alert>}
        {available.length === 0 ? (
          <Empty>Nenhum produto disponível para venda.</Empty>
        ) : (
          <ul className="mb-5 list-card">
            {available.map((p) => {
              const q = cart[p.id] ?? 0;
              return (
                <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-sm text-tinta/50">
                      {formatCents(p.priceCents)}
                      {p.trackStock ? ` · ${p.stock} em estoque` : ''}
                    </span>
                  </span>
                  <div className="flex items-center gap-1 rounded-full bg-tinta/[0.05] p-1">
                    <button
                      type="button"
                      aria-label={`Menos ${p.name}`}
                      disabled={q === 0}
                      onClick={() => setQty(p, q - 1)}
                      className="flex size-8 items-center justify-center rounded-full bg-white shadow-sm disabled:opacity-40"
                    >
                      <Minus className="size-4" />
                    </button>
                    <span className="w-6 text-center font-semibold tabular-nums" aria-label={`Quantidade de ${p.name}`}>
                      {q}
                    </span>
                    <button
                      type="button"
                      aria-label={`Mais ${p.name}`}
                      disabled={q >= sellableQuantity(p)}
                      onClick={() => setQty(p, q + 1)}
                      className="flex size-8 items-center justify-center rounded-full bg-white shadow-sm disabled:opacity-40"
                    >
                      <Plus className="size-4" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <MethodPicker value={method} onChange={setMethod} />
        <Field label="Data" type="date" required value={date} onChange={(e) => setDate(e.target.value)} />
        <Button type="submit" size="lg" className="w-full" disabled={busy || items.length === 0}>
          {items.length === 0 ? 'Escolha os produtos' : `Registrar venda · ${formatCents(total)}`}
        </Button>
      </form>
    </Modal>
  );
}

type Dialog = { kind: 'sale' } | { kind: 'new' } | { kind: 'edit'; product: Product } | { kind: 'stock'; product: Product } | null;

export function StockPage() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);

  const load = useCallback(async () => {
    try {
      setProducts(await api<Product[]>('/products'));
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const saved = () => {
    setDialog(null);
    void load();
  };
  const low = products?.filter((p) => p.active && isLowStock(p)) ?? [];

  return (
    <section className="max-w-4xl">
      <PageTitle
        subtitle={
          products
            ? `${products.length} ${products.length === 1 ? 'produto' : 'produtos'}${low.length ? ` · ${low.length} com estoque baixo` : ''}`
            : undefined
        }
        actions={
          <>
            <Button variant="ghost" onClick={() => setDialog({ kind: 'new' })}>
              <Plus className="size-4" strokeWidth={2.4} />
              Novo produto
            </Button>
            <Button disabled={!products?.length} onClick={() => setDialog({ kind: 'sale' })}>
              <ShoppingBag className="size-4" strokeWidth={2} />
              Nova venda
            </Button>
          </>
        }
      >
        Produtos
      </PageTitle>
      {error && <Alert>{error}</Alert>}

      {products && products.length === 0 && (
        <Empty icon={<Package className="size-8" strokeWidth={1.5} />}>
          Cadastre os cosméticos da marca para vender pelo sistema (o controle de estoque é opcional em cada produto).
        </Empty>
      )}

      {products && products.length > 0 && (
        <ul className="list-card">
          {products.map((p) => {
            const lowStock = isLowStock(p);
            return (
              <li key={p.id} className="flex items-center gap-3.5 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setDialog({ kind: 'edit', product: p })}
                  className="flex min-w-0 flex-1 items-center gap-3.5 text-left"
                >
                  <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rosa-claro/50 to-offwhite text-bordo">
                    <Package className="size-5" strokeWidth={1.7} />
                  </span>
                  <span className="min-w-0">
                    <span className={`block truncate font-medium ${p.active ? '' : 'text-tinta/40 line-through'}`}>{p.name}</span>
                    <span className="block text-sm text-tinta/50">{formatCents(p.priceCents)}</span>
                  </span>
                </button>
                {p.trackStock ? (
                  <>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-medium tabular-nums ${
                        lowStock ? 'bg-bordo text-white' : 'bg-tinta/[0.06] text-tinta/70'
                      }`}
                      title={lowStock ? 'Estoque baixo: hora de pedir mais' : undefined}
                    >
                      {p.stock} un.{lowStock ? ' · pedir mais' : ''}
                    </span>
                    <Button variant="ghost" onClick={() => setDialog({ kind: 'stock', product: p })} aria-label={`Estoque de ${p.name}`}>
                      <PackagePlus className="size-4" strokeWidth={2} />
                      <span className="hidden sm:inline">Estoque</span>
                    </Button>
                  </>
                ) : (
                  <span className="text-xs text-tinta/45">sem controle de estoque</span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {dialog?.kind === 'new' && <ProductDialog onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'edit' && <ProductDialog product={dialog.product} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'stock' && <StockDialog product={dialog.product} onClose={() => setDialog(null)} onSaved={saved} />}
      {dialog?.kind === 'sale' && products && <SaleDialog products={products} onClose={() => setDialog(null)} onSaved={saved} />}
    </section>
  );
}
