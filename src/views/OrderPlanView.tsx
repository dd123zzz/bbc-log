import { useState } from 'react';
import { Link, useBeforeUnload, useBlocker, useNavigate } from 'react-router-dom';
import { Button, Card, LargeTitle, Sheet } from '../components/index.ts';
import { useUid } from '../hooks/useBags.ts';
import { usePeople } from '../hooks/usePeople.ts';
import { makeUsageCtx } from '../hooks/useUsage.ts';
import { formatCents } from '../lib/format/index.ts';
import { planCoffee, planToOrder, planTotals, type PlanCoffee } from '../lib/planner/index.ts';
import { ErrorText, Field } from './sheets/fields.tsx';
import './orders.css';
import './order-plan.css';
import './views.css';

type CoffeeFields = {
  roaster: string;
  name: string;
  bagGrams: string;
  bagPrice: string;
  desiredPerPersonG: string;
};

type CoffeeDraft = { id: string; fields: CoffeeFields };

const coffeeInputs = [
  { key: 'roaster', label: 'Roaster' },
  { key: 'name', label: 'Name' },
  { key: 'bagGrams', label: 'Grams per bag', step: '0.1' },
  { key: 'bagPrice', label: 'Bag price ($)', step: '0.01' },
  { key: 'desiredPerPersonG', label: 'Desired grams per person', step: '0.1' },
] as const;

function newCoffee(id: string): CoffeeDraft {
  return {
    id,
    fields: { roaster: '', name: '', bagGrams: '', bagPrice: '', desiredPerPersonG: '' },
  };
}

function hasInput({ fields }: CoffeeDraft): boolean {
  return Object.values(fields).some((value) => value !== '');
}

function numericField(value: string): number {
  return value.trim() ? Number(value) : NaN;
}

type CoffeeCalculation =
  { coffee: PlanCoffee; result: ReturnType<typeof planCoffee> } | { error: string };

function calculateCoffee(row: CoffeeDraft, people: number): CoffeeCalculation | null {
  if (!hasInput(row)) return null;
  const { fields, id } = row;
  const price = numericField(fields.bagPrice);
  const cents = Math.round(price * 100);
  const coffee: PlanCoffee = {
    id,
    roaster: fields.roaster.trim(),
    name: fields.name.trim(),
    bagGrams: numericField(fields.bagGrams),
    bagPriceCents: price === cents / 100 ? cents : NaN,
    desiredPerPersonG: numericField(fields.desiredPerPersonG),
  };
  if (!coffee.roaster || !coffee.name) return { error: 'Enter a roaster and coffee name.' };
  try {
    const result = planCoffee(coffee, people);
    if (!Number.isSafeInteger(result.bags) || !Number.isSafeInteger(result.totalCents)) {
      throw new RangeError('The planned purchase is too large');
    }
    return { coffee, result };
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Check the coffee fields' };
  }
}

function CoffeeResult({ result }: { result: ReturnType<typeof planCoffee> }) {
  const { bags, totalCents, perPersonCents, actualPerPersonG, nextLowestG } = result;
  let nextLowest = '—';
  if (nextLowestG === 0) nextLowest = "Can't buy fewer";
  else if (nextLowestG !== null) {
    nextLowest = `Drop to ${nextLowestG} g each to buy 1 fewer bag`;
  }

  return (
    <dl className="plan-result tabular">
      <div>
        <dt>Bags</dt>
        <dd>
          {bags} {bags === 1 ? 'bag' : 'bags'}
        </dd>
      </div>
      <div>
        <dt>Total</dt>
        <dd>{formatCents(totalCents)}</dd>
      </div>
      <div>
        <dt>Per person</dt>
        <dd>{formatCents(perPersonCents)} each</dd>
      </div>
      <div>
        <dt>Actual</dt>
        <dd>{actualPerPersonG} g each</dd>
      </div>
      <div className="plan-result__next">
        <dt>Next lowest</dt>
        <dd>{nextLowest}</dd>
      </div>
    </dl>
  );
}

export default function OrderPlanView() {
  const uid = useUid();
  const navigate = useNavigate();
  const {
    settings: { selfId, people },
    loading,
    error,
  } = usePeople();
  const [included, setIncluded] = useState<string[]>([]);
  const [rows, setRows] = useState(() => [newCoffee(makeUsageCtx(uid).newId())]);
  const others = people.filter(({ id }) => id !== selfId);
  const selectedPeople = others.filter(({ id }) => included.includes(id)).map(({ id }) => id);
  const headcount = 1 + selectedPeople.length;
  const calculations = rows.map((row) => calculateCoffee(row, headcount));
  const coffees = calculations.flatMap((row) => (row && 'coffee' in row ? [row.coffee] : []));
  const valid = calculations.every((row) => !row || 'result' in row);
  const plan = { coffees, people: headcount };
  const totals = valid ? planTotals(plan) : null;
  const canContinue =
    valid && calculations.some((row) => row && 'result' in row && row.result.bags > 0);
  const dirty = rows.some(hasInput);
  const blocker = useBlocker(
    ({ historyAction, nextLocation }) =>
      dirty &&
      !(
        historyAction === 'PUSH' &&
        nextLocation.pathname === '/orders/new' &&
        nextLocation.state?.plannedOrder
      ),
  );

  useBeforeUnload((event) => {
    if (!dirty) return;
    event.preventDefault();
    event.returnValue = '';
  });

  function togglePerson(id: string, checked: boolean) {
    setIncluded((current) =>
      checked ? [...current, id] : current.filter((entry) => entry !== id),
    );
  }

  function continueToOrder() {
    const { today, newId } = makeUsageCtx(uid);
    const plannedOrder = planToOrder(plan, {
      id: newId(),
      title: `Planned order ${today}`,
      date: today,
      ownerUid: uid,
      participants: [selfId ?? newId(), ...selectedPeople],
      newItemId: newId,
    });
    void navigate('/orders/new', { state: { plannedOrder } });
  }

  function changeCoffee(id: string, field: keyof CoffeeFields, value: string) {
    setRows((current) =>
      current.map((row) =>
        row.id === id ? { ...row, fields: { ...row.fields, [field]: value } } : row,
      ),
    );
  }

  return (
    <>
      <Link className="back-link" to="/orders">
        ‹ Orders
      </Link>
      <LargeTitle title="Plan an order" />
      <ErrorText message={error?.message ?? null} />
      {loading ? (
        <p className="empty">Loading…</p>
      ) : (
        !error && (
          <>
            <h2 className="section-title" id="plan-participants">
              Participants
            </h2>
            <Card className="form-card">
              <div className="order-people" role="group" aria-labelledby="plan-participants">
                <label className="order-person">
                  <input type="checkbox" checked disabled />
                  Me
                </label>
                {others.map(({ id, name }) => (
                  <label className="order-person" key={id}>
                    <input
                      type="checkbox"
                      checked={included.includes(id)}
                      onChange={(event) => togglePerson(id, event.target.checked)}
                    />
                    {name}
                  </label>
                ))}
              </div>
              <p role="status" className="plan-headcount">
                {headcount} {headcount === 1 ? 'person' : 'people'}
              </p>
            </Card>
            <h2 className="section-title">Coffees</h2>
            {rows.map(({ id, fields }, index) => {
              const calculation = calculations[index];
              return (
                <Card key={id} className="form-card">
                  <fieldset className="plan-coffee">
                    <legend>{fields.name.trim() || `Coffee ${index + 1}`}</legend>
                    <div className="plan-coffee__fields">
                      {coffeeInputs.map((input) => (
                        <Field key={input.key} label={input.label}>
                          {(inputId) => (
                            <input
                              id={inputId}
                              className="field__input"
                              value={fields[input.key]}
                              {...('step' in input
                                ? {
                                    type: 'number',
                                    step: input.step,
                                    min: '0',
                                    inputMode: 'decimal' as const,
                                  }
                                : {})}
                              required={!('step' in input)}
                              onChange={(event) => changeCoffee(id, input.key, event.target.value)}
                            />
                          )}
                        </Field>
                      ))}
                    </div>
                    {calculation &&
                      ('result' in calculation ? (
                        <CoffeeResult result={calculation.result} />
                      ) : (
                        <ErrorText message={calculation.error} />
                      ))}
                    <Button
                      variant="secondary"
                      aria-label={`Remove ${fields.name.trim() || 'coffee ' + (index + 1)}`}
                      onClick={() => setRows((current) => current.filter((row) => row.id !== id))}
                    >
                      Remove coffee
                    </Button>
                  </fieldset>
                </Card>
              );
            })}
            <div className="actions">
              <Button
                variant="secondary"
                onClick={() => {
                  const row = newCoffee(makeUsageCtx(uid).newId());
                  setRows((current) => [...current, row]);
                }}
              >
                Add coffee
              </Button>
            </div>
            <h2 className="section-title">Totals</h2>
            <Card className="form-card">
              {totals ? (
                <strong className="tabular" role="status">
                  {totals.desiredPerPersonG} g each · {formatCents(totals.totalCents)} total ·{' '}
                  {formatCents(totals.perPersonCents)} each
                </strong>
              ) : (
                <p className="hint">Check the coffee fields to see totals.</p>
              )}
            </Card>
            <div className="actions">
              <Button onClick={continueToOrder} disabled={!canContinue}>
                Continue to order
              </Button>
            </div>
          </>
        )
      )}
      <Sheet
        open={blocker.state === 'blocked'}
        title="Discard plan?"
        onClose={() => blocker.reset?.()}
      >
        <p>Your coffee plan will be cleared.</p>
        <div className="actions">
          <Button variant="secondary" onClick={blocker.reset}>
            Keep editing
          </Button>
          <Button onClick={blocker.proceed}>Discard plan</Button>
        </div>
      </Sheet>
    </>
  );
}
