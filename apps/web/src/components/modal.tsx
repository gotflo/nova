import { useLayoutEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function Modal({
  title,
  children,
  close,
  drawer = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  drawer?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  // Sélectionner du texte et relâcher la souris hors de la fenêtre ne la ferme pas.
  const outside = useRef(false);
  // Fermer avant le retrait du DOM : le navigateur rend alors le focus au bouton d'origine.
  useLayoutEffect(() => {
    const el = ref.current!;
    const trigger = document.activeElement;
    el.showModal();
    return () => {
      el.close();
      // Ce bouton a pu disparaître avec la ligne supprimée. Le contenu prend le relais.
      window.setTimeout(() => {
        if (document.activeElement !== document.body) return;
        if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus();
        if (document.activeElement === document.body) document.getElementById("main")?.focus();
      }, 0);
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-title"
      className={drawer ? "drawer" : undefined}
      onCancel={close}
      onPointerDown={(e) => {
        outside.current = e.target === ref.current;
      }}
      onClick={(e) => {
        if (e.target === ref.current && outside.current) close();
      }}
    >
      <div className="modal-inner">
        <div className="modal-head">
          <h2 id="modal-title">{title}</h2>
          <button className="circle" onClick={close} aria-label="Fermer">
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
