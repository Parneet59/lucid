import { DOCK_TOOLS, loadSettings, onSettingsChanged, updateSettings, type DockToolId, type Settings } from '../shared/settings';

// Settings → Dock: which tools the dock shows, and in what order (drag, or
// Alt+Up / Alt+Down). Reading view's header uses the same order.

const list = document.getElementById('tools') as HTMLUListElement;
let settings: Settings;

export async function initDockTools(): Promise<void> {
  if (!list) return;
  settings = await loadSettings();
  renderTools();
  onSettingsChanged((s) => { settings = s; if (!list.querySelector('.dragging')) renderTools(); });
}

let dragId: DockToolId | null = null;

function renderTools(): void {
  const { order, hidden } = settings.dock;
  const name = (id: DockToolId) => DOCK_TOOLS.find((t) => t.id === id)?.name ?? id;
  const rows = order.map((id) => {
    const li = document.createElement('li');
    li.draggable = true;
    li.dataset.tool = id;
    li.classList.toggle('off', hidden.includes(id));
    const grip = Object.assign(document.createElement('span'), { className: 'grip', textContent: '⋮⋮', title: 'Drag to reorder' });
    const label = Object.assign(document.createElement('span'), { className: 'name', textContent: name(id) });
    const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !hidden.includes(id) });
    box.setAttribute('aria-label', `Show ${name(id)} on the dock`);
    box.addEventListener('change', () => void saveDock((d) => {
      d.hidden = box.checked ? d.hidden.filter((x) => x !== id) : [...d.hidden, id];
    }));
    li.append(grip, label, box);
    li.addEventListener('dragstart', (e) => { dragId = id; li.classList.add('dragging'); e.dataTransfer?.setData('text/plain', id); });
    li.addEventListener('dragend', () => { dragId = null; li.classList.remove('dragging'); });
    li.addEventListener('dragover', (e) => { e.preventDefault(); li.classList.add('over'); });
    li.addEventListener('dragleave', () => li.classList.remove('over'));
    li.addEventListener('drop', (e) => {
      e.preventDefault();
      li.classList.remove('over');
      const from = (e.dataTransfer?.getData('text/plain') || dragId) as DockToolId | null;
      if (from && from !== id) void saveDock((d) => { d.order = moveBefore(d.order, from, id); });
    });
    // Keyboard: Alt+Up / Alt+Down on the checkbox moves the tool.
    box.addEventListener('keydown', (e) => {
      if (!e.altKey || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      void saveDock((d) => { d.order = moveBy(d.order, id, e.key === 'ArrowUp' ? -1 : 1); }).then(() => {
        (list.querySelector(`[data-tool="${id}"] input`) as HTMLInputElement | null)?.focus();
      });
    });
    return li;
  });
  const gear = document.createElement('li');
  gear.append(Object.assign(document.createElement('span'), { className: 'name', textContent: 'Settings (gear)' }),
    Object.assign(document.createElement('span'), { className: 'fixed', textContent: 'always shown' }));
  list.replaceChildren(...rows, gear);
}

function moveBefore(order: DockToolId[], from: DockToolId, to: DockToolId): DockToolId[] {
  const rest = order.filter((x) => x !== from);
  const i = rest.indexOf(to);
  // Dragging down drops after the target; up drops before it.
  const after = order.indexOf(from) < order.indexOf(to);
  rest.splice(after ? i + 1 : i, 0, from);
  return rest;
}

function moveBy(order: DockToolId[], id: DockToolId, d: number): DockToolId[] {
  const i = order.indexOf(id), j = Math.max(0, Math.min(order.length - 1, i + d));
  const out = [...order];
  out.splice(i, 1);
  out.splice(j, 0, id);
  return out;
}

async function saveDock(fn: (d: Settings['dock']) => void): Promise<void> {
  settings = await updateSettings((s) => fn(s.dock));
  renderTools();
}

