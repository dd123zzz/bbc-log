import { formatRoastDate } from '../lib/format/index.ts';
import { isReceived } from '../lib/orders/status.ts';
import type { DateKey, Order } from '../types.ts';
import './orders.css';

/**
 * "Ordered" or "Received" as text. Pass `today` to add the received date ("Received Dec 9").
 * The state is carried by the word, so color and shape are only decoration.
 */
export function OrderStatusLabel({
  order,
  today,
}: {
  order: Pick<Order, 'status' | 'receivedOn'>;
  today?: DateKey;
}) {
  const received = isReceived(order);
  const date =
    received && today && order.receivedOn ? ' ' + formatRoastDate(order.receivedOn, today) : '';
  return (
    <span className="order-status" data-status={received ? 'received' : 'ordered'}>
      {received ? 'Received' : 'Ordered'}
      {date}
    </span>
  );
}
