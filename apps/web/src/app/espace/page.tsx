"use client";

import { useEffect } from "react";
import { Access } from "@/components/space/access";
import { LocalWorkspace } from "@/components/space/local-workspace";
import { useSession } from "@/components/space/use-session";
import { DemoWorkspace } from "@/components/space/workspace";
import { saveTheme, useDark } from "@/components/theme";

export default function SpacePage() {
  const session = useSession();
  const { state } = session;
  const here = useDark();
  const profile = state.view === "space" ? state.space.profile : undefined;
  const preference = profile?.theme ?? "system";
  const dark = preference === "system" ? here : preference === "dark";
  const theme = dark ? "dark" : "light";

  // L'écran de connexion et l'accueil reprennent le thème choisi dans l'espace.
  useEffect(() => {
    if (preference !== "system") saveTheme(preference === "dark");
  }, [preference]);

  if (state.view !== "space") return <Access {...session} theme={theme} />;

  const { space } = state;
  const { is_demo, user_id } = space.profile;
  if (is_demo)
    return <DemoWorkspace key={user_id} space={space} theme={theme} signOut={session.signOut} />;
  return (
    <LocalWorkspace
      key={user_id}
      space={space}
      dark={dark}
      signOut={session.signOut}
      refresh={session.check}
    />
  );
}
