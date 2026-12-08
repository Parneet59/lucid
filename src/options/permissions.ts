// Asks Chrome for host access. Inside the dock's settings frame Chrome may not
// show the prompt; then the caller points the user to the full settings tab.
export async function requestOrigins(origins: string[]): Promise<boolean | 'unsupported'> {
  if (await chrome.permissions.contains({ origins })) return true;
  try {
    return await chrome.permissions.request({ origins });
  } catch {
    return 'unsupported';
  }
}
