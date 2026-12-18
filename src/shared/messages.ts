// Messages sent from the popup / background to the content script.
export type LucidRequest =
  | { type: 'lucid:toggle'; presetId?: string }
  | { type: 'lucid:open'; presetId?: string }
  | { type: 'lucid:close' }
  | { type: 'lucid:status' }
  | { type: 'lucid:applyPreset'; presetId: string }
  | { type: 'lucid:ruler'; on?: boolean } // on omitted = toggle
  | { type: 'lucid:settings' } // open Settings as a window on the page (the popup's gear)
  | { type: 'lucid:dock'; on: boolean } // the toolbar (dock) on pages: on or off everywhere
  | { type: 'lucid:listen' } // read aloud: start, or pause/resume
  | { type: 'lucid:listenCtl'; act: 'stop' | 'restart' | 'prev' | 'next' } // the popup's read-aloud player
  | { type: 'lucid:panel'; tab: PanelTab } // open the panel on Outline or Highlights
  | { type: 'lucid:panelClose' };

export type PanelTab = 'contents' | 'highlights'; // Summary lives only under the headline in Reader View

export type LucidResponse =
  | { ok: true; open: boolean; presetId?: string; host?: string; ruler?: boolean; dock?: boolean; toolbar?: boolean; listen?: 'playing' | 'paused' | null; panel?: PanelTab | null; lang?: string; article?: { minutes: number; title: string } | null }
  | { ok: false; error: string };
