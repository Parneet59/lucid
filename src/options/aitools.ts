import { reveal } from './reveal';
import { loadSettings, onSettingsChanged, updateSettings, type Settings } from '../shared/settings';

// The "AI tools" switch at the top of AI tools (the same one as in the popup).
// Off: the provider settings and the Language & instructions section are hidden.
export async function initAiTools(): Promise<void> {
  const sw = document.getElementById('ai-on') as HTMLInputElement;
  const render = (s: Settings) => {
    sw.checked = s.aiTools;
    reveal(document.getElementById('ai-body')!, s.aiTools);
    reveal(document.getElementById('pane-instructions')!, s.aiTools);
    reveal(document.querySelector<HTMLElement>('nav.side [data-pane="instructions"]')!, s.aiTools);
  };
  render(await loadSettings());
  onSettingsChanged(render);
  sw.addEventListener('change', () => void updateSettings((s) => { s.aiTools = sw.checked; }).then(render));
}
