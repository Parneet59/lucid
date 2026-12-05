// Messages sent from the popup / background to the content script.
export type LucidRequest =
  | { type: 'lucid:toggle'; presetId?: string }
  | { type: 'lucid:open'; presetId?: string }
  | { type: 'lucid:close' }
  | { type: 'lucid:status' }
  | { type: 'lucid:applyPreset'; presetId: string }
  | { type: 'lucid:ruler'; on?: boolean } // on omitted = toggle
  | { type: 'lucid:dock'; on: boolean };

export type LucidResponse =
  | { ok: true; open: boolean; presetId?: string; host?: string; ruler?: boolean; dock?: boolean; article?: { minutes: number; title: string } | null }
  | { ok: false; error: string };
