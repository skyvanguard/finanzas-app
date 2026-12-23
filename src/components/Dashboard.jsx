import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Banknote,
  Building,
  CreditCard,
  Eye,
  EyeOff,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { getMonthlyStats } from '../db/database';
import { FROM_SIDE, TO_SIDE, displayAccountName } from '../domain/accountNames';
import { getCategoryName } from '../utils/dataHelpers';
import { formatDate, getCurrentMonthName, getDaysUntil } from '../utils/dateHelpers';
import {
  CURRENCY_CODES,
  DEFAULT_CURRENCY,
  currencyOf,
  currencyUnit,
  formatAmount,
  formatListAmount,
  totalsByCurrency,
} from '../domain/money';

// Totales del mes mientras se cargan: guaraníes en cero.
const EMPTY_TOTALS = { income: 0, expenses: 0, balance: 0 };
const INITIAL_STATS = { byCurrency: { [DEFAULT_CURRENCY]: EMPTY_TOTALS } };

// Pantalla de inicio: balance total, resumen del mes, préstamos activos,
// cuentas y movimientos del mes en curso.
// `onRefresh` y `nextPayment` se conservan tal como estaban en el bundle original aunque no se usan.
export default function Dashboard({
  accounts,
  loans,
  categories,
  transactions,
  // eslint-disable-next-line no-unused-vars
  onRefresh,
  showBalance,
  toggleBalance,
}) {
  const [stats, setStats] = useState(INITIAL_STATS);
  // Un total por moneda; los guaraníes siempre aparecen, el resto solo si hay cuentas.
  const totals = useMemo(() => totalsByCurrency(accounts), [accounts]);
  const totalCurrencies = CURRENCY_CODES.filter((code) => totals[code] !== undefined);
  const monthName = useMemo(() => getCurrentMonthName(), []);

  // Resumen del mes: guaraníes en la primera línea, como siempre; debajo, las
  // demás monedas que tuvieron ingresos o gastos este mes.
  const mainStats = stats.byCurrency?.[DEFAULT_CURRENCY] ?? EMPTY_TOTALS;
  const otherStats = CURRENCY_CODES.filter(
    (code) => code !== DEFAULT_CURRENCY && stats.byCurrency?.[code],
  ).map((code) => ({ currency: code, totals: stats.byCurrency[code] }));

  // Movimientos cuya fecha cae en el mes actual (prefijo YYYY-MM).
  const currentMonthTransactions = useMemo(() => {
    if (!transactions || transactions.length === 0) return [];
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const monthPrefix = `${year}-${month}`;
    return transactions.filter((transaction) => transaction.date && transaction.date.startsWith(monthPrefix));
  }, [transactions]);

  // Préstamos con cuotas pendientes. `sort` ordena `activeLoans` en el lugar,
  // así que la lista también queda ordenada por días hasta el vencimiento.
  // eslint-disable-next-line no-unused-vars
  const { activeLoans, nextPayment } = useMemo(() => {
    if (!loans || loans.length === 0) return { activeLoans: [], nextPayment: null };
    const pendingLoans = loans.filter((loan) => loan.paidInstallments < loan.totalInstallments);
    const firstDue = pendingLoans.sort((a, b) => getDaysUntil(a.dueDay) - getDaysUntil(b.dueDay))[0];
    return { activeLoans: pendingLoans, nextPayment: firstDue };
  }, [loans]);

  // Recalcula los totales del mes cada vez que cambian los movimientos. Si llega
  // una respuesta vieja (los movimientos cambiaron otra vez antes), se descarta.
  useEffect(() => {
    let isCurrent = true;
    const now = new Date();
    getMonthlyStats(now.getFullYear(), now.getMonth() + 1)
      .then((monthlyStats) => {
        if (isCurrent) setStats(monthlyStats);
      })
      .catch((error) => console.error('Error al cargar el resumen del mes:', error));
    return () => {
      isCurrent = false;
    };
  }, [transactions]);

  const getAccountIcon = (type) => {
    switch (type) {
      case 'cash':
        return Banknote;
      case 'digital':
        return Wallet;
      case 'bank':
        return Building;
      default:
        return Wallet;
    }
  };

  return (
    <div className="space-y-5 fade-in-up" style={{ paddingBottom: '120px' }}>
      <div className="pt-2">
        <div className="flex items-center justify-between mb-1">
          <p className="text-white text-lg font-semibold">Balance total</p>
          <button onClick={toggleBalance} className="p-2 -mr-2 text-[#666]">
            {showBalance ? <Eye size={20} /> : <EyeOff size={20} />}
          </button>
        </div>
        {totalCurrencies.map((code) => (
          <div key={code} className="flex items-baseline gap-2">
            {showBalance ? (
              <>
                <span className="text-white text-3xl font-bold tracking-tight">{formatAmount(totals[code], code)}</span>
                <span className="text-white/50 text-base">{currencyUnit(code)}</span>
              </>
            ) : (
              <span className="text-white text-3xl font-bold">••••••••</span>
            )}
          </div>
        ))}
      </div>

      <div className="bg-[#1a1a1a] rounded-2xl p-4">
        <p className="text-white text-xs uppercase tracking-wider mb-3 font-semibold">Resumen de {monthName}</p>
        <div className="flex gap-2">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-2 h-2 rounded-full bg-[#00d09c] shrink-0" />
              <span className="text-[#888] text-xs">Ingresos</span>
            </div>
            <p className="text-[#00d09c] font-bold text-base truncate">
              {showBalance ? formatAmount(mainStats.income, DEFAULT_CURRENCY) : '••••'}
            </p>
            {otherStats.map(({ currency, totals: monthTotals }) => (
              <p key={currency} className="text-[#00d09c] font-bold text-sm truncate">
                {showBalance ? formatListAmount(monthTotals.income, currency) : '••••'}
              </p>
            ))}
          </div>
          <div className="w-px bg-[#2a2a2a] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-2 h-2 rounded-full bg-[#ff6b6b] shrink-0" />
              <span className="text-[#888] text-xs">Gastos</span>
            </div>
            <p className="text-[#ff6b6b] font-bold text-base truncate">
              {showBalance ? formatAmount(mainStats.expenses, DEFAULT_CURRENCY) : '••••'}
            </p>
            {otherStats.map(({ currency, totals: monthTotals }) => (
              <p key={currency} className="text-[#ff6b6b] font-bold text-sm truncate">
                {showBalance ? formatListAmount(monthTotals.expenses, currency) : '••••'}
              </p>
            ))}
          </div>
          <div className="w-px bg-[#2a2a2a] shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-1.5 mb-1">
              <div className="w-2 h-2 rounded-full bg-[#8b5cf6] shrink-0" />
              <span className="text-[#888] text-xs">Balance</span>
            </div>
            <p className={`font-bold text-base truncate ${mainStats.balance >= 0 ? 'text-white' : 'text-[#ff6b6b]'}`}>
              {showBalance ? formatAmount(mainStats.balance, DEFAULT_CURRENCY) : '••••'}
            </p>
            {otherStats.map(({ currency, totals: monthTotals }) => (
              <p
                key={currency}
                className={`font-bold text-sm truncate ${monthTotals.balance >= 0 ? 'text-white' : 'text-[#ff6b6b]'}`}
              >
                {showBalance ? formatListAmount(monthTotals.balance, currency) : '••••'}
              </p>
            ))}
          </div>
        </div>
      </div>

      {activeLoans.length > 0 && (
        <div>
          <p className="text-white text-xs uppercase tracking-wider mb-2 font-semibold">Préstamos activos</p>
          <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
            {activeLoans.map((loan) => {
              const daysUntil = getDaysUntil(loan.dueDay);
              const isUrgent = daysUntil <= 5;
              return (
                <div key={loan.id} className="p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                        style={{ background: isUrgent ? 'rgba(255,107,107,0.2)' : 'rgba(255,255,255,0.08)' }}
                      >
                        <CreditCard size={16} className={isUrgent ? 'text-[#ff6b6b]' : 'text-[#666]'} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-white text-sm font-medium truncate">{loan.name}</p>
                        <p className="text-white/50 text-xs">
                          Cuota {loan.paidInstallments + 1}/{loan.totalInstallments} • Día {loan.dueDay}
                        </p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-white font-semibold text-sm">{showBalance ? formatListAmount(loan.monthlyPayment, currencyOf(loan)) : '••••'}</p>
                      <p className={`text-xs ${isUrgent ? 'text-[#ff6b6b]' : 'text-white/50'}`}>
                        {daysUntil === 0 ? '¡Hoy!' : `${daysUntil}d`}
                      </p>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {accounts.length > 0 && (
        <div>
          <p className="text-white text-xs uppercase tracking-wider mb-2 font-semibold">Mis cuentas</p>
          <div className="bg-[#1a1a1a] rounded-xl divide-y divide-[#262626]">
            {accounts.map((account) => {
              const Icon = getAccountIcon(account.type);
              const typeLabel =
                account.type === 'cash'
                  ? 'Efectivo'
                  : account.type === 'digital'
                    ? 'Billetera digital'
                    : account.type === 'bank'
                      ? 'Cuenta bancaria'
                      : 'Negocio';
              return (
                <div key={account.id} className="p-3 flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0"
                    style={{ background: `${account.color}15` }}
                  >
                    <Icon size={18} style={{ color: account.color }} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium truncate">{account.name}</p>
                    <p className="text-white/50 text-xs">{typeLabel}</p>
                  </div>
                  <p className={`text-sm font-semibold shrink-0 ${account.balance >= 0 ? 'text-white' : 'text-[#ff6b6b]'}`}>
                    {showBalance ? formatListAmount(account.balance, currencyOf(account)) : '••••'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {currentMonthTransactions.length > 0 && (
        <div>
          <p className="text-white text-xs uppercase tracking-wider mb-2 font-semibold">Últimos movimientos</p>
          <div className="bg-[#1a1a1a] rounded-2xl divide-y divide-[#262626]">
            {currentMonthTransactions.map((transaction) => {
              const isTransfer = transaction.type === 'transfer';
              const iconBackground = isTransfer
                ? '#8b5cf615'
                : transaction.type === 'income'
                  ? '#00d09c15'
                  : '#ff6b6b15';
              const amountColor = isTransfer
                ? 'text-[#8b5cf6]'
                : transaction.type === 'income'
                  ? 'text-[#00d09c]'
                  : 'text-[#ff6b6b]';
              return (
                <div key={transaction.id} className="p-3 flex items-center gap-3">
                  <div
                    className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                    style={{ background: iconBackground }}
                  >
                    {isTransfer ? (
                      <ArrowLeftRight size={16} className="text-[#8b5cf6]" />
                    ) : transaction.type === 'income' ? (
                      <TrendingUp size={16} className="text-[#00d09c]" />
                    ) : (
                      <TrendingDown size={16} className="text-[#ff6b6b]" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-white text-sm font-medium truncate">
                      {transaction.description ||
                        getCategoryName(categories, transaction.categoryId) ||
                        (isTransfer ? 'Transferencia' : 'Sin descripción')}
                    </p>
                    <p className="text-[#666] text-xs">
                      {isTransfer
                        ? `${displayAccountName(transaction, accounts, FROM_SIDE)} → ${displayAccountName(transaction, accounts, TO_SIDE)}`
                        : formatDate(transaction.date)}
                    </p>
                  </div>
                  <p className={`font-semibold shrink-0 text-sm ${amountColor}`}>
                    {showBalance
                      ? `${transaction.type === 'income' ? '+' : transaction.type === 'expense' ? '-' : ''}${formatListAmount(transaction.amount, currencyOf(transaction))}`
                      : '••••'}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {currentMonthTransactions.length === 0 && accounts.length <= 1 && (
        <div className="bg-[#1a1a1a] rounded-2xl p-8 text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#262626] flex items-center justify-center mx-auto mb-4">
            <Wallet size={32} className="text-[#444]" />
          </div>
          <p className="text-white font-medium mb-1">¡Empezá a registrar!</p>
          <p className="text-[#666] text-sm">Tocá el botón + para agregar tu primer movimiento</p>
        </div>
      )}
    </div>
  );
}
