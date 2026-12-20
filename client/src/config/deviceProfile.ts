import { MAX_RECEIVER_DESKTOP_BYTES, MAX_RECEIVER_MOBILE_BYTES } from './protocol.ts';

export type DeviceKind = 'desktop' | 'mobile';

export interface DeviceProfile {
  readonly kind: DeviceKind;
  readonly label: string;
  readonly defaultMaxBytes: number;
  readonly limitOptions: ReadonlyArray<{
    readonly label: string;
    readonly bytes: number;
  }>;
}

/**
 * Deteksi profil awal sesuai PRD bagian 3.1:
 * - Desktop hanya untuk platform desktop yang umum.
 * - iPadOS mode desktop diperlakukan sebagai mobile melalui kemampuan sentuh & identitas platform.
 * - Perangkat yang belum terklasifikasi menggunakan batas aman 64 MiB.
 */
export function detectDeviceProfile(): DeviceProfile {
  const nav = navigator as Navigator & {
    userAgentData?: { mobile?: boolean; platform?: string };
  };

  const ua = nav.userAgent ?? '';
  const platform = nav.userAgentData?.platform ?? nav.platform ?? '';
  const maxTouchPoints = nav.maxTouchPoints ?? 0;

  const isExplicitMobile =
    nav.userAgentData?.mobile === true ||
    /Android|iPhone|iPod|IEMobile|Opera Mini/i.test(ua);

  const isIPad =
    /iPad/i.test(ua) ||
    (/Macintosh/i.test(ua) && maxTouchPoints > 1) ||
    (platform === 'MacIntel' && maxTouchPoints > 1);

  const isKnownDesktop =
    !isExplicitMobile &&
    !isIPad &&
    /(Windows|Macintosh|Mac OS X|Linux|CrOS)/i.test(ua) &&
    platform.length > 0;

  const kind: DeviceKind = isKnownDesktop ? 'desktop' : 'mobile';

  const limitOptions =
    kind === 'desktop'
      ? [
          { label: '512 MiB (Desktop)', bytes: MAX_RECEIVER_DESKTOP_BYTES },
          { label: '64 MiB (Mode hemat)', bytes: MAX_RECEIVER_MOBILE_BYTES },
        ]
      : [
          { label: '64 MiB (Mobile)', bytes: MAX_RECEIVER_MOBILE_BYTES },
          { label: '16 MiB (Sangat hemat)', bytes: 16 * 1024 * 1024 },
        ];

  return {
    kind,
    label: kind === 'desktop' ? 'Desktop' : 'Mobile',
    defaultMaxBytes:
      kind === 'desktop' ? MAX_RECEIVER_DESKTOP_BYTES : MAX_RECEIVER_MOBILE_BYTES,
    limitOptions,
  };
}
