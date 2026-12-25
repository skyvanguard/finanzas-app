import { useCallback, useEffect, useState } from 'react';
import { FinancesContext } from './useFinances';
import {
  backfillAccountNames,
  backfillLoanSchedule,
  getAccounts,
  getCategories,
  getLoans,
  getTheme,
  getTransactions,
  initDB,
  seedInitialData,
} from '../db/database';
import { getMonthlyPayments, getPaymentSettings } from '../db/monthlyPaymentsDb';

const NO_PAYMENT_SETTINGS = { groupColors: {}, budgets: [] };

// Completa los nombres de cuenta en los movimientos de versiones anteriores.
// Si falla, la app arranca igual con los datos como están y lo reintenta en el
// próximo inicio (la marca de "ya corrió" no llega a guardarse).
const backfillNamesOrContinue = async () => {
  try {
    await backfillAccountNames();
  } catch (error) {
    console.error('Error al completar los nombres de cuentas:', error);
  }
};

// Completa, en los préstamos de versiones anteriores, el vínculo de cada pago
// con su préstamo y el mes de la próxima cuota. Si falla, la app arranca igual
// (los vencimientos se suponen como antes) y lo reintenta en el próximo inicio.
const backfillLoanScheduleOrContinue = async () => {
  try {
    await backfillLoanSchedule();
  } catch (error) {
    console.error('Error al completar los préstamos:', error);
  }
};

// Carga cuentas, categorías, préstamos, transacciones y pagos del mes desde
// IndexedDB y los expone a toda la app junto con `refresh` para recargarlos.
// `hasStartupError` avisa que la base no se pudo abrir: sin eso la app se vería
// vacía, como si los datos se hubieran perdido.
export function FinancesProvider({ children }) {
  const [isLoading, setIsLoading] = useState(true);
  const [hasStartupError, setHasStartupError] = useState(false);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loans, setLoans] = useState([]);
  const [transactions, setTransactions] = useState([]);
  const [monthlyPayments, setMonthlyPayments] = useState([]);
  const [paymentSettings, setPaymentSettings] = useState(NO_PAYMENT_SETTINGS);

  const loadData = useCallback(async () => {
    try {
      const [accountsData, categoriesData, loansData, transactionsData, paymentsData, paymentSettingsData] =
        await Promise.all([
          getAccounts(),
          getCategories(),
          getLoans(),
          getTransactions({}),
          getMonthlyPayments(),
          getPaymentSettings(),
        ]);
      setAccounts((accountsData || []).sort((a, b) => a.name.localeCompare(b.name)));
      setCategories((categoriesData || []).sort((a, b) => a.name.localeCompare(b.name)));
      setLoans(loansData || []);
      setTransactions(transactionsData || []);
      setMonthlyPayments(paymentsData || []);
      setPaymentSettings(paymentSettingsData);
    } catch (error) {
      console.error('Error loading data:', error);
    }
  }, []);

  // Aplica los colores del tema como variables CSS globales.
  const applyTheme = (theme) => {
    document.documentElement.style.setProperty('--color-primary', theme.primary);
    document.documentElement.style.setProperty('--color-income', theme.income);
    document.documentElement.style.setProperty('--color-expense', theme.expense);
    document.documentElement.style.setProperty('--color-transfer', theme.transfer);
  };

  const initialize = useCallback(async () => {
    let db;
    try {
      db = await initDB();
    } catch (error) {
      console.error('Error al abrir la base de datos:', error);
      setHasStartupError(true);
      setIsLoading(false);
      return;
    }
    try {
      await seedInitialData(db);
      await backfillNamesOrContinue();
      await backfillLoanScheduleOrContinue();
      const theme = await getTheme();
      applyTheme(theme);
      await loadData();
    } catch (error) {
      console.error('Error initializing:', error);
    } finally {
      setIsLoading(false);
    }
  }, [loadData]);

  const refresh = useCallback(async () => {
    await loadData();
  }, [loadData]);

  useEffect(() => {
    initialize();
  }, [initialize]);

  const value = {
    isLoading,
    hasStartupError,
    accounts,
    categories,
    loans,
    transactions,
    monthlyPayments,
    paymentSettings,
    refresh,
  };

  return <FinancesContext.Provider value={value}>{children}</FinancesContext.Provider>;
}
