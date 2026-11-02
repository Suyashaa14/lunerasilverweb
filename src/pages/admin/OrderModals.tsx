import { useEffect, useRef, useState } from 'react';
import { ApiError, apiGet, apiPatch, apiPost } from '../../api/client';
import { money } from '../../components/admin/format';
import { Modal } from '../../components/admin/Modal';
import { CATEGORIES, NewPieceSheet, type PieceDraft, type Supplier } from '../../components/admin/NewPieceSheet';
import type { Order, OrderItem } from './OrdersList';

const field = 'mt-1 w-full px-3 py-2.5 rounded-lg border border-neutral-200 text-sm';

const todayLocal = () => {
  const d = new Date();
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

/** A custom line whose piece has not been made and put in stock yet. */
export const isUnmade = (it: OrderItem) => it.isCustom && !it.jewelryId;

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <span className="text-neutral-500 shrink-0">{label}</span>
      <span className="text-neutral-900 text-right min-w-0 break-words">{children}</span>
    </div>
  );
}

/** Everything about one order, with a way to record each custom piece once it is made. */
export function OrderDetails({
  order, canWork, onFinish, onClose,
}: {
  order: Order;
  /** Open and not yet sold: custom pieces can still be recorded. */
  canWork: boolean;
  onFinish: (item: OrderItem) => void;
  onClose: () => void;
}) {
  return (
    <Modal title={order.orderNo ?? `Order #${order.id}`} subtitle={`${order.status} · ${order.source} order`} onClose={onClose} width="max-w-2xl">
      <div className="px-5 sm:px-6 py-5 space-y-5">
        <div className="bg-white border border-neutral-200 rounded-xl px-5 py-3 divide-y divide-neutral-100">
          <Row label="Placed">{order.placedAtBs ?? new Date(order.createdAt).toLocaleDateString()}</Row>
          <Row label="For">{order.recipientName}</Row>
          <Row label="Phone">{order.phone}</Row>
          <Row label="Deliver to">{order.addressLine}, {order.city}</Row>
          <Row label="Paying by">{order.paymentMethod === 'cod' ? 'Cash on delivery' : 'eSewa'} · {order.paymentStatus.replace('_', ' ')}</Row>
          {order.notes && <Row label="Notes">{order.notes}</Row>}
          {order.invoice && <Row label="Sold on">{order.invoice.invoiceNo}</Row>}
        </div>

        <div className="bg-white border border-neutral-200 rounded-xl">
          <div className="px-5 py-4 border-b border-neutral-100 flex items-center justify-between">
            <h3 className="text-[15px] font-semibold">Items</h3>
            <span className="font-mono tabular-nums text-sm text-neutral-900 font-semibold">{money(order.totalAmount)}</span>
          </div>
          <ul className="divide-y divide-neutral-100">
            {order.items.map((it) => (
              <li key={it.id} className="px-5 py-3 flex items-start gap-3">
                {it.imageUrl && (
                  <a href={it.imageUrl} target="_blank" rel="noreferrer" className="shrink-0">
                    <img src={it.imageUrl} alt="" className="w-16 h-16 rounded-lg object-cover border border-neutral-200" />
                  </a>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[15px] text-neutral-900">{it.name}</span>
                    {it.isCustom && (
                      <span className="px-1.5 py-0.5 rounded border border-emerald-200 bg-emerald-50 text-emerald-700 text-[11px] font-medium">Custom</span>
                    )}
                  </div>
                  {it.isCustom && (
                    <div className="text-xs text-neutral-500 capitalize">{it.category}{it.size ? ` · size ${it.size}` : ''}</div>
                  )}
                  {it.description && <div className="text-xs text-neutral-600 mt-0.5">{it.description}</div>}
                  {!isUnmade(it) && (
                    <div className="text-xs text-neutral-500 mt-0.5 font-mono tabular-nums">
                      {it.silverWeightGrams} g · making {money(it.makingCharge)}
                    </div>
                  )}
                  {isUnmade(it) && canWork && (
                    <button
                      type="button"
                      onClick={() => onFinish(it)}
                      className="admin-primary-action mt-2 px-3.5 py-2 rounded-lg bg-neutral-900 text-white text-sm font-semibold"
                    >
                      Record finished piece
                    </button>
                  )}
                </div>
                <div className="font-mono tabular-nums text-sm shrink-0">
                  {isUnmade(it) ? <span className="text-neutral-400">not priced</span> : money(it.unitPrice)}
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Modal>
  );
}

/** Corrects who an order is for and the brief on its custom pieces. */
export function EditOrderForm({ order, onSaved, onCancel }: { order: Order; onSaved: () => void; onCancel: () => void }) {
  const [name, setName] = useState(order.recipientName);
  const [phone, setPhone] = useState(order.phone);
  const [address, setAddress] = useState(order.addressLine);
  const [city, setCity] = useState(order.city);
  const [notes, setNotes] = useState(order.notes ?? '');
  const [method, setMethod] = useState(order.paymentMethod);
  const [lines, setLines] = useState(
    order.items.filter(isUnmade).map((it) => ({
      id: it.id, name: it.name, description: it.description ?? '', category: it.category ?? CATEGORIES[0], size: it.size ?? '',
    })),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const setLine = (id: number, patch: Partial<(typeof lines)[number]>) =>
    setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (name.trim() === '') return setError('Enter who the order is for.');
    if (phone.trim() === '') return setError('Enter a phone number.');
    if (address.trim() === '' || city.trim() === '') return setError('Enter where it is going.');
    if (lines.some((l) => l.name.trim() === '')) return setError('Every custom item needs a name.');

    setSaving(true);
    try {
      await apiPatch(`/orders/${order.id}`, {
        recipientName: name.trim(),
        phone: phone.trim(),
        addressLine: address.trim(),
        city: city.trim(),
        notes: notes.trim() || null,
        // Sent only when changed: switching it resets the payment status.
        ...(method !== order.paymentMethod ? { paymentMethod: method } : {}),
        items: lines.map((l) => ({
          id: l.id, name: l.name.trim(), description: l.description.trim() || undefined,
          category: l.category, size: l.size.trim() || undefined,
        })),
      });
      onSaved();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not save the order.');
      setSaving(false);
    }
  };

  return (
    <Modal title={`Edit ${order.orderNo ?? `order #${order.id}`}`} onClose={onCancel} width="max-w-2xl">
      <form onSubmit={submit}>
        <div className="px-5 sm:px-6 py-5 space-y-5">
          {error && <div className="px-4 py-3 rounded-lg bg-red-50 border border-red-100 text-sm text-red-700">{error}</div>}

          <div className="bg-white border border-neutral-200 rounded-xl">
            <div className="px-5 py-4 border-b border-neutral-100"><h3 className="text-[15px] font-semibold">Who it is for</h3></div>
            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="block"><span className="text-sm text-neutral-600">Name</span>
                <input value={name} onChange={(e) => setName(e.target.value)} className={field} /></label>
              <label className="block"><span className="text-sm text-neutral-600">Phone</span>
                <input value={phone} onChange={(e) => setPhone(e.target.value)} className={field} /></label>
              <label className="block"><span className="text-sm text-neutral-600">Address</span>
                <input value={address} onChange={(e) => setAddress(e.target.value)} className={field} /></label>
              <label className="block"><span className="text-sm text-neutral-600">City</span>
                <input value={city} onChange={(e) => setCity(e.target.value)} className={field} /></label>
              <label className="block"><span className="text-sm text-neutral-600">Paying by</span>
                <select value={method} onChange={(e) => setMethod(e.target.value as Order['paymentMethod'])} className={`${field} bg-white`}>
                  <option value="cod">Cash on delivery</option>
                  <option value="esewa_qr">eSewa</option>
                </select></label>
              <label className="block"><span className="text-sm text-neutral-600">Notes</span>
                <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" className={field} /></label>
            </div>
          </div>

          {lines.length > 0 && (
            <div className="bg-white border border-neutral-200 rounded-xl">
              <div className="px-5 py-4 border-b border-neutral-100"><h3 className="text-[15px] font-semibold">Custom items</h3></div>
              <div className="divide-y divide-neutral-100">
                {lines.map((l) => (
                  <div key={l.id} className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <label className="block sm:col-span-2"><span className="text-sm text-neutral-600">Item name</span>
                      <input value={l.name} onChange={(e) => setLine(l.id, { name: e.target.value })} className={field} /></label>
                    <label className="block"><span className="text-sm text-neutral-600">Category</span>
                      <select value={l.category} onChange={(e) => setLine(l.id, { category: e.target.value })} className={`${field} bg-white capitalize`}>
                        {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                      </select></label>
                    <label className="block"><span className="text-sm text-neutral-600">Size</span>
                      <input value={l.size} onChange={(e) => setLine(l.id, { size: e.target.value })} className={field} /></label>
                    <label className="block sm:col-span-2"><span className="text-sm text-neutral-600">Description</span>
                      <textarea value={l.description} onChange={(e) => setLine(l.id, { description: e.target.value })} rows={3} className={field} /></label>
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="text-sm text-neutral-500">
            Pieces already priced cannot be changed here. To change those, delete the order and take it again.
          </p>
        </div>

        <div className="sticky bottom-0 flex items-center justify-end gap-2 px-5 sm:px-6 py-4 border-t border-neutral-200 bg-white/95 backdrop-blur">
          <button type="button" onClick={onCancel} className="px-4 py-2.5 rounded-lg border border-neutral-200 bg-white text-sm font-medium">Cancel</button>
          <button type="submit" disabled={saving} className="admin-primary-action px-5 py-2.5 rounded-lg bg-neutral-900 text-white text-sm font-semibold disabled:opacity-50">
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * The custom piece is made: enter its weight, cost and price. It goes into stock
 * through a supplier bill like any other piece, then is attached to the order
 * line, so it can be invoiced and shows in the jewellery list.
 */
export function FinishPiece({ order, item, onDone, onCancel }: { order: Order; item: OrderItem; onDone: () => void; onCancel: () => void }) {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [todayRate, setTodayRate] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Kept so a retry after a failed attach does not put the piece in stock twice.
  const createdId = useRef<number | null>(null);

  useEffect(() => {
    apiGet('/suppliers').then(setSuppliers).catch(() => setSuppliers([]));
    apiGet('/settings')
      .then((s: { silverRatePerGram?: number }) => setTodayRate(Number(s?.silverRatePerGram ?? 0)))
      .catch(() => setTodayRate(0));
  }, []);

  const initial: PieceDraft = {
    key: item.id, supplierId: 0, supplierName: '', billNo: '', billDate: todayLocal(), supplierPaid: true,
    name: item.name, category: item.category ?? CATEGORIES[0], purity: '925',
    silverWeightGrams: 0, ratePerGram: todayRate ?? 0, makingCharge: 0,
    stoneWeightGrams: null, stonePrice: null, totalAmount: 0, profitAmount: 0,
  };

  const save = async (d: PieceDraft) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      if (createdId.current === null) {
        // No paper bill: a number is made up so the piece still has a source.
        const billNo = d.billNo || `NB-${d.billDate.replace(/-/g, '')}-${Math.floor(1000 + Math.random() * 9000)}`;
        const bill = await apiPost('/purchases', {
          supplierId: d.supplierId,
          billNo,
          billDate: d.billDate,
          addToExisting: true,
          paymentStatus: d.supplierPaid ? 'paid' : 'unpaid',
          notes: `Made for custom order ${order.orderNo ?? order.id}`,
          items: [{
            description: d.name,
            stockIn: {
              name: d.name, category: d.category, purity: d.purity || undefined,
              silverWeightGrams: d.silverWeightGrams, ratePerGram: d.ratePerGram, makingCharge: d.makingCharge,
              stoneWeightGrams: d.stoneWeightGrams, stonePrice: d.stonePrice, profitAmount: d.profitAmount,
            },
          }],
        });
        createdId.current = bill.items[bill.items.length - 1].jewelryId;
      }
      await apiPost(`/orders/${order.id}/items/${item.id}/piece`, { jewelryId: createdId.current });
      onDone();
    } catch (err) {
      setError(
        (err instanceof ApiError ? err.message : 'Could not record the piece.') +
          (createdId.current !== null ? ' The piece is saved in stock; press save again to attach it.' : ''),
      );
      setBusy(false);
    }
  };

  return (
    <Modal title="Record finished piece" subtitle={`${item.name} · for ${order.recipientName}`} onClose={onCancel} width="max-w-2xl">
      {error && <div className="mx-5 sm:mx-6 mt-5 px-4 py-3 rounded-lg bg-red-50 border border-red-100 text-sm text-red-700">{error}</div>}
      {todayRate === null ? (
        <div className="px-6 py-10 text-sm text-neutral-500">Loading…</div>
      ) : (
        <NewPieceSheet
          open
          initial={initial}
          suppliers={suppliers}
          onSupplierAdded={(s) => setSuppliers((ss) => [...ss, s])}
          todayRate={todayRate}
          defaultBillDate={todayLocal()}
          lastSource={null}
          onSave={save}
          onClose={onCancel}
          title="The finished piece"
          description="Goes into stock with its cost, and is held for this order."
          saveLabel={busy ? 'Saving…' : 'Save and attach to order'}
        />
      )}
    </Modal>
  );
}
