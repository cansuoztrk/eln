import { createContext, useContext } from "react";

/**
 * Telefonda ayrıntı paneli alttan açılır ve haritanın yarısını örter; açıkken lejant gizlenir.
 * Haritada bir şey gösteren düğmeler (hizmet erişimi, trafik katmanı) paneli başlığına kadar
 * küçültür: harita ve lejant görünür, panel tutamaçla yeniden açılır. Değeri `DetailsPanel` verir.
 */
export const SheetCollapse = createContext<() => void>(() => undefined);

/** Telefon genişliğinde (≤ 760 px, CSS ile aynı sınır) ayrıntı panelini küçültür; geniş ekranda bir şey yapmaz. */
export function useRevealMap(): () => void {
  const collapse = useContext(SheetCollapse);
  return () => {
    if (matchMedia("(max-width: 760px)").matches) collapse();
  };
}
