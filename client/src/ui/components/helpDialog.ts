import { el } from '../dom.ts';
import { icons } from '../icons.ts';

export interface HelpDialogController {
  readonly element: HTMLDialogElement;
  readonly open: () => void;
  readonly close: () => void;
}

interface HelpStep {
  readonly num: string;
  readonly title: string;
  readonly desc: string;
}

const HELP_STEPS: ReadonlyArray<HelpStep> = [
  {
    num: '01',
    title: 'Pilih file di tab Kirim',
    desc: 'Tarik satu file ke area folder atau tekan Pilih file. File kosong (0 B) juga didukung. Belum ada data yang diunggah ke server.',
  },
  {
    num: '02',
    title: 'Buat ruang & bagikan kode',
    desc: 'Tekan Buat ruang untuk mendapatkan kode 6 digit dan kode QR. Minta perangkat tujuan memindai QR atau memasukkan kode di tab Terima.',
  },
  {
    num: '03',
    title: 'Cocokkan kode verifikasi DTLS',
    desc: 'Setelah tersambung langsung, bandingkan kode verifikasi 8 digit di kedua layar atau lewat panggilan tepercaya sebelum menekan Kode cocok, lanjut.',
  },
  {
    num: '04',
    title: 'Setujui & simpan file',
    desc: 'Penerima memeriksa nama, ukuran, dan klaim tipe file lalu menekan Terima atau Tolak. Setelah 100%, tekan Simpan File.',
  },
];

/**
 * Dialog bantuan retro desktop ("Cara Pakai.txt") menggunakan elemen `<dialog>`
 * semantik agar mendukung navigasi keyboard, tombol Escape, dan pengelolaan fokus.
 */
export function createHelpDialog(): HelpDialogController {
  const close = (): void => {
    if (typeof dialog.close === 'function' && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute('open');
    }
  };

  const closeBtn = el(
    'button',
    {
      className:
        'inline-flex h-8 w-8 items-center justify-center border-2 border-line bg-surface text-ink shadow-[2px_2px_0_var(--shadow-color)] hover:bg-[#F87575] hover:text-[#171B4B] active:translate-x-[2px] active:translate-y-[2px] active:shadow-none',
      attrs: {
        type: 'button',
        'aria-label': 'Tutup dialog Cara pakai',
      },
      on: { click: close },
    },
    icons.close('w-3.5 h-3.5'),
  );

  const titleBar = el(
    'div',
    { className: 'pixel-titlebar' },
    el(
      'div',
      { className: 'flex items-center gap-2' },
      icons.helpQuestion('w-4 h-4'),
      el('span', {
        className: 'font-pixel text-[12px] tracking-wide',
        text: 'CaraPakai.txt',
      }),
    ),
    closeBtn,
  );

  const body = el(
    'div',
    { className: 'pixel-dialog-body space-y-4' },
    el(
      'div',
      { className: 'space-y-1' },
      el('h2', {
        className: 'font-display text-2xl font-bold text-ink',
        text: 'Cara mengirim file di BeamP2P',
      }),
      el('p', {
        className: 'text-xs leading-relaxed text-ink-muted',
        text: 'BeamP2P menghubungkan dua browser secara langsung melalui WebRTC DataChannel terenkripsi (DTLS). Server hanya membantu mempertemukan kedua perangkat.',
      }),
    ),
    el(
      'ol',
      { className: 'space-y-2.5' },
      ...HELP_STEPS.map((step) =>
        el(
          'li',
          { className: 'pixel-card flex items-start gap-3 p-3' },
          el('span', {
            className:
              'font-pixel inline-flex shrink-0 items-center justify-center border-2 border-line bg-butter px-2 py-1 text-[11px] font-bold text-navy',
            text: step.num,
          }),
          el(
            'div',
            { className: 'min-w-0 space-y-0.5' },
            el('p', {
              className: 'font-display text-base font-bold text-ink',
              text: step.title,
            }),
            el('p', {
              className: 'text-xs leading-relaxed text-ink-muted',
              text: step.desc,
            }),
          ),
        ),
      ),
    ),
    el(
      'div',
      {
        className:
          'border-2 border-line bg-warning-soft px-3 py-2.5 text-xs leading-relaxed text-warning',
      },
      el('p', {
        className: 'font-bold',
        text: 'Catatan jaringan & keamanan',
      }),
      el('p', {
        className: 'mt-0.5',
        text: 'Biarkan tab tetap aktif selama transfer. Jika koneksi gagal karena NAT/firewall ketat, coba gunakan Wi-Fi yang sama. Hanya terima file dari pengirim yang kamu kenal.',
      }),
    ),
    el(
      'div',
      { className: 'flex justify-end pt-1' },
      el(
        'button',
        {
          className: 'pixel-btn pixel-btn-primary text-sm',
          attrs: { type: 'button' },
          on: { click: close },
        },
        el('span', { text: 'Mengerti' }),
      ),
    ),
  );

  const dialog = el(
    'dialog',
    {
      className: 'pixel-dialog',
      attrs: {
        'aria-label': 'Panduan Cara pakai BeamP2P',
      },
      on: {
        click: (event) => {
          if (event.target === dialog) {
            close();
          }
        },
      },
    },
    titleBar,
    body,
  ) as HTMLDialogElement;

  const open = (): void => {
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else {
      dialog.setAttribute('open', '');
    }
    closeBtn.focus();
  };

  return { element: dialog, open, close };
}
