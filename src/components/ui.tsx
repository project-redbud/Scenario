import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Check, X } from 'lucide-react';
import { cn, initial } from '../lib/utils';

/* ---------------- Button ---------------- */

type Variant = 'primary' | 'soft' | 'outline' | 'ghost' | 'danger';
type Size = 'sm' | 'md';

const VARIANT: Record<Variant, string> = {
  primary:
    'bg-accent text-white dark:text-[#0b0d12] hover:brightness-110 shadow-[0_1px_2px_rgba(20,20,20,0.12)]',
  soft: 'bg-accent-soft text-accent hover:brightness-[0.98] dark:hover:brightness-125',
  outline:
    'border border-line-strong bg-surface text-ink-2 hover:text-ink hover:border-ink-4 hover:bg-surface-2',
  ghost: 'text-ink-3 hover:text-ink hover:bg-ink/5',
  danger: 'text-danger hover:bg-danger/10',
};

export function Button({
  variant = 'outline',
  size = 'md',
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size }) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-[9px] font-medium whitespace-nowrap transition-all duration-150 disabled:pointer-events-none disabled:opacity-45 active:translate-y-px',
        size === 'sm' ? 'h-7 px-2.5 text-[12px]' : 'h-8 px-3 text-[12.5px]',
        VARIANT[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function IconButton({
  className,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        'grid h-8 w-8 shrink-0 place-items-center rounded-lg text-ink-3 transition-colors hover:bg-ink/5 hover:text-ink disabled:pointer-events-none disabled:opacity-40',
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

/* ---------------- Chip / Avatar ---------------- */

export function Chip({
  children,
  icon,
  className,
  tone = 'default',
}: {
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
  tone?: 'default' | 'accent';
}) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-[3px] text-[11.5px] leading-none',
        tone === 'accent'
          ? 'border-accent/25 bg-accent-soft text-accent'
          : 'border-line bg-surface text-ink-3',
        className,
      )}
    >
      {icon}
      {children}
    </span>
  );
}

export function Avatar({
  name,
  color,
  size = 28,
  className,
}: {
  name: string;
  color: string;
  size?: number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'avatar-chip inline-grid shrink-0 place-items-center rounded-full border font-semibold leading-none',
        className,
      )}
      style={
        {
          width: size,
          height: size,
          fontSize: Math.round(size * 0.42),
          '--c': color,
        } as CSSProperties
      }
    >
      {initial(name)}
    </span>
  );
}

/* ---------------- Modal ---------------- */

export function Modal({
  open,
  onClose,
  children,
  width = 'max-w-3xl',
  label,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  label?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    <div className="no-print fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto p-4 sm:p-8">
      <div
        className="anim-in fixed inset-0 bg-[#0b0a08]/45 backdrop-blur-[3px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        className={cn(
          'anim-pop relative my-auto w-full overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_24px_80px_-24px_rgba(15,14,10,0.45)]',
          width,
        )}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export function ModalHeader({
  title,
  desc,
  onClose,
  icon,
}: {
  title: string;
  desc?: string;
  onClose: () => void;
  icon?: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3 border-b border-line px-5 py-4">
      {icon ? (
        <span className="mt-0.5 grid h-8 w-8 place-items-center rounded-lg bg-accent-soft text-accent">
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <h2 className="text-[14.5px] font-semibold tracking-tight text-ink">{title}</h2>
        {desc ? <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-3">{desc}</p> : null}
      </div>
      <IconButton onClick={onClose} aria-label="关闭">
        <X size={15} />
      </IconButton>
    </div>
  );
}

/* ---------------- Toast ---------------- */

type ToastKind = 'ok' | 'error' | 'info';
type ToastItem = { id: number; message: string; kind: ToastKind };

const ToastContext = createContext<(message: string, kind?: ToastKind) => void>(() => {});

export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);

  const push = useCallback((message: string, kind: ToastKind = 'ok') => {
    const id = Date.now() + Math.random();
    setItems((prev) => [...prev.slice(-2), { id, message, kind }]);
    window.setTimeout(() => {
      setItems((prev) => prev.filter((item) => item.id !== id));
    }, 2800);
  }, []);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="no-print pointer-events-none fixed bottom-20 left-1/2 z-[90] flex -translate-x-1/2 flex-col items-center gap-2">
        {items.map((item) => (
          <div
            key={item.id}
            className={cn(
              'anim-pop flex items-center gap-2 rounded-full px-3.5 py-2 text-[12px] shadow-lg',
              item.kind === 'error'
                ? 'bg-danger text-white'
                : 'bg-ink text-paper dark:bg-ink dark:text-[#0b0d12]',
            )}
          >
            {item.kind === 'error' ? <AlertCircle size={13} /> : <Check size={13} />}
            {item.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ---------------- Form bits ---------------- */

export function AutoTextarea({
  value,
  className,
  minHeight = 44,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { minHeight?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.max(el.scrollHeight, minHeight)}px`;
  }, [value, minHeight]);
  return <textarea ref={ref} value={value} className={cn('resize-none', className)} {...props} />;
}

export function TypeSwitch({
  value,
  onChange,
  className,
}: {
  value: string;
  onChange: (value: 'dialogue' | 'action' | 'narration' | 'stage' | 'audio' | 'gameplay') => void;
  className?: string;
}) {
  const options = [
    { value: 'dialogue', label: '台词' },
    { value: 'action', label: '动作' },
    { value: 'narration', label: '旁白' },
    { value: 'stage', label: '场景' },
    { value: 'audio', label: '音频' },
    { value: 'gameplay', label: '玩法' },
  ] as const;
  return (
    <div className={cn('flex items-center rounded-lg border border-line bg-surface-2 p-0.5', className)}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={cn(
            'rounded-[6px] px-1.5 py-0.5 text-[11px] transition-colors',
            value === option.value
              ? 'bg-surface text-ink shadow-sm'
              : 'text-ink-4 hover:text-ink-2',
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function EmptyHint({
  children,
  action,
}: {
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-line-strong bg-surface-2/60 px-6 py-10 text-center">
      <p className="text-[12.5px] text-ink-3">{children}</p>
      {action}
    </div>
  );
}

export function ProgressBar({
  value,
  max,
  className,
}: {
  value: number;
  max: number;
  className?: string;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, Math.round((value / max) * 100))) : 0;
  return (
    <div
      className={cn('h-1.5 w-full overflow-hidden rounded-full bg-ink/10', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <div
        className="h-full rounded-full bg-accent transition-[width] duration-300 ease-out"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

const STATUS_COLOR: Record<string, string> = {
  企划中: '#b45309',
  制作中: '#2f6feb',
  已完成: '#15803d',
  搁置: '#7d7668',
};

export function StatusBadge({ status }: { status: string }) {
  const color = STATUS_COLOR[status] || '#7d7668';
  return (
    <span
      className="status-badge inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[9.5px] leading-none"
      style={{ '--c': color } as CSSProperties}
    >
      <span className="h-1 w-1 rounded-full bg-current" />
      {status}
    </span>
  );
}

export function StatGrid({
  items,
}: {
  items: Array<{ label: string; value: ReactNode; unit: string }>;
}) {
  return (
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-line bg-line sm:grid-cols-4">
      {items.map((item) => (
        <div key={item.unit} className="bg-surface px-5 py-4">
          <div className="font-mono text-[9px] tracking-[0.2em] text-ink-4">{item.unit}</div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-[23px] font-semibold leading-none tracking-tight text-ink">
              {item.value}
            </span>
            <span className="text-[10.5px] text-ink-4">{item.label}</span>
          </div>
        </div>
      ))}
    </div>
  );
}
