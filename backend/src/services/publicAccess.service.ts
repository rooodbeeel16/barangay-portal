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
