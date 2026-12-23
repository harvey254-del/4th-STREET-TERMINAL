// GS Quant & Bloomberg Terminal Workstation Logic

let currentSymbol = "SCOM.KE";
let currentRange = "1y";
let currentInterval = "1d";
let chartType = "candle"; // 'candle', 'area', or 'night'
let overlays = {
  sma20: true,
  sma50: false,
  bb: false,
  rsi: true,
  signals: true
};

let chartData = null;
let currentNightData = null;
let currentNightAsset = "SPY";
let watchlistData = [];
let hoverIndex = -1;
let backtestResult = null;
let currentNewsFilter = "ALL";

// LIVE NEWS WIRE — fetches from /api/news with filter/search support
async function loadLiveNewsWire() {
  try {
    const searchInput = document.getElementById("news-search-input");
    const q = searchInput ? searchInput.value.trim() : "";
    let url = `/api/news?category=${encodeURIComponent(currentNewsFilter)}`;
    if (currentNewsFilter === "HIGH") {
      url = `/api/news?impact=HIGH`;
    }
    if (q) {
      url += `&q=${encodeURIComponent(q)}`;
    }
    const res = await fetch(url);
    const data = await res.json();
    const items = data.items || data || [];
    updateNews(items);

    // Update count badge if exists
    const countEl = document.getElementById("news-count");
    if (countEl) countEl.textContent = `${items.length} items`;
  } catch (err) {
    console.warn("News wire fetch failed:", err);
    const container = document.getElementById("news-feed");
    if (container) {
      container.innerHTML = '<div class="news-loading">Wire connection interrupted — retrying...</div>';
    }
  }
}

// INITIALIZE
document.addEventListener("DOMContentLoaded", () => {
  initClocks();
  initPortfolio();
  initRadar();
  initEventListeners();
  loadWatchlist();
  loadSymbolData(currentSymbol);
  load4thStreetSignals();
  loadLiveNewsWire();
  setInterval(updateClocks, 1000);
  startLiveTickStream();
  setInterval(() => {
    // Background deeper refresh for indicators every 30s
    if (!document.hidden) {
      loadSymbolData(currentSymbol, true);
      load4thStreetSignals();
      loadLiveNewsWire();
    }
  }, 30000);
});

// 4TH STREET SIGNALS & TRADE TICKETS
async function load4thStreetSignals() {
  try {
    const res = await fetch("/api/4th_street/signals");
    const data = await res.json();
    if (data && data.tradeTickets && data.tradeTickets.length > 0) {
      render4thStreetTradeTickets(data.tradeTickets);
    }
  } catch (err) {
    console.warn("Could not load dynamic 4th Street signals, using active fallback:", err);
  }
}

function render4thStreetTradeTickets(tickets) {
  const container = document.getElementById("trade-tickets-container");
  if (!container) return;
  container.innerHTML = "";
  
  tickets.forEach(t => {
    const card = document.createElement("div");
    card.className = "trade-ticket-card";
    
    let actionClass = "buy";
    if (t.action.includes("COMPOUND")) actionClass = "compound";
    else if (t.action.includes("SHORT") || t.action.includes("SPREAD")) actionClass = "spread";
    
    let borderCol = "#00e676";
    if (actionClass === "compound") borderCol = "#00e5ff";
    if (actionClass === "spread") borderCol = "#ffaa00";
    card.style.borderLeftColor = borderCol;
    
    card.innerHTML = `
      <div class="tt-head">
        <span class="tt-id">${t.id} | ${t.conviction} CONVICTION</span>
        <span class="tt-action ${actionClass}">${t.action}</span>
      </div>
      <div class="tt-asset">${t.asset} — <small style="color:#00ffcc">${t.engine}</small></div>
      <div class="tt-grid">
        <div class="tt-cell"><span>ENTRY / RATE</span><b>${t.limitPrice ? (typeof t.limitPrice === 'number' && t.limitPrice > 1 ? t.limitPrice.toFixed(2) + ' KES' : t.limitPrice) : 'N/A'}</b></div>
        <div class="tt-cell"><span>STOP LOSS</span><b>${t.stopLoss ? t.stopLoss.toFixed(2) + ' KES' : '0.0% Risk-Free'}</b></div>
        <div class="tt-cell"><span>TAKE PROFIT</span><b>${t.takeProfit ? t.takeProfit.toFixed(2) + ' KES' : '+15.65% Carry'}</b></div>
        <div class="tt-cell"><span>ALLOCATION</span><b>${t.allocationPct.toFixed(1)}% OF BOOK</b></div>
      </div>
      <div class="tt-notes"><b>RATIONALE &amp; STATS:</b> ${t.notes} <span style="color:#ff8800">[${t.tStat}]</span></div>
      <div style="margin-top: 6px; display: flex; justify-content: flex-end;">
        <button class="tt-exec-btn" onclick="execute4thStreetTicket('${t.id}')">EXECUTE TICKET &gt;</button>
      </div>
    `;
    container.appendChild(card);
  });
}

function execute4thStreetTicket(ticketId) {
  if (ticketId === "TICKET-4ST-001") {
    // SCOM Tactical Alpha #006 Sniper
    const allocKes = Math.min(150000, portfolio.cash);
    executeTrade("SCOM.KE", "BUY", allocKes);
  } else if (ticketId === "TICKET-4ST-002") {
    // Sovereign Carry Bedrock (CIC-MMF)
    const allocKes = Math.min(750000, portfolio.cash);
    executeTrade("CIC-MMF.KE", "BUY", allocKes);
  } else if (ticketId === "TICKET-4ST-003") {
    // EQTY vs KCB Duopoly Pair
    const allocKes = Math.min(100000, portfolio.cash);
    executeHedgeTrade("EQTY.KE", "KCB.KE", allocKes);
  }
}

// CLOCKS
function initClocks() {
  updateClocks();
}
function updateClocks() {
  const now = new Date();
  const formatTime = (tz) => {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false
    }).format(now);
  };
  const nboEl = document.getElementById("clock-nbo");
  if (nboEl) nboEl.textContent = formatTime("Africa/Nairobi");
  document.getElementById("clock-nyc").textContent = formatTime("America/New_York");
  document.getElementById("clock-lon").textContent = formatTime("Europe/London");
  document.getElementById("clock-tyo").textContent = formatTime("Asia/Tokyo");
}

function getCurSym() {
  if (chartData && (chartData.currency === "KES" || chartData.symbol.includes(".KE") || chartData.symbol.includes("KES"))) {
    return "KSh ";
  }
  return "$";
}

// EVENT LISTENERS
function initEventListeners() {
  // Command line prompt
  const cliInput = document.getElementById("terminal-cli");
  const cliBtn = document.getElementById("cli-go-btn");
  const handleCli = () => {
    let raw = cliInput.value.trim().toUpperCase();
    if (!raw) return;
    
    // Strip brackets like <GO>, [GO], etc.
    raw = raw.replace(/[<>[\]]/g, "").trim();

    // Recognized Bloomberg function mnemonics
    const funcMap = {
      "HDS": "tab-hds",
      "OWN": "tab-hds",
      "HOLDINGS": "tab-hds",
      "FA": "tab-fa",
      "FIN": "tab-fa",
      "DES": "tab-4thstreet",
      "4TH": "tab-4thstreet",
      "DESK": "tab-portfolio",
      "PORT": "tab-portfolio",
      "STRAT": "tab-strategy",
      "LAB": "tab-strategy",
      "RADAR": "tab-radar",
      "NIGHT": "tab-night",
      "QUANT": "tab-quant",
      "ANR": "tab-quant",
      "L2": "tab-orderbook",
      "BOOK": "tab-orderbook",
      "NEWS": "tab-news"
    };

    // Filter out common Bloomberg keywords
    const tokens = raw.split(/\s+/).filter(t => t !== "GO" && t !== "ENTER" && t !== "EQUITY" && t !== "INDEX" && t !== "CURNCY" && t !== "COMDTY");

    // Case 1: Pure function command while looking at current asset (e.g. "HDS", "HDS GO", "FA")
    if (tokens.length === 1 && funcMap[tokens[0]]) {
      switchTab(funcMap[tokens[0]]);
      cliInput.value = "";
      return;
    }

    // Case 2: Ticker followed by function (e.g. "SCOM HDS", "EQTY HDS <GO>", "BAT FA")
    let targetTab = null;
    let tickerPart = null;

    if (tokens.length >= 2 && funcMap[tokens[tokens.length - 1]]) {
      targetTab = funcMap[tokens[tokens.length - 1]];
      tickerPart = tokens.slice(0, tokens.length - 1).join(" ");
    } else if (tokens.length === 1) {
      tickerPart = tokens[0];
    } else {
      tickerPart = tokens.join(" ");
    }

    if (tickerPart) {
      const kenyanShorts = [
        "SCOM", "EQTY", "KCB", "EABL", "COOP", "BAT", "ABSA", "SCBK", "NCBA", "DTB", "IMH", "HFCK",
        "BAMB", "KPLC", "KEGN", "TOTL", "SCAN", "SASN", "LIMR", "EGAD", "BRIT", "JUB", "CIC", "KNRE",
        "LKL", "NSE", "CTUM", "FAHR", "KURV",
        "CIC-MMF", "SANLAM-MMF", "BRITAM-MMF", "NCBA-MMF", "STANBIC-MMF", "DRY-MMF", "ICEA-MMF",
        "OLDMUT-MMF", "ZIMELE-MMF", "CYTONN-MMF", "EQUITY-MMF", "GENA-EF",
        "NSE20", "NSEALL", "NSE25"
      ];
      const symToLoad = kenyanShorts.includes(tickerPart) ? tickerPart + ".KE" : tickerPart;
      loadSymbolData(symToLoad);
      if (targetTab) {
        setTimeout(() => switchTab(targetTab), 150);
      }
      cliInput.value = "";
    }
  };
  cliInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleCli();
  });
  cliBtn.addEventListener("click", handleCli);



  // Range toggles
  document.querySelectorAll("#range-toggles .ctrl-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#range-toggles .ctrl-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentRange = btn.dataset.range;
      currentInterval = btn.dataset.interval;
      loadSymbolData(currentSymbol);
    });
  });

  // Chart type toggles
  document.querySelectorAll("#type-toggles .ctrl-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#type-toggles .ctrl-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      chartType = btn.dataset.type;
      if (chartType === "night" && !currentNightData) {
        const sel = document.getElementById("night-asset-select");
        loadDayNightAnomaly(sel ? sel.value : "SPY");
      }
      renderChart();
    });
  });

  // Overlays
  document.querySelectorAll("#overlay-toggles .toggle-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.toggle;
      overlays[key] = !overlays[key];
      btn.classList.toggle("active", overlays[key]);
      renderChart();
    });
  });

  // Category filter
  document.querySelectorAll(".cat-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".cat-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      renderWatchlist(btn.dataset.cat);
    });
  });

  // Watchlist text filter
  document.getElementById("filter-input").addEventListener("input", (e) => {
    const activeCat = document.querySelector(".cat-btn.active").dataset.cat;
    renderWatchlist(activeCat, e.target.value.trim().toUpperCase());
  });

  // Add symbol button
  const addSymInput = document.getElementById("add-symbol-input");
  const addSymBtn = document.getElementById("add-symbol-btn");
  const handleAdd = () => {
    const s = addSymInput.value.trim().toUpperCase();
    if (s) {
      const kenyanShorts = ["SCOM", "EQTY", "KCB", "EABL", "COOP", "BAT", "ABSA", "SCBK", "NCBA", "KPLC", "KEGN", "NSE"];
      const symToLoad = kenyanShorts.includes(s) ? s + ".KE" : s;
      loadSymbolData(symToLoad);
      addSymInput.value = "";
    }
  };
  addSymBtn.addEventListener("click", handleAdd);
  addSymInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") handleAdd();
  });

  // Right tabs
  document.querySelectorAll(".panel-tabs .tab-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.target);
    });
  });

  // Top nav function keys
  document.querySelectorAll(".quick-fkeys .fkey[data-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      switchTab(btn.dataset.tab);
    });
  });

  // Strategy Lab Run Button
  const runStratBtn = document.getElementById("run-backtest-btn");
  if (runStratBtn) {
    runStratBtn.addEventListener("click", executeBacktest);
  }

  // Portfolio & Desk Order Ticket Listeners
  document.getElementById("btn-order-buy")?.addEventListener("click", () => handlePlaceOrder("BUY"));
  document.getElementById("btn-order-short")?.addEventListener("click", () => handlePlaceOrder("SHORT"));
  document.getElementById("btn-order-hedge")?.addEventListener("click", () => handlePlaceOrder("HEDGE"));
  document.getElementById("btn-reset-portfolio")?.addEventListener("click", resetPortfolio);

  // Radar Action Listeners
  document.getElementById("radar-quick-hedge-btn")?.addEventListener("click", () => executeRadarActiveHedge());
  document.getElementById("radar-view-desk-btn")?.addEventListener("click", () => switchTab("tab-portfolio"));
  document.getElementById("radar-card-eqty")?.addEventListener("click", () => executeSpecificRadarHedge("EQTY_KCB"));
  document.getElementById("radar-card-scom")?.addEventListener("click", () => executeSpecificRadarHedge("SCOM_FX"));
  document.getElementById("radar-card-mmf")?.addEventListener("click", () => executeSpecificRadarHedge("MMF_SWEEP"));

  // News Wire Controls
  document.querySelectorAll(".news-filter-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".news-filter-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      currentNewsFilter = btn.dataset.filter;
      loadLiveNewsWire();
    });
  });

  const newsSearchInput = document.getElementById("news-search-input");
  if (newsSearchInput) {
    let searchTimeout = null;
    newsSearchInput.addEventListener("input", () => {
      clearTimeout(searchTimeout);
      searchTimeout = setTimeout(loadLiveNewsWire, 350);
    });
  }

  // Day/Night Anomaly Controls
  document.getElementById("night-asset-select")?.addEventListener("change", (e) => {
    loadDayNightAnomaly(e.target.value);
  });

  document.getElementById("btn-night-view-chart")?.addEventListener("click", () => {
    chartType = "night";
    document.querySelectorAll("#type-toggles .ctrl-btn").forEach(b => {
      b.classList.toggle("active", b.dataset.type === "night");
    });
    if (!currentNightData) {
      const sel = document.getElementById("night-asset-select");
      loadDayNightAnomaly(sel ? sel.value : "SPY");
    } else {
      renderChart();
    }
  });

  // Canvas resize and hover interactions
  window.addEventListener("resize", () => {
    renderChart();
  });

  const canvas = document.getElementById("main-chart");
  canvas.addEventListener("mousemove", onChartMouseMove);
  canvas.addEventListener("mouseleave", () => {
    hoverIndex = -1;
    document.getElementById("chart-tooltip").style.display = "none";
    renderChart();
  });

  // Bloomberg terminal keyboard shortcuts (F1-F7)
  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return;
    if (e.key === "F7") { e.preventDefault(); switchTab("tab-4thstreet"); }
    else if (e.key === "F5") { e.preventDefault(); switchTab("tab-portfolio"); }
    else if (e.key === "F6") { e.preventDefault(); switchTab("tab-strategy"); }
    else if (e.key === "F1") { e.preventDefault(); switchTab("tab-quant"); }
  });
}

function switchTab(tabId) {
  if (!tabId) return;
  const targetId = tabId.startsWith("tab-") ? tabId : `tab-${tabId}`;

  document.querySelectorAll(".panel-tabs .tab-btn").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.target === targetId);
  });
  document.querySelectorAll(".quick-fkeys .fkey[data-tab]").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.tab === targetId);
  });
  document.querySelectorAll(".tab-content").forEach(content => {
    content.classList.toggle("active", content.id === targetId);
  });

  if (targetId === "tab-night" && !currentNightData) {
    const sel = document.getElementById("night-asset-select");
    loadDayNightAnomaly(sel ? sel.value : "SPY");
  } else if (targetId === "tab-hds") {
    loadHDSData(currentSymbol);
  }
}

// LOAD DATA
async function loadSymbolData(symbol, silent = false) {
  if (!silent) {
    document.getElementById("hero-symbol").textContent = symbol;
    document.getElementById("hero-name").textContent = "Loading market data...";
  }

  try {
    const res = await fetch(`/api/chart?symbol=${encodeURIComponent(symbol)}&range=${currentRange}&interval=${currentInterval}`);
    const data = await res.json();
    if (data.error) {
      console.error(data.error);
      return;
    }
    chartData = data;
    currentSymbol = data.symbol;

    updateHeroBar(data);
    renderChart();
    updateQuantMetrics(data.quant);
    updateFATable(data);
    updateOrderBook(data.price);
    updateNews(data.news);
    loadHDSData(data.symbol);
    highlightWatchlistRow(data.symbol);
    const orderSymInput = document.getElementById("order-sym");
    if (orderSymInput) orderSymInput.value = data.symbol;

    // Auto-run strategy backtest for the loaded symbol
    executeBacktest();
  } catch (err) {
    console.error("Failed to load chart data:", err);
  }
}

// HDS HOLDINGS & OWNERSHIP REGISTER (BLOOMBERG HDS <GO>)
async function loadHDSData(symbol) {
  try {
    const res = await fetch(`/api/ownership?symbol=${encodeURIComponent(symbol)}`);
    const data = await res.json();
    if (data.error) {
      console.error("[HDS ERROR]:", data.error);
      return;
    }
    updateHDSPanel(data);
  } catch (err) {
    console.error("Failed to load HDS ownership data:", err);
  }
}

function updateHDSPanel(data) {
  if (!data) return;

  const badge = document.getElementById("hds-filing-badge");
  if (badge) badge.textContent = data.exchange ? data.exchange.split(" ")[0] + " REGISTER" : "AUDITED";

  const sharesOut = document.getElementById("hds-shares-out");
  if (sharesOut) sharesOut.textContent = data.sharesOutstanding || "--";

  const freeFloat = document.getElementById("hds-free-float");
  if (freeFloat) freeFloat.textContent = data.freeFloatPct ? `${data.freeFloatPct}%` : "--";

  const top10 = document.getElementById("hds-top10-pct");
  if (top10) top10.textContent = data.top10Concentration ? `${data.top10Concentration}%` : "--";

  const b = data.breakdown || {};
  const barFor = document.getElementById("hds-bar-foreign");
  const barDom = document.getElementById("hds-bar-dom");
  const barIns = document.getElementById("hds-bar-insider");
  const barRet = document.getElementById("hds-bar-retail");

  if (barFor) barFor.style.width = `${b.foreignInstitutional || 25}%`;
  if (barDom) barDom.style.width = `${b.domesticInstitutional || 35}%`;
  if (barIns) barIns.style.width = `${b.insidersAndGovt || 25}%`;
  if (barRet) barRet.style.width = `${b.retailPublic || 15}%`;

  const pctFor = document.getElementById("hds-pct-foreign");
  if (pctFor) pctFor.textContent = `${b.foreignInstitutional || "--"}%`;
  const pctDom = document.getElementById("hds-pct-dom");
  if (pctDom) pctDom.textContent = `${b.domesticInstitutional || "--"}%`;
  const pctIns = document.getElementById("hds-pct-insider");
  if (pctIns) pctIns.textContent = `${b.insidersAndGovt || "--"}%`;
  const pctRet = document.getElementById("hds-pct-retail");
  if (pctRet) pctRet.textContent = `${b.retailPublic || "--"}%`;

  const tbody = document.getElementById("hds-table-body");
  if (tbody) {
    tbody.innerHTML = "";
    const holders = data.topShareholders || [];
    holders.forEach(h => {
      const tr = document.createElement("tr");
      tr.innerHTML = `
        <td style="color:#ffaa00; font-weight:700;">${h.rank}</td>
        <td>
          <span style="font-weight:600; color:#f0f6fc;">${h.name}</span><br>
          <span style="font-size:9px; color:#8b949e;">${h.type}</span>
        </td>
        <td align="right" style="color:#cbd5e0;">${h.shares}</td>
        <td align="right" style="color:#00e5ff; font-weight:700;">${h.pct}%</td>
      `;
      tbody.appendChild(tr);
    });
  }

  const insList = document.getElementById("hds-insiders-list");
  if (insList) {
    insList.innerHTML = "";
    const insiders = data.keyInsiders || [];
    if (!insiders.length) {
      insList.textContent = "No insider filings on record.";
    } else {
      insiders.forEach(ins => {
        const div = document.createElement("div");
        div.style.marginBottom = "4px";
        div.innerHTML = `<b style="color:#ffaa00;">${ins.name}</b> (${ins.role}): <span style="color:#00ff88;">${ins.stake}</span>`;
        insList.appendChild(div);
      });
    }
  }
}

// UPDATE HERO BAR
function updateHeroBar(data) {
  const sym = getCurSym();
  document.getElementById("hero-symbol").textContent = data.symbol;
  document.getElementById("hero-exchange").textContent = data.exchange;
  document.getElementById("hero-name").textContent = data.name;
  document.getElementById("hero-price").textContent = sym + data.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const isPos = data.change >= 0;
  const badge = document.getElementById("hero-change");
  badge.className = "asset-change-badge " + (isPos ? "bg-gain" : "bg-loss");
  document.getElementById("hero-chg-val").textContent = (isPos ? "+" : "") + sym + data.change.toFixed(2);
  document.getElementById("hero-chg-pct").textContent = (isPos ? "+" : "") + data.changePercent.toFixed(2) + "%";

  document.getElementById("hero-high").textContent = sym + data.dayHigh.toFixed(2);
  document.getElementById("hero-low").textContent = sym + data.dayLow.toFixed(2);
  document.getElementById("hero-52h").textContent = sym + data.fiftyTwoWeekHigh.toFixed(2);
  document.getElementById("hero-52l").textContent = sym + data.fiftyTwoWeekLow.toFixed(2);
}

// LOAD WATCHLIST
async function loadWatchlist() {
  try {
    const res = await fetch("/api/watchlist");
    watchlistData = await res.json();
    renderWatchlist("Kenya NSE");
    renderTickerTape(watchlistData);
  } catch (err) {
    console.error("Failed to load watchlist:", err);
  }
}

function renderWatchlist(category = "Kenya NSE", filterText = "") {
  const tbody = document.getElementById("watchlist-body");
  tbody.innerHTML = "";

  const filtered = watchlistData.filter(item => {
    let catMatch = false;
    if (category === "ALL") {
      catMatch = true;
    } else if (category === "Kenya NSE") {
      catMatch = item.category.includes("Kenya") && !item.category.includes("Funds") && !item.category.includes("FX & Bonds") && !item.category.includes("Indices");
    } else if (category === "Kenya Funds & MMFs") {
      catMatch = item.category.includes("Funds") || item.category.includes("MMF") || item.symbol.includes("MMF");
    } else if (category === "Kenya FX & Bonds") {
      catMatch = item.category.includes("FX & Bonds") || item.symbol.includes("TB") || item.symbol.includes("YB") || item.symbol.includes("KES=X");
    } else if (category === "Kenya Indices") {
      catMatch = item.category.includes("Indices");
    } else if (category === "Global") {
      catMatch = !item.symbol.includes(".KE") && !item.symbol.includes("KES") && !item.symbol.startsWith("KE");
    } else {
      catMatch = item.category === category;
    }
    const textMatch = !filterText || item.symbol.includes(filterText) || item.name.toUpperCase().includes(filterText);
    return catMatch && textMatch;
  });

  filtered.forEach(item => {
    const tr = document.createElement("tr");
    tr.className = "watchlist-row" + (item.symbol === currentSymbol ? " selected" : "");
    tr.dataset.symbol = item.symbol;
    const isPos = item.change >= 0;
    const itemSym = item.currency === "KES" ? "KSh " : "$";

    tr.innerHTML = `
      <td>
        <span class="sym-bold">${item.symbol}</span>
        <span class="sym-name-sub">${item.name}</span>
      </td>
      <td align="right">${itemSym}${item.price.toFixed(2)}</td>
      <td align="right" class="${isPos ? 'gain' : 'loss'}">${isPos ? '+' : ''}${item.change.toFixed(2)}</td>
      <td align="right" class="${isPos ? 'gain' : 'loss'}">${isPos ? '+' : ''}${item.changePercent.toFixed(2)}%</td>
    `;

    tr.addEventListener("click", () => {
      loadSymbolData(item.symbol);
    });
    tbody.appendChild(tr);
  });
}

function highlightWatchlistRow(symbol) {
  document.querySelectorAll(".watchlist-row").forEach(row => {
    row.classList.toggle("selected", row.dataset.symbol === symbol);
  });
}

function renderTickerTape(items) {
  const track = document.getElementById("ticker-tape");
  track.innerHTML = "";
  // Duplicate for smooth seamless loop
  const list = [...items, ...items];
  list.forEach(item => {
    const div = document.createElement("div");
    div.className = "tape-item";
    const isPos = item.change >= 0;
    const curSym = item.currency === "KES" ? "KSh " : "$";
    div.innerHTML = `
      <span class="tape-sym">${item.symbol}</span>
      <span class="tape-price">${curSym}${item.price.toFixed(2)}</span>
      <span class="tape-chg ${isPos ? 'gain' : 'loss'}">${isPos ? '+' : ''}${item.changePercent.toFixed(2)}%</span>
    `;
    div.addEventListener("click", () => loadSymbolData(item.symbol));
    track.appendChild(div);
  });
}

// STRATEGY LAB BACKTEST EXECUTION
async function executeBacktest() {
  const strat = document.getElementById("strat-select")?.value || "KENYA_ML_HEDGE";
  const fast = document.getElementById("param-fast")?.value || 10;
  const slow = document.getElementById("param-slow")?.value || 30;
  const rsi = document.getElementById("param-rsi")?.value || 14;

  const statusTag = document.getElementById("strat-status-tag");
  if (statusTag) statusTag.textContent = "CALCULATING...";

  try {
    const concentration = (parseFloat(fast) / 100).toFixed(2);
    const diversity = (parseFloat(slow) / 1000).toFixed(3);
    const url = `/api/backtest?symbol=${encodeURIComponent(currentSymbol)}&strategy=${strat}&fast=${fast}&slow=${slow}&rsi_period=${rsi}&concentration=${concentration}&diversity=${diversity}`;
    const res = await fetch(url);
    const data = await res.json();

    if (data.error) {
      if (statusTag) statusTag.textContent = "ERROR";
      return;
    }

    backtestResult = data;
    if (statusTag) statusTag.textContent = "COMPLETED";

    // Populate Results
    const stratRetEl = document.getElementById("res-strat-ret");
    stratRetEl.textContent = (data.strategyReturn >= 0 ? "+" : "") + data.strategyReturn.toFixed(2) + "%";
    stratRetEl.className = "m-val " + (data.strategyReturn >= 0 ? "highlight-green" : "highlight-red");

    const bnhRetEl = document.getElementById("res-bnh-ret");
    bnhRetEl.textContent = (data.buyAndHoldReturn >= 0 ? "+" : "") + data.buyAndHoldReturn.toFixed(2) + "%";
    bnhRetEl.className = "m-val " + (data.buyAndHoldReturn >= 0 ? "gain" : "loss");

    document.getElementById("res-win-rate").textContent = data.winRate.toFixed(1) + "%";
    document.getElementById("res-pf").textContent = data.profitFactor.toFixed(2);
    document.getElementById("res-trades-count").textContent = data.totalTrades;

    const alpha = data.strategyReturn - data.buyAndHoldReturn;
    const alphaEl = document.getElementById("res-alpha");
    alphaEl.textContent = (alpha >= 0 ? "+" : "") + alpha.toFixed(2) + "%";
    alphaEl.className = "m-val " + (alpha >= 0 ? "highlight-cyan" : "highlight-red");

    // Populate Trade Log
    const tbody = document.getElementById("trades-log-body");
    tbody.innerHTML = "";
    if (!data.trades || !data.trades.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="loading-cell">No trades triggered in this period</td></tr>';
    } else {
      const curSym = getCurSym();
      data.trades.slice().reverse().forEach(t => {
        const tr = document.createElement("tr");
        const entryD = new Date(t.entryDate * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const exitD = new Date(t.exitDate * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric" });
        const isWin = t.pnl >= 0;

        tr.innerHTML = `
          <td>${entryD}</td>
          <td>${exitD}</td>
          <td>${curSym}${t.entryPrice.toFixed(2)}</td>
          <td>${curSym}${t.exitPrice.toFixed(2)}</td>
          <td class="${isWin ? 'gain' : 'loss'}">${isWin ? '+' : ''}${t.pnl.toFixed(2)}%</td>
        `;
        tbody.appendChild(tr);
      });
    }

    renderChart();
  } catch (e) {
    console.error("Backtest failed:", e);
  }
}

// QUANT METRICS TAB
function updateQuantMetrics(q) {
  if (!q) return;
  document.getElementById("qm-vol").textContent = (q.annualizedVolatility || "--") + "%";
  document.getElementById("qm-vol30").textContent = (q.thirtyDayVolatility || "--") + "%";
  document.getElementById("qm-sharpe").textContent = q.sharpeRatio ?? "--";
  document.getElementById("qm-sortino").textContent = q.sortinoRatio ?? "--";
  document.getElementById("qm-mdd").textContent = (q.maxDrawdown || "--") + "%";
  document.getElementById("qm-var95").textContent = (q.var95 || "--") + "%";
  document.getElementById("qm-var99").textContent = (q.var99 || "--") + "%";
  document.getElementById("qm-zscore").textContent = q.zscore ?? "--";

  renderDistributionChart(q.distribution);
}

function renderDistributionChart(distribution) {
  if (!distribution || !distribution.length) return;
  const canvas = document.getElementById("dist-chart");
  const ctx = canvas.getContext("2d");
  const w = canvas.width = canvas.parentElement.clientWidth;
  const h = canvas.height = 110;

  ctx.clearRect(0, 0, w, h);

  const maxCount = Math.max(...distribution.map(d => d.count), 1);
  const barW = (w - 20) / distribution.length;

  distribution.forEach((d, i) => {
    const barH = (d.count / maxCount) * (h - 26);
    const x = 10 + i * barW;
    const y = h - 20 - barH;

    const isMidNeg = d.mid < 0;
    ctx.fillStyle = isMidNeg ? "rgba(255, 51, 102, 0.75)" : "rgba(0, 230, 118, 0.75)";
    ctx.fillRect(x + 1, y, barW - 2, barH);

    // Label every 4th bin
    if (i % 4 === 0) {
      ctx.fillStyle = "#8b949e";
      ctx.font = "9px 'JetBrains Mono'";
      ctx.textAlign = "center";
      ctx.fillText(d.mid + "%", x + barW / 2, h - 5);
    }
  });
}

// FA TABLE
function updateFATable(d) {
  const sym = getCurSym();
  document.getElementById("fa-sym").textContent = d.symbol;
  document.getElementById("fa-ex").textContent = d.exchange;
  document.getElementById("fa-cur").textContent = d.currency;
  document.getElementById("fa-52h").textContent = sym + d.fiftyTwoWeekHigh.toFixed(2);
  document.getElementById("fa-52l").textContent = sym + d.fiftyTwoWeekLow.toFixed(2);

  const q = d.quant || {};
  document.getElementById("fa-exp-ret").textContent = (q.annualizedReturn ? q.annualizedReturn + "%" : "--");
  document.getElementById("fa-skew").textContent = q.skewness ?? "--";
  document.getElementById("fa-kurt").textContent = q.kurtosis ?? "--";
}

// ORDER BOOK SIMULATOR
function updateOrderBook(midPrice) {
  const asksDeck = document.getElementById("book-asks");
  const bidsDeck = document.getElementById("book-bids");
  const sym = getCurSym();
  document.getElementById("book-mid").textContent = sym + midPrice.toFixed(2);

  asksDeck.innerHTML = "";
  bidsDeck.innerHTML = "";

  const levels = 8;
  const spread = midPrice > 100 ? 0.25 : 0.05;
  document.getElementById("book-spread").textContent = `SPREAD: ${sym}${spread.toFixed(2)}`;

  let cumAsk = 0, cumBid = 0;
  const asks = [], bids = [];

  for (let i = levels; i >= 1; i--) {
    const px = midPrice + (spread / 2) + i * (spread * 0.5);
    const sz = Math.floor(500 + Math.random() * 4000);
    cumAsk += sz;
    asks.push({ px, sz, cum: cumAsk });
  }

  for (let i = 1; i <= levels; i++) {
    const px = midPrice - (spread / 2) - i * (spread * 0.5);
    const sz = Math.floor(500 + Math.random() * 4000);
    cumBid += sz;
    bids.push({ px, sz, cum: cumBid });
  }

  const maxVol = Math.max(cumAsk, cumBid);

  asks.forEach(a => {
    const row = document.createElement("div");
    row.className = "ladder-row ask";
    const barPct = (a.cum / maxVol) * 100;
    row.innerHTML = `
      <div class="ladder-bar" style="width: ${barPct}%"></div>
      <span class="l-px">${sym}${a.px.toFixed(2)}</span>
      <span class="l-sz">${a.sz.toLocaleString()}</span>
    `;
    asksDeck.appendChild(row);
  });

  bids.forEach(b => {
    const row = document.createElement("div");
    row.className = "ladder-row bid";
    const barPct = (b.cum / maxVol) * 100;
    row.innerHTML = `
      <div class="ladder-bar" style="width: ${barPct}%"></div>
      <span class="l-px">${sym}${b.px.toFixed(2)}</span>
      <span class="l-sz">${b.sz.toLocaleString()}</span>
    `;
    bidsDeck.appendChild(row);
  });
}

// NEWS FEED
function updateNews(newsItems) {
  const container = document.getElementById("news-feed");
  if (!newsItems || !newsItems.length) {
    container.innerHTML = '<div class="news-loading">No active wire items</div>';
    return;
  }
  container.innerHTML = "";
  newsItems.forEach(n => {
    const div = document.createElement("div");
    div.className = "news-item";
    div.innerHTML = `
      <div class="news-meta">
        <span class="news-src">${n.source}</span>
        <span>${n.time} UTC</span>
      </div>
      <div class="news-title">${n.title}</div>
      <span class="news-sent sent-${n.sentiment}">${n.sentiment}</span>
    `;
    container.appendChild(div);
  });
}

// TECHNICAL INDICATORS CALCULATION
function calcSMA(candles, period) {
  const result = new Array(candles.length).fill(null);
  for (let i = period - 1; i < candles.length; i++) {
    let sum = 0;
    for (let j = 0; j < period; j++) sum += candles[i - j].close;
    result[i] = sum / period;
  }
  return result;
}

function calcBollingerBands(candles, period = 20, mult = 2) {
  const sma = calcSMA(candles, period);
  const upper = new Array(candles.length).fill(null);
  const lower = new Array(candles.length).fill(null);

  for (let i = period - 1; i < candles.length; i++) {
    const mean = sma[i];
    let varianceSum = 0;
    for (let j = 0; j < period; j++) {
      const diff = candles[i - j].close - mean;
      varianceSum += diff * diff;
    }
    const std = Math.sqrt(varianceSum / period);
    upper[i] = mean + mult * std;
    lower[i] = mean - mult * std;
  }
  return { sma, upper, lower };
}

function calcRSI(candles, period = 14) {
  const rsi = new Array(candles.length).fill(null);
  if (candles.length <= period) return rsi;

  let gains = 0, losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff >= 0) gains += diff;
    else losses += Math.abs(diff);
  }

  let avgGain = gains / period;
  let avgLoss = losses / period;
  rsi[period] = 100 - (100 / (1 + (avgLoss === 0 ? 100 : avgGain / avgLoss)));

  for (let i = period + 1; i < candles.length; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? Math.abs(diff) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    const rs = avgLoss === 0 ? 100 : avgGain / avgLoss;
    rsi[i] = 100 - (100 / (1 + rs));
  }
  return rsi;
}

// MAIN CANVAS CHART RENDERER
function renderChart() {
  const wrapper = document.getElementById("canvas-wrapper");
  const canvas = document.getElementById("main-chart");
  const ctx = canvas.getContext("2d");

  const width = canvas.width = wrapper.clientWidth;
  const height = canvas.height = wrapper.clientHeight;

  ctx.clearRect(0, 0, width, height);

  if (chartType === "night") {
    renderDayNightChart(ctx, width, height);
    return;
  }

  if (!chartData || !chartData.candles || !chartData.candles.length) return;

  const candles = chartData.candles;
  const showRSI = overlays.rsi;
  const curSym = getCurSym();

  // Chart partition areas
  const paddingRight = 75;
  const paddingLeft = 10;
  const paddingTop = 20;
  const rsiHeight = showRSI ? Math.floor(height * 0.22) : 0;
  const volumeHeight = Math.floor(height * 0.15);
  const mainHeight = height - rsiHeight - 30; // space for dates
  const priceAreaHeight = mainHeight - volumeHeight - paddingTop;

  // Calculate Indicator Series
  const sma20 = calcSMA(candles, 20);
  const sma50 = calcSMA(candles, 50);
  const bb = calcBollingerBands(candles, 20, 2);
  const rsi = calcRSI(candles, 14);

  // Update Legend chip values
  const lastIdx = hoverIndex >= 0 ? hoverIndex : candles.length - 1;
  document.getElementById("val-sma20").textContent = sma20[lastIdx] ? curSym + sma20[lastIdx].toFixed(2) : "--";
  document.getElementById("val-sma50").textContent = sma50[lastIdx] ? curSym + sma50[lastIdx].toFixed(2) : "--";
  document.getElementById("val-rsi").textContent = rsi[lastIdx] ? rsi[lastIdx].toFixed(1) : "--";

  // Price Extents
  let minP = Infinity, maxP = -Infinity;
  candles.forEach((c, idx) => {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
    if (overlays.bb && bb.lower[idx] !== null) {
      if (bb.lower[idx] < minP) minP = bb.lower[idx];
      if (bb.upper[idx] > maxP) maxP = bb.upper[idx];
    }
  });

  const pMargin = (maxP - minP) * 0.06;
  minP -= pMargin;
  maxP += pMargin;

  const maxVol = Math.max(...candles.map(c => c.volume), 1);

  // Coordinate transforms
  const chartWidth = width - paddingLeft - paddingRight;
  const stepX = chartWidth / candles.length;
  const getX = (i) => paddingLeft + i * stepX + stepX / 2;
  const getY = (p) => paddingTop + (1 - (p - minP) / (maxP - minP)) * priceAreaHeight;

  // 1. Grid Lines
  ctx.strokeStyle = "#161c26";
  ctx.lineWidth = 1;
  const priceSteps = 6;
  for (let i = 0; i <= priceSteps; i++) {
    const pVal = minP + (i / priceSteps) * (maxP - minP);
    const y = getY(pVal);
    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();

    // Price label on axis
    ctx.fillStyle = "#8b949e";
    ctx.font = "10px 'JetBrains Mono'";
    ctx.textAlign = "left";
    ctx.fillText(curSym + pVal.toFixed(2), width - paddingRight + 6, y + 3);
  }

  // 2. Bollinger Bands Envelope
  if (overlays.bb) {
    ctx.fillStyle = "rgba(0, 229, 255, 0.05)";
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < candles.length; i++) {
      if (bb.upper[i] !== null) {
        const x = getX(i);
        const y = getY(bb.upper[i]);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
    }
    for (let i = candles.length - 1; i >= 0; i--) {
      if (bb.lower[i] !== null) {
        ctx.lineTo(getX(i), getY(bb.lower[i]));
      }
    }
    ctx.closePath();
    ctx.fill();

    // Upper / Lower border lines
    ctx.strokeStyle = "rgba(0, 229, 255, 0.35)";
    ctx.lineWidth = 1;
    [bb.upper, bb.lower].forEach(line => {
      ctx.beginPath();
      let first = true;
      for (let i = 0; i < candles.length; i++) {
        if (line[i] !== null) {
          const x = getX(i), y = getY(line[i]);
          if (first) { ctx.moveTo(x, y); first = false; }
          else ctx.lineTo(x, y);
        }
      }
      ctx.stroke();
    });
  }

  // 3. Volume Histogram
  const volTopY = paddingTop + priceAreaHeight;
  candles.forEach((c, i) => {
    const x = getX(i);
    const volH = (c.volume / maxVol) * volumeHeight;
    const y = volTopY + volumeHeight - volH;
    const isUp = c.close >= c.open;
    ctx.fillStyle = isUp ? "rgba(0, 230, 118, 0.25)" : "rgba(255, 51, 102, 0.25)";
    const barW = Math.max(1, stepX * 0.7);
    ctx.fillRect(x - barW / 2, y, barW, volH);
  });

  // 4. Main Price Series (Candles or Area)
  if (chartType === "candle") {
    const candleW = Math.max(2, stepX * 0.7);
    candles.forEach((c, i) => {
      const x = getX(i);
      const isUp = c.close >= c.open;
      const col = isUp ? "#00e676" : "#ff3366";

      // Wick
      ctx.strokeStyle = col;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, getY(c.high));
      ctx.lineTo(x, getY(c.low));
      ctx.stroke();

      // Body
      const openY = getY(c.open);
      const closeY = getY(c.close);
      const bodyY = Math.min(openY, closeY);
      const bodyH = Math.max(2, Math.abs(closeY - openY));

      ctx.fillStyle = col;
      ctx.fillRect(x - candleW / 2, bodyY, candleW, bodyH);
    });
  } else {
    // Area / Mountain chart
    const grad = ctx.createLinearGradient(0, paddingTop, 0, paddingTop + priceAreaHeight);
    grad.addColorStop(0, "rgba(255, 170, 0, 0.35)");
    grad.addColorStop(1, "rgba(255, 170, 0, 0.0)");

    ctx.beginPath();
    ctx.moveTo(getX(0), getY(candles[0].close));
    for (let i = 1; i < candles.length; i++) {
      ctx.lineTo(getX(i), getY(candles[i].close));
    }
    ctx.lineTo(getX(candles.length - 1), paddingTop + priceAreaHeight);
    ctx.lineTo(getX(0), paddingTop + priceAreaHeight);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Top line
    ctx.strokeStyle = "#ffaa00";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(getX(0), getY(candles[0].close));
    for (let i = 1; i < candles.length; i++) {
      ctx.lineTo(getX(i), getY(candles[i].close));
    }
    ctx.stroke();
  }

  // 5. Moving Averages Overlay
  const drawLineSeries = (data, color, width = 1.5) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < candles.length; i++) {
      if (data[i] !== null) {
        const x = getX(i), y = getY(data[i]);
        if (!started) { ctx.moveTo(x, y); started = true; }
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();
  };

  if (overlays.sma20) drawLineSeries(sma20, "#ffaa00");
  if (overlays.sma50) drawLineSeries(sma50, "#00e5ff");

  // 6. Strategy Buy / Sell Signals Overlay
  if (overlays.signals && backtestResult && backtestResult.signals) {
    const signals = backtestResult.signals;
    ctx.font = "bold 11px 'JetBrains Mono'";
    ctx.textAlign = "center";

    for (let i = 0; i < Math.min(candles.length, signals.length); i++) {
      const sig = signals[i];
      const x = getX(i);

      if (sig === 1) {
        // BUY Signal Marker
        const y = getY(candles[i].low) + 14;
        ctx.fillStyle = "#00e676";
        ctx.fillText("▲ BUY", x, y);
      } else if (sig === -1) {
        // SELL Signal Marker
        const y = getY(candles[i].high) - 6;
        ctx.fillStyle = "#ff3366";
        ctx.fillText("▼ SELL", x, y);
      }
    }
  }

  // 7. Sub-chart: RSI
  if (showRSI) {
    const rsiTop = height - rsiHeight - 20;
    const rsiPlotH = rsiHeight - 15;

    // Sub-panel border
    ctx.strokeStyle = "#212936";
    ctx.strokeRect(paddingLeft, rsiTop, chartWidth, rsiPlotH);

    // Levels 30 and 70
    const getYRSI = (val) => rsiTop + (1 - val / 100) * rsiPlotH;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.1)";
    ctx.setLineDash([4, 4]);
    [30, 70].forEach(lvl => {
      const y = getYRSI(lvl);
      ctx.beginPath();
      ctx.moveTo(paddingLeft, y);
      ctx.lineTo(paddingLeft + chartWidth, y);
      ctx.stroke();

      ctx.fillStyle = "#8b949e";
      ctx.font = "9px 'JetBrains Mono'";
      ctx.fillText(lvl, width - paddingRight + 6, y + 3);
    });
    ctx.setLineDash([]);

    // RSI line
    ctx.strokeStyle = "#d500f9";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let first = true;
    for (let i = 0; i < candles.length; i++) {
      if (rsi[i] !== null) {
        const x = getX(i), y = getYRSI(rsi[i]);
        if (first) { ctx.moveTo(x, y); first = false; }
        else ctx.lineTo(x, y);
      }
    }
    ctx.stroke();

    ctx.fillStyle = "#d500f9";
    ctx.font = "10px 'JetBrains Mono'";
    ctx.fillText("RSI (14)", paddingLeft + 6, rsiTop + 14);
  }

  // 8. Interactive Crosshair & Tooltip
  if (hoverIndex >= 0 && hoverIndex < candles.length) {
    const hCandle = candles[hoverIndex];
    const crossX = getX(hoverIndex);
    const crossY = getY(hCandle.close);

    ctx.strokeStyle = "rgba(255, 170, 0, 0.4)";
    ctx.setLineDash([3, 3]);

    // Vertical line
    ctx.beginPath();
    ctx.moveTo(crossX, paddingTop);
    ctx.lineTo(crossX, height - 20);
    ctx.stroke();

    // Horizontal line
    ctx.beginPath();
    ctx.moveTo(paddingLeft, crossY);
    ctx.lineTo(width - paddingRight, crossY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Update Tooltip
    const dStr = new Date(hCandle.time * 1000).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const isUp = hCandle.close >= hCandle.open;
    const tt = document.getElementById("chart-tooltip");
    tt.style.display = "block";
    tt.style.left = Math.min(width - 180, Math.max(20, crossX - 80)) + "px";
    tt.style.top = "30px";
    tt.innerHTML = `
      <b style="color: #ffaa00;">${chartData.symbol}</b> | ${dStr}<br>
      O: ${curSym}${hCandle.open.toFixed(2)} | H: ${curSym}${hCandle.high.toFixed(2)}<br>
      L: ${curSym}${hCandle.low.toFixed(2)} | C: <span style="color: ${isUp ? '#00e676' : '#ff3366'}; font-weight:700;">${curSym}${hCandle.close.toFixed(2)}</span><br>
      VOL: ${hCandle.volume.toLocaleString()}<br>
      ${overlays.sma20 && sma20[hoverIndex] ? `SMA20: ${curSym}${sma20[hoverIndex].toFixed(2)}<br>` : ''}
      ${showRSI && rsi[hoverIndex] ? `RSI: ${rsi[hoverIndex].toFixed(1)}` : ''}
    `;
  }
}

function onChartMouseMove(e) {
  const canvas = document.getElementById("main-chart");
  const rect = canvas.getBoundingClientRect();
  const mouseX = e.clientX - rect.left;

  const paddingLeft = 10;
  const paddingRight = 75;
  const chartWidth = canvas.width - paddingLeft - paddingRight;

  if (chartType === "night") {
    if (!currentNightData || !currentNightData.points || !currentNightData.points.length) return;
    if (mouseX < paddingLeft || mouseX > paddingLeft + chartWidth) {
      hoverIndex = -1;
      document.getElementById("chart-tooltip").style.display = "none";
      renderChart();
      return;
    }
    const pts = currentNightData.points;
    const stepX = chartWidth / (pts.length - 1 || 1);
    const idx = Math.round((mouseX - paddingLeft) / stepX);
    hoverIndex = Math.min(pts.length - 1, Math.max(0, idx));
    renderChart();
    return;
  }

  if (!chartData || !chartData.candles || !chartData.candles.length) return;
  if (mouseX < paddingLeft || mouseX > paddingLeft + chartWidth) {
    hoverIndex = -1;
    document.getElementById("chart-tooltip").style.display = "none";
    renderChart();
    return;
  }

  const stepX = chartWidth / chartData.candles.length;
  const idx = Math.floor((mouseX - paddingLeft) / stepX);
  hoverIndex = Math.min(chartData.candles.length - 1, Math.max(0, idx));
  renderChart();
}

// ============================================================
//  BRUCE KNUTESON DAY VS. NIGHT ANOMALY ENGINE & RENDERER
// ============================================================
async function loadDayNightAnomaly(symbol = "SPY") {
  currentNightAsset = symbol;
  try {
    const res = await fetch(`/api/day-night-anomaly?symbol=${encodeURIComponent(symbol)}`);
    const data = await res.json();
    if (data.error) {
      console.error("[DAY/NIGHT ERROR]:", data.error);
      return;
    }
    currentNightData = data;
    updateDayNightMatrix(data);
    if (chartType === "night") {
      renderChart();
    }
  } catch (err) {
    console.error("Failed to load Day/Night anomaly data:", err);
  }
}

function updateDayNightMatrix(data) {
  if (!data || !data.stats) return;
  const s = data.stats;

  const setField = (id, val, cls) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = val;
    if (cls) el.className = cls;
  };

  // 1. Night Only
  if (s.night) {
    setField("night-tot-ret", (s.night.totalReturn >= 0 ? "+" : "") + s.night.totalReturn.toLocaleString() + "%", "nc-val highlight-green");
    setField("night-ann-ret", s.night.annReturn + "%", "nc-val highlight-green");
    setField("night-vol", s.night.vol + "%", "nc-val");
    setField("night-sharpe", s.night.sharpe, "nc-val highlight-green");
    setField("night-maxdd", s.night.maxDrawdown + "%", "nc-val highlight-amber");
  }

  // 2. Buy & Hold
  if (s.hold) {
    setField("hold-tot-ret", (s.hold.totalReturn >= 0 ? "+" : "") + s.hold.totalReturn.toLocaleString() + "%", "nc-val highlight-cyan");
    setField("hold-ann-ret", s.hold.annReturn + "%", "nc-val highlight-cyan");
    setField("hold-vol", s.hold.vol + "%", "nc-val");
    setField("hold-sharpe", s.hold.sharpe, "nc-val");
    setField("hold-maxdd", s.hold.maxDrawdown + "%", "nc-val highlight-red");
  }

  // 3. Day Only
  if (s.day) {
    const dPos = s.day.totalReturn >= 0;
    setField("day-tot-ret", (dPos ? "+" : "") + s.day.totalReturn.toLocaleString() + "%", "nc-val " + (dPos ? "highlight-green" : "highlight-red"));
    setField("day-ann-ret", s.day.annReturn + "%", "nc-val " + (s.day.annReturn >= 0 ? "highlight-green" : "highlight-red"));
    setField("day-vol", s.day.vol + "%", "nc-val");
    setField("day-sharpe", s.day.sharpe, "nc-val " + (s.day.sharpe >= 0 ? "highlight-green" : "highlight-red"));
    setField("day-maxdd", s.day.maxDrawdown + "%", "nc-val highlight-red");
  }
}

function renderDayNightChart(ctx, width, height) {
  if (!currentNightData || !currentNightData.points || !currentNightData.points.length) {
    ctx.fillStyle = "#ffaa00";
    ctx.font = "13px 'JetBrains Mono'";
    ctx.textAlign = "center";
    ctx.fillText("LOADING BRUCE KNUTESON DAY/NIGHT ANOMALY ENGINE...", width / 2, height / 2);
    loadDayNightAnomaly(currentNightAsset);
    return;
  }

  const pts = currentNightData.points;
  const paddingLeft = 15;
  const paddingRight = 85;
  const paddingTop = 45;
  const paddingBottom = 30;
  const chartW = width - paddingLeft - paddingRight;
  const chartH = height - paddingTop - paddingBottom;

  // Find min and max across night, hold, day
  let minV = Infinity, maxV = -Infinity;
  pts.forEach(p => {
    if (p.night < minV) minV = p.night;
    if (p.night > maxV) maxV = p.night;
    if (p.hold < minV) minV = p.hold;
    if (p.hold > maxV) maxV = p.hold;
    if (p.day < minV) minV = p.day;
    if (p.day > maxV) maxV = p.day;
  });

  // Ensure baseline 1.0 is clearly framed
  minV = Math.min(minV, 0.9);
  maxV = Math.max(maxV, 1.1);

  // 8% vertical margin
  const margin = (maxV - minV) * 0.08;
  minV = Math.max(0.05, minV - margin);
  maxV = maxV + margin;

  const getX = (i) => paddingLeft + (i / (pts.length - 1 || 1)) * chartW;
  const getY = (v) => paddingTop + (1 - (v - minV) / (maxV - minV)) * chartH;

  // 1. Grid Lines & Right Axis
  ctx.strokeStyle = "#161c26";
  ctx.lineWidth = 1;
  const numSteps = 7;
  for (let s = 0; s <= numSteps; s++) {
    const val = minV + (s / numSteps) * (maxV - minV);
    const y = getY(val);

    ctx.beginPath();
    ctx.moveTo(paddingLeft, y);
    ctx.lineTo(width - paddingRight, y);
    ctx.stroke();

    const retPct = Math.round((val - 1) * 100);
    const sign = retPct >= 0 ? "+" : "";
    ctx.fillStyle = "#8b949e";
    ctx.font = "10px 'JetBrains Mono'";
    ctx.textAlign = "left";
    ctx.fillText(`${val.toFixed(1)}x (${sign}${retPct}%)`, width - paddingRight + 6, y + 3);
  }

  // Baseline 1.0x (Capital Break-Even Line)
  const baselineY = getY(1.0);
  ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(paddingLeft, baselineY);
  ctx.lineTo(width - paddingRight, baselineY);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = "#ffffff";
  ctx.font = "9px 'JetBrains Mono'";
  ctx.textAlign = "left";
  ctx.fillText("1.0x BASE", width - paddingRight + 6, baselineY + 3);

  // 2. Night Return Series Area Glow (Green #00e676)
  const nightGrad = ctx.createLinearGradient(0, paddingTop, 0, paddingTop + chartH);
  nightGrad.addColorStop(0, "rgba(0, 230, 118, 0.18)");
  nightGrad.addColorStop(1, "rgba(0, 230, 118, 0.0)");

  ctx.beginPath();
  ctx.moveTo(getX(0), getY(pts[0].night));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(getX(i), getY(pts[i].night));
  }
  ctx.lineTo(getX(pts.length - 1), baselineY);
  ctx.lineTo(getX(0), baselineY);
  ctx.closePath();
  ctx.fillStyle = nightGrad;
  ctx.fill();

  // Draw Night Stroke
  ctx.strokeStyle = "#00e676";
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(getX(0), getY(pts[0].night));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(getX(i), getY(pts[i].night));
  }
  ctx.stroke();

  // 3. Buy & Hold Series (Cyan #00e5ff)
  ctx.strokeStyle = "#00e5ff";
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(getX(0), getY(pts[0].hold));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(getX(i), getY(pts[i].hold));
  }
  ctx.stroke();

  // 4. Day Return Series (Red/Coral #ff3366)
  ctx.strokeStyle = "#ff3366";
  ctx.lineWidth = 2.0;
  ctx.beginPath();
  ctx.moveTo(getX(0), getY(pts[0].day));
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(getX(i), getY(pts[i].day));
  }
  ctx.stroke();

  // 5. Date Labels along bottom axis
  const dateStep = Math.max(1, Math.floor(pts.length / 7));
  ctx.fillStyle = "#8b949e";
  ctx.font = "10px 'JetBrains Mono'";
  ctx.textAlign = "center";
  for (let i = 0; i < pts.length; i += dateStep) {
    const x = getX(i);
    const dateStr = pts[i].date;
    ctx.fillText(dateStr, x, height - 10);
  }

  // 6. Bloomberg Header & Live Stat Badges on Canvas
  ctx.fillStyle = "#ffaa00";
  ctx.font = "bold 12px 'JetBrains Mono'";
  ctx.textAlign = "left";
  ctx.fillText("BRUCE KNUTESON // DAY VS. NIGHT ANOMALY", paddingLeft, 18);

  ctx.fillStyle = "#8b949e";
  ctx.font = "10px 'JetBrains Mono'";
  ctx.fillText(`${currentNightData.name} (${currentNightData.period}) | ${currentNightData.totalTradingDays.toLocaleString()} SESSIONS`, paddingLeft, 34);

  // Top Legend Pills
  const stats = currentNightData.stats || {};
  const nRet = stats.night ? `+${stats.night.totalReturn}%` : "";
  const hRet = stats.hold ? `+${stats.hold.totalReturn}%` : "";
  const dRet = stats.day ? `${stats.day.totalReturn >= 0 ? '+' : ''}${stats.day.totalReturn}%` : "";

  ctx.textAlign = "right";
  let legX = width - paddingRight;

  ctx.font = "bold 11px 'JetBrains Mono'";
  ctx.fillStyle = "#ff3366";
  ctx.fillText(`☀️ DAY: ${dRet}`, legX, 20);

  ctx.fillStyle = "#00e5ff";
  ctx.fillText(`📈 HOLD: ${hRet}`, legX - 130, 20);

  ctx.fillStyle = "#00e676";
  ctx.fillText(`🌙 NIGHT: ${nRet}`, legX - 280, 20);

  // 7. Interactive Crosshair & Tooltip
  if (hoverIndex >= 0 && hoverIndex < pts.length) {
    const hp = pts[hoverIndex];
    const hX = getX(hoverIndex);

    // Vertical line
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(hX, paddingTop);
    ctx.lineTo(hX, height - paddingBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing marker dots
    const drawDot = (y, col) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.arc(hX, y, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#0d1117";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    };
    drawDot(getY(hp.night), "#00e676");
    drawDot(getY(hp.hold), "#00e5ff");
    drawDot(getY(hp.day), "#ff3366");

    // Tooltip
    const tt = document.getElementById("chart-tooltip");
    if (tt) {
      tt.style.display = "block";
      tt.style.left = Math.min(width - 220, Math.max(20, hX - 90)) + "px";
      tt.style.top = "45px";
      const nPct = ((hp.night - 1) * 100).toFixed(1);
      const hPct = ((hp.hold - 1) * 100).toFixed(1);
      const dPct = ((hp.day - 1) * 100).toFixed(1);

      tt.innerHTML = `
        <b style="color: #ffaa00;">${currentNightData.symbol}</b> | ${hp.date}<br>
        <span style="color: #00e676; font-weight:700;">🌙 NIGHT:</span> ${hp.night.toFixed(2)}x (${nPct >= 0 ? '+' : ''}${nPct}%)<br>
        <span style="color: #00e5ff; font-weight:700;">📈 HOLD:</span> ${hp.hold.toFixed(2)}x (${hPct >= 0 ? '+' : ''}${hPct}%)<br>
        <span style="color: #ff3366; font-weight:700;">☀️ DAY:</span> ${hp.day.toFixed(2)}x (${dPct >= 0 ? '+' : ''}${dPct}%)
      `;
    }
  }
}

// ============================================================
//  4TH STREET LIVE TICK & REAL-TIME CANDLE ENGINE
// ============================================================
let isTickStreaming = false;

function startLiveTickStream() {
  if (isTickStreaming) return;
  isTickStreaming = true;

  setInterval(async () => {
    try {
      const res = await fetch("/api/tick");
      if (!res.ok) return;
      const ticks = await res.json();
      if (!Array.isArray(ticks) || !ticks.length) return;

      // 1. Update Active Instrument & Move Candle Live
      const activeTick = ticks.find(t => t.symbol === currentSymbol);
      if (activeTick && chartData) {
        const oldPrice = chartData.price;
        const newPrice = activeTick.price;
        const priceChanged = oldPrice !== newPrice;

        chartData.price = newPrice;
        chartData.dayHigh = Math.max(chartData.dayHigh || newPrice, newPrice);
        chartData.dayLow = Math.min(chartData.dayLow || newPrice, newPrice);
        chartData.change = activeTick.change;
        chartData.changePercent = activeTick.changePercent;

        updateHeroBar(chartData);

        if (priceChanged) {
          const heroPriceEl = document.getElementById("hero-price");
          if (heroPriceEl) {
            heroPriceEl.classList.remove("flash-up", "flash-down");
            void heroPriceEl.offsetWidth; // Force CSS reflow
            heroPriceEl.classList.add(newPrice >= oldPrice ? "flash-up" : "flash-down");
          }
        }

        // Real-Time Candle Movement: update the current live candle
        if (chartData.candles && chartData.candles.length > 0) {
          const lastCandle = chartData.candles[chartData.candles.length - 1];
          lastCandle.close = newPrice;
          lastCandle.high = Math.max(lastCandle.high, newPrice);
          lastCandle.low = Math.min(lastCandle.low, newPrice);
          if (activeTick.tickChange !== 0) {
            lastCandle.volume = (lastCandle.volume || 0) + Math.floor(Math.random() * 200 + 40);
          }
          renderChart();
        }

        // Live Depth Orderbook Update
        updateOrderBook(newPrice);
      }

      // 2. Animate Watchlist and Ticker Tape
      ticks.forEach(t => {
        // Update model
        const wItem = watchlistData.find(w => w.symbol === t.symbol);
        if (wItem) {
          wItem.price = t.price;
          wItem.change = t.change;
          wItem.changePercent = t.changePercent;
        }

        // Update DOM row
        const row = document.querySelector(`.watchlist-row[data-symbol="${t.symbol}"]`);
        if (row && row.children.length >= 4) {
          const priceCell = row.children[1];
          const chgCell = row.children[2];
          const pctCell = row.children[3];
          const isPos = t.change >= 0;
          const itemSym = (t.symbol.includes(".KE") || t.symbol.includes("KES") || t.symbol.startsWith("KE")) ? "KSh " : "$";

          if (priceCell) {
            const oldVal = parseFloat(priceCell.textContent.replace(/[^0-9.-]+/g, ""));
            priceCell.textContent = `${itemSym}${t.price.toFixed(2)}`;
            if (!isNaN(oldVal) && oldVal !== t.price) {
              priceCell.classList.remove("flash-up", "flash-down");
              void priceCell.offsetWidth;
              priceCell.classList.add(t.price >= oldVal ? "flash-up" : "flash-down");
            }
          }
          if (chgCell) {
            chgCell.className = isPos ? "gain" : "loss";
            chgCell.textContent = `${isPos ? '+' : ''}${t.change.toFixed(2)}`;
          }
          if (pctCell) {
            pctCell.className = isPos ? "gain" : "loss";
            pctCell.textContent = `${isPos ? '+' : ''}${t.changePercent.toFixed(2)}%`;
          }
        }

        // Update Ribbon Ticker Tape Item
        const tapeItems = document.querySelectorAll(".tape-item");
        tapeItems.forEach(tItem => {
          const symEl = tItem.querySelector(".tape-sym");
          if (symEl && symEl.textContent === t.symbol) {
            const pEl = tItem.querySelector(".tape-price");
            const cEl = tItem.querySelector(".tape-chg");
            const curSym = (t.symbol.includes(".KE") || t.symbol.includes("KES") || t.symbol.startsWith("KE")) ? "KSh " : "$";
            const isPos = t.change >= 0;
            if (pEl) pEl.textContent = `${curSym}${t.price.toFixed(2)}`;
            if (cEl) {
              cEl.className = `tape-chg ${isPos ? 'gain' : 'loss'}`;
              cEl.textContent = `${isPos ? '+' : ''}${t.changePercent.toFixed(2)}%`;
            }
          }
        });
      });

      // 3. Update 4th Street Portfolio MTM & Accrue MMF Carry Live
      updatePortfolioLive(ticks);

    } catch (e) {
      // Background tick fail-safe
    }
  }, 1000);
}

// ============================================================
//  4TH STREET QUANTITATIVE DESK (KES 1,000,000 PORTFOLIO)
// ============================================================

let portfolio = {
  cash: 1000000.0,
  positions: [],
  realizedPnl: 0.0,
  lastCarryTime: Date.now()
};

function initPortfolio() {
  try {
    const saved = localStorage.getItem("4th_street_portfolio");
    if (saved) {
      portfolio = JSON.parse(saved);
      if (!Array.isArray(portfolio.positions)) portfolio.positions = [];
    }
  } catch (e) {
    console.warn("Using default portfolio state:", e);
  }
  renderPortfolioUI();
}

function savePortfolio() {
  try {
    localStorage.setItem("4th_street_portfolio", JSON.stringify(portfolio));
  } catch (e) {}
}

function resetPortfolio() {
  if (confirm("Reset 4th Street Trading Desk to KES 1,000,000.00 cash?")) {
    portfolio = {
      cash: 1000000.0,
      positions: [],
      realizedPnl: 0.0,
      lastCarryTime: Date.now()
    };
    savePortfolio();
    renderPortfolioUI();
    showToast("4th Street Desk reset to KES 1,000,000.00 cash");
  }
}

function getLatestPrice(symbol) {
  if (chartData && chartData.symbol === symbol && chartData.price) {
    return chartData.price;
  }
  const wItem = watchlistData.find(w => w.symbol === symbol);
  if (wItem && wItem.price) return wItem.price;
  return 100.0;
}

function handlePlaceOrder(orderType) {
  const sym = currentSymbol;
  const allocEl = document.getElementById("order-amount-preset");
  const allocKes = parseFloat(allocEl ? allocEl.value : 250000);

  if (orderType === "HEDGE") {
    // 1-Click ML Hedge: Long current symbol, Short correlated peer
    let peerSym = "KCB.KE";
    if (sym === "KCB.KE") peerSym = "EQTY.KE";
    else if (sym === "SCOM.KE") peerSym = "USDKES=X";
    else if (sym === "COOP.KE") peerSym = "ABSA.KE";
    else if (sym.includes("-MMF")) peerSym = "KE91TB";
    
    executeHedgeTrade(sym, peerSym, allocKes);
  } else {
    executeTrade(sym, orderType, allocKes);
  }
}

function executeTrade(symbol, side, amountKes) {
  if (portfolio.cash < amountKes) {
    alert(`Insufficient cash! Available cash: KSh ${portfolio.cash.toLocaleString()}`);
    return;
  }

  const px = getLatestPrice(symbol);
  const shares = Math.floor(amountKes / px);
  if (shares <= 0) {
    alert("Allocation amount is too small for 1 share/contract.");
    return;
  }

  const cost = shares * px;
  portfolio.cash -= cost;

  portfolio.positions.push({
    id: "pos_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
    symbol: symbol,
    side: side,
    qty: shares,
    entryPrice: px,
    currentPrice: px,
    cost: cost,
    timestamp: Date.now()
  });

  savePortfolio();
  renderPortfolioUI();
  switchTab("tab-portfolio");
  showToast(`Executed ${side} ${shares.toLocaleString()} ${symbol} @ KSh ${px.toFixed(2)}`);
}

function executeHedgeTrade(longSym, shortSym, totalAllocKes) {
  const half = totalAllocKes / 2;
  if (portfolio.cash < totalAllocKes) {
    alert(`Insufficient cash for hedge! Needed: KSh ${totalAllocKes.toLocaleString()}, Available: KSh ${portfolio.cash.toLocaleString()}`);
    return;
  }

  const pxLong = getLatestPrice(longSym);
  const pxShort = getLatestPrice(shortSym);

  const qtyLong = Math.floor(half / pxLong);
  const qtyShort = Math.floor(half / pxShort);

  if (qtyLong <= 0 || qtyShort <= 0) {
    alert("Allocation too small to split into pair hedge.");
    return;
  }

  const costLong = qtyLong * pxLong;
  const costShort = qtyShort * pxShort;
  portfolio.cash -= (costLong + costShort);

  const hedgeId = "hedge_" + Date.now();

  portfolio.positions.push({
    id: "pos_" + Date.now() + "_long",
    hedgeGroup: hedgeId,
    symbol: longSym,
    side: "BUY",
    qty: qtyLong,
    entryPrice: pxLong,
    currentPrice: pxLong,
    cost: costLong,
    timestamp: Date.now()
  });

  portfolio.positions.push({
    id: "pos_" + Date.now() + "_short",
    hedgeGroup: hedgeId,
    symbol: shortSym,
    side: "SHORT",
    qty: qtyShort,
    entryPrice: pxShort,
    currentPrice: pxShort,
    cost: costShort,
    timestamp: Date.now()
  });

  savePortfolio();
  renderPortfolioUI();
  switchTab("tab-portfolio");
  showToast(`⚡ Deployed ML Hedge: Long ${longSym} / Short ${shortSym} (KES ${totalAllocKes.toLocaleString()})`);
}

function closePosition(posId) {
  const idx = portfolio.positions.findIndex(p => p.id === posId);
  if (idx === -1) return;

  const pos = portfolio.positions[idx];
  const curPx = pos.currentPrice || pos.entryPrice;
  let pnl = 0;

  if (pos.side === "BUY") {
    pnl = (curPx - pos.entryPrice) * pos.qty;
  } else {
    pnl = (pos.entryPrice - curPx) * pos.qty;
  }

  portfolio.cash += (pos.cost + pnl);
  portfolio.realizedPnl += pnl;
  portfolio.positions.splice(idx, 1);

  savePortfolio();
  renderPortfolioUI();
  showToast(`Closed ${pos.side} ${pos.symbol} | P&L: ${pnl >= 0 ? '+' : ''}KSh ${pnl.toFixed(2)}`);
}

function updatePortfolioLive(ticks) {
  if (!portfolio) return;

  // 1. Daily MMF carry accrual on unallocated cash (14.2% annualized)
  const now = Date.now();
  const elapsedSec = (now - (portfolio.lastCarryTime || now)) / 1000;
  if (elapsedSec > 0 && portfolio.cash > 0) {
    const dailyRate = 0.142 / 365.0;
    const secondRate = dailyRate / 86400.0;
    const accrued = portfolio.cash * secondRate * elapsedSec;
    portfolio.cash += accrued;
    portfolio.lastCarryTime = now;
  }

  // 2. Mark to Market open positions from live ticks
  let totalUnrealized = 0;
  let totalPositionsCost = 0;

  portfolio.positions.forEach(pos => {
    totalPositionsCost += pos.cost;
    const t = ticks.find(tick => tick.symbol === pos.symbol);
    if (t) {
      pos.currentPrice = t.price;
    }
    const curPx = pos.currentPrice || pos.entryPrice;
    let posPnl = 0;
    if (pos.side === "BUY") {
      posPnl = (curPx - pos.entryPrice) * pos.qty;
    } else {
      posPnl = (pos.entryPrice - curPx) * pos.qty;
    }
    pos.unrealizedPnl = posPnl;
    totalUnrealized += posPnl;
  });

  const nlv = portfolio.cash + totalPositionsCost + totalUnrealized;

  // Update UI Elements
  const nlvEl = document.getElementById("port-nlv");
  if (nlvEl) {
    nlvEl.textContent = `KSh ${nlv.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    nlvEl.className = "m-val " + (nlv >= 1000000 ? "highlight-green" : "highlight-red");
  }

  const cashEl = document.getElementById("port-cash");
  if (cashEl) {
    cashEl.textContent = `KSh ${portfolio.cash.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  const carryEl = document.getElementById("port-mmf-carry");
  if (carryEl) {
    const dayEarn = (portfolio.cash * (0.142 / 365)).toFixed(2);
    carryEl.textContent = `In 14.2% MMF Sweep (+KSh ${dayEarn}/day)`;
  }

  const unPnlEl = document.getElementById("port-unrealized-pnl");
  if (unPnlEl) {
    const unPct = totalPositionsCost > 0 ? (totalUnrealized / totalPositionsCost * 100) : 0;
    unPnlEl.textContent = `${totalUnrealized >= 0 ? '+' : ''}KSh ${totalUnrealized.toFixed(2)} (${unPct.toFixed(2)}%)`;
    unPnlEl.className = "m-val " + (totalUnrealized >= 0 ? "highlight-green" : "highlight-red");
  }

  const rPnlEl = document.getElementById("port-realized-pnl");
  if (rPnlEl) {
    rPnlEl.textContent = `${portfolio.realizedPnl >= 0 ? '+' : ''}KSh ${portfolio.realizedPnl.toFixed(2)}`;
    rPnlEl.className = "m-val " + (portfolio.realizedPnl >= 0 ? "highlight-cyan" : "highlight-red");
  }

  renderPositionsTable();
}

function renderPortfolioUI() {
  updatePortfolioLive([]);
}

function renderPositionsTable() {
  const tbody = document.getElementById("positions-body");
  if (!tbody) return;

  const countBadge = document.getElementById("port-pos-count");
  if (countBadge) countBadge.textContent = `${portfolio.positions.length} ACTIVE`;

  if (!portfolio.positions || !portfolio.positions.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="loading-cell">No active positions. Execute a trade above or click 1-Click ML Hedge.</td></tr>';
    return;
  }

  tbody.innerHTML = "";
  portfolio.positions.forEach(p => {
    const tr = document.createElement("tr");
    const isBuy = p.side === "BUY";
    const curPx = p.currentPrice || p.entryPrice;
    let pnl = 0;
    if (isBuy) pnl = (curPx - p.entryPrice) * p.qty;
    else pnl = (p.entryPrice - curPx) * p.qty;
    const pnlPct = (pnl / p.cost) * 100;
    const isWin = pnl >= 0;

    tr.innerHTML = `
      <td><b>${p.symbol}</b></td>
      <td><span class="badge ${isBuy ? 'gain' : 'loss'}">${p.side}</span></td>
      <td>${p.qty.toLocaleString()}</td>
      <td>KSh ${p.entryPrice.toFixed(2)}</td>
      <td>KSh ${curPx.toFixed(2)}</td>
      <td class="${isWin ? 'gain' : 'loss'}"><b>${isWin ? '+' : ''}KSh ${pnl.toFixed(2)}</b><br><small>(${isWin ? '+' : ''}${pnlPct.toFixed(2)}%)</small></td>
      <td><button class="pos-close-btn" onclick="closePosition('${p.id}')">CLOSE</button></td>
    `;
    tbody.appendChild(tr);
  });
}

// ============================================================
//  ALPHA RADAR ENGINE (Live Inefficiency Scanner)
// ============================================================
const RADAR_OPPORTUNITIES = [
  {
    id: "EQTY_KCB",
    tag: "DISLOCATION DETECTED",
    headline: "EQTY.KE / KCB.KE Banking Duopoly Diverged (Z = -2.14σ). Undervalued by 4.2%.",
    stat: "Win Prob: 82% | Exp Return: +5.4%",
    target: "EQTY.KE",
    peer: "KCB.KE",
    alloc: 500000
  },
  {
    id: "SCOM_FX",
    tag: "MACRO FX IMPULSE",
    headline: "USD/KES stabilized at 129.50. Safaricom capex relief has 8-day repricing lag.",
    stat: "Drift Signal: +3.80% | Conf: 78%",
    target: "SCOM.KE",
    peer: "USDKES=X",
    alloc: 250000
  },
  {
    id: "MMF_SWEEP",
    tag: "YIELD SPREAD CARRY",
    headline: "CBK 91-Day T-Bills at 15.80% vs CIC MMF at 14.20%. Auto-compounding cash carry active.",
    stat: "Risk-Free Daily Carry: 14.2% p.a.",
    target: "CIC-MMF.KE",
    peer: null,
    alloc: 250000
  }
];

let currentRadarIndex = 0;

function initRadar() {
  setInterval(cycleRadarBanner, 7000);
}

function cycleRadarBanner() {
  currentRadarIndex = (currentRadarIndex + 1) % RADAR_OPPORTUNITIES.length;
  const opp = RADAR_OPPORTUNITIES[currentRadarIndex];

  const tagEl = document.getElementById("radar-tag");
  const headEl = document.getElementById("radar-text");
  const statEl = document.getElementById("radar-stat");

  if (tagEl) tagEl.textContent = opp.tag;
  if (headEl) headEl.textContent = opp.headline;
  if (statEl) statEl.textContent = opp.stat;
}

function executeRadarActiveHedge() {
  const opp = RADAR_OPPORTUNITIES[currentRadarIndex];
  if (opp.peer) {
    executeHedgeTrade(opp.target, opp.peer, opp.alloc);
  } else {
    executeTrade(opp.target, "BUY", opp.alloc);
  }
}

function executeSpecificRadarHedge(id) {
  const opp = RADAR_OPPORTUNITIES.find(o => o.id === id);
  if (!opp) return;
  if (opp.peer) {
    executeHedgeTrade(opp.target, opp.peer, opp.alloc);
  } else {
    executeTrade(opp.target, "BUY", opp.alloc);
  }
}

function showToast(msg) {
  console.log("[4TH STREET TOAST]:", msg);
  const statusBadge = document.getElementById("port-status-badge");
  if (statusBadge) {
    const orig = statusBadge.textContent;
    statusBadge.textContent = "⚡ " + msg.slice(0, 32);
    setTimeout(() => { statusBadge.textContent = orig; }, 3500);
  }
}

