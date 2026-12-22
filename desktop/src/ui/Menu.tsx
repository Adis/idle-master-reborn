import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Icon } from "./icons.tsx";

export interface MenuItem {
  label: string;
  icon?: Parameters<typeof Icon>[0]["name"];
  danger?: boolean;
  /** A link item opens this address. */
  href?: string;
  onSelect?: () => void;
}

/**
 * Menu button pattern: Enter, Space or Down opens it and focuses the first item, Up the
 * last; arrows, Home and End move; Escape and Tab close it and focus returns to the
 * button. Items are out of the Tab order (roving focus).
 */
export function MenuButton({
  label,
  items,
  separatorBefore,
  children,
}: {
  label: string;
  items: MenuItem[];
  /** Index of the item a separator goes before. */
  separatorBefore?: number;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const itemRefs = useRef<(HTMLElement | null)[]>([]);
  const menuId = useId();
  const labelId = useId();

  // The button's own text names it. Orca also needs the link to that text, or it names a
  // button in a table after the cell beside it. WebKitGTK misses links that come with the
  // button, so this one is made when the focus gets there.
  const linkLabel = () => buttonRef.current?.setAttribute("aria-labelledby", labelId);

  useEffect(() => {
    if (open) itemRefs.current[focusIndex]?.focus();
  }, [open, focusIndex]);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!buttonRef.current?.parentElement?.contains(target)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointer);
    return () => document.removeEventListener("pointerdown", onPointer);
  }, [open]);

  const openAt = (index: number) => {
    setFocusIndex(index);
    setOpen(true);
  };
  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const onButtonKey = (event: React.KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      openAt(0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      openAt(items.length - 1);
    }
  };

  const onMenuKey = (event: React.KeyboardEvent) => {
    const last = items.length - 1;
    const move = (index: number) => {
      event.preventDefault();
      setFocusIndex(index);
    };
    switch (event.key) {
      case "ArrowDown":
        return move(focusIndex === last ? 0 : focusIndex + 1);
      case "ArrowUp":
        return move(focusIndex === 0 ? last : focusIndex - 1);
      case "Home":
        return move(0);
      case "End":
        return move(last);
      case "Escape":
        event.preventDefault();
        return close(true);
      case "Tab":
        return close(false);
    }
  };

  const select = (item: MenuItem) => {
    close(true);
    item.onSelect?.();
  };

  return (
    <span className="menu-anchor">
      <button
        ref={buttonRef}
        type="button"
        className="icon-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => (open ? close(false) : openAt(0))}
        onFocus={linkLabel}
        onKeyDown={onButtonKey}
      >
        {children}
        {/* Text, not aria-label: WebKitGTK crashes when Orca reads a table cell without any. */}
        <span id={labelId} className="visually-hidden">
          {label}
        </span>
      </button>
      {open && (
        <div id={menuId} role="menu" aria-label={label} className="menu" onKeyDown={onMenuKey}>
          {items.map((item, i) => {
            const content = (
              <>
                {item.icon && <Icon name={item.icon} size={16} />}
                {item.label}
              </>
            );
            const ref = (el: HTMLElement | null) => {
              itemRefs.current[i] = el;
            };
            return (
              <div key={item.label} style={{ display: "contents" }}>
                {separatorBefore === i && <hr />}
                {item.href ? (
                  <a
                    ref={ref}
                    role="menuitem"
                    tabIndex={-1}
                    href={item.href}
                    target="_blank"
                    rel="noreferrer"
                    className={item.danger ? "danger" : undefined}
                    onClick={() => close(true)}
                  >
                    {content}
                  </a>
                ) : (
                  <button
                    ref={ref}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={item.danger ? "danger" : undefined}
                    onClick={() => select(item)}
                  >
                    {content}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </span>
  );
}
