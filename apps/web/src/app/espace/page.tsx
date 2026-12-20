"use client";

import { useEffect, useState } from "react";
import { Access } from "@/components/space/access";
import { Workspace } from "@/components/space/workspace";
import { useSession } from "@/components/space/use-session";
import styles from "@/components/space/space.module.css";

export default function SpacePage() {
  const session = useSession();
  const { state } = session;
  const [theme, setTheme] = useState("light");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        if (localStorage.getItem("nova-theme") === "dark") setTheme("dark");
      } catch {
        /* Le stockage des préférences est facultatif. */
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className={state.view === "space" ? "app" : "app " + styles.welcome} data-theme={theme}>
      {state.view === "space" ? (
        <Workspace key={state.space.profile.user_id} space={state.space} signOut={session.signOut} />
      ) : (
        <Access {...session} />
      )}
    </div>
  );
}
