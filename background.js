chrome.action.onClicked.addListener(async (tab) => {
    const { enabled = true } = await chrome.storage.local.get('enabled');
    const newState = !enabled;
    await chrome.storage.local.set({ enabled: newState });

    if (tab.id) {
        chrome.tabs.sendMessage(tab.id, { type: 'TV_EXPORTER_TOGGLE', enabled: newState }).catch(() => {});
    }

    // Simple visual feedback via the badge
    chrome.action.setBadgeText({ text: newState ? 'ON' : 'OFF', tabId: tab.id });
    chrome.action.setBadgeBackgroundColor({ color: newState ? '#2e7d32' : '#b00020', tabId: tab.id });
});