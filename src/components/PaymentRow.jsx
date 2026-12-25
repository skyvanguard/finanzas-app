import { ArrowDown, ArrowUp, Check, PenLine } from 'lucide-react';
import { formatListAmount } from '../domain/money';
import { MARKED, PENDING } from '../domain/monthlyPayments';
import { rowNote } from '../ui/paymentTexts';

const HIDDEN_AMOUNT = '••••';

// Casilla de la fila: vacía si falta pagar, llena si el pago tiene su
// movimiento, y solo con el borde si está marcado sin movimiento.
const checkClass = (status) => {
  if (status === PENDING) return 'border-white/40 text-transparent';
  if (status === MARKED) return 'border-[#00d09c] text-[#00d09c]';
  return 'border-[#00d09c] bg-[#00d09c] text-[#121212]';
};

const checkLabel = (row) => (row.status === PENDING ? `Marcar ${row.name} como pagado` : `Destildar ${row.name}`);

function RowAmount({ row, showBalance }) {
  if (row.status !== PENDING) {
    const hasPaidAmount = row.paidAmount > 0;
    return (
      <span className="text-muted text-sm">
        {showBalance ? (hasPaidAmount ? formatListAmount(row.paidAmount, row.currency) : '—') : HIDDEN_AMOUNT}
      </span>
    );
  }
  if (row.amount === null) return <span className="text-faint text-sm italic">variable</span>;
  return (
    <span className="text-white font-semibold text-sm">
      {showBalance ? formatListAmount(row.amount, row.currency) : HIDDEN_AMOUNT}
    </span>
  );
}

// Una fila de la lista de pagos del mes. La casilla tilda o destilda; tocar el
// resto de la fila de un pago abre sus acciones (editar, subir, bajar). Las
// cuotas de préstamos no tienen acciones: se administran en "Préstamos".
export function PaymentRow({
  row,
  groupColor,
  showBalance,
  isBusy,
  isExpanded,
  canMoveUp,
  canMoveDown,
  onTick,
  onToggle,
  onEdit,
  onMoveUp,
  onMoveDown,
}) {
  const isDone = row.status !== PENDING;
  const isPayment = row.kind === 'payment';
  const note = rowNote(row);

  return (
    <li>
      <div className="flex items-center gap-1 pr-4">
        <button
          type="button"
          role="checkbox"
          aria-checked={isDone}
          aria-label={checkLabel(row)}
          onClick={onTick}
          disabled={isBusy}
          className="p-4 shrink-0 disabled:opacity-50"
        >
          <span className={`w-7 h-7 rounded-full border-2 flex items-center justify-center transition-colors ${checkClass(row.status)}`}>
            <Check size={16} strokeWidth={3} />
          </span>
        </button>
        <button
          type="button"
          onClick={onToggle}
          disabled={!isPayment}
          aria-expanded={isPayment ? isExpanded : undefined}
          className="flex-1 min-w-0 py-3 flex items-center gap-3 text-left"
        >
          <span className="flex-1 min-w-0">
            <span className={`block truncate font-medium ${isDone ? 'text-muted line-through' : 'text-white'}`}>
              {row.name}
            </span>
            {/* Sin separador entre grupo y nota: si la nota baja de línea, no queda un punto suelto. */}
            <span className="mt-0.5 flex flex-wrap items-center gap-x-2.5 text-xs">
              {row.group && (
                <span className="inline-flex items-center gap-1.5 text-muted">
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: groupColor }} />
                  {row.group}
                </span>
              )}
              {note && <span className={note.isAlert ? 'text-[#ff6b6b]' : 'text-faint'}>{note.text}</span>}
            </span>
          </span>
          <span className="shrink-0 text-right">
            <RowAmount row={row} showBalance={showBalance} />
          </span>
        </button>
      </div>

      {isPayment && isExpanded && (
        <div className="flex gap-2 pl-[3.75rem] pr-4 pb-4">
          <button
            type="button"
            onClick={onEdit}
            className="flex-1 py-2.5 rounded-lg bg-[#262626] text-white text-sm font-medium flex items-center justify-center gap-2"
          >
            <PenLine size={15} />
            Editar
          </button>
          <button
            type="button"
            onClick={onMoveUp}
            disabled={!canMoveUp || isBusy}
            aria-label={`Subir ${row.name}`}
            className="px-4 py-2.5 rounded-lg bg-[#262626] text-white disabled:opacity-30"
          >
            <ArrowUp size={16} />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={!canMoveDown || isBusy}
            aria-label={`Bajar ${row.name}`}
            className="px-4 py-2.5 rounded-lg bg-[#262626] text-white disabled:opacity-30"
          >
            <ArrowDown size={16} />
          </button>
        </div>
      )}
    </li>
  );
}
