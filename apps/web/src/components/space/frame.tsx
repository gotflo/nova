import Link from "next/link";
import { House, LogOut, Menu } from "lucide-react";
import type { Section } from "@nova/contracts";
import { sectionIcons } from "@/components/icons";
import { titles } from "@/demo/commands";

/** La rubrique vit dans l'adresse, pour que le bouton Retour et l'actualisation la retrouvent. */
export function viewFrom<T extends Section>(allowed: readonly T[]): T {
  const value = new URLSearchParams(window.location.search).get("vue");
  return allowed.find((section) => section === value) ?? allowed[0];
}
export function pushView(view: Section) {
  window.history.pushState(null, "", "?vue=" + view);
}

export function SpaceNav<T extends Section>({
  sections,
  view,
  show,
  signOut,
}: {
  sections: readonly T[];
  view: T;
  show: (view: T) => void;
  signOut: () => void;
}) {
  return (
    <>
      <nav aria-label="Rubriques de mon espace">
        {sections.map((section) => {
          const Icon: (typeof sectionIcons)[Section] = sectionIcons[section];
          return (
            <button
              key={section}
              aria-current={section === view ? "page" : undefined}
              onClick={() => show(section)}
            >
              <Icon />
              {titles[section]}
            </button>
          );
        })}
      </nav>
      <nav className="tools" aria-label="NOVA">
        <Link href="/" prefetch={false}>
          <House size={21} />
          Découvrir NOVA
        </Link>
      </nav>
      <div className="side-end">
        <button className="install" onClick={signOut}>
          <LogOut size={18} />
          Se déconnecter
        </button>
      </div>
    </>
  );
}

export function MenuButton({ open }: { open: () => void }) {
  return (
    <button className="circle" onClick={open} aria-label="Menu">
      <Menu size={22} />
    </button>
  );
}
