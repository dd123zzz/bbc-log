import { useState, type ComponentProps, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button, Card, LargeTitle } from '../components/index.ts';
import { useDoc, useRepo } from '../data/RepoProvider.tsx';
import { useBags, useUid } from '../hooks/useBags.ts';
import { useOrder } from '../hooks/useOrders.ts';
import { usePeopleSetup } from '../hooks/usePeople.ts';
import { useToday } from '../hooks/useToday.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import {
  draftEqualAlloc,
  orderDraft,
  orderFromDraft,
  validateDraft,
  type DraftItem,
  type OrderDraft,
} from '../lib/orders/draft.ts';
import { saveFirstPlannedOrderOps } from '../lib/planner/save.ts';
import { overrideAlloc, personShares, saveOrderOps } from '../lib/splits/index.ts';
import { ensureSelf } from '../lib/writes/settings.ts';
import type { Bag, Order, Person, Settings } from '../types.ts';
import { OrderSharesTable } from './OrderSharesTable.tsx';
import { ErrorText, Field } from './sheets/fields.tsx';
import './views.css';
import './orders.css';

type OrderInputProps = Omit<ComponentProps<'input'>, 'id' | 'onChange' | 'value'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
};

function OrderInput({ label, value, onChange, ...input }: OrderInputProps) {
  return (
    <Field label={label}>
      {(id) => (
        <input
          {...input}
          id={id}
          className="field__input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </Field>
  );
}

function ItemFields({
  item,
  index,
  onChange,
  onRemove,
}: {
  item: DraftItem;
  index: number;
  onChange: (fields: Partial<Omit<DraftItem, 'id'>>) => void;
  onRemove: () => void;
}) {
  return (
    <fieldset className="order-fields">
      <legend>Item {index + 1}</legend>
      <OrderInput
        label="Roaster"
        value={item.roaster}
        onChange={(roaster) => onChange({ roaster })}
      />
      <OrderInput label="Name" value={item.name} onChange={(name) => onChange({ name })} />
      <OrderInput
        label="Grams per bag"
        type="number"
        min="0.1"
        step="0.1"
        inputMode="decimal"
        value={item.bagGrams}
        onChange={(bagGrams) => onChange({ bagGrams })}
      />
      <OrderInput
        label="Quantity"
        type="number"
        min="1"
        step="1"
        inputMode="numeric"
        value={item.qty}
        onChange={(qty) => onChange({ qty })}
      />
      <OrderInput
        label="Unit price"
        type="number"
        min="0"
        step="0.01"
        inputMode="decimal"
        value={item.unitPrice}
        onChange={(unitPrice) => onChange({ unitPrice })}
      />
      <Button variant="secondary" onClick={onRemove} aria-label={'Remove item ' + (index + 1)}>
        Remove item
      </Button>
    </fieldset>
  );
}

function AllocationGrid({
  order,
  people,
  onChange,
}: {
  order: Order;
  people: Person[];
  onChange: (item: Order['items'][number], personId: string, grams: number) => void;
}) {
  const names = new Map(people.map((person) => [person.id, person.name]));
  return (
    <Card>
      <div className="order-table-scroll" role="region" aria-label="Edit allocation" tabIndex={0}>
        <table className="order-table order-allocation tabular" aria-label="Allocation grid">
          <thead>
            <tr>
              <th scope="col">Item</th>
              {order.participants.map((id) => (
                <th key={id} scope="col">
                  {names.get(id) ?? id}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {order.items.map((item, index) => {
              const allocation = order.alloc[item.id] ?? {};
              const amount = Object.values(allocation).reduce(
                (sum, grams) => sum + (Number.isFinite(grams) ? Math.round(grams * 10) : 0),
                0,
              );
              const capacity = item.bagGrams * item.qty;
              const title = item.name || 'Item ' + (index + 1);
              return (
                <tr key={item.id}>
                  <th scope="row">
                    {title}
                    <span className="order-table__detail">
                      {(amount / 10).toFixed(1)} of{' '}
                      {Number.isFinite(capacity) ? capacity.toFixed(1) : '–'} g allocated
                    </span>
                  </th>
                  {order.participants.map((id) => {
                    const grams = allocation[id] ?? 0;
                    return (
                      <td key={id}>
                        <input
                          className="field__input"
                          aria-label={title + ' allocation for ' + (names.get(id) ?? id)}
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.1"
                          value={Number.isFinite(grams) ? grams : ''}
                          onChange={(event) => onChange(item, id, event.target.valueAsNumber)}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Card>
  );
}

function Editor({
  original,
  initialOrder,
  planAlreadySaved,
  setupPeople,
  access,
  people,
  selfId,
  bags,
}: {
  original: Order | null;
  initialOrder: Order | null;
  planAlreadySaved: boolean;
  setupPeople: boolean;
  access: Pick<Settings, 'accessRevision' | 'grants'>;
  people: Person[];
  selfId: string;
  bags: Bag[];
}) {
  const uid = useUid();
  const today = useToday();
  const repo = useRepo();
  const navigate = useNavigate();
  const [draft, setDraft] = useState(() =>
    orderDraft(
      original
        ? {
            ...original,
            participants: original.participants.includes(selfId)
              ? original.participants
              : [selfId, ...original.participants],
          }
        : (initialOrder ?? {
            id: '',
            ownerUid: uid,
            viewerUids: [],
            title: '',
            status: 'ordered',
            date: today,
            currency: 'USD',
            fxRate: 1,
            tariffPct: 0,
            items: [],
            extras: [],
            participants: [selfId],
            alloc: {},
            payments: [],
            v: 1,
          }),
    ),
  );
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const order = orderFromDraft(draft);
  let validation: string | null = null;
  try {
    if (/^[A-Z]{3}$/.test(order.currency) && order.currency !== 'USD' && !draft.fxRate.trim()) {
      throw new Error('Enter the exchange rate (USD per 1 ' + order.currency + ')');
    }
    validateDraft(order);
  } catch (error) {
    validation = error instanceof Error ? error.message : 'Check the order fields';
  }
  let shares: ReturnType<typeof personShares> | null = null;
  try {
    shares = personShares(order);
  } catch {
    // A draft with invalid numeric inputs may not have computable shares yet.
  }

  function change(update: (current: OrderDraft) => OrderDraft) {
    setSaveError(null);
    setDraft(update);
  }

  function patch(fields: Partial<OrderDraft>) {
    change((current) => ({ ...current, ...fields }));
  }

  function changeCurrency(value: string) {
    change((current) => {
      const currency = value.toUpperCase();
      const code = currency.trim();
      const fxRate = code === 'USD' ? '1' : code === current.currency.trim() ? current.fxRate : '';
      return { ...current, currency, fxRate };
    });
  }

  function updateItem(id: string, fields: Partial<DraftItem>) {
    change((current) => {
      const items = current.items.map((item) => (item.id === id ? { ...item, ...fields } : item));
      const item = items.find((item) => item.id === id);
      const resized = fields.bagGrams !== undefined || fields.qty !== undefined;
      return {
        ...current,
        items,
        alloc:
          item && resized
            ? { ...current.alloc, [id]: draftEqualAlloc(item, current.participants) }
            : current.alloc,
      };
    });
  }

  function togglePerson(id: string, include: boolean) {
    if (id === selfId) return;
    change((current) => {
      const participants = include
        ? [...current.participants, id]
        : current.participants.filter((person) => person !== id);
      const alloc = Object.fromEntries(
        current.items.map((item) => [item.id, draftEqualAlloc(item, participants)]),
      );
      return { ...current, participants, alloc };
    });
  }

  function addItem() {
    const item = {
      id: makeUsageCtx(uid).newId(),
      name: '',
      roaster: '',
      bagGrams: '',
      qty: '1',
      unitPrice: '',
    };
    change((current) => ({
      ...current,
      items: [...current.items, item],
      alloc: { ...current.alloc, [item.id]: draftEqualAlloc(item, current.participants) },
    }));
  }

  function removeItem(id: string) {
    change((current) => {
      const alloc = { ...current.alloc };
      delete alloc[id];
      return { ...current, items: current.items.filter((item) => item.id !== id), alloc };
    });
  }

  function changeAllocation(item: Order['items'][number], personId: string, grams: number) {
    change((current) => {
      const previous = current.alloc[item.id] ?? {};
      let allocation: Record<string, number>;
      try {
        allocation = overrideAlloc(item, current.participants, previous, personId, grams);
      } catch {
        // Keep an invalid cell editable so validateOrder can report it.
        allocation = { ...previous, [personId]: grams };
      }
      return { ...current, alloc: { ...current.alloc, [item.id]: allocation } };
    });
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (validation || pending) return;
    setSaveError(null);
    setPending(true);
    try {
      const { newId } = makeUsageCtx(uid);
      const id = original?.id ?? initialOrder?.id ?? newId();
      const orderToSave = {
        ...order,
        id,
        payments: original?.payments ?? order.payments,
        ...(original?.people ? { people: original.people } : {}),
      };
      const options = {
        newBagId: newId,
        existingBags: bags.filter((bag) => bag.orderRef?.orderId === id),
        people,
        access,
      };
      const ops = setupPeople
        ? saveFirstPlannedOrderOps(uid, orderToSave, selfId, people, options)
        : saveOrderOps(uid, orderToSave, selfId, options);
      if (initialOrder) await repo.commit(ops, { ifAbsent: `orders/${id}` });
      else await repo.commit(ops);
      navigate('/orders/' + id, { replace: true });
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Could not save order');
      setPending(false);
    }
  }

  return (
    <>
      <Link className="back-link" to={original ? '/orders/' + original.id : '/orders'}>
        {original ? '‹ Order' : '‹ Orders'}
      </Link>
      <LargeTitle title={original ? 'Edit order' : 'New order'} />
      {planAlreadySaved && (
        <p className="hint">This plan was already saved. Start a new order below.</p>
      )}
      <form noValidate onSubmit={(event) => void save(event)}>
        <Card className="form-card">
          <OrderInput label="Title" value={draft.title} onChange={(title) => patch({ title })} />
          <OrderInput
            label="Seller"
            value={draft.seller ?? ''}
            onChange={(seller) => patch({ seller })}
          />
          <p className="hint">Shop or method, e.g. Reddit group buy. Your bags take this name.</p>
          <OrderInput
            label="Date"
            type="date"
            value={draft.date}
            onChange={(date) => patch({ date })}
          />
          <OrderInput
            label="Currency"
            maxLength={3}
            autoCapitalize="characters"
            value={draft.currency}
            onChange={changeCurrency}
          />
          {order.currency !== 'USD' && (
            <OrderInput
              label={'USD per 1 ' + order.currency}
              required
              type="number"
              min="0"
              step="any"
              inputMode="decimal"
              value={draft.fxRate}
              onChange={(fxRate) => patch({ fxRate })}
            />
          )}
          <OrderInput
            label="Tariff %"
            type="number"
            min="0"
            step="any"
            inputMode="decimal"
            value={draft.tariffPct}
            onChange={(tariffPct) => patch({ tariffPct })}
          />
        </Card>

        <h2 className="section-title" id="order-participants">
          Participants
        </h2>
        <Card className="form-card" role="group" aria-labelledby="order-participants">
          <div className="order-people">
            {people.map((person) => (
              <label key={person.id} className="order-person">
                <input
                  type="checkbox"
                  checked={draft.participants.includes(person.id)}
                  disabled={person.id === selfId}
                  onChange={(event) => togglePerson(person.id, event.target.checked)}
                />
                {person.name}
                {person.id === selfId && person.name !== 'Me' && ' (Me)'}
              </label>
            ))}
          </div>
          <Link className="order-people-link" to="/settings/people">
            Manage People
          </Link>
        </Card>

        <h2 className="section-title">Items{order.currency && ' · ' + order.currency}</h2>
        <Card className="form-card">
          {draft.items.map((item, index) => (
            <ItemFields
              key={item.id}
              item={item}
              index={index}
              onChange={(fields) => updateItem(item.id, fields)}
              onRemove={() => removeItem(item.id)}
            />
          ))}
          <div className="actions">
            <Button variant="secondary" onClick={addItem}>
              Add item
            </Button>
          </div>
        </Card>

        <h2 className="section-title">Extras</h2>
        <Card className="form-card">
          {draft.extras.map((extra, index) => (
            <fieldset key={extra.id} className="order-fields">
              <legend>Extra {index + 1}</legend>
              <OrderInput
                label="Label"
                value={extra.label}
                onChange={(label) =>
                  patch({
                    extras: draft.extras.map((entry) =>
                      entry.id === extra.id ? { ...entry, label } : entry,
                    ),
                  })
                }
              />
              <OrderInput
                label="USD amount"
                type="number"
                min="0"
                step="0.01"
                inputMode="decimal"
                value={extra.amount}
                onChange={(amount) =>
                  patch({
                    extras: draft.extras.map((entry) =>
                      entry.id === extra.id ? { ...entry, amount } : entry,
                    ),
                  })
                }
              />
              <Button
                variant="secondary"
                aria-label={'Remove extra ' + (index + 1)}
                onClick={() =>
                  patch({ extras: draft.extras.filter((entry) => entry.id !== extra.id) })
                }
              >
                Remove extra
              </Button>
            </fieldset>
          ))}
          <div className="actions">
            <Button
              variant="secondary"
              onClick={() => {
                const id = makeUsageCtx(uid).newId();
                patch({ extras: [...draft.extras, { id, label: '', amount: '' }] });
              }}
            >
              Add extra
            </Button>
          </div>
        </Card>

        {draft.items.length > 0 && (
          <>
            <h2 className="section-title">Allocation</h2>
            <AllocationGrid order={order} people={people} onChange={changeAllocation} />
          </>
        )}
        <h2 className="section-title">Live summary</h2>
        {shares ? (
          <OrderSharesTable shares={shares} participants={order.participants} people={people} />
        ) : (
          <p className="hint">Enter valid amounts to see shares.</p>
        )}

        <div className="order-save">
          <ErrorText message={validation ?? saveError} />
          <Button type="submit" disabled={pending || validation !== null}>
            Save
          </Button>
        </div>
      </form>
    </>
  );
}

export default function OrderEditorView() {
  const { id } = useParams();
  const uid = useUid();
  const { state } = useLocation();
  const plannedOrder = (state as { plannedOrder?: Order } | null)?.plannedOrder;
  const candidate = !id && plannedOrder?.ownerUid === uid ? plannedOrder : null;
  const {
    data: savedPlan,
    loading: planLoading,
    error: planError,
  } = useDoc<Order>(candidate ? 'orders/' + candidate.id : null);
  const planAlreadySaved = savedPlan !== null;
  const initialOrder = planAlreadySaved ? null : candidate;
  const { data: order, loading: orderLoading, error: orderError } = useOrder(id);
  const found = !id || order?.ownerUid === uid;
  const {
    settings,
    loading: peopleLoading,
    error: peopleError,
  } = usePeopleSetup(!initialOrder && found);
  const { bags, loading: bagsLoading, error: bagsError } = useBags();
  const error =
    planError?.message ?? orderError?.message ?? (id ? bagsError?.message : null) ?? peopleError;
  const loading = planLoading || peopleLoading || orderLoading || (id && bagsLoading);

  const setupPeople = !!initialOrder && !settings.selfId;
  const readyPeople = setupPeople
    ? ensureSelf(settings, () => initialOrder.participants[0])
    : settings;
  if (!error && !loading && found && readyPeople.selfId) {
    return (
      <Editor
        key={id ?? initialOrder?.id ?? 'new'}
        original={order}
        initialOrder={initialOrder}
        planAlreadySaved={planAlreadySaved}
        setupPeople={setupPeople}
        access={readyPeople}
        people={readyPeople.people}
        selfId={readyPeople.selfId}
        bags={bags}
      />
    );
  }

  return (
    <>
      <Link className="back-link" to="/orders">
        ‹ Orders
      </Link>
      <LargeTitle title={id ? 'Edit order' : 'New order'} />
      {error ? (
        <ErrorText message={error} />
      ) : (
        <p className="empty">{loading ? 'Loading…' : 'Order not found.'}</p>
      )}
    </>
  );
}
