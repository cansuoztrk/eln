import { useEffect, useRef, type ReactNode } from "react";
import { closeDialog, type DialogId } from "../../store/ui";
import { Icon } from "./icons";

/**
 * Pencere kabuğu: başlık, kapatma düğmesi, arka plana tıklayınca kapanma.
 * Açılınca ilk etkileşimli öğeye odaklanır; Esc yığındaki en üst pencereyi kapatır.
 */
export function Dialog({
  id,
  title,
  eyebrow,
  children,
  wide = false,
  onClose,
  footer,
}: {
  id: DialogId;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  wide?: boolean;
  onClose?: () => void;
  footer?: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const close = onClose ?? (() => closeDialog(id));
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector<HTMLElement>("[data-autofocus], input, button:not(.dialog-close), select");
    first?.focus({ preventScroll: true });
  }, []);
  return (
    <div className="dialog-backdrop" onPointerDown={(e) => e.target === e.currentTarget && close()}>
      <div ref={ref} className={`dialog${wide ? " dialog-wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={`dlg-${id}`}>
        <header className="dialog-head">
          <div>
            {eyebrow && (
              <div className="eyebrow" lang="en">
                {eyebrow}
              </div>
            )}
            <h2 id={`dlg-${id}`}>{title}</h2>
          </div>
          <button type="button" className="icon-btn dialog-close" onClick={close} aria-label="Kapat" title="Kapat (Esc)">
            <Icon name="close" />
          </button>
        </header>
        <div className="dialog-body">{children}</div>
        {footer && <footer className="dialog-foot">{footer}</footer>}
      </div>
    </div>
  );
}
