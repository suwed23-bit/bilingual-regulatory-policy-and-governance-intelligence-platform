import { z } from "zod";
import { preferencesSchema } from "../../../packages/contracts/src/index.js";

export const shortcut = z.enum([
  "home",
  "translator",
  "library",
  "assistant",
  "more",
  "settings",
  "account",
  "corpus",
]);
export const preferences = preferencesSchema.extend({
  version: z.literal(1),
  collapsed: z.boolean(),
  landing: z.enum(["/", "/library", "/translator"]),
  density: z.enum(["comfortable", "compact"]),
  largeText: z.boolean(),
  reduceMotion: z.boolean(),
  shortcuts: z
    .array(shortcut)
    .min(3)
    .max(5)
    .refine((items) => new Set(items).size === items.length),
});
export type Settings = z.infer<typeof preferences>;
export const defaults: Settings = {
  version: 1,
  locale: "en",
  theme: "system",
  collapsed: false,
  landing: "/",
  density: "comfortable",
  largeText: false,
  reduceMotion: false,
  shortcuts: ["home", "translator", "library", "assistant", "more"],
};
export const storageKey = "policybridge.preferences";
export function readPreferences(): Settings {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return (
      preferences.safeParse(stored).data ?? {
        ...defaults,
        ...preferencesSchema.safeParse(stored).data,
      }
    );
  } catch {
    return defaults;
  }
}
