chrome.runtime.onInstalled.addListener(() => {
    chrome.storage.local.set({ isScraperOn: true });
    chrome.action.setBadgeText({ text: 'ON' });
    chrome.action.setBadgeBackgroundColor({ color: '#2962ff' });
});

chrome.action.onClicked.addListener(async (tab) => {
    const data = await chrome.storage.local.get(['isScraperOn']);
    let newState = !data.isScraperOn;

    await chrome.storage.local.set({ isScraperOn: newState });
    chrome.action.setBadgeText({ text: newState ? 'ON' : 'OFF' });
    chrome.action.setBadgeBackgroundColor({ color: newState ? '#2962ff' : '#F44336' });

    // Force the message into whatever tab is currently active
    if (tab && tab.id) {
        chrome.tabs.sendMessage(tab.id, { command: "toggle", state: newState }).catch(() => {
            console.log("Tab wasn't ready to receive the message.");
        });
    }
});