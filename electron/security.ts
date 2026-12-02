export function isTrustedDocumentUrl(actual: string, expected: string): boolean {
  try {
    const current = new URL(actual);
    const resource = new URL(expected);
    current.hash = '';
    resource.hash = '';
    return current.protocol === 'file:' && current.href === resource.href;
  } catch { return false; }
}
