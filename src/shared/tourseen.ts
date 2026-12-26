// First-time tips (content/tour.ts), as far as the popup needs to know about them.
export const TOUR_KEY = 'tourSeen'; // Settings → About → Show the tips again sets it back
export const POPUP_PORT = 'lucid-popup';

// Only for someone who hasn't had them.
export async function tourWanted(): Promise<boolean> { return (await chrome.storage.local.get(TOUR_KEY))[TOUR_KEY] !== true; }
