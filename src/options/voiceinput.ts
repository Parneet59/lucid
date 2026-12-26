// Settings → AI tools → Voice input: whether it's set up, and where speech is turned into text.
import { langLabel, loadVoiceInput, onlineService, recognizer } from '../shared/speech';

export async function initVoiceInput(): Promise<void> {
  const card = document.getElementById('voice-input')!, state = document.getElementById('vi-state')!, b = document.getElementById('vi-setup')!;
  card.hidden = !recognizer();
  const paint = async () => {
    const v = await loadVoiceInput();
    state.textContent = !v ? 'Speak your questions in the AI chat instead of typing them.'
      : v.where === 'device' ? `${langLabel(v.lang)}, turned into text on this computer`
        : `${langLabel(v.lang)}, turned into text by ${onlineService()}'s online service`;
    b.textContent = v ? 'Change' : 'Set up';
  };
  b.addEventListener('click', () => void chrome.runtime.sendMessage({ type: 'lucid:voiceSetup' }));
  chrome.storage.onChanged.addListener((c, area) => { if (area === 'local' && c.voiceInput) void paint(); });
  await paint();
}
