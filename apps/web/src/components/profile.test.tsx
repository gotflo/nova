// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, fireEvent } from "@testing-library/react";
import { Profile } from "./profile";
afterEach(cleanup);
it("la collecte exige un accord et l’apprentissage exige toutes les prises", () => {
  render(<Profile ready={false} onChange={vi.fn()} onActivate={vi.fn()} />);
  const samples = screen.getAllByRole("button", { name: /Enregistrer/ }) as HTMLButtonElement[];
  const consent = screen.getByRole("checkbox");
  expect(samples.every((x) => x.disabled)).toBe(true);
  fireEvent.click(consent);
  expect(samples.every((x) => !x.disabled)).toBe(true);
  expect((screen.getByRole("button", { name: /Entraîner/ }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(consent);
  expect(samples.every((x) => x.disabled)).toBe(true);
});
