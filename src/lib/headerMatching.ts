import { patternToRegex } from './rules';

// Intersection of two '*' glob languages. The product walk is bounded by
// (a.length + 1) * (b.length + 1), including patterns with many wildcards.
function globsOverlap(a: string, b: string): boolean {
  if (a === b || a === '*' || b === '*') return true;
  const width = b.length + 1;
  const seen = new Uint8Array((a.length + 1) * width);
  const pending = [0];
  seen[0] = 1;
  const visit = (i: number, j: number) => {
    const index = i * width + j;
    if (!seen[index]) { seen[index] = 1; pending.push(index); }
  };
  while (pending.length) {
    const index = pending.pop()!;
    const i = Math.floor(index / width), j = index % width;
    if (i === a.length && j === b.length) return true;
    if (a[i] === '*') visit(i + 1, j);
    if (b[j] === '*') visit(i, j + 1);
    if (i < a.length && j < b.length && (a[i] === '*' || b[j] === '*' || a[i] === b[j])) {
      visit(a[i] === '*' ? i : i + 1, b[j] === '*' ? j : j + 1);
    }
  }
  return false;
}

function parts(pattern: string) {
  patternToRegex(pattern);
  const [, scheme, authority, path = '/', query = ''] = /^(\*|https?):\/\/([^/?]+)(\/[^?]*)?(\?.*)?$/.exec(pattern)!;
  const [host, port] = authority.toLowerCase().split(':');
  return { scheme, host, port, path: path + query };
}

function hostsOverlap(a: string, b: string): boolean {
  if (a === '*' || b === '*' || a === b) return true;
  const baseA = a.startsWith('*.') ? a.slice(2) : a;
  const baseB = b.startsWith('*.') ? b.slice(2) : b;
  return (a.startsWith('*.') && (baseB === baseA || baseB.endsWith(`.${baseA}`)))
    || (b.startsWith('*.') && (baseA === baseB || baseA.endsWith(`.${baseB}`)));
}

/** Uses the same URL grammar and port/path semantics as the DNR compiler. */
export function headerPatternsOverlap(first: string, second: string): boolean {
  const a = parts(first.trim()), b = parts(second.trim());
  return (a.scheme === '*' || b.scheme === '*' || a.scheme === b.scheme)
    && (!a.port || !b.port || a.port === b.port)
    && hostsOverlap(a.host, b.host) && globsOverlap(a.path, b.path);
}
