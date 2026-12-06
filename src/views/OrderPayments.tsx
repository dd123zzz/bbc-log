import { useState, type FormEvent } from 'react';
import { Button, Card, ListGroup, ListRow, Sheet } from '../components/index.ts';
import { usePaymentCommit } from '../hooks/usePaymentCommit.ts';
import { useToday } from '../hooks/useToday.ts';
import { formatCents } from '../lib/format/index.ts';
import { deletePaymentOps, recordPaymentOps } from '../lib/settle/index.ts';
import type { Order } from '../types.ts';
import { ErrorText, Field } from './sheets/fields.tsx';
import { paymentCents } from './sheets/helpers.ts';
import { AmountField } from './sheets/paymentFields.tsx';

type PaymentDialog = { kind: 'record' } | { kind: 'delete'; paymentId: string };

export function OrderPayments({
  order,
  names,
  editable,
}: {
  order: Order;
  names: ReadonlyMap<string, string>;
  editable: boolean;
}) {
  const today = useToday();
  const { commit, error, pending, clearError } = usePaymentCommit();
  const [dialog, setDialog] = useState<PaymentDialog | null>(null);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('seller');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const name = (id: string) => names.get(id) ?? 'Unknown';
  const recipient = (id: string) => (id === 'seller' ? 'Seller' : name(id));
  const selectedPayment =
    dialog?.kind === 'delete'
      ? order.payments.find(({ id }) => id === dialog.paymentId)
      : undefined;

  function openRecord() {
    setFrom(order.participants[0] ?? '');
    setTo('seller');
    setAmount('');
    setDate(null);
    clearError();
    setDialog({ kind: 'record' });
  }

  function close() {
    if (!pending) setDialog(null);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editable || !dialog) return;
    void commit(
      ({ today, newId }) => {
        if (dialog.kind === 'delete') {
          if (!selectedPayment) throw new RangeError('This payment was already deleted');
          return deletePaymentOps(order, selectedPayment, order.payments);
        }
        const at = date ?? today;
        if (
          !/^\d{4}-\d{2}-\d{2}$/.test(at) ||
          new Date(at + 'T00:00:00Z').toJSON()?.slice(0, 10) !== at
        ) {
          throw new RangeError('Enter a valid payment date');
        }
        return recordPaymentOps(order, {
          id: newId(),
          from,
          to,
          at,
          amountCents: paymentCents(amount),
        });
      },
      () => setDialog(null),
    );
  }

  return (
    <>
      <div className="payment-heading">
        <h2 id="order-payments" className="section-title">
          Payments
        </h2>
        {editable && (
          <Button
            variant="secondary"
            onClick={openRecord}
            disabled={pending || !order.participants.length}
          >
            Record payment
          </Button>
        )}
      </div>
      {order.payments.length > 0 ? (
        <Card>
          <ListGroup aria-labelledby="order-payments">
            {order.payments.map((payment) => (
              <ListRow
                key={payment.id}
                title={name(payment.from) + ' → ' + recipient(payment.to)}
                detail={<time dateTime={payment.at}>{payment.at}</time>}
                trailing={formatCents(payment.amountCents)}
                actions={
                  editable && (
                    <Button
                      variant="secondary"
                      disabled={pending}
                      aria-label={`Delete payment ${name(payment.from)} to ${recipient(payment.to)} ${formatCents(payment.amountCents)}`}
                      onClick={() => {
                        clearError();
                        setDialog({ kind: 'delete', paymentId: payment.id });
                      }}
                    >
                      Delete
                    </Button>
                  )
                }
              />
            ))}
          </ListGroup>
        </Card>
      ) : (
        <p className="empty">No payments yet.</p>
      )}

      <Sheet
        open={dialog !== null}
        title={dialog?.kind === 'delete' ? 'Delete payment' : 'Record payment'}
        onClose={close}
      >
        <form className="payment-form" noValidate onSubmit={save}>
          {dialog?.kind === 'delete' ? (
            <p>
              {selectedPayment
                ? `Delete this ${formatCents(selectedPayment.amountCents)} payment?`
                : 'Delete this payment?'}
            </p>
          ) : (
            <>
              <Field label="From">
                {(id) => (
                  <select
                    className="field__input"
                    id={id}
                    value={from}
                    disabled={pending}
                    onChange={(event) => {
                      setFrom(event.target.value);
                      clearError();
                    }}
                  >
                    {order.participants.map((id) => (
                      <option key={id} value={id}>
                        {name(id)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="To">
                {(id) => (
                  <select
                    className="field__input"
                    id={id}
                    value={to}
                    disabled={pending}
                    onChange={(event) => {
                      setTo(event.target.value);
                      clearError();
                    }}
                  >
                    <option value="seller">Seller</option>
                    {order.participants.map((id) => (
                      <option key={id} value={id}>
                        {name(id)}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <AmountField
                value={amount}
                disabled={pending}
                onChange={(value) => {
                  setAmount(value);
                  clearError();
                }}
              />
              <Field label="Date">
                {(id) => (
                  <input
                    id={id}
                    className="field__input"
                    type="date"
                    value={date ?? today}
                    disabled={pending}
                    required
                    onChange={(event) => {
                      setDate(event.target.value);
                      clearError();
                    }}
                  />
                )}
              </Field>
            </>
          )}
          <ErrorText message={error} />
          <div className="actions">
            <Button variant="secondary" onClick={close} disabled={pending}>
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {dialog?.kind === 'delete' ? 'Delete payment' : 'Save'}
            </Button>
          </div>
        </form>
      </Sheet>
    </>
  );
}
