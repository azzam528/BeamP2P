import { renderPixelSprite, svgEl } from './sprite.ts';

export type ComputerMood =
  | 'idle'
  | 'waiting'
  | 'connecting'
  | 'handshaking'
  | 'waiting_approval'
  | 'transferring'
  | 'completed'
  | 'error'
  | 'cancelled';

/* ==========================================================================
   Original Brand Logo — Winged Pixel Envelope
   ========================================================================== */
const WINGED_ENVELOPE_CLEAN_ROWS = [
  'KKKKK..........KKKKK',
  'KWWWK..KKKKKK..KWWWK',
  'KWWWK.KCCCCCCK.KWWWK',
  '.KWWKKYKKYYKKYKKWWK.',
  '..KWKYYYKKKKYYYKWWK.',
  '...KKYYKYYYYKYYKKK..',
  '....KYYYYYYYYYYK....',
  '....KOOOOOOOOOOK....',
  '.....KKKKKKKKKK.....',
];

const WINGED_ENVELOPE_PALETTE = {
  K: '#171B4B',
  W: '#FFFFFF',
  C: '#FFF4D6',
  Y: '#FFD54A',
  O: '#F4A261',
};

export function createWingedEnvelopeLogo(className = 'w-11 h-5 pixel-art'): SVGElement {
  return renderPixelSprite(WINGED_ENVELOPE_CLEAN_ROWS, WINGED_ENVELOPE_PALETTE, {
    className,
  });
}

/* ==========================================================================
   Original Interactive Pixel Folder (Idle Dropzone Hero)
   ========================================================================== */
const FOLDER_CLOSED_ROWS = [
  '.......KKKKKKKKKKK........',
  '......KWWWWWWWWWWKK.......',
  '......KWWBBBBBBWWWK.......',
  '......KWWWWWWWWWWWK..S....',
  '..KKKKKWWBBBBBBWWWK.SSS...',
  '.KLLLLKWWWWWWWWWWWK..S....',
  'KLLLLLKKKKWWWWWWKKKKKKKK..',
  'KYYYYYYYYKKKKKKKKYYYYYYYK.',
  'KYYYYYYYYYYYYYYYYYYYYYYYK.',
  'KYYYYYKYYYYYYYYYKYYYYYYYK.',
  'KYYYYYYYYYYYYYYYYYYYYYYYK.',
  'KYYPPYYYKYYYYYYKYYPPYYYYK.',
  'KYYYYYYYYKKKKKKYYYYYYYYYK.',
  'KOOOOOOOOOOOOOOOOOOOOOOOK.',
  'KOOOOOOOOOOOOOOOOOOOOOOOK.',
  '.KKKKKKKKKKKKKKKKKKKKKKK..',
];

const FOLDER_OPEN_ROWS = [
  '.......KKKKKKKKKKK........',
  '.S....KWWWWWWWWWWKK...S...',
  'SSS...KWWBBBBBBWWWK..SSS..',
  '.S....KWWWWWWWWWWWK...S...',
  '......KWWBBBBBBWWWK.......',
  '.KKKKKKKKWWWWWWWWWWKKKK...',
  'KLLLLLLLLWWWWWWWWWWLLLLK..',
  'KYYYYYYYYYYYYYYYYYYYYYYKK.',
  'KYYYYYYYYYYYYYYYYYYYYYYYYK',
  'KYYYYKYYYYYYYYYYYYKYYYYYYK',
  'KYYYYYYYYYYYYYYYYYYYYYYYYK',
  'KYYPPYYKYYYYYYYYKYYPPYYYYK',
  'KYYYYYYYKKKKKKKKYYYYYYYYYK',
  'KOOOOOOOOOOOOOOOOOOOOOOOOK',
  'KOOOOOOOOOOOOOOOOOOOOOOOK.',
  '.KKKKKKKKKKKKKKKKKKKKKKK..',
];

const FOLDER_PALETTE = {
  K: '#171B4B',
  W: '#FFFFFF',
  B: '#C7D6FA',
  L: '#FFE888',
  Y: '#FFD54A',
  O: '#F4A261',
  P: '#F87575',
  S: '#FFD54A',
};

export function createPixelFolderSprite(
  variant: 'closed' | 'open' = 'closed',
  className = 'w-28 h-[72px] pixel-art',
): SVGElement {
  return renderPixelSprite(
    variant === 'open' ? FOLDER_OPEN_ROWS : FOLDER_CLOSED_ROWS,
    FOLDER_PALETTE,
    { className },
  );
}

/* ==========================================================================
   Original Pixel Clouds (3 distinct fluffy silhouettes)
   ========================================================================== */
const CLOUD_LARGE_ROWS = [
  '...........CCCCCC...........',
  '.........CCWWWWWWCC.........',
  '........CWWWWWWWWWWC........',
  '....CCCCWWWWWWWWWWWWCCC.....',
  '...CWWWWWWWWWWWWWWWWWWWC....',
  '.CCWWWWWWWWWWWWWWWWWWWWWCC..',
  'CWWWWWWWWWWWWWWWWWWWWWWWWWC.',
  'CWWWWWWWWWWWWWWWWWWWWWWWWWWC',
  'CSSSSSSSSSSSSSSSSSSSSSSSSSSC',
  '.CCCCCCCCCCCCCCCCCCCCCCCCCC.',
];

const CLOUD_MED_ROWS = [
  '........CCCCCCC.......',
  '......CCWWWWWWWCC.....',
  '...CCCWWWWWWWWWWWCC...',
  '..CWWWWWWWWWWWWWWWWC..',
  '.CWWWWWWWWWWWWWWWWWWC.',
  'CWWWWWWWWWWWWWWWWWWWWC',
  'CSSSSSSSSSSSSSSSSSSSSC',
  '.CCCCCCCCCCCCCCCCCCCC.',
];

const CLOUD_SMALL_ROWS = [
  '.....CCCCCC.....',
  '...CCWWWWWWCC...',
  '.CCWWWWWWWWWWC..',
  'CWWWWWWWWWWWWWWC',
  'CSSSSSSSSSSSSSSC',
];

export function createPixelCloud(
  variant: 'large' | 'med' | 'small' = 'large',
): SVGElement {
  const palette = {
    C: 'var(--cloud-fill)',
    W: 'var(--cloud-fill)',
    S: 'var(--cloud-shade)',
  };
  const rows =
    variant === 'large'
      ? CLOUD_LARGE_ROWS
      : variant === 'med'
        ? CLOUD_MED_ROWS
        : CLOUD_SMALL_ROWS;
  return renderPixelSprite(rows, palette, { className: 'w-full h-auto pixel-art' });
}

/* ==========================================================================
   Original Pixel Pine Trees
   ========================================================================== */
const PINE_ROWS = [
  '.......LL.......',
  '......LLMM......',
  '.....LLMMMM.....',
  '....LLMMMMDD....',
  '......MMMM......',
  '.....LLMMMM.....',
  '....LLMMMMDD....',
  '...LLMMMMMMDD...',
  '..LLMMMMMMDDDD..',
  '.....LLMMMM.....',
  '....LLMMMMDD....',
  '...LLMMMMMMDD...',
  '..LLMMMMMMDDDD..',
  '.LLMMMMMMMDDDDD.',
  '....LLMMMMDD....',
  '...LLMMMMMMDD...',
  '..LLMMMMMMDDDD..',
  '.LLMMMMMMMDDDDD.',
  'LLMMMMMMMMDDDDDD',
  '......TTTT......',
  '......TTTT......',
  '......TTTT......',
];

export function createPixelPine(): SVGElement {
  return renderPixelSprite(
    PINE_ROWS,
    {
      L: 'var(--tree-light)',
      M: 'var(--tree-mid)',
      D: 'var(--tree-dark)',
      T: 'var(--dirt-dark)',
    },
    { className: 'w-full h-auto pixel-art' },
  );
}

/* ==========================================================================
   Original Pixel Flowers & Stars
   ========================================================================== */
export function createPixelFlower(color: 'yellow' | 'pink' | 'cream'): SVGElement {
  const petal =
    color === 'yellow' ? '#FFD54A' : color === 'pink' ? '#F87575' : '#FFF4D6';
  const center = color === 'yellow' ? '#F4A261' : '#FFD54A';
  return renderPixelSprite(
    [
      '..P..',
      '.PCP.',
      '..P..',
      '..G..',
      '.GGG.',
    ],
    { P: petal, C: center, G: 'var(--grass-shadow)' },
    { className: 'w-full h-full pixel-art' },
  );
}

export function createPixelStar(className = 'w-full h-full pixel-art'): SVGElement {
  return renderPixelSprite(
    [
      '....K....',
      '...KYK...',
      '..KYYYK..',
      'KKYYYYYKK',
      'KYYYYYYYK',
      '.KYYYYYK.',
      '..KOOOK..',
      '.KO.K.OK.',
      '.K.....K.',
    ],
    { K: '#171B4B', Y: '#FFD54A', O: '#F4A261' },
    { className },
  );
}

export function createPixelMoon(): SVGElement {
  return renderPixelSprite(
    [
      '....KKKK....',
      '..KKYYYYKK..',
      '.KYYYYYYOOK.',
      '.KYYYYYYYOK.',
      'KYYYYYYYYOOK',
      'KYYYYYOYYOOK',
      'KYYYYYYYYOOK',
      '.KYYYYYYYOK.',
      '.KYYOYYYYOK.',
      '..KKYYYYKK..',
      '....KKKK....',
    ],
    { K: '#2A3370', Y: '#FFF4D6', O: '#FFD54A' },
    { className: 'w-full h-full pixel-art' },
  );
}

export function createPixelPacket(className = 'w-full h-full pixel-art'): SVGElement {
  return renderPixelSprite(
    [
      'KKKKKKKKKK',
      'KWWWWWWWWK',
      'KWBBBBBBWK',
      'KWWWWWWWWK',
      'KYYBBBBYYK',
      'KYYYYYYYYK',
      'KKKKKKKKKK',
    ],
    { K: '#171B4B', W: '#FFFFFF', B: '#6778E8', Y: '#FFD54A' },
    { className },
  );
}

/* ==========================================================================
   Original Retro CRT Computer with Expressive Faces
   ========================================================================== */
const CRT_BASE_ROWS = [
  '..KKKKKKKKKKKKKKKKK..',
  '.KCCCCCCCCCCCCCCCCC..',
  'KCCWWWWWWWWWWWWWWCCK.',
  'KCWKKKKKKKKKKKKKKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKSSSSSSSSSSSSKWCK.',
  'KCWKKKKKKKKKKKKKKWCK.',
  'KCCCCCCCCCCCCCCCCCGG.',
  'KCCDDDCCKKKKKKKCCDGG.',
  'KCCDDDCCDDDDDDDCCDGG.',
  '.KKKKKKKKKKKKKKKKKK..',
  '...KKKKKKKKKKKKKKK...',
  '..KCCCCCCCCCCCCCCCK..',
  '.KCCKKKKKKKKKKKKKCCK.',
  'KCCDDDDDDDDDDDDDDDCCK',
  '.KKKKKKKKKKKKKKKKKKK.',
];

const CRT_FACES: Record<ComputerMood, ReadonlyArray<string>> = {
  idle: [
    '............',
    '..FF....FF..',
    '..FF....FF..',
    '............',
    '...F....F...',
    '....FFFF....',
  ],
  waiting: [
    '............',
    '..FF....FF..',
    '..FF....FF..',
    '............',
    '....FFFF....',
    '............',
  ],
  connecting: [
    '............',
    '.FF......FF.',
    '.FF.F..F.FF.',
    '............',
    '...F.FF.F...',
    '............',
  ],
  handshaking: [
    '............',
    '..FF....FF..',
    '..FF....FF..',
    '.PP......PP.',
    '...F....F...',
    '....FFFF....',
  ],
  waiting_approval: [
    '............',
    '..FF....FF..',
    '..FF....FF..',
    '............',
    '....FF......',
    '.....FF.....',
  ],
  transferring: [
    '............',
    '.F.F....F.F.',
    'F...F..F...F',
    '............',
    '...FFFFFF...',
    '....FFFF....',
  ],
  completed: [
    '............',
    '.F.F....F.F.',
    'F...F..F...F',
    '.PP......PP.',
    '...F....F...',
    '....FFFF....',
  ],
  error: [
    '............',
    '.F.F....F.F.',
    '..F......F..',
    '.F.F....F.F.',
    '....FFFF....',
    '...F....F...',
  ],
  cancelled: [
    '............',
    '..FF....FF..',
    '............',
    '............',
    '...FFFFFF...',
    '............',
  ],
};

export function createCrtComputerSprite(
  mood: ComputerMood,
  options?: {
    className?: string;
    facing?: 'left' | 'right';
    compact?: boolean;
  },
): SVGElement {
  const basePalette = {
    K: '#171B4B',
    C: '#FFF4D6',
    W: '#FFFFFF',
    D: '#D4C5A3',
    G: '#8ED36A',
    S: 'var(--crt-screen)',
  };

  const isFlipped = options?.facing === 'left';
  const svg = renderPixelSprite(CRT_BASE_ROWS, basePalette, {
    className: options?.className ?? 'w-full h-auto pixel-art',
    flipX: isFlipped,
  });

  // Render expressive face centered inside CRT screen region (x=4..16 when normal, x=5..17 when flipped)
  const faceGroup = svgEl('g', {
    class: 'scene-computer-face',
    transform: isFlipped ? 'translate(5, 4)' : 'translate(4, 4)',
  });

  const faceRows = CRT_FACES[mood];
  const facePalette = {
    F: 'var(--crt-face)',
    P: '#F87575',
  };

  for (let y = 0; y < faceRows.length; y++) {
    const row = faceRows[y]!;
    for (let x = 0; x < row.length; x++) {
      const ch = row[x]!;
      const fill = ch === '.' ? undefined : facePalette[ch as keyof typeof facePalette];
      if (!fill) continue;
      faceGroup.appendChild(
        svgEl('rect', { x, y, width: 1, height: 1, fill }),
      );
    }
  }

  svg.appendChild(faceGroup);
  return svg;
}

/* ==========================================================================
   Full-Width Pixel Horizon (Mountains, Pine Ridge, Meadow, Winding River)
   ========================================================================== */
export function createLandscapeHorizonSvg(): SVGElement {
  const svg = svgEl('svg', {
    xmlns: 'http://www.w3.org/2000/svg',
    viewBox: '0 0 640 240',
    preserveAspectRatio: 'xMidYMax slice',
    'shape-rendering': 'crispEdges',
  });

  // Far mountain range (stepped pixel peaks)
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--mtn-far)',
      points:
        '0,148 0,92 22,92 22,74 44,74 44,58 66,58 66,46 88,46 88,58 110,58 110,74 134,74 134,90 158,90 158,108 210,108 210,94 236,94 236,112 404,112 404,96 428,96 428,82 452,82 452,66 476,66 476,54 504,54 504,42 530,42 530,54 554,54 554,70 580,70 580,88 606,88 606,104 640,104 640,148',
    }),
  );

  // Far mountain sunlit highlights
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--mtn-far-hi)',
      points:
        '44,74 44,58 66,58 66,46 76,46 76,66 64,66 64,84 44,84',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--mtn-far-hi)',
      points:
        '476,66 476,54 504,54 504,42 516,42 516,60 496,60 496,76 476,76',
    }),
  );

  // Mid mountain range
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--mtn-mid)',
      points:
        '0,164 0,112 36,112 36,96 74,96 74,80 112,80 112,96 146,96 146,112 184,112 184,126 248,126 248,136 396,136 396,120 432,120 432,102 468,102 468,86 508,86 508,102 544,102 544,118 594,118 594,106 640,106 640,164',
    }),
  );

  // Midground pine silhouette strip
  const treePeaks = [
    12, 32, 54, 76, 98, 122, 146, 170, 196, 444, 468, 492, 516, 540, 564, 588, 614, 634,
  ];
  for (const cx of treePeaks) {
    const h = 16 + ((cx * 7) % 14);
    const yBase = 152;
    svg.appendChild(
      svgEl('polygon', {
        fill: 'var(--tree-dark)',
        points: `${cx - 12},${yBase} ${cx - 8},${yBase - h * 0.4} ${cx - 5},${yBase - h * 0.4} ${cx - 5},${yBase - h * 0.72} ${cx - 2},${yBase - h * 0.72} ${cx},${yBase - h} ${cx + 2},${yBase - h * 0.72} ${cx + 5},${yBase - h * 0.72} ${cx + 5},${yBase - h * 0.4} ${cx + 8},${yBase - h * 0.4} ${cx + 12},${yBase}`,
      }),
    );
  }

  // Rolling meadow background
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--grass-dark)',
      points:
        '0,240 0,152 120,152 120,148 210,148 210,154 430,154 430,148 520,148 520,152 640,152 640,240',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--grass-mid)',
      points:
        '0,240 0,160 90,160 90,156 184,156 184,162 456,162 456,156 550,156 550,160 640,160 640,240',
    }),
  );

  // Winding sparkling river in the center
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--water-deep)',
      points:
        '292,152 332,152 332,162 356,162 356,174 378,174 378,186 410,186 410,204 452,204 452,222 496,222 496,240 166,240 166,222 214,222 214,204 252,204 252,188 276,188 276,172 292,172',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--water-mid)',
      points:
        '298,154 326,154 326,164 348,164 348,176 370,176 370,188 400,188 400,206 438,206 438,224 476,224 476,240 186,240 186,224 228,224 228,206 264,206 264,190 284,190 284,174 298,174',
    }),
  );

  // Water highlight streaks
  const ripples = [
    [296, 166, 20],
    [324, 178, 28],
    [282, 192, 34],
    [340, 200, 42],
    [252, 214, 52],
    [332, 220, 60],
    [214, 232, 68],
    [354, 234, 72],
  ];
  for (const [rx, ry, rw] of ripples) {
    svg.appendChild(
      svgEl('rect', {
        x: rx!,
        y: ry!,
        width: rw!,
        height: 3,
        fill: 'var(--water-light)',
      }),
    );
  }

  // Left & Right sunlit grass banks with earthen ledge
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--dirt-dark)',
      points: '0,240 0,214 148,214 166,222 186,232 204,240',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--dirt-top)',
      points: '0,224 0,208 144,208 164,218 184,228 184,234 146,216 0,216',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--grass-top)',
      points:
        '0,208 0,174 58,174 58,180 112,180 112,190 150,190 150,202 182,202 182,216 144,216 144,208',
    }),
  );

  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--dirt-dark)',
      points: '640,240 640,214 494,214 474,222 454,232 436,240',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--dirt-top)',
      points: '640,224 640,208 498,208 476,218 456,228 456,234 496,216 640,216',
    }),
  );
  svg.appendChild(
    svgEl('polygon', {
      fill: 'var(--grass-top)',
      points:
        '640,208 640,174 582,174 582,180 528,180 528,190 490,190 490,202 458,202 458,216 498,216 498,208',
    }),
  );

  // Small pixel rocks by the river
  svg.appendChild(svgEl('rect', { x: 162, y: 204, width: 14, height: 8, fill: '#8B96B0' }));
  svg.appendChild(svgEl('rect', { x: 164, y: 202, width: 10, height: 4, fill: '#C2CBE0' }));
  svg.appendChild(svgEl('rect', { x: 462, y: 206, width: 16, height: 8, fill: '#7B87A6' }));
  svg.appendChild(svgEl('rect', { x: 464, y: 204, width: 10, height: 4, fill: '#B6C0D8' }));

  // Subtle grass tufts
  const tufts = [
    [24, 186], [72, 192], [118, 198], [46, 202],
    [594, 186], [546, 192], [504, 200], [574, 204],
  ];
  for (const [tx, ty] of tufts) {
    svg.appendChild(
      svgEl('rect', {
        x: tx!,
        y: ty!,
        width: 8,
        height: 4,
        fill: 'var(--grass-shadow)',
      }),
    );
  }

  return svg;
}
