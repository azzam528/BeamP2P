export type CopyResult = 'copied' | 'selected';

/**
 * Menyalin teks ke clipboard dengan fallback seleksi teks (PRD FR-13)
 * agar tetap berguna pada browser yang membatasi Clipboard API.
 */
export async function copyWithFallback(
  text: string,
  fallbackTarget?: HTMLElement | null,
): Promise<CopyResult> {
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      // Lanjut ke fallback seleksi teks di bawah.
    }
  }

  if (fallbackTarget) {
    const selection = window.getSelection();
    if (selection) {
      const range = document.createRange();
      range.selectNodeContents(fallbackTarget);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  return 'selected';
}
