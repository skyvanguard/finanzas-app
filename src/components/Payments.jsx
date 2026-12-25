import { useState } from 'react';
import { CreditCard, ListChecks } from 'lucide-react';
import Loans from './Loans';
import MonthlyPayments from './MonthlyPayments';

const SECTIONS = [
  { id: 'month', label: 'Del mes', icon: ListChecks },
  { id: 'loans', label: 'Préstamos', icon: CreditCard },
];

// Pestaña "Pagos": la lista de pagos del mes y los préstamos en cuotas.
export default function Payments({
  accounts,
  categories,
  loans,
  transactions,
  monthlyPayments,
  paymentSettings,
  onRefresh,
  showBalance,
  toggleBalance,
}) {
  const [section, setSection] = useState('month');

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label="Pagos" className="flex gap-2 p-1 bg-[#1a1a1a] rounded-xl">
        {SECTIONS.map((option) => {
          const Icon = option.icon;
          const isActive = section === option.id;
          return (
            <button
              key={option.id}
              role="tab"
              aria-selected={isActive}
              onClick={() => setSection(option.id)}
              className={`flex-1 py-2.5 rounded-lg flex items-center justify-center gap-2 text-sm font-medium transition-all ${isActive ? 'bg-primary text-white' : 'text-muted'}`}
            >
              <Icon size={16} />
              {option.label}
            </button>
          );
        })}
      </div>

      {section === 'month' ? (
        <MonthlyPayments
          accounts={accounts}
          categories={categories}
          loans={loans}
          transactions={transactions}
          monthlyPayments={monthlyPayments}
          paymentSettings={paymentSettings}
          onRefresh={onRefresh}
          showBalance={showBalance}
          toggleBalance={toggleBalance}
        />
      ) : (
        <Loans
          loans={loans}
          accounts={accounts}
          onRefresh={onRefresh}
          showBalance={showBalance}
          toggleBalance={toggleBalance}
        />
      )}
    </div>
  );
}
