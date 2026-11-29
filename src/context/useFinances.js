import { createContext, useContext } from 'react';

// Separado de FinancesContext.jsx para que ese archivo solo exporte componentes
// (requisito de la recarga en caliente de Vite).
export const FinancesContext = createContext(null);

export function useFinances() {
  const context = useContext(FinancesContext);
  if (!context) throw new Error('useFinances debe usarse dentro de FinancesProvider');
  return context;
}
