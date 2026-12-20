export const LABELS = ["nova", "ok-nova", "other", "noise"] as const;
export type WakeLabel = (typeof LABELS)[number];
export type Phrase = Extract<WakeLabel, "nova" | "ok-nova">;
export const WIDTH = 2_000; // Sortie de l'avant-dernière couche dense du modèle 18w.
const PROFILE_KEY = "nova:wake:18w-0.5:v1";
type Profile = { weights: number[]; bias: number[] };

function isVector(value: unknown, size: number): value is number[] {
  return Array.isArray(value) && value.length === size && value.every(Number.isFinite);
}

function isProfile(value: Partial<Profile> | null): value is Profile {
  return isVector(value?.weights, WIDTH * LABELS.length) && isVector(value?.bias, LABELS.length);
}

export function getProfile(): Profile | null {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? "null");
    return isProfile(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function saveProfile(profile: Profile | null) {
  if (!profile) return localStorage.removeItem(PROFILE_KEY);
  if (!isProfile(profile)) throw new Error("Le profil vocal est incomplet. Refais les prises.");
  localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
}

// Couche dense apprise sur cet appareil. La veille ne conserve aucun tenseur privé.
export function classify(input: Float32Array, profile: Profile, phrase?: Phrase): Phrase | null {
  const logits = profile.bias.slice();
  for (let i = 0; i < WIDTH; i++) {
    for (let j = 0; j < LABELS.length; j++) {
      logits[j] += input[i] * profile.weights[i * LABELS.length + j];
    }
  }
  const max = Math.max(...logits);
  const label = LABELS[logits.indexOf(max)];
  if (label !== "nova" && label !== "ok-nova") return null;
  if (phrase && phrase !== label) return null;
  const confidence = 1 / logits.reduce((sum, x) => sum + Math.exp(x - max), 0);
  return confidence >= 0.85 ? label : null;
}
