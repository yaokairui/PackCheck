export function nextImageIndex(index: number, count: number, direction: 'previous' | 'next'): number {
  if (count <= 0) return 0
  return direction === 'previous' ? Math.max(0, index - 1) : Math.min(count - 1, index + 1)
}

export function shouldHandleImageArrow(target: { tagName?: string; isContentEditable?: boolean } | null): boolean {
  return Boolean(target && !target.isContentEditable && !['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName ?? ''))
}
