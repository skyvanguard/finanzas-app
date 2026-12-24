import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, CalendarDays, Check, FileText, Layers, LoaderCircle, Wallet, X } from 'lucide-react';
import { ACCOUNT_TYPES } from '../constants/colors';
import { userMessage } from '../domain/errors';
import { DEFAULT_CURRENCY, currencyOf, currencyUnit } from '../domain/money';
import { PERIOD, PERIODS, SCOPE, isValidRange, periodRange, statementResult } from '../domain/statement';
import { DEFAULT_BRIGHTNESS } from '../domain/wallpaper';
import { useBackClose } from '../navigation/useBackClose';
import { downloadStatement } from '../platform/statementPdf';
import { getLocalDate } from '../utils/dateHelpers';
import { safeHexColor } from '../utils/safeColor';

const DEFAULT_ACCOUNT_COLOR = '#8b5cf6';
const DEFAULT_WALLPAPER_IMAGE = '/bg.jpg';

const INPUT_CLASS =
  'w-full bg-[#262626] rounded-xl px-4 py-3.5 text-white text-sm border-none outline-none focus:ring-2 focus:ring-primary';
const LABEL_CLASS = 'text-soft text-xs mb-2.5 block';

// Título de la sección donde se elige la fecha, según el período.
const INPUT_TITLES = {
  [PERIOD.DAILY]: 'Día',
  [PERIOD.WEEKLY]: 'Semana',
  [PERIOD.MONTHLY]: 'Mes',
  [PERIOD.YEARLY]: 'Año',
  [PERIOD.CUSTOM]: 'Rango de fechas',
};

const INVALID_RANGE_TEXT = 'Revisá el rango de fechas (Desde/Hasta).';
const INVALID_DATE_TEXT = 'Elegí una fecha válida para el período.';
const GENERATION_ERROR_TEXT = 'Ocurrió un error al generar el PDF.';

const ALL_ACCOUNTS = { type: SCOPE.ALL };

// Valores iniciales de los controles de fecha: todo apunta a hoy y el rango
// personalizado va del día 1 del mes hasta hoy.
const initialInputs = (today) => ({
  day: today,
  weekOf: today,
  month: today.slice(0, 7),
  year: Number(today.slice(0, 4)),
  from: `${today.slice(0, 8)}01`,
  to: today,
});

// Rango de fechas que resulta del período elegido y de lo cargado en sus controles.
const rangeFor = (period, inputs) => {
  switch (period) {
    case PERIOD.DAILY:
      return periodRange(period, { day: inputs.day });
    case PERIOD.WEEKLY:
      return periodRange(period, { weekOf: inputs.weekOf });
    case PERIOD.MONTHLY: {
      const [year, month] = inputs.month.split('-').map(Number);
      return periodRange(period, { year, month });
    }
    case PERIOD.YEARLY:
      return periodRange(period, { year: inputs.year });
    default:
      return periodRange(PERIOD.CUSTOM, { from: inputs.from, to: inputs.to });
  }
};

const rangePreview = (range) => {
  if (!isValidRange(range)) return null;
  return range.start === range.end ? `Día: ${range.start}` : `Del ${range.start} al ${range.end}`;
};

// Años para elegir: el actual y todos los que tienen movimientos, del más nuevo al más viejo.
const yearsWithTransactions = (transactions, currentYear) => {
  const years = transactions.map((transaction) => Number(String(transaction.date ?? '').slice(0, 4)));
  return [...new Set([currentYear, ...years.filter((year) => Number.isInteger(year) && year > 0)])].sort(
    (a, b) => b - a,
  );
};

// "Banco" o, si la cuenta no es en guaraníes, "Banco · US$".
const accountSubtitle = (account, typeLabel) => {
  const currency = currencyOf(account);
  if (currency === DEFAULT_CURRENCY) return typeLabel;
  return typeLabel ? `${typeLabel} · ${currencyUnit(currency)}` : currencyUnit(currency);
};

function SectionTitle({ icon, children }) {
  const Icon = icon;
  return (
    <div className="flex items-center gap-2 mb-3">
      <Icon size={15} className="text-primary" />
      <p className="text-white text-xs font-semibold uppercase tracking-wider">{children}</p>
    </div>
  );
}

// Marca de opción elegida (tilde) o sin elegir (círculo vacío).
function SelectionMark({ isSelected }) {
  return isSelected ? (
    <Check size={20} className="text-primary shrink-0" />
  ) : (
    <div className="w-5 h-5 rounded-full border-2 border-[#333] shrink-0" />
  );
}

// Controles de fecha del período elegido.
function PeriodInputs({ period, inputs, years, onChange }) {
  // `label` es el nombre del control para lectores de pantalla.
  const dateInput = (field, label) => (
    <input
      type="date"
      aria-label={label}
      value={inputs[field]}
      onChange={(event) => onChange(field, event.target.value)}
      className={INPUT_CLASS}
    />
  );

  switch (period) {
    case PERIOD.DAILY:
      return dateInput('day', 'Día');
    case PERIOD.WEEKLY:
      return (
        <div>
          <label className={LABEL_CLASS}>Semana que contiene el día</label>
          {dateInput('weekOf', 'Semana que contiene el día')}
        </div>
      );
    case PERIOD.MONTHLY:
      return (
        <input
          type="month"
          aria-label="Mes"
          value={inputs.month}
          onChange={(event) => onChange('month', event.target.value)}
          className="w-full bg-transparent text-white text-base border-none outline-none"
        />
      );
    case PERIOD.YEARLY:
      return (
        <select
          aria-label="Año"
          value={inputs.year}
          onChange={(event) => onChange('year', Number(event.target.value))}
          className={INPUT_CLASS}
        >
          {years.map((year) => (
            <option key={year} value={year}>
              {year}
            </option>
          ))}
        </select>
      );
    default:
      return (
        <div className="flex gap-3">
          <div className="flex-1">
            <label className={LABEL_CLASS}>Desde</label>
            {dateInput('from', 'Desde')}
          </div>
          <div className="flex-1">
            <label className={LABEL_CLASS}>Hasta</label>
            {dateInput('to', 'Hasta')}
          </div>
        </div>
      );
  }
}

// Una cuenta de la lista. Elegida, despliega "Toda la cuenta" y sus subdivisiones.
function AccountOption({ account, scope, onSelect }) {
  const accountType = ACCOUNT_TYPES.find((type) => type.id === account.type);
  const Icon = accountType?.icon || Wallet;
  // El color llega de los datos y va a parar a un estilo `background`.
  const color = safeHexColor(account.color, DEFAULT_ACCOUNT_COLOR);
  const isSelected = scope.type !== SCOPE.ALL && scope.accountId === account.id;
  const subaccounts = account.subaccounts || [];
  const isWholeAccount = scope.type === SCOPE.ACCOUNT;
  const optionClass = (isActive) =>
    isActive ? 'bg-primary/15 border border-primary' : 'bg-[#262626] border border-transparent';

  return (
    <div>
      <button
        onClick={() => onSelect({ type: SCOPE.ACCOUNT, accountId: account.id })}
        aria-pressed={isSelected}
        className="w-full p-4 flex items-center gap-3 text-left"
      >
        <div
          className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
          style={{ background: `${color}20` }}
        >
          <Icon size={20} style={{ color }} />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-white font-medium truncate">{account.name}</p>
          <p className="text-muted text-xs">{accountSubtitle(account, accountType?.label || '')}</p>
        </div>
        <SelectionMark isSelected={isSelected} />
      </button>
      {isSelected && subaccounts.length > 0 && (
        <div className="px-4 pb-4 pt-0.5 space-y-2.5">
          <button
            onClick={() => onSelect({ type: SCOPE.ACCOUNT, accountId: account.id })}
            aria-pressed={isWholeAccount}
            className={`w-full flex items-center justify-between px-4 py-3 rounded-xl transition-all ${optionClass(isWholeAccount)}`}
          >
            <span className="text-white text-sm font-medium">Toda la cuenta</span>
            {isWholeAccount && <Check size={16} className="text-primary shrink-0" />}
          </button>
          {subaccounts.map((subaccount) => {
            const isSubaccountSelected = scope.type === SCOPE.SUBACCOUNT && scope.subaccountId === subaccount.id;
            return (
              <button
                key={subaccount.id}
                onClick={() =>
                  onSelect({ type: SCOPE.SUBACCOUNT, accountId: account.id, subaccountId: subaccount.id })
                }
                aria-pressed={isSubaccountSelected}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${optionClass(isSubaccountSelected)}`}
              >
                <div className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: subaccount.color }} />
                <span className="text-white text-sm flex-1 text-left truncate">{subaccount.name}</span>
                {isSubaccountSelected && <Check size={16} className="text-primary shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Color del texto y del borde del mensaje que queda después de pedir un extracto.
const MESSAGE_STYLE = {
  ok: 'text-[#00d09c] border-[#00d09c]/40',
  error: 'text-[#ff6b6b] border-[#ff6b6b]/40',
  info: 'text-soft border-white/20',
};

const PREPARING_TEXT = 'Preparando el extracto…';
const SAVING_TEXT = 'Guardando el archivo…';

// Avance del extracto mientras se genera, con el botón para cancelarlo. Uno
// largo (un año entero) tarda decenas de segundos. Con todas las páginas
// dibujadas solo falta guardar el archivo, y eso ya no se cancela.
function GenerationProgress({ progress, onCancel }) {
  const isSaving = progress !== null && progress.page >= progress.pageCount;
  const percent = progress ? Math.round((progress.page / progress.pageCount) * 100) : 0;
  const pageText = progress ? `Página ${progress.page + 1} de ${progress.pageCount}` : PREPARING_TEXT;
  const text = isSaving ? SAVING_TEXT : pageText;

  return (
    <div className="bg-[#1a1a1a] rounded-2xl p-4 space-y-3">
      <div role="status" aria-live="polite" className="flex items-center gap-2 text-white text-sm font-medium">
        <LoaderCircle size={18} className="animate-spin text-primary shrink-0" />
        <span className="flex-1">{text}</span>
        <span className="text-soft tabular-nums">{percent}%</span>
      </div>
      <div className="progress-nu" aria-hidden="true">
        <div className="progress-nu-fill bg-primary" style={{ width: `${percent}%` }} />
      </div>
      {!isSaving && (
        <button
          type="button"
          onClick={onCancel}
          className="w-full py-3 rounded-xl bg-white/10 text-white text-sm font-medium"
        >
          Cancelar
        </button>
      )}
    </div>
  );
}

// Pantalla completa para pedir un extracto en PDF: se elige el período, sus
// fechas y de qué se quiere (todas las cuentas, una cuenta o una subdivisión).
// Se monta solo mientras está abierta; `wallpaper` es el fondo de la app.
export default function StatementModal({ accounts, categories, transactions, wallpaper, onClose }) {
  const [today] = useState(getLocalDate);
  const [period, setPeriod] = useState(PERIOD.MONTHLY);
  const [inputs, setInputs] = useState(() => initialInputs(today));
  const [scope, setScope] = useState(ALL_ACCOUNTS);
  const [isGenerating, setIsGenerating] = useState(false);
  // Páginas dibujadas y total, mientras se genera; null hasta saber cuántas son.
  const [progress, setProgress] = useState(null);
  const [message, setMessage] = useState(null);
  // Permite cancelar el extracto en curso.
  const abortControllerRef = useRef(null);

  // La X y Atrás no la cierran mientras se genera: el PDF aparecería con la
  // pantalla ya cerrada.
  const handleClose = () => {
    if (isGenerating) return;
    onClose();
  };
  // No usa FormModal, así que se anota sola como capa: Atrás (Android o navegador) la cierra.
  useBackClose(true, handleClose);

  const years = useMemo(
    () => yearsWithTransactions(transactions, Number(today.slice(0, 4))),
    [transactions, today],
  );
  const range = rangeFor(period, inputs);
  const preview = rangePreview(range);
  const brightness = (wallpaper?.brightness ?? DEFAULT_BRIGHTNESS) / 100;

  // Al cambiar lo elegido, el mensaje del extracto anterior ya no corresponde.
  const handlePeriodChange = (nextPeriod) => {
    setPeriod(nextPeriod);
    setMessage(null);
  };
  const handleInputChange = (field, value) => {
    setInputs((current) => ({ ...current, [field]: value }));
    setMessage(null);
  };
  const handleScopeChange = (nextScope) => {
    setScope(nextScope);
    setMessage(null);
  };

  const handleGenerate = async () => {
    if (isGenerating) return;
    setMessage(null);
    if (!isValidRange(range)) {
      setMessage({ type: 'error', text: period === PERIOD.CUSTOM ? INVALID_RANGE_TEXT : INVALID_DATE_TEXT });
      return;
    }

    const abortController = new AbortController();
    abortControllerRef.current = abortController;
    setProgress(null);
    setIsGenerating(true);
    try {
      const result = await downloadStatement({
        transactions,
        accounts,
        categories,
        period,
        range,
        scope,
        onProgress: setProgress,
        signal: abortController.signal,
      });
      setMessage(statementResult(result));
    } catch (error) {
      console.error('Error generando extracto:', error);
      setMessage({ type: 'error', text: userMessage(error, GENERATION_ERROR_TEXT) });
    } finally {
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
  };

  const handleCancel = () => abortControllerRef.current?.abort();

  // Si la pantalla se va con un extracto en curso (se cambió de vista desde la
  // barra de abajo), se cancela: seguiría generándose sin nadie que lo vea ni
  // forma de cancelarlo.
  useEffect(() => () => abortControllerRef.current?.abort(), []);

  return (
    <div className="fixed inset-0 z-50 flex flex-col">
      <div className="absolute inset-0 z-0">
        <img
          src={wallpaper?.image || DEFAULT_WALLPAPER_IMAGE}
          alt=""
          className="w-full h-full object-cover"
          style={{ filter: `brightness(${brightness})` }}
        />
      </div>

      <div
        className="relative z-10 pt-12 pb-4 px-5 border-b border-white/10"
        style={{ background: 'rgba(26, 26, 26, 0.6)', backdropFilter: 'blur(20px)', WebkitBackdropFilter: 'blur(20px)' }}
      >
        <div className="flex items-center gap-4">
          <h2 className="text-white text-xl font-semibold flex-1">Descargar extracto</h2>
          <button onClick={handleClose} aria-label="Cerrar" className="p-2 -mr-2 text-soft">
            <X size={24} />
          </button>
        </div>
      </div>

      <div className="over-wallpaper flex-1 overflow-auto relative z-10">
        <div className="px-5 py-6 space-y-7" style={{ paddingBottom: '140px' }}>
          <div>
            <SectionTitle icon={Calendar}>Período</SectionTitle>
            <div className="card p-5">
              <div className="grid grid-cols-3 gap-3">
                {PERIODS.map((option) => (
                  <button
                    key={option.id}
                    onClick={() => handlePeriodChange(option.id)}
                    aria-pressed={period === option.id}
                    className={`py-3.5 rounded-xl text-sm font-medium transition-all ${period === option.id ? 'bg-primary text-white' : 'bg-[#262626] text-white'}`}
                  >
                    {option.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div>
            <SectionTitle icon={CalendarDays}>{INPUT_TITLES[period]}</SectionTitle>
            <div className="card p-5 space-y-4">
              <PeriodInputs period={period} inputs={inputs} years={years} onChange={handleInputChange} />
              {preview && (
                <div className="bg-primary/10 rounded-xl px-4 py-3 mt-1">
                  <p className="text-primary text-xs text-center">{preview}</p>
                </div>
              )}
            </div>
          </div>

          <div>
            <SectionTitle icon={Wallet}>Cuenta</SectionTitle>
            <div className="card divide-y divide-[#262626] overflow-hidden">
              <button
                onClick={() => handleScopeChange(ALL_ACCOUNTS)}
                aria-pressed={scope.type === SCOPE.ALL}
                className="w-full p-4 flex items-center gap-3 text-left"
              >
                <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 bg-primary/20">
                  <Layers size={20} className="text-primary" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-white font-medium">Todas las cuentas</p>
                  <p className="text-muted text-xs">Extracto completo</p>
                </div>
                <SelectionMark isSelected={scope.type === SCOPE.ALL} />
              </button>
              {accounts.map((account) => (
                <AccountOption key={account.id} account={account} scope={scope} onSelect={handleScopeChange} />
              ))}
            </div>
          </div>

          {message && (
            <div role="status" className={`bg-[#1a1a1a] rounded-xl px-4 py-3.5 text-sm border ${MESSAGE_STYLE[message.type]}`}>
              {message.text}
            </div>
          )}

          {isGenerating ? (
            <GenerationProgress progress={progress} onCancel={handleCancel} />
          ) : (
            <button
              onClick={handleGenerate}
              className="w-full py-4 rounded-xl bg-primary text-white font-semibold flex items-center justify-center gap-2"
            >
              <FileText size={20} />
              Descargar PDF
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
