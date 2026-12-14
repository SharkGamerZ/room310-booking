/** Developer details in the character editor (size counters, "Copy as repo file", pixel size) show only with `?dev=1`. */
export function devMode(search: string = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).has('dev');
}
