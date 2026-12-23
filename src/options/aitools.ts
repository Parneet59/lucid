import { reveal } from './reveal';
import { loadSettings, onSettingsChanged, updateSettings, type Settings } from '../shared/settings';

// The "AI tools" switch at the top of AI tools (the same one as in the popup).
// Off: the provider settings, AI instructions and Language sections are hidden.
export async function initAiTools(): Promise<void> {
  const sw = document.getElementById('ai-on') as HTMLInputElement;
  const render = (s: Settings) => {
    sw.checked = s.aiTools;
    reveal(document.getElementById('ai-body')!, s.aiTools);
    for (const id of ['instructions', 'lang']) {
      reveal(document.getElementById(`pane-${id}`)!, s.aiTools);
      reveal(document.querySelector<HTMLElement>(`nav.side [data-pane="${id}"]`)!, s.aiTools);
    }
  };
  render(await loadSettings());
  onSettingsChanged(render);
  sw.addEventListener('change', () => void updateSettings((s) => { s.aiTools = sw.checked; }).then(render));
}
