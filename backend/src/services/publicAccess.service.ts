/** "Juan Dela Cruz" becomes "J••• D••• C•••": the owner recognises it, a stranger learns little. */
export function maskedName(resident: ResidentName): string {
  return [resident.firstName, resident.lastName, resident.suffix]
    .filter((part): part is string => typeof part === 'string')
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .map(word => word[0] + '•'.repeat(Math.max(word.length - 1, 0)))
    .join(' ');
}

interface ResidentName {
  firstName?: unknown;
  middleName?: unknown;
  lastName?: unknown;
  suffix?: unknown;
}

/**
 * Public lookups need the resident's name as well as the sequential tracking ID.
 * The last name alone or the full name is accepted.
 */
export function residentNameMatches(resident: ResidentName, given: unknown): boolean {
  const { firstName, middleName, lastName, suffix } = resident;
  if (typeof lastName !== 'string' || typeof given !== 'string') return false;
  const normalize = (...parts: unknown[]) =>
    parts.filter(Boolean).join(' ').normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase();
  const typed = normalize(given);
  const accepted = [
    normalize(lastName),
    normalize(firstName, lastName),
    normalize(firstName, lastName, suffix),
    normalize(firstName, middleName, lastName),
    normalize(firstName, middleName, lastName, suffix),
  ];
  return typed !== '' && accepted.includes(typed);
}
