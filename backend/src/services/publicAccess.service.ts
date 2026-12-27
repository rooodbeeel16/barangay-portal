/** Public lookups need the resident's last name as well as the sequential tracking ID. */
export function lastNameMatches(stored: unknown, given: unknown): boolean {
  if (typeof stored !== 'string' || typeof given !== 'string') return false;
  const normalize = (s: string) => s.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  return normalize(given) !== '' && normalize(stored) === normalize(given);
}
