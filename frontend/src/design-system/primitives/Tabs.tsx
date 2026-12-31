import {
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { SlidingIndicator, useSlidingIndicator } from './SlidingIndicator';

interface TabsContextValue {
  value: string;
  setValue: (next: string) => void;
  baseId: string;
}

const TabsContext = createContext<TabsContextValue | null>(null);

function useTabsContext() {
  const ctx = useContext(TabsContext);
  if (!ctx) {
    throw new Error('Tabs subcomponents must be used inside <Tabs>');
  }
  return ctx;
}

export interface TabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  className?: string;
  children: ReactNode;
}

export function Tabs({
  value,
  defaultValue = '',
  onValueChange,
  className = '',
  children,
}: TabsProps) {
  const [internal, setInternal] = useState(defaultValue);
  const baseId = useId();
  const current = value ?? internal;

  const setValue = (next: string) => {
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  };

  return (
    <TabsContext.Provider value={{ value: current, setValue, baseId }}>
      <div className={className}>{children}</div>
    </TabsContext.Provider>
  );
}

export interface TabsListProps {
  className?: string;
  wrap?: boolean;
  measureKey?: string | number;
  children: ReactNode;
}

export function TabsList({
  className = '',
  wrap = false,
  measureKey,
  children,
}: TabsListProps) {
  const ctx = useTabsContext();
  const listRef = useRef<HTMLDivElement>(null);
  const rect = useSlidingIndicator(listRef, `${ctx.value}:${measureKey ?? ''}`);

  return (
    <div
      ref={listRef}
      role="tablist"
      className={`fb-toolbar-group relative inline-flex items-center gap-0.5 p-1 ${wrap ? 'fb-tabs-wrap flex-wrap' : 'fb-no-scrollbar'} ${className}`}
    >
      <SlidingIndicator rect={rect} variant="tab" />
      {children}
    </div>
  );
}

export interface TabsTriggerProps {
  value: string;
  className?: string;
  children: ReactNode;
}

export function TabsTrigger({
  value,
  className = '',
  children,
}: TabsTriggerProps) {
  const ctx = useTabsContext();
  const active = ctx.value === value;

  return (
    <button
      type="button"
      role="tab"
      id={`${ctx.baseId}-tab-${value}`}
      aria-selected={active}
      aria-controls={`${ctx.baseId}-panel-${value}`}
      data-sliding-active={active ? 'true' : undefined}
      onClick={() => ctx.setValue(value)}
      className={`fb-btn relative z-10 inline-flex h-7 cursor-pointer items-center justify-center px-2.5 text-xs font-medium whitespace-nowrap focus-visible:-outline-offset-2 ${className}`}
      style={{
        background: 'transparent',
        color: active
          ? 'var(--fb-tab-active-fg, var(--fb-on-surface))'
          : 'var(--fb-on-surface-variant)',
        border: '1px solid transparent',
        fontWeight: active ? 'var(--fb-weight-label, 600)' : 500,
      }}
    >
      {children}
    </button>
  );
}

export interface TabsContentProps {
  value: string;
  className?: string;
  children: ReactNode;
}

export function TabsContent({
  value,
  className = '',
  children,
}: TabsContentProps) {
  const ctx = useTabsContext();
  if (ctx.value !== value) return null;

  return (
    <div
      role="tabpanel"
      id={`${ctx.baseId}-panel-${value}`}
      aria-labelledby={`${ctx.baseId}-tab-${value}`}
      className={`fb-view-enter mt-3 ${className}`}
    >
      {children}
    </div>
  );
}
