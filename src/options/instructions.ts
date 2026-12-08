import { INSTRUCTION_ACTIONS, MAX_INSTRUCTION, loadInstructions, saveInstruction } from '../shared/aiprefs';
import { setStatus } from './status';

// AI instructions: one folded section per action, each with its own text box and
// Reset. Only the reader's addition is shown and stored; Lucid's core rules
// stay in the background and can't be edited.
export async function initInstructions(): Promise<void> {
  const box = document.getElementById('instr-list');
  const st = document.getElementById('i-status') as HTMLDivElement;
  if (!box) return;
  const saved = await loadInstructions();
  box.replaceChildren(...INSTRUCTION_ACTIONS.map((a) => {
    const d = document.createElement('details');
    d.className = 'more';
    d.dataset.action = a.id;
    const sum = document.createElement('summary');
    const name = Object.assign(document.createElement('span'), { textContent: a.name });
    const badge = Object.assign(document.createElement('span'), { className: 'badge', textContent: 'Custom' });
    const sub = Object.assign(document.createElement('span'), { className: 'sub', textContent: a.hint });
    sum.append(name, badge, sub);
    const body = Object.assign(document.createElement('div'), { className: 'body' });
    const id = `instr-${a.id}`;
    const label = Object.assign(document.createElement('label'), { htmlFor: id, textContent: `Your instructions for ${a.name}` });
    label.style.marginTop = '0';
    const ta = Object.assign(document.createElement('textarea'), { id, placeholder: a.example, maxLength: MAX_INSTRUCTION, value: saved[a.id] ?? '' });
    const count = document.createElement('span');
    const reset = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: 'Reset to default' });
    const foot = Object.assign(document.createElement('div'), { className: 'foot' });
    foot.append(count, reset);
    body.append(label, ta, foot);
    d.append(sum, body);
    const sync = () => {
      const on = !!ta.value.trim();
      badge.hidden = !on;
      reset.disabled = !on;
      reset.style.visibility = on ? 'visible' : 'hidden';
      count.textContent = `${ta.value.length} / ${MAX_INSTRUCTION}`;
    };
    let t = 0;
    ta.addEventListener('input', () => {
      sync();
      window.clearTimeout(t);
      t = window.setTimeout(async () => { await saveInstruction(a.id, ta.value); setStatus(st, `${a.name} instructions saved.`, 'ok'); }, 500);
    });
    reset.addEventListener('click', async () => {
      window.clearTimeout(t);
      ta.value = '';
      sync();
      await saveInstruction(a.id, '');
      setStatus(st, `${a.name} is back to Lucid's default.`, 'ok');
      ta.focus();
    });
    sync();
    return d;
  }));
}
