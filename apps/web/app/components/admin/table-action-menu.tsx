'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MoreHorizontal } from 'lucide-react';
import { useBahasa } from '../../lib/bahasa';

export interface ActionMenuItem {
  id?: string;
  key?: string;
  label: string;
  icon?: ReactNode;
  tone?: 'default' | 'danger' | 'warning' | 'success';
  disabled?: boolean;
  href?: string;
  onClick?: () => void;
  title?: string;
  hidden?: boolean;
  divider?: boolean;
}

export function TableActionMenu({
  items,
  label = 'Pilihan tindakan',
  ariaLabel,
  align = 'right',
  disabled = false,
}: {
  items: ActionMenuItem[];
  label?: string;
  ariaLabel?: string;
  align?: 'left' | 'right';
  disabled?: boolean;
}) {
  const { t } = useBahasa();
  const [open, setOpen] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const [flippedUp, setFlippedUp] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const effectiveLabel = t(ariaLabel || label);

  const visibleItems = items.filter((item) => !item.hidden);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button || typeof window === 'undefined') return;
    const rect = button.getBoundingClientRect();
    const estimatedHeight = menuRef.current?.offsetHeight || Math.min(visibleItems.length * 36 + 16, 280);
    const spaceBelow = window.innerHeight - rect.bottom;
    const spaceAbove = rect.top;
    const openUp = spaceBelow < estimatedHeight + 8 && spaceAbove > spaceBelow;
    setFlippedUp(openUp);
    setMenuStyle({
      ...(openUp
        ? { bottom: Math.max(8, window.innerHeight - rect.top + 4) }
        : { top: Math.max(8, rect.bottom + 4) }),
      ...(align === 'right'
        ? { right: Math.max(8, window.innerWidth - rect.right) }
        : { left: Math.max(8, rect.left) }),
    });
  }, [align, visibleItems.length]);

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return;

    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        (!menuRef.current || !menuRef.current.contains(target))
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    }

    function handleScroll(event: Event) {
      // Window scroll mengarah ke `window` (bukan Node) — hanya abaikan scroll internal menu itu sendiri.
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      setOpen(false);
    }

    function handleResize() {
      updatePosition();
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', handleResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', handleResize);
    };
  }, [open, updatePosition]);

  if (visibleItems.length === 0) return null;

  // Target sentuh minimal 44 x 44 px (T-15).
  const btnSizeClass = 'size-11 min-h-11';

  const menuElement = open ? (
    <div
      ref={menuRef}
      role="menu"
      aria-label={effectiveLabel}
      data-placement={flippedUp ? 'top' : 'bottom'}
      style={menuStyle}
      onClick={(e) => e.stopPropagation()}
      className="fixed z-[150] max-h-[min(22rem,calc(100dvh-1rem))] min-w-44 overflow-y-auto rounded-dd-lg border border-dd-line bg-white p-1.5 shadow-dd-float"
    >
      {visibleItems.map((item) => {
        const toneClasses =
          item.tone === 'danger'
            ? 'text-dd-danger hover:bg-dd-danger-soft focus:bg-dd-danger-soft'
            : item.tone === 'warning'
              ? 'text-dd-warning hover:bg-dd-warning-soft focus:bg-dd-warning-soft'
              : item.tone === 'success'
                ? 'text-dd-forest hover:bg-dd-surface-muted focus:bg-dd-surface-muted'
                : 'text-dd-ink hover:bg-dd-surface-muted focus:bg-dd-surface-muted';

        const baseItemClasses = `flex w-full items-center gap-2 rounded-dd-md px-3 py-2 text-left text-xs font-semibold no-underline transition disabled:pointer-events-none disabled:opacity-40 ${toneClasses}`;

        const itemKey = item.id ?? item.key ?? item.label;

        return (
          <div key={itemKey}>
            {item.divider && <div className="my-1 border-t border-dd-line/60" />}
            {item.href ? (
              <Link
                role="menuitem"
                href={item.href}
                title={item.title}
                className={baseItemClasses}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {item.icon && <span className="size-4 shrink-0 text-current">{item.icon}</span>}
                <span className="truncate">{t(item.label)}</span>
              </Link>
            ) : (
              <button
                type="button"
                role="menuitem"
                disabled={item.disabled}
                title={item.title}
                className={baseItemClasses}
                onClick={() => {
                  setOpen(false);
                  item.onClick?.();
                }}
              >
                {item.icon && <span className="size-4 shrink-0 text-current">{item.icon}</span>}
                <span className="truncate">{t(item.label)}</span>
              </button>
            )}
          </div>
        );
      })}
    </div>
  ) : null;

  return (
    <div
      ref={containerRef}
      className="relative inline-block text-left"
      onClick={(e) => e.stopPropagation()}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={effectiveLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
        className={`grid ${btnSizeClass} cursor-pointer place-items-center rounded-dd-md border border-dd-line bg-white text-dd-muted transition hover:border-dd-forest/40 hover:bg-dd-surface-muted hover:text-dd-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-dd-forest disabled:cursor-not-allowed disabled:opacity-50 disabled:pointer-events-none`}
      >
        <MoreHorizontal className="size-4" aria-hidden="true" />
      </button>

      {menuElement && typeof document !== 'undefined' ? createPortal(menuElement, document.body) : menuElement}
    </div>
  );
}
