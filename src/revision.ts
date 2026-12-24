// Never expose arbitrary environment strings, branch names, commit messages or paths.
export function shortRevision(value: unknown): string | null {
  return typeof value === 'string' && /^[a-f\d]{40}$/i.test(value)
    ? value.slice(0, 7).toLowerCase()
    : null;
}
