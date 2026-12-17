/**
 * Oyunun sürümü ve aşaması: ana menünün alt satırı ve yardım penceresinin başlığı buradan okur.
 * `package.json`'daki "version" ile aynı tutulur; 0.N sürümü N. aşamadır (`tests/release.test.ts`).
 */
export const RELEASE = { phase: 4, version: "0.4" } as const;
