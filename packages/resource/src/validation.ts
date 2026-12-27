const unsafeKeys = new Set(['__proto__', 'prototype', 'constructor'])

export function assertResourceKey(key: string): void {
  if (typeof key !== 'string' || !key || key.startsWith('$') || key.startsWith('_') || unsafeKeys.has(key)) {
    throw new TypeError(`Invalid resource property or mapping name: '${key}'`)
  }
}
