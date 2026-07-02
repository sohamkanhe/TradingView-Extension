// TV Strategy Trades Exporter - content.js (v11: Expanded Columns + Invisible % Fix)

let capturedTrades = new Map();
let isScraperOn = false; 
let scrapeInterval = null;
let buttonInterval = null;

// --- 0. Extension ON/OFF State Management ---
chrome.storage.local.get(['isScraperOn'], (data) => {
    isScraperOn = data.isScraperOn !== undefined ? data.isScraperOn : true;
    if (isScraperOn) startScraper();
});

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.command === "toggle") {
        isScraperOn = request.state;
        if (isScraperOn) {
            startScraper();
        } else {
            stopScraper();
        }
    }
});

function startScraper() {
    if (scrapeInterval) return;
    
    injectExportButton();
    scrapeInterval = setInterval(scrapeTradeTable, 1000);
    buttonInterval = setInterval(injectExportButton, 3000);
    console.log("🟢 TV Scraper STARTED");
}

function stopScraper() {
    clearInterval(scrapeInterval);
    clearInterval(buttonInterval);
    scrapeInterval = null;
    buttonInterval = null;

    capturedTrades.clear();

    const btn = document.getElementById('tv-excel-export-btn');
    const count = document.getElementById('tv-excel-export-count');
    if (btn) btn.remove();
    if (count) count.remove();
    
    console.log("🔴 TV Scraper KILLED & Memory Cleared");
}

// --- 1. Floating export button + counter ---
function injectExportButton() {
    if (document.getElementById('tv-excel-export-btn')) return;
    
    const btn = document.createElement('button');
    btn.id = 'tv-excel-export-btn';
    btn.innerText = '📥 Manual Excel Backup';
    Object.assign(btn.style, {
        position: 'fixed', bottom: '40px', right: '20px', zIndex: '99999',
        padding: '12px 18px', backgroundColor: '#2962ff', color: '#ffffff',
        border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold',
        fontSize: '14px', boxShadow: '0 4px 12px rgba(0,0,0,0.15)', transition: 'background-color 0.2s'
    });
    btn.addEventListener('mouseover', () => btn.style.backgroundColor = '#1e4bd0');
    btn.addEventListener('mouseout', () => btn.style.backgroundColor = '#2962ff');
    btn.addEventListener('click', exportToCSV);
    document.body.appendChild(btn);

    const counter = document.createElement('div');
    counter.id = 'tv-excel-export-count';
    Object.assign(counter.style, {
        position: 'fixed', bottom: '85px', right: '20px', zIndex: '99999',
        padding: '4px 10px', backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff',
        borderRadius: '4px', fontSize: '12px'
    });
    document.body.appendChild(counter);
    
    updateCounter();
}

function updateCounter() {
    const counter = document.getElementById('tv-excel-export-count');
    if (counter) counter.innerText = `Captured rows: ${capturedTrades.size}`;
}

// --- 2. Find the "List of trades" container ---
function findTradesContainer() {
    const all = document.querySelectorAll('div, span, h1, h2, h3, h4, label');
    for (const el of all) {
        const ownText = Array.from(el.childNodes)
            .filter(n => n.nodeType === Node.TEXT_NODE)
            .map(n => n.textContent.trim()).join('');
        if (ownText === 'List of trades' || el.textContent.trim() === 'List of trades') {
            let node = el.parentElement;
            for (let i = 0; i < 8 && node; i++) {
                if (node.scrollHeight > node.clientHeight + 50) return node;
                node = node.parentElement;
            }
        }
    }
    const blocks = Array.from(document.querySelectorAll('div')).filter(el => {
        const t = el.textContent;
        return t.includes('Entry') && t.includes('Exit') && t.length < 200000;
    });
    if (blocks.length > 0) {
        blocks.sort((a, b) => b.querySelectorAll('*').length - a.querySelectorAll('*').length);
        return blocks.find(el => el.scrollHeight > el.clientHeight + 20) || blocks[blocks.length - 1];
    }
    return null;
}

// --- 3. Collect leaf text items with their geometry ---
function collectItems(container) {
    const candidates = Array.from(container.querySelectorAll('*')).filter(el => el.children.length === 0);
    return candidates.map(el => {
        const r = el.getBoundingClientRect();
        // Replace line breaks and weird minus signs with standard spaces/hyphens so Excel shows them on one line
        let cleanText = el.textContent.replace(/\s+/g, ' ').replace(/−/g, '-').trim();
        return { text: cleanText, x: r.left, y: r.top, cx: r.left + r.width / 2, cy: r.top + r.height / 2, w: r.width, h: r.height };
    }).filter(it => it.text.length > 0 && it.w > 0 && it.h > 0);
}

// --- 4. Locate header column x-positions ---
function findHeaderColumns(items) {
    const patterns = {
        tradeNumber: /trade number/i,
        type: /^type$/i,
        date: /date and time/i,
        signal: /^signal$/i,
        price: /price/i,
        size: /size/i,
        netPnl: /net pnl/i,
        returnPct: /return/i,
        favExcursion: /favorable/i,
        advExcursion: /adverse/i,
        cumulativePnl: /cumulative/i,
        duration: /duration/i
    };
    const headerX = {};
    items.forEach(it => {
        for (const key in patterns) {
            if (!(key in headerX) && patterns[key].test(it.text)) {
                headerX[key] = it.cx;
            }
        }
    });
    return headerX;
}

function nearestColumn(cx, headerX) {
    let best = null, bestDist = Infinity;
    for (const key in headerX) {
        const d = Math.abs(cx - headerX[key]);
        if (d < bestDist) { bestDist = d; best = key; }
    }
    
    const xs = Object.values(headerX).sort((a, b) => a - b);
    let maxGap = 0;
    for (let i = 1; i < xs.length; i++) {
        const gap = xs[i] - xs[i - 1];
        if (gap > maxGap) maxGap = gap;
    }
    
    if (maxGap < 200) maxGap = 200; 
    if (bestDist > (maxGap * 0.8)) return null; 
    
    return best;
}

// --- 5. Main scrape ---
function scrapeTradeTable() {
    const container = findTradesContainer();
    if (!container) return;

    const items = collectItems(container);
    const headerX = findHeaderColumns(items);

    if (!headerX.type || !headerX.date || !headerX.price) return;

    const tradeNumX = headerX.tradeNumber != null ? headerX.tradeNumber : Math.min(...Object.values(headerX)) - 80;

    const blockMarkers = items
        .filter(it => /^\d+$/.test(it.text) && Math.abs(it.cx - tradeNumX) < 60)
        .sort((a, b) => a.y - b.y);

    if (blockMarkers.length === 0) return;

    const blocks = blockMarkers.map((m, i) => {
        // Expanded vertical search box from 80 to 120 so no percentages get clipped
        const yStart = i > 0 ? (blockMarkers[i - 1].y + m.y) / 2 : m.y - 120;
        const yEnd = (i + 1 < blockMarkers.length) ? (m.y + blockMarkers[i + 1].y) / 2 : m.y + 120;
        
        return { 
            id: m.text, yStart, yEnd, action: null, typeItems: [], signalItems: [], dateItems: [], priceItems: [], 
            size: null, netPnl: null, returnPct: null, favExcursion: null, advExcursion: null, cumulativePnl: null, duration: null 
        };
    });

    function blockFor(y) {
        return blocks.find(b => y >= b.yStart && y < b.yEnd);
    }

    items.forEach(it => {
        if (Object.values(headerX).some(hx => Math.abs(it.cx - hx) < 5) &&
            /trade number|^type$|date and time|^signal$|^price$|^size$|net pnl|^return$|favorable|adverse|cumulative|duration/i.test(it.text)) {
            return;
        }
        if (/^\d+$/.test(it.text) && Math.abs(it.cx - tradeNumX) < 60) return;

        const b = blockFor(it.y);
        if (!b) return;

        if (/^(long|short)$/i.test(it.text) && Math.abs(it.cx - tradeNumX) < 80) {
            b.action = it.text;
            return;
        }

        const col = nearestColumn(it.cx, headerX);
        if (!col) return;

        if (col === 'type' && /^(Entry|Exit)$/i.test(it.text)) {
            b.typeItems.push(it);
        } else if (col === 'signal') {
            b.signalItems.push(it);
        } else if (col === 'date') {
            b.dateItems.push(it);
        } else if (col === 'price') {
            b.priceItems.push(it);
        } else if (col === 'size') {
            if (/^[\d.,]+\s*(M|K)?$/i.test(it.text)) b.size = b.size || it.text.replace(/\s+/g, '');
        } else if (col === 'netPnl') {
            if (/^[+\-]?[\d.,]+$/.test(it.text)) b.netPnl = b.netPnl || it.text;
        } else if (col === 'returnPct') {
            if (/%$/.test(it.text)) b.returnPct = b.returnPct || it.text;
        } else if (col === 'favExcursion') {
            // Appends USD and % to the same line if they are separate
            b.favExcursion = b.favExcursion === null ? it.text : b.favExcursion + ' ' + it.text;
        } else if (col === 'advExcursion') {
            b.advExcursion = b.advExcursion === null ? it.text : b.advExcursion + ' ' + it.text;
        } else if (col === 'cumulativePnl') {
            b.cumulativePnl = b.cumulativePnl === null ? it.text : b.cumulativePnl + ' ' + it.text;
        } else if (col === 'duration') {
            b.duration = b.duration || it.text;
        }
    });

    blocks.slice().reverse().forEach(b => {
        b.typeItems.sort((a, c) => {
            if (a.text === 'Entry' && c.text === 'Exit') return -1;
            if (a.text === 'Exit' && c.text === 'Entry') return 1;
            return a.y - c.y;
        });

        b.typeItems.forEach(typeIt => {
            const nearest = (list) => {
                let best = null, bestDist = Infinity;
                list.forEach(li => {
                    const d = Math.abs(li.cy - typeIt.cy);
                    if (d < bestDist) { bestDist = d; best = li; }
                });
                return (best && bestDist < 90) ? best.text : 'N/A';
            };
            
            const datetime = nearest(b.dateItems);
            const priceRaw = nearest(b.priceItems);
            const price = priceRaw === 'N/A' ? 'N/A' : priceRaw.replace(/,/g, '');
            const signalText = nearest(b.signalItems);

            if (datetime === 'N/A' && price === 'N/A') return;

            const key = `${b.id}-${typeIt.text}`;
            const existing = capturedTrades.get(key);
            const candidate = {
                id: b.id,
                action: b.action || (existing && existing.action) || 'N/A',
                type: typeIt.text,
                datetime,
                signal: signalText,
                price,
                size: b.size || (existing && existing.size) || 'N/A',
                netPnl: b.netPnl || (existing && existing.netPnl) || 'N/A',
                returnPct: b.returnPct || (existing && existing.returnPct) || 'N/A',
                favExcursion: b.favExcursion || (existing && existing.favExcursion) || 'N/A',
                advExcursion: b.advExcursion || (existing && existing.advExcursion) || 'N/A',
                cumulativePnl: b.cumulativePnl || (existing && existing.cumulativePnl) || 'N/A',
                duration: b.duration || (existing && existing.duration) || 'N/A'
            };
            
            if (!existing || (existing.datetime === 'N/A' || existing.price === 'N/A')) {
                capturedTrades.set(key, candidate);
                if (candidate.datetime !== 'N/A' && candidate.price !== 'N/A') {
                    sendToPython(candidate);
                }
            } else {
                const isNewlyComplete = (existing.datetime === 'N/A' && candidate.datetime !== 'N/A') || 
                                        (existing.price === 'N/A' && candidate.price !== 'N/A');

                const updatedTrade = {
                    ...existing,
                    action: candidate.action !== 'N/A' ? candidate.action : existing.action,
                    signal: candidate.signal !== 'N/A' ? candidate.signal : existing.signal,
                    size: candidate.size !== 'N/A' ? candidate.size : existing.size,
                    netPnl: candidate.netPnl !== 'N/A' ? candidate.netPnl : existing.netPnl,
                    returnPct: candidate.returnPct !== 'N/A' ? candidate.returnPct : existing.returnPct,
                    favExcursion: candidate.favExcursion !== 'N/A' ? candidate.favExcursion : existing.favExcursion,
                    advExcursion: candidate.advExcursion !== 'N/A' ? candidate.advExcursion : existing.advExcursion,
                    cumulativePnl: candidate.cumulativePnl !== 'N/A' ? candidate.cumulativePnl : existing.cumulativePnl,
                    duration: candidate.duration !== 'N/A' ? candidate.duration : existing.duration
                };
                
                capturedTrades.set(key, updatedTrade);
                if (isNewlyComplete) {
                    sendToPython(updatedTrade);
                }
            }
        });
    });

    updateCounter();
}

// --- 5.5 Send data to Python (sequential queue — preserves order) ---
let sendQueue = Promise.resolve();

function sendToPython(tradeData) {
    sendQueue = sendQueue.then(() =>
        fetch('http://127.0.0.1:5001/webhook', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(tradeData)
        }).catch(err => {
            if (!window.warnedAboutPython) {
                console.warn("Could not connect to Python server. Is server.py running?");
                window.warnedAboutPython = true;
            }
        })
    );
    return sendQueue;
}

// --- 6. Manual Export to CSV Backup ---
function exportToCSV() {
    if (capturedTrades.size === 0) {
        alert("No trades captured yet. Scroll down the 'List of trades' tab first.");
        return;
    }
    const headers = ['Trade ID', 'Action', 'Type', 'Date/Time', 'Signal', 'Price', 'Contracts', 'Net PnL', 'Return', 'Favorable Excursion', 'Adverse Excursion', 'Cumulative PnL', 'Duration (bars)'];
    let csvContent = headers.join(',') + '\n';

    const sortedTrades = Array.from(capturedTrades.values()).sort((a, b) => {
        const idA = parseInt(a.id, 10), idB = parseInt(b.id, 10);
        if (idA !== idB) return idA - idB;
        if (a.type === 'Entry' && b.type === 'Exit') return -1;
        if (a.type === 'Exit' && b.type === 'Entry') return 1;
        return 0;
    });

    const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
    sortedTrades.forEach(t => {
        csvContent += [t.id, t.action, t.type, t.datetime, t.signal, t.price, t.size, t.netPnl, t.returnPct, t.favExcursion, t.advExcursion, t.cumulativePnl, t.duration]
            .map(esc).join(',') + '\n';
    });

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `TV_Strategy_Trades_${new Date().toISOString().slice(0, 10)}.csv`);
    link.style.visibility = 'hidden';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
}