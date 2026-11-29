import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getAccounts,
  getCategories,
  getLoans,
  getTheme,
  getTransactions,
  initDB,
  seedInitialData,
} from '../db/database';

export const FinancesContext = createContext(null);

// Carga cuentas, categorías, préstamos y transacciones desde IndexedDB
// y los expone a toda la app junto con `refresh` para recargarlos.
export function FinancesProvider({ children }) {
  const [isLoading, setIsLoading] = useState(true);
  const [accounts, setAccounts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loans, setLoans] = useState([]);
  const [transactions, setTransactions] = useState([]);

  const loadData = useCallback(async () => {
    try {
      const [accountsData, categoriesData, loansData, transactionsData] = await Promise.all([
        getAccounts(),
        getCategories(),
        getLoans(),
        getTransactions({}),
      ]);
      setAccounts((accountsData || []).sort((a, b) => a.name.localeCompare(b.name)));
      setCategories((categoriesData || []).sort((a, b) => a.name.localeCompare(b.name)));
      setLoans(loansData || []);
      setTransactions(transactionsData || []);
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
    try {
      const db = await initDB();
      await seedInitialData(db);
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

  const value = { isLoading, accounts, categories, loans, transactions, refresh };

  return <FinancesContext.Provider value={value}>{children}</FinancesContext.Provider>;
}

export function useFinances() {
  const context = useContext(FinancesContext);
  if (!context) throw new Error('useFinances debe usarse dentro de FinancesProvider');
  return context;
}
