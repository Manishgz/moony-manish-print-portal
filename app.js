const QR = (() => {
      const EC_L = [
        null,
        { ec: 7, blocks: [19], align: [] },
        { ec: 10, blocks: [34], align: [6, 18] },
        { ec: 15, blocks: [55], align: [6, 22] },
        { ec: 20, blocks: [80], align: [6, 26] },
        { ec: 26, blocks: [108], align: [6, 30] },
        { ec: 18, blocks: [68, 68], align: [6, 34] },
        { ec: 20, blocks: [78, 78], align: [6, 22, 38] },
        { ec: 24, blocks: [97, 97], align: [6, 24, 42] },
        { ec: 30, blocks: [116, 116], align: [6, 26, 46] },
        { ec: 18, blocks: [68, 68, 69, 69], align: [6, 28, 50] }
      ];
      const VI = { 7: 0x07C94, 8: 0x085BC, 9: 0x09A99, 10: 0x0A4D3 };
      const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
      let v = 1;
      for (let i = 0; i < 255; i++) { EXP[i] = v; LOG[v] = i; v <<= 1; if (v & 0x100) v ^= 0x11d; }
      for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
      const mul = (a, b) => (a && b) ? EXP[LOG[a] + LOG[b]] : 0;
      const rsGen = n => {
        let p = [1];
        for (let i = 0; i < n; i++) {
          const nx = new Array(p.length + 1).fill(0);
          for (let j = 0; j < p.length; j++) { nx[j] ^= p[j]; nx[j + 1] ^= mul(p[j], EXP[i]); }
          p = nx;
        }
        return p;
      };
      const rsEnc = (data, n) => {
        const g = rsGen(n), res = new Uint8Array(data.length + n);
        res.set(data);
        for (let i = 0; i < data.length; i++) {
          const f = res[i];
          if (f) for (let j = 0; j < g.length; j++) res[i + j] ^= mul(g[j], f);
        }
        return res.slice(data.length);
      };
      const fmtBits = (ec, m) => {
        const d = (ec << 3) | m;
        let r = d << 10;
        for (let i = 4; i >= 0; i--) if (r & (1 << (i + 10))) r ^= 0x537 << i;
        return ((d << 10) | r) ^ 0x5412;
      };
      function makeMatrix(text) {
        const bytes = new TextEncoder().encode(String(text || ""));
        let ver = 1;
        while (ver <= 10) {
          const cap = EC_L[ver].blocks.reduce((a, b) => a + b, 0) * 8;
          if (4 + (ver <= 9 ? 8 : 16) + bytes.length * 8 <= cap) break;
          ver++;
        }
        if (ver > 10) ver = 10;
        const spec = EC_L[ver];
        const dataCap = spec.blocks.reduce((a, b) => a + b, 0);
        const bits = [];
        const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1); };
        push(4, 4);
        push(Math.min(bytes.length, dataCap - 3), ver <= 9 ? 8 : 16);
        for (let i = 0; i < Math.min(bytes.length, dataCap - 3); i++) push(bytes[i], 8);
        const rem = dataCap * 8 - bits.length;
        for (let i = 0; i < Math.min(4, rem); i++) bits.push(0);
        while (bits.length % 8 !== 0) bits.push(0);
        const data = [];
        for (let i = 0; i < bits.length; i += 8) {
          let b = 0;
          for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
          data.push(b);
        }
        for (let p = 0; data.length < dataCap; p++) data.push(p % 2 === 0 ? 0xEC : 0x11);
        const dB = [], eB = [];
        let off = 0;
        for (const bl of spec.blocks) {
          const ch = Uint8Array.from(data.slice(off, off + bl));
          dB.push(ch); eB.push(rsEnc(ch, spec.ec)); off += bl;
        }
        const cw = [];
        const maxD = Math.max(...dB.map(b => b.length));
        for (let i = 0; i < maxD; i++) for (const b of dB) if (i < b.length) cw.push(b[i]);
        for (let i = 0; i < spec.ec; i++) for (const b of eB) cw.push(b[i]);
        const size = ver * 4 + 17;
        const mat = Array.from({ length: size }, () => new Int8Array(size).fill(-1));
        const res = Array.from({ length: size }, () => new Uint8Array(size));
        const set = (r, c, val) => { if (r >= 0 && c >= 0 && r < size && c < size) { mat[r][c] = val ? 1 : 0; res[r][c] = 1; } };
        const finder = (r0, c0) => {
          for (let dr = -1; dr <= 7; dr++) for (let dc = -1; dc <= 7; dc++) {
            const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
            const dark = inside && (dr === 0 || dr === 6 || dc === 0 || dc === 6 || (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4));
            set(r0 + dr, c0 + dc, dark ? 1 : 0);
          }
        };
        finder(0, 0); finder(0, size - 7); finder(size - 7, 0);
        for (let i = 8; i < size - 8; i++) {
          if (!res[6][i]) set(6, i, i % 2 === 0 ? 1 : 0);
          if (!res[i][6]) set(i, 6, i % 2 === 0 ? 1 : 0);
        }
        for (const ar of spec.align) for (const ac of spec.align) {
          if (res[ar][ac]) continue;
          for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++)
            set(ar + dr, ac + dc, (Math.max(Math.abs(dr), Math.abs(dc)) === 2 || (dr === 0 && dc === 0)) ? 1 : 0);
        }
        set(4 * ver + 9, 8, 1);
        for (let i = 0; i < 9; i++) { res[8][i] = 1; res[i][8] = 1; }
        for (let i = 0; i < 8; i++) { res[8][size - 1 - i] = 1; res[size - 1 - i][8] = 1; }
        if (ver >= 7) {
          const vi = VI[ver];
          for (let i = 0; i < 18; i++) {
            const bit = (vi >> i) & 1, r = Math.floor(i / 3), c = size - 11 + (i % 3);
            set(r, c, bit); set(c, r, bit);
          }
        }
        const all = [];
        for (const x of cw) for (let i = 7; i >= 0; i--) all.push((x >> i) & 1);
        let bi = 0, up = true;
        for (let c = size - 1; c > 0; c -= 2) {
          if (c === 6) c--;
          for (let s = 0; s < size; s++) {
            const r = up ? size - 1 - s : s;
            for (let dc = 0; dc < 2; dc++) {
              if (!res[r][c - dc]) mat[r][c - dc] = bi < all.length ? all[bi++] : 0;
            }
          }
          up = !up;
        }
        const masks = [
          (r, c) => (r + c) % 2 === 0,
          (r) => r % 2 === 0,
          (_, c) => c % 3 === 0,
          (r, c) => (r + c) % 3 === 0,
          (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
          (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
          (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
          (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0
        ];
        let best = null, bestScore = Infinity;
        for (let m = 0; m < 8; m++) {
          const g = mat.map(row => Int8Array.from(row));
          for (let r = 0; r < size; r++) for (let c = 0; c < size; c++)
            if (!res[r][c] && masks[m](r, c)) g[r][c] ^= 1;
          const fb = fmtBits(1, m);
          const f = []; for (let i = 0; i < 15; i++) f.push((fb >> i) & 1);
          for (let i = 0; i < 6; i++) g[8][i] = f[14 - i];
          g[8][7] = f[8]; g[8][8] = f[7]; g[7][8] = f[6];
          for (let i = 0; i < 6; i++) g[5 - i][8] = f[5 - i];
          for (let i = 0; i < 7; i++) g[size - 1 - i][8] = f[14 - i];
          for (let i = 0; i < 8; i++) g[8][size - 8 + i] = f[7 - i];
          let sc = 0, dark = 0;
          for (let r = 0; r < size; r++) {
            let run = 1;
            for (let c = 0; c < size; c++) {
              dark += g[r][c];
              if (c > 0) { if (g[r][c] === g[r][c - 1]) run++; else { if (run >= 5) sc += run - 2; run = 1; } }
            }
            if (run >= 5) sc += run - 2;
          }
          sc += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
          if (sc < bestScore) { bestScore = sc; best = g; }
        }
        return best;
      }
      function svg(text, size = 160, cls = "") {
        const m = makeMatrix(text);
        const n = m.length, pad = 3, dim = n + pad * 2;
        let d = "";
        for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) d += `M${c + pad},${r + pad}h1v1h-1z`;
        return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" class="${cls}" role="img" aria-label="QR Code" shape-rendering="crispEdges"><rect width="${dim}" height="${dim}" fill="#ffffff"/><path d="${d}" fill="#0f172a"/></svg>`;
      }
      return { svg };
    })();

    // =========================================================================
    // 2. MULTI-LANGUAGE DICTIONARY (8 LANGUAGES)
    // =========================================================================
    const LANGS = [
  {
    "code": "en",
    "label": "English",
    "native": "English",
    "flag": "GB"
  },
  {
    "code": "hi",
    "label": "Hindi",
    "native": "हिन्दी",
    "flag": "IN"
  },
  {
    "code": "hinglish",
    "label": "Hinglish",
    "native": "Hinglish",
    "flag": "IN"
  },
  {
    "code": "bho",
    "label": "Bhojpuri",
    "native": "भोजपुरी",
    "flag": "IN"
  },
  {
    "code": "bn",
    "label": "Bengali",
    "native": "বাংলা",
    "flag": "IN"
  },
  {
    "code": "mr",
    "label": "Marathi",
    "native": "मराठी",
    "flag": "IN"
  },
  {
    "code": "ta",
    "label": "Tamil",
    "native": "தமிழ்",
    "flag": "IN"
  },
  {
    "code": "gu",
    "label": "Gujarati",
    "native": "ગુજરાતી",
    "flag": "IN"
  },
  {
    "code": "te",
    "label": "Telugu",
    "native": "తెలుగు",
    "flag": "IN",
    "south": true
  },
  {
    "code": "kn",
    "label": "Kannada",
    "native": "ಕನ್ನಡ",
    "flag": "IN",
    "south": true
  },
  {
    "code": "ml",
    "label": "Malayalam",
    "native": "മലയാളം",
    "flag": "IN",
    "south": true
  }
];

    const I18N = {
  "en": {
    "subtitleCustomer": "Scan • Upload • Pay UPI • Instant Counter Print",
    "subtitleAdmin": "Admin Control • Queue • Multi-Language • Smart UPI",
    "tabUpload": "Customer Upload",
    "tabQueue": "Shop Queue & QR",
    "tabPrinters": "Printers",
    "tabAutomation": "Automation",
    "adminLogin": "Admin",
    "lock": "Lock",
    "welcome": "Welcome to",
    "heroSub": "Send prints directly from your phone — Instant Token, UPI Payment & Live Tracking",
    "trackPlaceholder": "Enter Token (e.g. 102 or MOONYMANISH-102)",
    "trackBtn": "Track",
    "myTokens": "My Tokens:",
    "qrTitle": "Scan QR to Upload Directly",
    "qrSub": "Scan from your phone camera or Google Lens to upload PDF or photo directly.",
    "copy": "Copy",
    "copied": "Copied!",
    "bigQr": "Big QR",
    "smallQr": "Compact",
    "dropTitle": "Tap to Choose PDF or Photo",
    "dropSub": "Supports PDF, JPG, PNG, WEBP (up to 25 MB) — Auto page count",
    "removeFile": "Remove",
    "nameLabel": "Customer Name",
    "namePlaceholder": "e.g. Rahul Kumar (optional)",
    "phoneLabel": "Phone Number",
    "phonePlaceholder": "10-digit mobile (optional)",
    "pagesLabel": "Pages",
    "copiesLabel": "Copies",
    "colorLabel": "Print Color",
    "bwOption": "Black & White",
    "colorOption": "Color Print",
    "sidesLabel": "Print Sides",
    "singleSide": "Single-Sided",
    "doubleSide": "Double-Sided (Front & Back)",
    "priceSummary": "Estimated Bill Summary",
    "basePrice": "Base Amount",
    "discount": "Discount Applied",
    "totalPayable": "Total Payable",
    "prePrintUpiTitle": "Pre-Print Payment UPI",
    "prePrintUpiNote": "Review or shuffle a random demo UPI ID before sending to print",
    "randomUpiBtn": "Random UPI",
    "shopUpiBtn": "Shop UPI",
    "customUpiBtn": "Custom",
    "badgeRandom": "Random Demo UPI",
    "badgeShop": "Shop UPI",
    "badgeCustom": "Custom UPI",
    "proceedBtn": "Pay & Send to Print",
    "uploadFirstErr": "Please select a PDF or Photo file first!",
    "fileTypeErr": "Only PDF or Image files (JPG, PNG, WEBP, HEIC) are allowed.",
    "fileSizeErr": "File size must be under 25 MB.",
    "invalidUpiErr": "Enter a valid UPI ID (e.g. name@ybl)",
    "payModalTitle": "Complete Payment Before Print",
    "payModalSub": "Choose UPI or Counter Cash before sending your file to the printer queue.",
    "payModeUpi": "Pay via UPI (Recommended)",
    "payModeCash": "Pay at Counter (Cash)",
    "upiScanHint": "Scan with PhonePe, GPay, Paytm or BHIM",
    "openUpiApp": "Open UPI App",
    "utrLabel": "UTR / Transaction Ref (Optional)",
    "utrPlaceholder": "e.g. 435612987451",
    "autoUtrBtn": "Demo UTR",
    "cashInfo": "Your file will be sent to the counter queue as Unpaid (Counter Cash). Pay at the counter when picking up.",
    "confirmPaidBtn": "Confirm Paid & Send to Print",
    "sendCashBtn": "Send to Queue (Pay at Counter)",
    "cancel": "Cancel",
    "tokenLabel": "TOKEN NO",
    "statusReady": "Print Ready for Pickup!",
    "statusPrinting": "Printing in Progress...",
    "statusReceived": "File Sent to Counter!",
    "timelineTitle": "Live Print Tracking Timeline",
    "refreshStatus": "Refresh",
    "stUploaded": "File Uploaded & Token Created",
    "stQueue": "Shop Counter Queue",
    "stPrinting": "Printing Started",
    "stPrinted": "Print Completed & Ready",
    "stPayment": "Payment & Handover",
    "viewReceipt": "View / Print Bill",
    "newUpload": "Upload Another File",
    "receiptTitle": "Tax Invoice / Print Receipt",
    "printBill": "Print Receipt",
    "close": "Close",
    "paid": "PAID",
    "unpaid": "UNPAID",
    "method": "Payment Method",
    "upiUsed": "UPI ID Used",
    "utrRef": "UTR / Ref",
    "pendingStat": "Pending Approval",
    "printedStat": "Printed Jobs",
    "sheetsStat": "Total Sheets",
    "revenueStat": "Total Revenue",
    "simulateJob": "+ Simulate Job",
    "exportCsv": "Export CSV",
    "clearDone": "Clear Completed",
    "approvePrint": "Approve & Print",
    "markPaid": "Mark Paid",
    "settingsTitle": "Shop & Random UPI Settings",
    "shopNameLabel": "Shop Name",
    "defaultUpiLabel": "Shop Default UPI ID",
    "bwRateLabel": "B&W Rate (₹/pg)",
    "colorRateLabel": "Color Rate (₹/pg)",
    "enableRandomUpi": "Allow Random Demo UPI before Print",
    "saveSettings": "Save Settings",
    "settingsSaved": "Settings saved!",
    "upiPoolLabel": "Random UPI Pool (one per line)",
    "addPoolHint": "Customers can shuffle from these demo handles or generate a fresh random UPI ID before printing.",
    "adminLoginTitle": "Shop Admin Login",
    "adminLoginSub": "Enter PIN to manage queue, printers & UPI settings",
    "adminPinHint": "Demo PIN: 7151",
    "unlockBtn": "Unlock Dashboard",
    "wrongPin": "Invalid PIN! Try 7151",
    "noJobs": "No print jobs in queue yet.",
    "langLabel": "Language",
    "printersTitle": "Connected Printers & Universal Drivers",
    "autoTitle": "Smart Print Shop Automation Rules",
    "bulkRule": "Smart Bulk & Duplex Discount",
    "bulkRuleDesc": "Automatically applies 10% OFF on 20+ sheets and 5% OFF on double-sided prints.",
    "autoApproveRule": "Guardrailed Auto-Approve",
    "autoApproveDesc": "Auto-approves small B&W paid jobs up to 10 sheets & ₹50.",
    "chimeRule": "New Job Counter Alert",
    "chimeRuleDesc": "Shows instant toast notification when a new print job arrives.",
    "enabled": "Enabled",
    "disabled": "Disabled",
    "sheets": "sheets",
    "pagesShort": "p",
    "copiesShort": "c",
    "demoNotice": "Demo mode: Random UPI IDs are fictional placeholders for testing the pre-print flow. Set your real UPI ID in Admin Settings.",
    "tokenNotFound": "Token not found! Try MOONYMANISH-102",
    "jobSubmittedPaid": "Payment recorded & sent to print queue! Token",
    "jobSubmittedCash": "Sent to counter queue (Pay at Counter)! Token",
    "customUpiPlaceholder": "yourname@okaxis",
    "apply": "Apply",
    "all": "All",
    "pending": "Pending",
    "printing": "Printing",
    "printed": "Printed",
    "reset": "Reset",
    "retentionLabel": "Auto-Erase Document After",
    "retentionHint": "Your uploaded document will be automatically erased from this site as soon as your selected time ends.",
    "ret30s": "30s (Test)",
    "ret5m": "5 min",
    "ret15m": "15 min",
    "ret30m": "30 min",
    "ret1h": "1 hour",
    "ret6h": "6 hours",
    "ret24h": "24 hours",
    "autoEraseBadge": "Auto-erase in",
    "docErasedTitle": "Document Erased Automatically",
    "docErasedSub": "Your uploaded file has been permanently erased from the site for privacy.",
    "docErasedName": "[Document Erased]",
    "eraseNowBtn": "Erase Document Now",
    "docErasedToast": "Document auto-erased for privacy!",
    "docDeletedEarly": "Document erased immediately!",
    "eraseFullRowLabel": "Delete entire job card from queue when timer expires",
    "stPrivacy": "Document Privacy & Auto-Erase",
    "privacyActive": "Auto-erase timer running",
    "previewBtn": "Preview",
    "previewTitle": "Verify Document Before Print",
    "previewSub": "Inspect the file and print settings to make sure everything is correct before printing.",
    "verifyPrintBtn": "Verified — Print Now",
    "rejectBtn": "Reject",
    "browserPrintBtn": "Browser Print",
    "openNewTabBtn": "Open File",
    "rotateBtn": "Rotate",
    "zoomInBtn": "Zoom",
    "zoomFitBtn": "Fit",
    "checkReadable": "File is clear & readable",
    "checkSettings": "Pages, copies, color & sides match",
    "checkPayment": "Payment / UPI details verified",
    "rejectReasonLabel": "Reason if rejecting (wrong file)",
    "rejectPlaceholder": "Optional note for customer...",
    "reasonBlurry": "Blurry / unreadable",
    "reasonWrongFile": "Wrong file uploaded",
    "reasonMismatch": "Settings mismatch",
    "reasonPayment": "Payment not verified",
    "rejectedStatus": "Rejected",
    "rejectedBannerTitle": "File Rejected by Shop Admin",
    "requirePreviewLabel": "Require Admin Preview before every Print",
    "demoPreviewNote": "Live file preview isn't stored for this simulated/reloaded record. Newly uploaded PDFs and photos in this browser appear directly above for inspection.",
    "jobVerifiedToast": "Verified & sent to print!",
    "jobRejectedToast": "File rejected — customer will see the reason.",
    "reuploadBtn": "Upload Correct File",
    "filterRejected": "Rejected",
    "printPosterBtn": "Print QR Poster",
    "printReportBtn": "Print Report",
    "printTokenBtn": "Print Token Slip",
    "standardBillBtn": "A4 Bill",
    "thermalBillBtn": "Thermal 80mm",
    "posterBanner": "SCAN, PRINT & PAY HERE",
    "posterSub": "Send PDF or Photo straight from your phone — instant token & UPI payment!",
    "posterScanUpload": "1. Scan to Upload File",
    "posterScanUpi": "2. Scan UPI to Pay",
    "posterStep1": "1. Scan Portal QR",
    "posterStep2": "2. Upload PDF / Photo",
    "posterStep3": "3. Pay UPI & Collect",
    "reportTitle": "Print Queue & Revenue Report",
    "reportGenerated": "Generated",
    "mobilePrintBtn": "Mobile Print",
    "shareSlipBtn": "Share / Mobile Print",
    "downloadFileBtn": "Download",
    "mobilePrintHint": "Android: Share → Print (Wi-Fi / HP Smart / Epson / Canon). iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "Mobile & Wireless Printing Guide",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "Tap Mobile Print to open the Share Sheet, then pick Print Service, HP Smart, Epson iPrint, Canon PRINT, or RawBT for thermal printers.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Tap Mobile Print / Share to open iOS Share Sheet and select Print (AirPrint).",
    "mobilePrintSharedToast": "Opened mobile print / share sheet!",
    "mobilePrintFallbackToast": "Downloaded — open the file and tap Print!",
    "noLiveFileToast": "No live file stored here — printing Token Slip instead.",
    "autoDetectBtn": "Auto-Detect Printer",
    "scanUsbBtn": "Scan USB Printer",
    "downloadPs1Btn": "Windows Setup Script (.ps1)",
    "printerReadyLabel": "Printer Connected",
    "printerFallbackLabel": "No Printer Detected — Microsoft Print to PDF Active",
    "printerScanningLabel": "Scanning for printers...",
    "autoPrintPdfBtn": "Auto-Print / Save PDF",
    "autoPrintFallbackToast": "No printer available — choose 'Microsoft Print to PDF' / 'Save as PDF' in the print dialog.",
    "autoPrintSentAgentToast": "Sent directly to printer via Local Print Agent!",
    "autoPrintStartedToast": "Printer ready — starting print dialog!",
    "usbScanUnsupported": "WebUSB printer scan requires Chrome/Edge on HTTPS. Use the Windows Setup Script or Auto-Detect.",
    "usbPrinterAdded": "USB printer detected and set as active!",
    "driverHubTitle": "All-Brand Printer Driver Directory",
    "driverHubSub": "Search official universal drivers for every major printer company. Static websites cannot silently install Windows drivers — download once from the official link or run the Windows Setup Script (.ps1).",
    "driverSearchPlaceholder": "Search brand or model (HP, Canon, Epson, Brother, Xerox...)",
    "officialDriverBtn": "Official Driver",
    "setActiveBtn": "Set Active",
    "activePrinterBadge": "Active",
    "fallbackActiveBtn": "Use Microsoft Print to PDF",
    "autoPrintRuleLabel": "Auto-Print when printer ready (else Microsoft Print to PDF)",
    "agentUrlLabel": "Local Print Agent URL (optional)",
    "browserLimitNote": "Browser security note: A website cannot silently install OS drivers or bypass the print dialog without a local PC agent. Use the .ps1 script below once on your Windows shop PC to verify Microsoft Print to PDF and universal class drivers."
  },
  "hi": {
    "subtitleCustomer": "स्कैन • अपलोड • UPI पेमेंट • तुरंत प्रिंट",
    "subtitleAdmin": "एडमिन कंट्रोल • क्यू • कई भाषाएं • स्मार्ट UPI",
    "tabUpload": "कस्टमर अपलोड",
    "tabQueue": "शॉप क्यू और QR",
    "tabPrinters": "प्रिंटर",
    "tabAutomation": "ऑटोमेशन",
    "adminLogin": "एडमिन",
    "lock": "लॉक करें",
    "welcome": "आपका स्वागत है",
    "heroSub": "अपने फ़ोन से सीधे प्रिंट भेजें — तुरंत टोकन, UPI पेमेंट और लाइव ट्रैकिंग",
    "trackPlaceholder": "टोकन डालें (जैसे 102 या MOONYMANISH-102)",
    "trackBtn": "ट्रैक करें",
    "myTokens": "मेरे टोकन:",
    "qrTitle": "QR स्कैन करके सीधी फ़ाइल भेजें",
    "qrSub": "फ़ोन के कैमरे या Google Lens से स्कैन करें और PDF या फ़ोटो अपलोड करें।",
    "copy": "कॉपी",
    "copied": "कॉपी हो गया!",
    "bigQr": "बड़ा QR",
    "smallQr": "छोटा",
    "dropTitle": "PDF या फ़ोटो चुनने के लिए टैप करें",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB तक) — पेज अपने आप गिने जाएंगे",
    "removeFile": "हटाएं",
    "nameLabel": "ग्राहक का नाम",
    "namePlaceholder": "जैसे राहुल कुमार (वैकल्पिक)",
    "phoneLabel": "मोबाइल नंबर",
    "phonePlaceholder": "10 अंकों का नंबर (वैकल्पिक)",
    "pagesLabel": "पेज",
    "copiesLabel": "कॉपी",
    "colorLabel": "प्रिंट का रंग",
    "bwOption": "ब्लैक एंड व्हाइट",
    "colorOption": "कलर प्रिंट",
    "sidesLabel": "प्रिंट साइड",
    "singleSide": "एक तरफ़ (Single)",
    "doubleSide": "दोनों तरफ़ (आगे-पीछे)",
    "priceSummary": "बिल का अनुमान",
    "basePrice": "कुल मूल्य",
    "discount": "छूट (Discount)",
    "totalPayable": "कुल भुगतान",
    "prePrintUpiTitle": "प्रिंट से पहले UPI पेमेंट",
    "prePrintUpiNote": "प्रिंट भेजने से पहले रैंडम डेमो UPI ID बदलें या जांचें",
    "randomUpiBtn": "रैंडम UPI",
    "shopUpiBtn": "शॉप UPI",
    "customUpiBtn": "कस्टम",
    "badgeRandom": "रैंडम डेमो UPI",
    "badgeShop": "शॉप UPI",
    "badgeCustom": "कस्टम UPI",
    "proceedBtn": "पेमेंट करें और प्रिंट भेजें",
    "uploadFirstErr": "पहले अपनी PDF या फ़ोटो फ़ाइल चुनें!",
    "fileTypeErr": "केवल PDF या फ़ोटो फ़ाइल (JPG, PNG, WEBP, HEIC) अपलोड करें।",
    "fileSizeErr": "फ़ाइल का साइज़ 25 MB से कम होना चाहिए।",
    "invalidUpiErr": "सही UPI ID डालें (जैसे name@ybl)",
    "payModalTitle": "प्रिंट से पहले पेमेंट पूरा करें",
    "payModalSub": "प्रिंटर क्यू में भेजने से पहले UPI या काउंटर कैश चुनें।",
    "payModeUpi": "UPI से पेमेंट (सुझाया गया)",
    "payModeCash": "काउंटर पर नकद (Cash)",
    "upiScanHint": "PhonePe, GPay, Paytm या BHIM से स्कैन करें",
    "openUpiApp": "UPI ऐप खोलें",
    "utrLabel": "UTR / ट्रांज़ैक्शन नंबर (वैकल्पिक)",
    "utrPlaceholder": "जैसे 435612987451",
    "autoUtrBtn": "डेमो UTR",
    "cashInfo": "आपकी फ़ाइल काउंटर क्यू में Unpaid (Cash) के रूप में जाएगी। प्रिंट लेते समय भुगतान करें।",
    "confirmPaidBtn": "पेमेंट हो गया — प्रिंट भेजें",
    "sendCashBtn": "क्यू में भेजें (काउंटर पर भुगतान)",
    "cancel": "रद्द करें",
    "tokenLabel": "टोकन नंबर",
    "statusReady": "प्रिंट तैयार है! काउंटर से लें",
    "statusPrinting": "प्रिंट हो रहा है...",
    "statusReceived": "फ़ाइल काउंटर पर पहुंच गई!",
    "timelineTitle": "लाइव प्रिंट ट्रैकिंग",
    "refreshStatus": "रिफ्रेश",
    "stUploaded": "फ़ाइल अपलोड व टोकन बना",
    "stQueue": "शॉप काउंटर क्यू",
    "stPrinting": "प्रिंटिंग शुरू हुई",
    "stPrinted": "प्रिंट पूरा और तैयार",
    "stPayment": "पेमेंट व हैंडओवर",
    "viewReceipt": "रसीद देखें / प्रिंट करें",
    "newUpload": "दूसरी फ़ाइल अपलोड करें",
    "receiptTitle": "प्रिंट रसीद / बिल",
    "printBill": "रसीद प्रिंट करें",
    "close": "बंद करें",
    "paid": "पेड (PAID)",
    "unpaid": "बाकी (UNPAID)",
    "method": "भुगतान का तरीका",
    "upiUsed": "उपयोग की गई UPI ID",
    "utrRef": "UTR / रेफ़रेंस",
    "pendingStat": "पेंडिंग प्रिंट",
    "printedStat": "प्रिंट पूरे",
    "sheetsStat": "कुल पेज",
    "revenueStat": "कुल कमाई",
    "simulateJob": "+ डेमो जॉब जोड़ें",
    "exportCsv": "CSV डाउनलोड",
    "clearDone": "पूरे हटाएं",
    "approvePrint": "अप्रूव और प्रिंट",
    "markPaid": "पेड मार्क करें",
    "settingsTitle": "दुकान और रैंडम UPI सेटिंग्स",
    "shopNameLabel": "दुकान का नाम",
    "defaultUpiLabel": "दुकान की मुख्य UPI ID",
    "bwRateLabel": "B&W रेट (₹/पेज)",
    "colorRateLabel": "कलर रेट (₹/पेज)",
    "enableRandomUpi": "प्रिंट से पहले रैंडम डेमो UPI चालू रखें",
    "saveSettings": "सेटिंग्स सेव करें",
    "settingsSaved": "सेटिंग्स सेव हो गईं!",
    "upiPoolLabel": "रैंडम UPI लिस्ट (हर लाइन में एक)",
    "addPoolHint": "ग्राहक इन डेमो UPI ID में से बदल सकते हैं या नई रैंडम ID बना सकते हैं।",
    "adminLoginTitle": "शॉप एडमिन लॉगिन",
    "adminLoginSub": "क्यू, प्रिंटर और UPI सेटिंग्स खोलने के लिए PIN डालें",
    "adminPinHint": "डेमो PIN: 7151",
    "unlockBtn": "डैशबोर्ड खोलें",
    "wrongPin": "गलत PIN! 7151 आज़माएं",
    "noJobs": "अभी क्यू में कोई प्रिंट जॉब नहीं है।",
    "langLabel": "भाषा",
    "printersTitle": "कनेक्टेड प्रिंटर और ड्राइवर हब",
    "autoTitle": "स्मार्ट ऑटोमेशन नियम",
    "bulkRule": "बल्क और डुप्लेक्स छूट",
    "bulkRuleDesc": "20+ पेज पर 10% छूट और आगे-पीछे प्रिंट पर 5% छूट अपने आप लागू होती है।",
    "autoApproveRule": "स्मार्ट ऑटो-अप्रूव",
    "autoApproveDesc": "10 पेज और ₹50 तक के पेड B&W जॉब अपने आप अप्रूव होते हैं।",
    "chimeRule": "नए जॉब की सूचना",
    "chimeRuleDesc": "नई फ़ाइल आते ही तुरंत नोटिफिकेशन दिखाता है।",
    "enabled": "चालू",
    "disabled": "बंद",
    "sheets": "पेज",
    "pagesShort": "पेज",
    "copiesShort": "कॉपी",
    "demoNotice": "डेमो सूचना: रैंडम UPI ID सिर्फ़ टेस्टिंग के लिए हैं। अपनी असली UPI ID एडमिन सेटिंग्स में डालें।",
    "tokenNotFound": "टोकन नहीं मिला! MOONYMANISH-102 आज़माएं",
    "jobSubmittedPaid": "पेमेंट दर्ज हो गया और प्रिंट क्यू में भेजा गया! टोकन",
    "jobSubmittedCash": "काउंटर क्यू में भेजा गया (नकद भुगतान)! टोकन",
    "customUpiPlaceholder": "आपकानाम@okaxis",
    "apply": "लागू करें",
    "all": "सभी",
    "pending": "पेंडिंग",
    "printing": "प्रिंटिंग",
    "printed": "प्रिंट पूरा",
    "reset": "रीसेट",
    "retentionLabel": "डॉक्यूमेंट कितनी देर बाद ऑटो-इरेज़ हो",
    "retentionHint": "चुना हुआ समय खत्म होते ही आपका अपलोड किया हुआ डॉक्यूमेंट साइट से अपने-आप मिट जाएगा।",
    "ret30s": "30 से. (टेस्ट)",
    "ret5m": "5 मिनट",
    "ret15m": "15 मिनट",
    "ret30m": "30 मिनट",
    "ret1h": "1 घंटा",
    "ret6h": "6 घंटे",
    "ret24h": "24 घंटे",
    "autoEraseBadge": "ऑटो-इरेज़ समय",
    "docErasedTitle": "डॉक्यूमेंट अपने-आप मिट गया",
    "docErasedSub": "आपकी प्राइवेसी के लिए अपलोड की गई फ़ाइल साइट से हमेशा के लिए हटा दी गई है।",
    "docErasedName": "[डॉक्यूमेंट मिटा दिया गया]",
    "eraseNowBtn": "अभी डॉक्यूमेंट मिटाएं",
    "docErasedToast": "प्राइवेसी के लिए डॉक्यूमेंट अपने-आप मिटा दिया गया!",
    "docDeletedEarly": "डॉक्यूमेंट तुरंत मिटा दिया गया!",
    "eraseFullRowLabel": "समय खत्म होने पर पूरा जॉब कार्ड क्यू से हटाएं",
    "stPrivacy": "डॉक्यूमेंट प्राइवेसी व ऑटो-इरेज़",
    "privacyActive": "ऑटो-इरेज़ टाइमर चल रहा है",
    "previewBtn": "प्रीव्यू देखें",
    "previewTitle": "प्रिंट से पहले डॉक्यूमेंट जांचें",
    "previewSub": "प्रिंट शुरू करने से पहले देखें कि फ़ाइल और सेटिंग्स सही हैं या नहीं।",
    "verifyPrintBtn": "सही है — प्रिंट करें",
    "rejectBtn": "गलत है / रिजेक्ट",
    "browserPrintBtn": "ब्राउज़र प्रिंट",
    "openNewTabBtn": "फ़ाइल खोलें",
    "rotateBtn": "घुमाएं",
    "zoomInBtn": "ज़ूम",
    "zoomFitBtn": "फ़िट",
    "checkReadable": "फ़ाइल साफ़ और पढ़ने लायक है",
    "checkSettings": "पेज, कॉपी, रंग व साइड सही हैं",
    "checkPayment": "पेमेंट / UPI सही से वेरिफाई किया",
    "rejectReasonLabel": "रिजेक्ट करने का कारण (अगर फ़ाइल गलत हो)",
    "rejectPlaceholder": "ग्राहक के लिए कारण लिखें...",
    "reasonBlurry": "धुंधली / पढ़ने लायक नहीं",
    "reasonWrongFile": "गलत फ़ाइल अपलोड हुई",
    "reasonMismatch": "पेज / सेटिंग गलत है",
    "reasonPayment": "पेमेंट वेरिफाई नहीं हुआ",
    "rejectedStatus": "रिजेक्ट किया गया",
    "rejectedBannerTitle": "शॉप एडमिन ने फ़ाइल रिजेक्ट की",
    "requirePreviewLabel": "हर प्रिंट से पहले एडमिन प्रीव्यू ज़रूरी रखें",
    "demoPreviewNote": "इस डेमो / रीलोडेड रिकॉर्ड की लाइव फ़ाइल उपलब्ध नहीं है। नई अपलोड की गई PDF और फ़ोटो यहाँ सीधे जांच के लिए दिखेंगी।",
    "jobVerifiedToast": "फ़ाइल सही पाई गई — प्रिंट के लिए अप्रूव!",
    "jobRejectedToast": "फ़ाइल रिजेक्ट कर दी गई — ग्राहक को कारण दिखेगा।",
    "reuploadBtn": "सही फ़ाइल अपलोड करें",
    "filterRejected": "रिजेक्ट",
    "printPosterBtn": "QR पोस्टर प्रिंट",
    "printReportBtn": "रिपोर्ट प्रिंट",
    "printTokenBtn": "टोकन स्लिप प्रिंट",
    "standardBillBtn": "A4 बिल",
    "thermalBillBtn": "थर्मल 80mm",
    "posterBanner": "स्कैन करें, प्रिंट करें व पेमेंट करें",
    "posterSub": "अपने फ़ोन से सीधे PDF या फ़ोटो भेजें — तुरंत टोकन व UPI पेमेंट!",
    "posterScanUpload": "1. फ़ाइल अपलोड के लिए स्कैन करें",
    "posterScanUpi": "2. पेमेंट के लिए UPI स्कैन करें",
    "posterStep1": "1. पोर्टल QR स्कैन करें",
    "posterStep2": "2. PDF / फ़ोटो अपलोड करें",
    "posterStep3": "3. UPI पे करें व प्रिंट लें",
    "reportTitle": "प्रिंट क्यू व कमाई रिपोर्ट",
    "reportGenerated": "तारीख",
    "mobilePrintBtn": "मोबाइल प्रिंट",
    "shareSlipBtn": "शेयर / मोबाइल प्रिंट",
    "downloadFileBtn": "डाउनलोड",
    "mobilePrintHint": "Android: Share → Print (Wi-Fi / HP Smart / Epson / Canon). iPhone: Share → AirPrint।",
    "mobilePrintGuideTitle": "मोबाइल व वायरलेस प्रिंटिंग गाइड",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "मोबाइल प्रिंट दबाकर Share मेनू खोलें और Print Service, HP Smart, Epson iPrint, Canon PRINT या थर्मल प्रिंटर ऐप (RawBT) चुनें।",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "मोबाइल प्रिंट / शेयर दबाएं और iOS Share मेनू में Print (AirPrint) चुनें।",
    "mobilePrintSharedToast": "मोबाइल प्रिंट / शेयर मेनू खुल गया!",
    "mobilePrintFallbackToast": "फ़ाइल डाउनलोड हो गई — खोलकर Print दबाएं!",
    "noLiveFileToast": "लाइव फ़ाइल उपलब्ध नहीं — टोकन स्लिप प्रिंट की जा रही है।",
    "autoDetectBtn": "प्रिंटर ऑटो-डिटेक्ट करें",
    "scanUsbBtn": "USB प्रिंटर स्कैन",
    "downloadPs1Btn": "Windows सेटअप स्क्रिप्ट (.ps1)",
    "printerReadyLabel": "प्रिंटर कनेक्टेड है",
    "printerFallbackLabel": "कोई प्रिंटर नहीं मिला — Microsoft Print to PDF चालू",
    "printerScanningLabel": "प्रिंटर खोजा जा रहा है...",
    "autoPrintPdfBtn": "ऑटो-प्रिंट / Save PDF",
    "autoPrintFallbackToast": "प्रिंटर उपलब्ध नहीं है — प्रिंट बॉक्स में 'Microsoft Print to PDF' / 'Save as PDF' चुनें।",
    "autoPrintSentAgentToast": "Local Print Agent से सीधे प्रिंटर पर भेजा गया!",
    "autoPrintStartedToast": "प्रिंटर तैयार है — प्रिंट शुरू हो रहा है!",
    "usbScanUnsupported": "WebUSB स्कैन के लिए HTTPS पर Chrome/Edge चाहिए। Windows स्क्रिप्ट या ऑटो-डिटेक्ट उपयोग करें।",
    "usbPrinterAdded": "USB प्रिंटर मिल गया और सक्रिय किया गया!",
    "driverHubTitle": "सभी कंपनियों के प्रिंटर ड्राइवर डायरेक्टरी",
    "driverHubSub": "हर बड़ी कंपनी के ऑफिशियल यूनिवर्सल ड्राइवर लिंक। वेबसाइट अपने आप Windows ड्राइवर इंस्टॉल नहीं कर सकती — ऑफिशियल लिंक से डाउनलोड करें या .ps1 स्क्रिप्ट चलाएं।",
    "driverSearchPlaceholder": "कंपनी या मॉडल खोजें (HP, Canon, Epson, Brother, Xerox...)",
    "officialDriverBtn": "ऑफिशियल ड्राइवर",
    "setActiveBtn": "एक्टिव सेट करें",
    "activePrinterBadge": "एक्टिव",
    "fallbackActiveBtn": "Microsoft Print to PDF चुनें",
    "autoPrintRuleLabel": "प्रिंटर मिले तो ऑटो-प्रिंट (वरना Microsoft Print to PDF)",
    "agentUrlLabel": "Local Print Agent URL (वैकल्पिक)",
    "browserLimitNote": "ब्राउज़र सुरक्षा सूचना: कोई भी वेबसाइट बिना लोकल एजेंट के Windows ड्राइवर चुपचाप इंस्टॉल नहीं कर सकती। शॉप PC पर एक बार .ps1 स्क्रिप्ट चलाएं।"
  },
  "hinglish": {
    "subtitleCustomer": "Scan • Upload • UPI Pay • Turant Counter Print",
    "subtitleAdmin": "Admin Control • Queue • Multi-Language • Smart UPI",
    "tabUpload": "Customer Upload",
    "tabQueue": "Shop Queue & QR",
    "tabPrinters": "Printers",
    "tabAutomation": "Automation",
    "adminLogin": "Admin",
    "lock": "Lock",
    "welcome": "Welcome to",
    "heroSub": "Apne phone se seedha print bhejein — Instant Token, UPI Payment aur Live Tracking",
    "trackPlaceholder": "Token daalein (jaise 102 ya MOONYMANISH-102)",
    "trackBtn": "Track",
    "myTokens": "Mere Tokens:",
    "qrTitle": "QR Scan Karke Direct File Bhejein",
    "qrSub": "Phone camera ya Google Lens se scan karein aur seedha PDF/Photo upload karein.",
    "copy": "Copy",
    "copied": "Copy ho gaya!",
    "bigQr": "Bada QR",
    "smallQr": "Chhota",
    "dropTitle": "PDF ya Photo Select Karein",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB tak) — Auto page count",
    "removeFile": "Hatayein",
    "nameLabel": "Customer Ka Naam",
    "namePlaceholder": "Jaise Rahul Kumar (optional)",
    "phoneLabel": "Mobile Number",
    "phonePlaceholder": "10-digit number (optional)",
    "pagesLabel": "Pages",
    "copiesLabel": "Copies",
    "colorLabel": "Print Color",
    "bwOption": "Black & White",
    "colorOption": "Color Print",
    "sidesLabel": "Print Sides",
    "singleSide": "Single-Sided",
    "doubleSide": "Double-Sided (Aage-Peeche)",
    "priceSummary": "Estimated Bill Summary",
    "basePrice": "Base Amount",
    "discount": "Discount Mila",
    "totalPayable": "Total Payable",
    "prePrintUpiTitle": "Print Se Pehle UPI Payment",
    "prePrintUpiNote": "Print bhejne se pehle random demo UPI ID badlein ya check karein",
    "randomUpiBtn": "Random UPI",
    "shopUpiBtn": "Shop UPI",
    "customUpiBtn": "Custom",
    "badgeRandom": "Random Demo UPI",
    "badgeShop": "Shop UPI",
    "badgeCustom": "Custom UPI",
    "proceedBtn": "Pay & Send to Print",
    "uploadFirstErr": "Pehle apni PDF ya Photo file select karein!",
    "fileTypeErr": "Sirf PDF ya Photo (JPG, PNG, WEBP, HEIC) upload karein.",
    "fileSizeErr": "File size 25 MB se kam honi chahiye.",
    "invalidUpiErr": "Sahi UPI ID daalein (jaise name@ybl)",
    "payModalTitle": "Print Se Pehle Payment Karein",
    "payModalSub": "Printer queue mein bhejne se pehle UPI ya Counter Cash chunein.",
    "payModeUpi": "UPI se Pay Karein (Best)",
    "payModeCash": "Counter Par Cash Dein",
    "upiScanHint": "PhonePe, GPay, Paytm ya BHIM se scan karein",
    "openUpiApp": "UPI App Kholein",
    "utrLabel": "UTR / Transaction Ref (Optional)",
    "utrPlaceholder": "Jaise 435612987451",
    "autoUtrBtn": "Demo UTR",
    "cashInfo": "Aapki file counter queue mein Unpaid (Cash) jayegi. Print lete waqt counter par pay karein.",
    "confirmPaidBtn": "Paid Confirm & Print Bhejein",
    "sendCashBtn": "Queue Mein Bhejein (Cash)",
    "cancel": "Cancel",
    "tokenLabel": "TOKEN NO",
    "statusReady": "Print Taiyar Hai! Counter se lein",
    "statusPrinting": "Print Ho Raha Hai...",
    "statusReceived": "File Counter Par Mil Gayi!",
    "timelineTitle": "Live Print Tracking Timeline",
    "refreshStatus": "Refresh",
    "stUploaded": "File Uploaded & Token Bana",
    "stQueue": "Shop Counter Queue",
    "stPrinting": "Printing Shuru Hui",
    "stPrinted": "Print Complete & Ready",
    "stPayment": "Payment & Handover",
    "viewReceipt": "Bill / Receipt Dekhein",
    "newUpload": "Nayi File Upload Karein",
    "receiptTitle": "Print Receipt / Bill",
    "printBill": "Receipt Print Karein",
    "close": "Band Karein",
    "paid": "PAID",
    "unpaid": "UNPAID",
    "method": "Payment Mode",
    "upiUsed": "UPI ID Used",
    "utrRef": "UTR / Ref",
    "pendingStat": "Pending Approval",
    "printedStat": "Printed Jobs",
    "sheetsStat": "Total Sheets",
    "revenueStat": "Total Revenue",
    "simulateJob": "+ Demo Job",
    "exportCsv": "Excel/CSV Download",
    "clearDone": "Completed Hatayein",
    "approvePrint": "Approve & Print",
    "markPaid": "Mark Paid",
    "settingsTitle": "Shop & Random UPI Settings",
    "shopNameLabel": "Dukan Ka Naam",
    "defaultUpiLabel": "Shop Default UPI ID",
    "bwRateLabel": "B&W Rate (₹/pg)",
    "colorRateLabel": "Color Rate (₹/pg)",
    "enableRandomUpi": "Print se pehle Random Demo UPI allow karein",
    "saveSettings": "Save Settings",
    "settingsSaved": "Settings save ho gayi!",
    "upiPoolLabel": "Random UPI List (har line mein ek)",
    "addPoolHint": "Customers print se pehle in demo UPI IDs ko shuffle kar sakte hain.",
    "adminLoginTitle": "Shop Admin Login",
    "adminLoginSub": "Queue, QR aur UPI Settings kholne ke liye PIN daalein",
    "adminPinHint": "Demo PIN: 7151",
    "unlockBtn": "Dashboard Kholein",
    "wrongPin": "Galat PIN! 7151 try karein",
    "noJobs": "Abhi koi matching job nahi hai.",
    "langLabel": "Bhasha",
    "printersTitle": "Printers & Universal Driver Hub",
    "autoTitle": "Smart Print Shop Automation",
    "bulkRule": "Smart Bulk & Duplex Discount",
    "bulkRuleDesc": "20+ sheets par 10% OFF aur double-sided par 5% OFF automatically milta hai.",
    "autoApproveRule": "Guardrailed Auto-Approve",
    "autoApproveDesc": "10 sheet aur ₹50 tak ke paid B&W jobs auto-approve hote hain.",
    "chimeRule": "New Job Counter Alert",
    "chimeRuleDesc": "Nayi file aate hi instant alert dikhata hai.",
    "enabled": "ON",
    "disabled": "OFF",
    "sheets": "sheets",
    "pagesShort": "p",
    "copiesShort": "c",
    "demoNotice": "Demo mode: Random UPI IDs sirf testing ke liye hain. Asli Shop UPI Admin Settings mein set karein.",
    "tokenNotFound": "Token nahi mila! MOONYMANISH-102 try karein",
    "jobSubmittedPaid": "Payment ho gaya & print queue mein gaya! Token",
    "jobSubmittedCash": "Counter queue mein bhej diya (Cash)! Token",
    "customUpiPlaceholder": "aapkanaam@okaxis",
    "apply": "Lagayein",
    "all": "Sabhi",
    "pending": "Pending",
    "printing": "Printing",
    "printed": "Printed",
    "reset": "Reset",
    "retentionLabel": "Document Kitni Der Baad Auto-Erase Ho",
    "retentionHint": "Aapka select kiya hua time khatam hote hi document automatic site se erase ho jayega.",
    "ret30s": "30s (Test)",
    "ret5m": "5 min",
    "ret15m": "15 min",
    "ret30m": "30 min",
    "ret1h": "1 ghanta",
    "ret6h": "6 ghante",
    "ret24h": "24 ghante",
    "autoEraseBadge": "Auto-erase in",
    "docErasedTitle": "Document Automatic Erase Ho Gaya",
    "docErasedSub": "Aapki privacy ke liye uploaded file site se permanently erase kar di gayi hai.",
    "docErasedName": "[Document Erased]",
    "eraseNowBtn": "Abhi Document Erase Karein",
    "docErasedToast": "Privacy ke liye document automatic erase ho gaya!",
    "docDeletedEarly": "Document turant erase kar diya gaya!",
    "eraseFullRowLabel": "Time khatam hone par poora job card queue se hatayein",
    "stPrivacy": "Document Privacy & Auto-Erase",
    "privacyActive": "Auto-erase timer chal raha hai",
    "previewBtn": "Preview",
    "previewTitle": "Print Se Pehle Document Check Karein",
    "previewSub": "Print karne se pehle dekhein ki file aur settings sahi hain ya galat.",
    "verifyPrintBtn": "Sahi Hai — Print Karein",
    "rejectBtn": "Galat Hai / Reject",
    "browserPrintBtn": "Browser Print",
    "openNewTabBtn": "File Kholein",
    "rotateBtn": "Rotate",
    "zoomInBtn": "Zoom",
    "zoomFitBtn": "Fit",
    "checkReadable": "File clear aur padhne layak hai",
    "checkSettings": "Pages, copies, color & sides sahi hain",
    "checkPayment": "Payment / UPI verify kar liya",
    "rejectReasonLabel": "Reject karne ka kaaran (agar galat ho)",
    "rejectPlaceholder": "Customer ke liye note likhein...",
    "reasonBlurry": "Blur / clear nahi hai",
    "reasonWrongFile": "Galat file upload hui",
    "reasonMismatch": "Page / setting mismatch",
    "reasonPayment": "Payment verify nahi hua",
    "rejectedStatus": "Rejected",
    "rejectedBannerTitle": "Shop Admin Ne File Reject Ki",
    "requirePreviewLabel": "Har print se pehle Admin Preview zaroori rakhein",
    "demoPreviewNote": "Is demo ya reloaded record ki live file saved nahi hai. Nayi uploaded PDF aur photos yahan directly preview ke liye dikhengi.",
    "jobVerifiedToast": "Verified! Print ke liye approve ho gaya.",
    "jobRejectedToast": "File reject ho gayi — customer ko kaaran dikhega.",
    "reuploadBtn": "Sahi File Upload Karein",
    "filterRejected": "Rejected",
    "printPosterBtn": "QR Poster Print",
    "printReportBtn": "Report Print",
    "printTokenBtn": "Token Slip Print",
    "standardBillBtn": "A4 Bill",
    "thermalBillBtn": "Thermal 80mm",
    "posterBanner": "SCAN, PRINT & PAY HERE",
    "posterSub": "Apne phone se seedha PDF ya Photo bhejein — instant token & UPI!",
    "posterScanUpload": "1. File Upload QR Scan Karein",
    "posterScanUpi": "2. Payment ke liye UPI QR Scan Karein",
    "posterStep1": "1. Portal QR Scan Karein",
    "posterStep2": "2. PDF / Photo Upload Karein",
    "posterStep3": "3. UPI Pay & Print Lein",
    "reportTitle": "Print Queue & Revenue Report",
    "reportGenerated": "Time",
    "mobilePrintBtn": "Mobile Print",
    "shareSlipBtn": "Share / Mobile Print",
    "downloadFileBtn": "Download",
    "mobilePrintHint": "Android: Share → Print (Wi-Fi / HP Smart / Epson / Canon). iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "Mobile & Wireless Printing Guide",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "Mobile Print dabakar Share sheet kholein aur Print Service, HP Smart, Epson iPrint, Canon PRINT ya RawBT thermal app chunein.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Mobile Print / Share dabakar iOS Share menu mein Print (AirPrint) select karein.",
    "mobilePrintSharedToast": "Mobile print / share sheet khul gayi!",
    "mobilePrintFallbackToast": "File download ho gayi — open karke Print karein!",
    "noLiveFileToast": "Live file available nahi hai — Token Slip print ho rahi hai.",
    "autoDetectBtn": "Auto-Detect Printer",
    "scanUsbBtn": "Scan USB Printer",
    "downloadPs1Btn": "Windows Setup Script (.ps1)",
    "printerReadyLabel": "Printer Connected Hai",
    "printerFallbackLabel": "Printer Nahi Mila — Microsoft Print to PDF Active",
    "printerScanningLabel": "Printers scan ho rahe hain...",
    "autoPrintPdfBtn": "Auto-Print / Save PDF",
    "autoPrintFallbackToast": "Printer available nahi hai — print dialog mein 'Microsoft Print to PDF' / 'Save as PDF' select karein.",
    "autoPrintSentAgentToast": "Local Print Agent se seedha printer par bhej diya!",
    "autoPrintStartedToast": "Printer ready hai — print start ho raha hai!",
    "usbScanUnsupported": "WebUSB scan ke liye Chrome/Edge chahiye. Windows Setup Script ya Auto-Detect use karein.",
    "usbPrinterAdded": "USB printer detect ho gaya aur active set hua!",
    "driverHubTitle": "All-Brand Printer Driver Hub",
    "driverHubSub": "Sabhi major companies ke official universal drivers. Website silently Windows driver install nahi kar sakti — official link ya .ps1 script use karein.",
    "driverSearchPlaceholder": "Brand ya model search karein (HP, Canon, Epson, Brother...)",
    "officialDriverBtn": "Official Driver",
    "setActiveBtn": "Set Active",
    "activePrinterBadge": "Active",
    "fallbackActiveBtn": "Use Microsoft Print to PDF",
    "autoPrintRuleLabel": "Printer ready ho to Auto-Print (warna Microsoft Print to PDF)",
    "agentUrlLabel": "Local Print Agent URL (optional)",
    "browserLimitNote": "Browser security note: Static website Windows drivers silently install nahi kar sakti. Shop PC par ek baar .ps1 script chalayein."
  },
  "bho": {
    "subtitleCustomer": "स्कैन • अपलोड • UPI पेमेंट • तुरंत प्रिंट",
    "subtitleAdmin": "एडमिन कंट्रोल • क्यू • कई भाषा • स्मार्ट UPI",
    "tabUpload": "कस्टमर अपलोड",
    "tabQueue": "दुकान क्यू आ QR",
    "tabPrinters": "प्रिंटर",
    "tabAutomation": "ऑटोमेशन",
    "adminLogin": "एडमिन",
    "lock": "लॉक",
    "welcome": "राउर स्वागत बा",
    "heroSub": "अपना फ़ोन से सीधे प्रिंट भेजीं — तुरंत टोकन, UPI पेमेंट आ लाइव ट्रैकिंग",
    "trackPlaceholder": "टोकन डालीं (जइसे 102)",
    "trackBtn": "देखीं",
    "myTokens": "हमर टोकन:",
    "qrTitle": "QR स्कैन करके सीधे फ़ाइल भेजीं",
    "qrSub": "फ़ोन के कैमरा से स्कैन करीं आ PDF भा फ़ोटो अपलोड करीं।",
    "copy": "कॉपी",
    "copied": "कॉपी हो गइल!",
    "bigQr": "बड़ QR",
    "smallQr": "छोट",
    "dropTitle": "PDF भा फ़ोटो चुनीं",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB ले)",
    "removeFile": "हटाईं",
    "nameLabel": "ग्राहक के नाम",
    "namePlaceholder": "जइसे राहुल कुमार",
    "phoneLabel": "मोबाइल नंबर",
    "phonePlaceholder": "10 अंक के नंबर",
    "pagesLabel": "पेज",
    "copiesLabel": "कॉपी",
    "colorLabel": "रंग",
    "bwOption": "ब्लैक एंड व्हाइट",
    "colorOption": "कलर प्रिंट",
    "sidesLabel": "साइड",
    "singleSide": "एक तरफ़",
    "doubleSide": "दुन्नो तरफ़ (आगे-पीछे)",
    "priceSummary": "बिल के हिसाब",
    "basePrice": "कुल दाम",
    "discount": "छूट",
    "totalPayable": "कुल देवे के",
    "prePrintUpiTitle": "प्रिंट से पहिले UPI पेमेंट",
    "prePrintUpiNote": "प्रिंट भेजे से पहिले रैंडम UPI ID बदलीं भा देखीं",
    "randomUpiBtn": "रैंडम UPI",
    "shopUpiBtn": "दुकान UPI",
    "customUpiBtn": "कस्टम",
    "badgeRandom": "रैंडम डेमो UPI",
    "badgeShop": "दुकान UPI",
    "badgeCustom": "कस्टम UPI",
    "proceedBtn": "पेमेंट करीं आ प्रिंट भेजीं",
    "uploadFirstErr": "पहिले आपन PDF भा फ़ोटो चुनीं!",
    "fileTypeErr": "खाली PDF भा फ़ोटो अपलोड करीं।",
    "fileSizeErr": "फ़ाइल 25 MB से छोट होखे के चाहीं।",
    "invalidUpiErr": "सही UPI ID डालीं",
    "payModalTitle": "प्रिंट से पहिले पेमेंट पूरा करीं",
    "payModalSub": "प्रिंटर क्यू में भेजे से पहिले UPI भा कैश चुनीं।",
    "payModeUpi": "UPI से पेमेंट करीं",
    "payModeCash": "काउंटर पर नकद देईं",
    "upiScanHint": "PhonePe, GPay, Paytm से स्कैन करीं",
    "openUpiApp": "UPI ऐप खोलीं",
    "utrLabel": "UTR नंबर (वैकल्पिक)",
    "utrPlaceholder": "जइसे 435612987451",
    "autoUtrBtn": "डेमो UTR",
    "cashInfo": "फ़ाइल काउंटर क्यू में जाई। प्रिंट लेत समय पैसा देईं।",
    "confirmPaidBtn": "पेमेंट हो गइल — प्रिंट भेजीं",
    "sendCashBtn": "क्यू में भेजीं (नकद)",
    "cancel": "रद्द करीं",
    "tokenLabel": "टोकन नंबर",
    "statusReady": "प्रिंट तैयार बा! काउंटर से ले लीं",
    "statusPrinting": "प्रिंट हो रहल बा...",
    "statusReceived": "फ़ाइल काउंटर पर पहुंच गइल!",
    "timelineTitle": "लाइव प्रिंट ट्रैकिंग",
    "refreshStatus": "रिफ्रेश",
    "stUploaded": "फ़ाइल अपलोड भइल",
    "stQueue": "दुकान क्यू में",
    "stPrinting": "प्रिंटिंग चालू भइल",
    "stPrinted": "प्रिंट तैयार बा",
    "stPayment": "पेमेंट पूरा भइल",
    "viewReceipt": "रसीद देखीं / प्रिंट करीं",
    "newUpload": "दोसर फ़ाइल भेजीं",
    "receiptTitle": "प्रिंट रसीद / बिल",
    "printBill": "रसीद प्रिंट करीं",
    "close": "बंद करीं",
    "paid": "पेड",
    "unpaid": "बाकी",
    "method": "भुगतान तरीका",
    "upiUsed": "UPI ID",
    "utrRef": "UTR नंबर",
    "pendingStat": "पेंडिंग",
    "printedStat": "प्रिंट भइल",
    "sheetsStat": "कुल पेज",
    "revenueStat": "कुल कमाई",
    "simulateJob": "+ डेमो जॉब",
    "exportCsv": "CSV डाउनलोड",
    "clearDone": "साफ़ करीं",
    "approvePrint": "प्रिंट करीं",
    "markPaid": "पेड करीं",
    "settingsTitle": "दुकान आ रैंडम UPI सेटिंग्स",
    "shopNameLabel": "दुकान के नाम",
    "defaultUpiLabel": "दुकान के UPI ID",
    "bwRateLabel": "B&W रेट",
    "colorRateLabel": "कलर रेट",
    "enableRandomUpi": "रैंडम डेमो UPI चालू राखीं",
    "saveSettings": "सेव करीं",
    "settingsSaved": "सेव हो गइल!",
    "upiPoolLabel": "रैंडम UPI लिस्ट",
    "addPoolHint": "हर लाइन में एक UPI ID लिखीं।",
    "adminLoginTitle": "एडमिन लॉगिन",
    "adminLoginSub": "PIN डालीं",
    "adminPinHint": "डेमो PIN: 7151",
    "unlockBtn": "खोलीं",
    "wrongPin": "गलत PIN!",
    "noJobs": "कवनो काम अभी नइखे।",
    "langLabel": "भाषा",
    "printersTitle": "प्रिंटर हब",
    "autoTitle": "ऑटोमेशन नियम",
    "bulkRule": "थोक आ डुप्लेक्स छूट",
    "bulkRuleDesc": "20+ पेज पर 10% आ आगे-पीछे पर 5% छूट।",
    "autoApproveRule": "ऑटो-अप्रूव",
    "autoApproveDesc": "छोट B&W जॉब तुरंत मंजूर होई।",
    "chimeRule": "अलर्ट सूचना",
    "chimeRuleDesc": "नयका फ़ाइल अइले पर खबर।",
    "enabled": "चालू",
    "disabled": "बंद",
    "sheets": "पेज",
    "pagesShort": "पेज",
    "copiesShort": "कॉपी",
    "demoNotice": "डेमो मोड: रैंडम UPI खाली टेस्टिंग खातिर बा।",
    "tokenNotFound": "टोकन ना मिलल!",
    "jobSubmittedPaid": "पेमेंट भइल आ प्रिंट में गइल! टोकन",
    "jobSubmittedCash": "काउंटर क्यू में गइल! टोकन",
    "customUpiPlaceholder": "naam@okaxis",
    "apply": "लगाईं",
    "all": "सब",
    "pending": "पेंडिंग",
    "printing": "प्रिंटिंग",
    "printed": "तैयार",
    "reset": "रीसेट",
    "retentionLabel": "डॉक्यूमेंट कतना देर बाद अपने-आप मिटो",
    "retentionHint": "चुनल समय खतम होत ही राउर भेजल डॉक्यूमेंट साइट से अपने-आप मिट जाई।",
    "ret30s": "30 से. (टेस्ट)",
    "ret5m": "5 मिनट",
    "ret15m": "15 मिनट",
    "ret30m": "30 मिनट",
    "ret1h": "1 घंटा",
    "ret6h": "6 घंटा",
    "ret24h": "24 घंटा",
    "autoEraseBadge": "ऑटो-इरेज़",
    "docErasedTitle": "डॉक्यूमेंट अपने-आप मिट गइल",
    "docErasedSub": "राउर प्राइवेसी खातिर भेजल फ़ाइल साइट से हमेशा खातिर हटा दिहल गइल।",
    "docErasedName": "[डॉक्यूमेंट मिट गइल]",
    "eraseNowBtn": "अभी डॉक्यूमेंट मिटाईं",
    "docErasedToast": "डॉक्यूमेंट अपने-आप मिटा दिहल गइल!",
    "docDeletedEarly": "डॉक्यूमेंट तुरंत मिटा दिहल गइल!",
    "eraseFullRowLabel": "समय खतम पर पूरा जॉब क्यू से हटाईं",
    "stPrivacy": "डॉक्यूमेंट प्राइवेसी आ ऑटो-इरेज़",
    "privacyActive": "टाइमर चल रहल बा",
    "previewBtn": "देखीं",
    "previewTitle": "प्रिंट से पहिले कागज़ जाँचीं",
    "previewSub": "प्रिंट करे से पहिले देखीं कि फ़ाइल सही बा भा गलत।",
    "verifyPrintBtn": "सही बा — प्रिंट करीं",
    "rejectBtn": "गलत बा / हटाईं",
    "browserPrintBtn": "ब्राउज़र प्रिंट",
    "openNewTabBtn": "फ़ाइल खोलीं",
    "rotateBtn": "घुमाईं",
    "zoomInBtn": "बड़ करीं",
    "zoomFitBtn": "फ़िट",
    "checkReadable": "फ़ाइल साफ़ लउकत बा",
    "checkSettings": "पेज, कॉपी आ रंग सही बा",
    "checkPayment": "पेमेंट सही बा",
    "rejectReasonLabel": "रिजेक्ट के कारण (अगर गलत बा)",
    "rejectPlaceholder": "ग्राहक खातिर कारण लिखीं...",
    "reasonBlurry": "साफ़ नइखे लउकत",
    "reasonWrongFile": "गलत फ़ाइल आइल बा",
    "reasonMismatch": "सेटिंग गलत बा",
    "reasonPayment": "पेमेंट ना मिलल",
    "rejectedStatus": "रिजेक्ट भइल",
    "rejectedBannerTitle": "दुकानदार फ़ाइल रिजेक्ट कइलन",
    "requirePreviewLabel": "हर प्रिंट से पहिले प्रीव्यू ज़रूरी राखीं",
    "demoPreviewNote": "ई डेमो रिकॉर्ड के लाइव फ़ाइल नइखे। नयका PDF आ फ़ोटो इहाँ सीधे लउकी।",
    "jobVerifiedToast": "जाँच सही भइल — प्रिंट चालू!",
    "jobRejectedToast": "फ़ाइल रिजेक्ट हो गइल।",
    "reuploadBtn": "सही फ़ाइल भेजीं",
    "filterRejected": "रिजेक्ट",
    "printPosterBtn": "QR पोस्टर प्रिंट",
    "printReportBtn": "रिपोर्ट प्रिंट",
    "printTokenBtn": "टोकन प्रिंट",
    "standardBillBtn": "A4 बिल",
    "thermalBillBtn": "थर्मल 80mm",
    "posterBanner": "स्कैन करीं, प्रिंट करीं आ पेमेंट करीं",
    "posterSub": "अपना फ़ोन से सीधे PDF भा फ़ोटो भेजीं!",
    "posterScanUpload": "1. फ़ाइल भेजे खातिर स्कैन करीं",
    "posterScanUpi": "2. UPI पेमेंट खातिर स्कैन करीं",
    "posterStep1": "1. QR स्कैन करीं",
    "posterStep2": "2. PDF / फ़ोटो भेजीं",
    "posterStep3": "3. UPI पे करीं आ प्रिंट लीं",
    "reportTitle": "प्रिंट क्यू आ कमाई रिपोर्ट",
    "reportGenerated": "समय",
    "mobilePrintBtn": "मोबाइल प्रिंट",
    "shareSlipBtn": "शेयर / मोबाइल प्रिंट",
    "downloadFileBtn": "डाउनलोड",
    "mobilePrintHint": "Android: Share → Print। iPhone: Share → AirPrint।",
    "mobilePrintGuideTitle": "मोबाइल से प्रिंट करे के तरीका",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth)",
    "mobilePrintAndroidDesc": "मोबाइल प्रिंट दबाके Share से प्रिंट ऐप चुन के प्रिंट करीं।",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share मेनू में जाके Print (AirPrint) चुनीं।",
    "mobilePrintSharedToast": "मोबाइल प्रिंट / शेयर खुल गइल!",
    "mobilePrintFallbackToast": "फ़ाइल डाउनलोड भइल — खोलके प्रिंट करीं!",
    "noLiveFileToast": "लाइव फ़ाइल नइखे — टोकन स्लिप प्रिंट हो रहल बा।",
    "autoDetectBtn": "प्रिंटर खोजें",
    "scanUsbBtn": "USB प्रिंटर स्कैन",
    "downloadPs1Btn": "Windows स्क्रिप्ट (.ps1)",
    "printerReadyLabel": "प्रिंटर जुड़ल बा",
    "printerFallbackLabel": "प्रिंटर ना मिलल — Microsoft Print to PDF चालू",
    "printerScanningLabel": "प्रिंटर खोजा जा रहल बा...",
    "autoPrintPdfBtn": "ऑटो-प्रिंट / PDF सेव",
    "autoPrintFallbackToast": "प्रिंटर नइखे — 'Microsoft Print to PDF' / 'Save as PDF' चुनीं।",
    "autoPrintSentAgentToast": "सीधे प्रिंटर पर भेजल गइल!",
    "autoPrintStartedToast": "प्रिंटर तैयार बा — प्रिंट चालू!",
    "usbScanUnsupported": "WebUSB खातिर Chrome/Edge चाहीं।",
    "usbPrinterAdded": "USB प्रिंटर मिल गइल!",
    "driverHubTitle": "सब कंपनी के प्रिंटर ड्राइवर",
    "driverHubSub": "हर बड़ी कंपनी के ऑफिशियल ड्राइवर लिंक नीचे बा।",
    "driverSearchPlaceholder": "कंपनी भा मॉडल खोजीं (HP, Canon, Epson...)",
    "officialDriverBtn": "ऑफिशियल ड्राइवर",
    "setActiveBtn": "एक्टिव करीं",
    "activePrinterBadge": "एक्टिव",
    "fallbackActiveBtn": "Microsoft Print to PDF चुनीं",
    "autoPrintRuleLabel": "प्रिंटर रहले पर ऑटो-प्रिंट (ना त PDF सेव)",
    "agentUrlLabel": "Local Agent URL",
    "browserLimitNote": "ब्राउज़र के नियम से वेबसाइट अपने आप ड्राइवर इंस्टॉल ना कर सके।"
  },
  "bn": {
    "subtitleCustomer": "স্ক্যান • আপলোড • UPI পেমেন্ট • দ্রুত প্রিন্ট",
    "subtitleAdmin": "অ্যাডমিন কন্ট্রোল • কিউ • বহু-ভাষা • স্মার্ট UPI",
    "tabUpload": "কাস্টমার আপলোড",
    "tabQueue": "শপ কিউ ও QR",
    "tabPrinters": "প্রিন্টার",
    "tabAutomation": "অটোমেশন",
    "adminLogin": "অ্যাডমিন",
    "lock": "লক",
    "welcome": "স্বাগতম",
    "heroSub": "ফোন থেকে সরাসরি প্রিন্ট পাঠান — টোকেন, UPI পেমেন্ট ও লাইভ ট্র্যাকিং",
    "trackPlaceholder": "টোকেন লিখুন (যেমন 102)",
    "trackBtn": "ট্র্যাক",
    "myTokens": "আমার টোকেন:",
    "qrTitle": "QR স্ক্যান করে ফাইল পাঠান",
    "qrSub": "ফোন ক্যামেরা বা Google Lens দিয়ে স্ক্যান করুন।",
    "copy": "কপি",
    "copied": "কপি হয়েছে!",
    "bigQr": "বড় QR",
    "smallQr": "ছোট",
    "dropTitle": "PDF বা ছবি নির্বাচন করুন",
    "dropSub": "PDF, JPG, PNG, WEBP (২৫ MB পর্যন্ত)",
    "removeFile": "সরান",
    "nameLabel": "গ্রাহকের নাম",
    "namePlaceholder": "যেমন রাহুল কুমার",
    "phoneLabel": "মোবাইল নম্বর",
    "phonePlaceholder": "১০ সংখ্যার নম্বর",
    "pagesLabel": "পৃষ্ঠা",
    "copiesLabel": "কপি",
    "colorLabel": "রং",
    "bwOption": "সাদা-কালো",
    "colorOption": "কালার প্রিন্ট",
    "sidesLabel": "প্রিন্ট সাইড",
    "singleSide": "এক দিক",
    "doubleSide": "দুই দিক (ডুপ্লেক্স)",
    "priceSummary": "বিলের হিসাব",
    "basePrice": "মূল দাম",
    "discount": "ছাড়",
    "totalPayable": "মোট প্রদেয়",
    "prePrintUpiTitle": "প্রিন্টের আগে UPI পেমেন্ট",
    "prePrintUpiNote": "প্রিন্টে পাঠানোর আগে র‍্যান্ডম UPI ID পরিবর্তন করুন",
    "randomUpiBtn": "র‍্যান্ডম UPI",
    "shopUpiBtn": "শপ UPI",
    "customUpiBtn": "কাস্টম",
    "badgeRandom": "র‍্যান্ডম ডেমো UPI",
    "badgeShop": "শপ UPI",
    "badgeCustom": "কাস্টম UPI",
    "proceedBtn": "পেমেন্ট করুন ও প্রিন্ট পাঠান",
    "uploadFirstErr": "প্রথমে একটি PDF বা ছবি নির্বাচন করুন!",
    "fileTypeErr": "শুধু PDF বা ছবি ফাইল অনুমোদিত।",
    "fileSizeErr": "ফাইল সাইজ ২৫ MB-এর কম হতে হবে।",
    "invalidUpiErr": "সঠিক UPI ID লিখুন",
    "payModalTitle": "প্রিন্টের আগে পেমেন্ট সম্পূর্ণ করুন",
    "payModalSub": "প্রিন্ট কিউতে পাঠানোর আগে UPI বা ক্যাশ বেছে নিন।",
    "payModeUpi": "UPI দিয়ে পেমেন্ট",
    "payModeCash": "কাউন্টারে ক্যাশ",
    "upiScanHint": "PhonePe, GPay, Paytm বা BHIM দিয়ে স্ক্যান করুন",
    "openUpiApp": "UPI অ্যাপ খুলুন",
    "utrLabel": "UTR নম্বর (ঐচ্ছিক)",
    "utrPlaceholder": "যেমন 435612987451",
    "autoUtrBtn": "ডেমো UTR",
    "cashInfo": "ফাইলটি কাউন্টার কিউতে Unpaid হিসেবে যাবে।",
    "confirmPaidBtn": "পেমেন্ট নিশ্চিত করে প্রিন্ট পাঠান",
    "sendCashBtn": "কিউতে পাঠান (ক্যাশ)",
    "cancel": "বাতিল",
    "tokenLabel": "টোকেন নম্বর",
    "statusReady": "প্রিন্ট প্রস্তুত!",
    "statusPrinting": "প্রিন্ট চলছে...",
    "statusReceived": "ফাইল কাউন্টারে পৌঁছেছে!",
    "timelineTitle": "লাইভ প্রিন্ট ট্র্যাকিং",
    "refreshStatus": "রিফ্রেশ",
    "stUploaded": "ফাইল আপলোড সম্পন্ন",
    "stQueue": "শপ কাউন্টার কিউ",
    "stPrinting": "প্রিন্টিং শুরু",
    "stPrinted": "প্রিন্ট প্রস্তুত",
    "stPayment": "পেমেন্ট ও সংগ্রহ",
    "viewReceipt": "রসিদ দেখুন / প্রিন্ট",
    "newUpload": "নতুন ফাইল আপলোড",
    "receiptTitle": "প্রিন্ট রসিদ",
    "printBill": "রসিদ প্রিন্ট",
    "close": "বন্ধ",
    "paid": "পরিশোধিত",
    "unpaid": "বকেয়া",
    "method": "পেমেন্ট পদ্ধতি",
    "upiUsed": "ব্যবহৃত UPI ID",
    "utrRef": "UTR নম্বর",
    "pendingStat": "পেন্ডিং",
    "printedStat": "প্রিন্ট সম্পন্ন",
    "sheetsStat": "মোট পৃষ্ঠা",
    "revenueStat": "মোট আয়",
    "simulateJob": "+ ডেমো জব",
    "exportCsv": "CSV ডাউনলোড",
    "clearDone": "সম্পন্ন মুছুন",
    "approvePrint": "অনুমোদন ও প্রিন্ট",
    "markPaid": "পরিশোধিত করুন",
    "settingsTitle": "দোকান ও UPI সেটিংস",
    "shopNameLabel": "দোকানের নাম",
    "defaultUpiLabel": "ডিফল্ট UPI ID",
    "bwRateLabel": "B&W রেট",
    "colorRateLabel": "কালার রেট",
    "enableRandomUpi": "র‍্যান্ডম ডেমো UPI চালু রাখুন",
    "saveSettings": "সংরক্ষণ করুন",
    "settingsSaved": "সংরক্ষিত হয়েছে!",
    "upiPoolLabel": "র‍্যান্ডম UPI তালিকা",
    "addPoolHint": "প্রতি লাইনে একটি UPI ID লিখুন।",
    "adminLoginTitle": "অ্যাডমিন লগইন",
    "adminLoginSub": "PIN লিখুন",
    "adminPinHint": "ডেমো PIN: 7151",
    "unlockBtn": "খুলুন",
    "wrongPin": "ভুল PIN!",
    "noJobs": "কিউতে কোনো জব নেই।",
    "langLabel": "ভাষা",
    "printersTitle": "প্রিন্টার ও ড্রাইভার হাব",
    "autoTitle": "অটোমেশন নিয়ম",
    "bulkRule": "বাল্ক ও ডুপ্লেক্স ছাড়",
    "bulkRuleDesc": "২০+ পৃষ্ঠায় ১০% এবং ডাবল-সাইডে ৫% ছাড়।",
    "autoApproveRule": "স্মার্ট অটো-অনুমোদন",
    "autoApproveDesc": "ছোট B&W জব স্বয়ংক্রিয়ভাবে অনুমোদিত হয়।",
    "chimeRule": "নতুন জব অ্যালার্ট",
    "chimeRuleDesc": "নতুন ফাইল এলে সঙ্গে সঙ্গে বিজ্ঞপ্তি দেখায়।",
    "enabled": "চালু",
    "disabled": "বন্ধ",
    "sheets": "পৃষ্ঠা",
    "pagesShort": "পৃ.",
    "copiesShort": "কপি",
    "demoNotice": "ডেমো মোড: র‍্যান্ডম UPI শুধুমাত্র পরীক্ষার জন্য।",
    "tokenNotFound": "টোকেন পাওয়া যায়নি!",
    "jobSubmittedPaid": "পেমেন্ট সফল ও প্রিন্টে পাঠানো হয়েছে! টোকেন",
    "jobSubmittedCash": "কাউন্টার কিউতে পাঠানো হয়েছে! টোকেন",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "প্রয়োগ",
    "all": "সব",
    "pending": "পেন্ডিং",
    "printing": "প্রিন্টিং",
    "printed": "প্রস্তুত",
    "reset": "রিসেট",
    "retentionLabel": "কতক্ষণ পর ডকুমেন্ট স্বয়ংক্রিয়ভাবে মুছবে",
    "retentionHint": "নির্বাচিত সময় শেষ হলেই আপনার আপলোড করা ডকুমেন্ট সাইট থেকে নিজেই মুছে যাবে।",
    "ret30s": "৩০ সে. (টেস্ট)",
    "ret5m": "৫ মিনিট",
    "ret15m": "১৫ মিনিট",
    "ret30m": "৩০ মিনিট",
    "ret1h": "১ ঘণ্টা",
    "ret6h": "৬ ঘণ্টা",
    "ret24h": "২৪ ঘণ্টা",
    "autoEraseBadge": "অটো-মুছে যাবে",
    "docErasedTitle": "ডকুমেন্ট স্বয়ংক্রিয়ভাবে মুছে গেছে",
    "docErasedSub": "আপনার গোপনীয়তার জন্য আপলোড করা ফাইল স্থায়ীভাবে মুছে ফেলা হয়েছে।",
    "docErasedName": "[ডকুমেন্ট মুছে গেছে]",
    "eraseNowBtn": "এখনই ডকুমেন্ট মুছুন",
    "docErasedToast": "গোপনীয়তার জন্য ডকুমেন্ট স্বয়ংক্রিয়ভাবে মুছে ফেলা হয়েছে!",
    "docDeletedEarly": "ডকুমেন্ট সাথে সাথে মুছে ফেলা হয়েছে!",
    "eraseFullRowLabel": "সময় শেষ হলে পুরো জব কার্ড কিউ থেকে মুছুন",
    "stPrivacy": "ডকুমেন্ট গোপনীয়তা ও অটো-মুছা",
    "privacyActive": "অটো-ইরেজ টাইমার চলছে",
    "previewBtn": "প্রিভিউ",
    "previewTitle": "প্রিন্টের আগে ডকুমেন্ট যাচাই করুন",
    "previewSub": "প্রিন্ট করার আগে ফাইল ও সেটিংস ঠিক আছে কিনা দেখুন।",
    "verifyPrintBtn": "সঠিক — প্রিন্ট করুন",
    "rejectBtn": "বাতিল করুন",
    "browserPrintBtn": "ব্রাউজার প্রিন্ট",
    "openNewTabBtn": "ফাইল খুলুন",
    "rotateBtn": "ঘোরান",
    "zoomInBtn": "জুম",
    "zoomFitBtn": "ফিট",
    "checkReadable": "ফাইল পরিষ্কার ও পড়া যাচ্ছে",
    "checkSettings": "পৃষ্ঠা, কপি ও রং ঠিক আছে",
    "checkPayment": "পেমেন্ট / UPI যাচাই করা হয়েছে",
    "rejectReasonLabel": "বাতিলের কারণ (ভুল ফাইল হলে)",
    "rejectPlaceholder": "গ্রাহকের জন্য কারণ লিখুন...",
    "reasonBlurry": "ঝাপসা / অস্পষ্ট",
    "reasonWrongFile": "ভুল ফাইল আপলোড হয়েছে",
    "reasonMismatch": "সেটিংস মিলছে না",
    "reasonPayment": "পেমেন্ট যাচাই হয়নি",
    "rejectedStatus": "বাতিল",
    "rejectedBannerTitle": "অ্যাডমিন ফাইলটি বাতিল করেছেন",
    "requirePreviewLabel": "প্রতিটি প্রিন্টের আগে অ্যাডমিন প্রিভিউ বাধ্যতামূলক রাখুন",
    "demoPreviewNote": "এই ডেমো রেকর্ডের লাইভ ফাইল সংরক্ষিত নেই। নতুন আপলোড করা PDF ও ছবি এখানে সরাসরি দেখা যাবে।",
    "jobVerifiedToast": "যাচাই সম্পন্ন — প্রিন্টে পাঠানো হয়েছে!",
    "jobRejectedToast": "ফাইল বাতিল হয়েছে।",
    "reuploadBtn": "সঠিক ফাইল আপলোড করুন",
    "filterRejected": "বাতিল",
    "printPosterBtn": "QR পোস্টার প্রিন্ট",
    "printReportBtn": "রিপোর্ট প্রিন্ট",
    "printTokenBtn": "টোকেন স্লিপ প্রিন্ট",
    "standardBillBtn": "A4 বিল",
    "thermalBillBtn": "থার্মাল 80mm",
    "posterBanner": "স্ক্যান করুন, প্রিন্ট ও পেমেন্ট করুন",
    "posterSub": "ফোন থেকে সরাসরি PDF বা ছবি পাঠান!",
    "posterScanUpload": "1. ফাইল আপলোডে স্ক্যান করুন",
    "posterScanUpi": "2. পেমেন্টে UPI স্ক্যান করুন",
    "posterStep1": "1. QR স্ক্যান করুন",
    "posterStep2": "2. PDF / ছবি আপলোড",
    "posterStep3": "3. UPI পেমেন্ট ও সংগ্রহ",
    "reportTitle": "প্রিন্ট কিউ ও আয় রিপোর্ট",
    "reportGenerated": "সময়",
    "mobilePrintBtn": "মোবাইল প্রিন্ট",
    "shareSlipBtn": "শেয়ার / মোবাইল প্রিন্ট",
    "downloadFileBtn": "ডাউনলোড",
    "mobilePrintHint": "Android: Share → Print। iPhone: Share → AirPrint।",
    "mobilePrintGuideTitle": "মোবাইল ও ওয়্যারলেস প্রিন্টিং গাইড",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "মোবাইল প্রিন্টে ট্যাপ করে Share মেনু থেকে Print Service, HP Smart বা Epson অ্যাপ বেছে নিন।",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share মেনু থেকে Print (AirPrint) নির্বাচন করুন।",
    "mobilePrintSharedToast": "মোবাইল প্রিন্ট / শেয়ার মেনু খোলা হয়েছে!",
    "mobilePrintFallbackToast": "ফাইল ডাউনলোড হয়েছে — খুলে Print করুন!",
    "noLiveFileToast": "লাইভ ফাইল নেই — টোকেন স্লিপ প্রিন্ট হচ্ছে।",
    "autoDetectBtn": "প্রিন্টার অটো-ডিটেক্ট",
    "scanUsbBtn": "USB প্রিন্টার স্ক্যান",
    "downloadPs1Btn": "Windows স্ক্রিপ্ট (.ps1)",
    "printerReadyLabel": "প্রিন্টার সংযুক্ত",
    "printerFallbackLabel": "প্রিন্টার নেই — Microsoft Print to PDF সক্রিয়",
    "printerScanningLabel": "প্রিন্টার খোঁজা হচ্ছে...",
    "autoPrintPdfBtn": "অটো-প্রিন্ট / PDF সেভ",
    "autoPrintFallbackToast": "প্রিন্টার নেই — প্রিন্ট ডায়ালগে 'Microsoft Print to PDF' বা 'Save as PDF' বেছে নিন।",
    "autoPrintSentAgentToast": "লোকাল এজেন্টের মাধ্যমে প্রিন্টারে পাঠানো হয়েছে!",
    "autoPrintStartedToast": "প্রিন্টার প্রস্তুত — প্রিন্ট শুরু হচ্ছে!",
    "usbScanUnsupported": "WebUSB-এর জন্য Chrome/Edge প্রয়োজন।",
    "usbPrinterAdded": "USB প্রিন্টার শনাক্ত হয়েছে!",
    "driverHubTitle": "সকল ব্র্যান্ডের প্রিন্টার ড্রাইভার হাব",
    "driverHubSub": "প্রধান সকল কোম্পানির অফিসিয়াল ইউনিভার্সাল ড্রাইভার লিংক।",
    "driverSearchPlaceholder": "ব্র্যান্ড বা মডেল খুঁজুন (HP, Canon, Epson...)",
    "officialDriverBtn": "অফিসিয়াল ড্রাইভার",
    "setActiveBtn": "সক্রিয় করুন",
    "activePrinterBadge": "সক্রিয়",
    "fallbackActiveBtn": "Microsoft Print to PDF ব্যবহার",
    "autoPrintRuleLabel": "প্রিন্টার থাকলে অটো-প্রিন্ট (নাহলে PDF সেভ)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "ব্রাউজার নিরাপত্তার কারণে ওয়েবসাইট নিজে Windows ড্রাইভার ইনস্টল করতে পারে না।"
  },
  "mr": {
    "subtitleCustomer": "स्कॅन • अपलोड • UPI पेमेंट • झटपट प्रिंट",
    "subtitleAdmin": "अॅडमिन कंट्रोल • क्यू • अनेक भाषा • स्मार्ट UPI",
    "tabUpload": "कस्टमर अपलोड",
    "tabQueue": "शॉप क्यू आणि QR",
    "tabPrinters": "प्रिंटर",
    "tabAutomation": "ऑटोमेशन",
    "adminLogin": "अॅडमिन",
    "lock": "लॉक",
    "welcome": "स्वागत आहे",
    "heroSub": "फोनवरून थेट प्रिंट पाठवा — झटपट टोकन, UPI पेमेंट आणि लाइव्ह ट्रॅकिंग",
    "trackPlaceholder": "टोकन टाका (उदा. 102)",
    "trackBtn": "ट्रॅक",
    "myTokens": "माझे टोकन:",
    "qrTitle": "QR स्कॅन करून थेट अपलोड करा",
    "qrSub": "फोन कॅमेरा किंवा Google Lens ने स्कॅन करा.",
    "copy": "कॉपी",
    "copied": "कॉपी झाले!",
    "bigQr": "मोठा QR",
    "smallQr": "लहान",
    "dropTitle": "PDF किंवा फोटो निवडा",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB पर्यंत)",
    "removeFile": "काढा",
    "nameLabel": "ग्राहकाचे नाव",
    "namePlaceholder": "उदा. राहुल कुमार",
    "phoneLabel": "मोबाईल नंबर",
    "phonePlaceholder": "10 अंकी नंबर",
    "pagesLabel": "पाने",
    "copiesLabel": "प्रती",
    "colorLabel": "प्रिंट रंग",
    "bwOption": "ब्लॅक अँड व्हाईट",
    "colorOption": "कलर प्रिंट",
    "sidesLabel": "बाजू",
    "singleSide": "एकेरी बाजू",
    "doubleSide": "दुहेरी बाजू",
    "priceSummary": "बिलाचा अंदाज",
    "basePrice": "मूळ रक्कम",
    "discount": "सवलत",
    "totalPayable": "एकूण देय",
    "prePrintUpiTitle": "प्रिंटपूर्वी UPI पेमेंट",
    "prePrintUpiNote": "प्रिंटला पाठवण्यापूर्वी रँडम UPI ID बदला किंवा तपासा",
    "randomUpiBtn": "रँडम UPI",
    "shopUpiBtn": "शॉप UPI",
    "customUpiBtn": "कस्टम",
    "badgeRandom": "रँडम डेमो UPI",
    "badgeShop": "शॉप UPI",
    "badgeCustom": "कस्टम UPI",
    "proceedBtn": "पेमेंट करा व प्रिंट पाठवा",
    "uploadFirstErr": "कृपया आधी PDF किंवा फोटो निवडा!",
    "fileTypeErr": "फक्त PDF किंवा फोटो अपलोड करा.",
    "fileSizeErr": "फाइल 25 MB पेक्षा लहान असावी.",
    "invalidUpiErr": "योग्य UPI ID टाका",
    "payModalTitle": "प्रिंटपूर्वी पेमेंट पूर्ण करा",
    "payModalSub": "क्यूमध्ये पाठवण्यापूर्वी UPI किंवा कॅश निवडा.",
    "payModeUpi": "UPI ने पेमेंट करा",
    "payModeCash": "काउंटरवर रोख द्या",
    "upiScanHint": "PhonePe, GPay, Paytm किंवा BHIM ने स्कॅन करा",
    "openUpiApp": "UPI अॅप उघडा",
    "utrLabel": "UTR क्रमांक (ऐच्छिक)",
    "utrPlaceholder": "उदा. 435612987451",
    "autoUtrBtn": "डेमो UTR",
    "cashInfo": "फाइल काउंटर क्यूमध्ये Unpaid म्हणून जाईल.",
    "confirmPaidBtn": "पेमेंट पूर्ण — प्रिंट पाठवा",
    "sendCashBtn": "क्यूमध्ये पाठवा (कॅश)",
    "cancel": "रद्द",
    "tokenLabel": "टोकन क्र.",
    "statusReady": "प्रिंट तयार आहे!",
    "statusPrinting": "प्रिंट सुरू आहे...",
    "statusReceived": "फाइल काउंटरवर मिळाली!",
    "timelineTitle": "लाइव्ह प्रिंट ट्रॅकिंग",
    "refreshStatus": "रिफ्रेश",
    "stUploaded": "फाइल अपलोड झाली",
    "stQueue": "काउंटर क्यू",
    "stPrinting": "प्रिंटिंग सुरू",
    "stPrinted": "प्रिंट पूर्ण व तयार",
    "stPayment": "पेमेंट व ताबा",
    "viewReceipt": "पावती पहा / प्रिंट करा",
    "newUpload": "नवीन फाइल अपलोड",
    "receiptTitle": "प्रिंट पावती",
    "printBill": "पावती प्रिंट",
    "close": "बंद",
    "paid": "भरले",
    "unpaid": "बाकी",
    "method": "पेमेंट पद्धत",
    "upiUsed": "वापरलेली UPI ID",
    "utrRef": "UTR क्र.",
    "pendingStat": "प्रलंबित",
    "printedStat": "पूर्ण प्रिंट",
    "sheetsStat": "एकूण पाने",
    "revenueStat": "एकूण उत्पन्न",
    "simulateJob": "+ डेमो जॉब",
    "exportCsv": "CSV डाउनलोड",
    "clearDone": "पूर्ण काढा",
    "approvePrint": "मंजूर व प्रिंट",
    "markPaid": "भरले मार्क करा",
    "settingsTitle": "दुकान व UPI सेटिंग्ज",
    "shopNameLabel": "दुकानाचे नाव",
    "defaultUpiLabel": "मुख्य UPI ID",
    "bwRateLabel": "B&W दर",
    "colorRateLabel": "कलर दर",
    "enableRandomUpi": "रँडम डेमो UPI सुरू ठेवा",
    "saveSettings": "सेव्ह करा",
    "settingsSaved": "सेव्ह झाले!",
    "upiPoolLabel": "रँडम UPI यादी",
    "addPoolHint": "प्रत्येक ओळीत एक UPI ID लिहा.",
    "adminLoginTitle": "अॅडमिन लॉगिन",
    "adminLoginSub": "PIN टाका",
    "adminPinHint": "डेमो PIN: 7151",
    "unlockBtn": "उघडा",
    "wrongPin": "चुकीचा PIN!",
    "noJobs": "क्यूमध्ये सध्या कोणताही जॉब नाही.",
    "langLabel": "भाषा",
    "printersTitle": "प्रिंटर हब",
    "autoTitle": "ऑटोमेशन नियम",
    "bulkRule": "बल्क आणि डुप्लेक्स सवलत",
    "bulkRuleDesc": "20+ पानांवर 10% आणि दुहेरी बाजूवर 5% सवलत.",
    "autoApproveRule": "स्मार्ट ऑटो-मंजुरी",
    "autoApproveDesc": "लहान B&W जॉब आपोआप मंजूर होतात.",
    "chimeRule": "नवीन जॉब अलर्ट",
    "chimeRuleDesc": "नवीन फाइल आल्यावर लगेच सूचना मिळते.",
    "enabled": "चालू",
    "disabled": "बंद",
    "sheets": "पाने",
    "pagesShort": "पा.",
    "copiesShort": "प्र.",
    "demoNotice": "डेमो मोड: रँडम UPI फक्त चाचणीसाठी आहेत.",
    "tokenNotFound": "टोकन सापडले नाही!",
    "jobSubmittedPaid": "पेमेंट नोंदवले व प्रिंटला पाठवले! टोकन",
    "jobSubmittedCash": "काउंटर क्यूमध्ये पाठवले! टोकन",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "लागू करा",
    "all": "सर्व",
    "pending": "प्रलंबित",
    "printing": "प्रिंटिंग",
    "printed": "तयार",
    "reset": "रीसेट",
    "retentionLabel": "डॉक्युमेंट किती वेळाने ऑटो-इरेझ व्हावे",
    "retentionHint": "तुम्ही निवडलेला वेळ संपताच अपलोड केलेले डॉक्युमेंट साइटवरून आपोआप मिटेल.",
    "ret30s": "30 से. (टेस्ट)",
    "ret5m": "5 मिनिटे",
    "ret15m": "15 मिनिटे",
    "ret30m": "30 मिनिटे",
    "ret1h": "1 तास",
    "ret6h": "6 तास",
    "ret24h": "24 तास",
    "autoEraseBadge": "ऑटो-इरेझ वेळ",
    "docErasedTitle": "डॉक्युमेंट आपोआप मिटले",
    "docErasedSub": "तुमच्या गोपनीयतेसाठी अपलोड केलेली फाइल साइटवरून कायमची काढली आहे.",
    "docErasedName": "[डॉक्युमेंट मिटले]",
    "eraseNowBtn": "आत्ताच डॉक्युमेंट मिटवा",
    "docErasedToast": "गोपनीयतेसाठी डॉक्युमेंट आपोआप मिटले!",
    "docDeletedEarly": "डॉक्युमेंट लगेच मिटवले गेले!",
    "eraseFullRowLabel": "वेळ संपल्यावर संपूर्ण जॉब कार्ड क्यूमधून काढा",
    "stPrivacy": "डॉक्युमेंट गोपनीयता व ऑटो-इरेझ",
    "privacyActive": "ऑटो-इरेझ टाइमर सुरू आहे",
    "previewBtn": "प्रिव्ह्यू",
    "previewTitle": "प्रिंटपूर्वी डॉक्युमेंट तपासा",
    "previewSub": "प्रिंट करण्यापूर्वी फाइल आणि सेटिंग्ज बरोबर आहेत का ते पहा.",
    "verifyPrintBtn": "बरोबर आहे — प्रिंट करा",
    "rejectBtn": "चुकीचे / रिजेक्ट",
    "browserPrintBtn": "ब्राउझर प्रिंट",
    "openNewTabBtn": "फाइल उघडा",
    "rotateBtn": "फिरवा",
    "zoomInBtn": "झूम",
    "zoomFitBtn": "फिट",
    "checkReadable": "फाइल स्पष्ट व वाचण्यायोग्य आहे",
    "checkSettings": "पाने, प्रती, रंग व बाजू बरोबर आहेत",
    "checkPayment": "पेमेंट / UPI तपासले आहे",
    "rejectReasonLabel": "रिजेक्ट करण्याचे कारण",
    "rejectPlaceholder": "ग्राहकासाठी कारण लिहा...",
    "reasonBlurry": "अस्पष्ट / धुसर",
    "reasonWrongFile": "चुकीची फाइल अपलोड झाली",
    "reasonMismatch": "सेटिंग्ज जुळत नाहीत",
    "reasonPayment": "पेमेंट तपासलेले नाही",
    "rejectedStatus": "रिजेक्ट केले",
    "rejectedBannerTitle": "अॅडमिनने फाइल रिजेक्ट केली",
    "requirePreviewLabel": "प्रत्येक प्रिंटपूर्वी अॅडमिन प्रिव्ह्यू आवश्यक ठेवा",
    "demoPreviewNote": "या डेमो रेकॉर्डची लाइव्ह फाइल उपलब्ध नाही. नवीन अपलोड केलेल्या PDF व फोटो येथे थेट दिसतील.",
    "jobVerifiedToast": "तपासणी पूर्ण — प्रिंटसाठी मंजूर!",
    "jobRejectedToast": "फाइल रिजेक्ट केली आहे.",
    "reuploadBtn": "योग्य फाइल अपलोड करा",
    "filterRejected": "रिजेक्ट",
    "printPosterBtn": "QR पोस्टर प्रिंट",
    "printReportBtn": "रिपोर्ट प्रिंट",
    "printTokenBtn": "टोकन स्लिप प्रिंट",
    "standardBillBtn": "A4 बिल",
    "thermalBillBtn": "थर्मल 80mm",
    "posterBanner": "स्कॅन करा, प्रिंट करा आणि पेमेंट करा",
    "posterSub": "फोनवरून थेट PDF किंवा फोटो पाठवा!",
    "posterScanUpload": "1. अपलोडसाठी QR स्कॅन करा",
    "posterScanUpi": "2. पेमेंटसाठी UPI स्कॅन करा",
    "posterStep1": "1. QR स्कॅन करा",
    "posterStep2": "2. PDF / फोटो अपलोड करा",
    "posterStep3": "3. UPI पे करा व प्रिंट घ्या",
    "reportTitle": "प्रिंट क्यू आणि उत्पन्न रिपोर्ट",
    "reportGenerated": "वेळ",
    "mobilePrintBtn": "मोबाइल प्रिंट",
    "shareSlipBtn": "शेअर / मोबाइल प्रिंट",
    "downloadFileBtn": "डाउनलोड",
    "mobilePrintHint": "Android: Share → Print। iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "मोबाइल व वायरलेस प्रिंटिंग मार्गदर्शक",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "मोबाइल प्रिंट दाबून Share मधून Print Service, HP Smart, Epson किंवा RawBT निवडा.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share मेनूमधून Print (AirPrint) निवडा.",
    "mobilePrintSharedToast": "मोबाइल प्रिंट / शेअर मेनू उघडला!",
    "mobilePrintFallbackToast": "फाइल डाउनलोड झाली — उघडून Print करा!",
    "noLiveFileToast": "लाइव्ह फाइल नाही — टोकन स्लिप प्रिंट होत आहे.",
    "autoDetectBtn": "प्रिंटर ऑटो-डिटेक्ट",
    "scanUsbBtn": "USB प्रिंटर स्कॅन",
    "downloadPs1Btn": "Windows स्क्रिप्ट (.ps1)",
    "printerReadyLabel": "प्रिंटर जोडलेला आहे",
    "printerFallbackLabel": "प्रिंटर नाही — Microsoft Print to PDF सुरू",
    "printerScanningLabel": "प्रिंटर शोधत आहे...",
    "autoPrintPdfBtn": "ऑटो-प्रिंट / PDF सेव्ह",
    "autoPrintFallbackToast": "प्रिंटर उपलब्ध नाही — 'Microsoft Print to PDF' / 'Save as PDF' निवडा.",
    "autoPrintSentAgentToast": "थेट प्रिंटरवर पाठवले!",
    "autoPrintStartedToast": "प्रिंटर तयार — प्रिंट सुरू होत आहे!",
    "usbScanUnsupported": "WebUSB साठी Chrome/Edge आवश्यक आहे.",
    "usbPrinterAdded": "USB प्रिंटर सापडला!",
    "driverHubTitle": "सर्व कंपन्यांचे प्रिंटर ड्रायव्हर हब",
    "driverHubSub": "सर्व प्रमुख कंपन्यांच्या ऑफिशियल ड्रायव्हर लिंक.",
    "driverSearchPlaceholder": "ब्रँड किंवा मॉडेल शोधा (HP, Canon, Epson...)",
    "officialDriverBtn": "ऑफिशियल ड्रायव्हर",
    "setActiveBtn": "सक्रिय करा",
    "activePrinterBadge": "सक्रिय",
    "fallbackActiveBtn": "Microsoft Print to PDF वापरा",
    "autoPrintRuleLabel": "प्रिंटर असल्यास ऑटो-प्रिंट (नाहीतर PDF सेव्ह)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "ब्राउझर सुरक्षेमुळे वेबसाइट Windows ड्रायव्हर थेट इन्स्टॉल करू शकत नाही."
  },
  "ta": {
    "subtitleCustomer": "ஸ்கேன் • பதிவேற்றம் • UPI பணம் • உடனடி அச்சு",
    "subtitleAdmin": "நிர்வாகம் • வரிசை • பல மொழிகள் • ஸ்மார்ட் UPI",
    "tabUpload": "பதிவேற்றம்",
    "tabQueue": "வரிசை & QR",
    "tabPrinters": "பிரிண்டர்",
    "tabAutomation": "ஆட்டோமேஷன்",
    "adminLogin": "நிர்வாகி",
    "lock": "பூட்டு",
    "welcome": "வரவேற்கிறோம்",
    "heroSub": "உங்கள் தொலைபேசியிலிருந்து நேரடியாக அச்சுக்கு அனுப்பவும் — டோக்கன் & UPI",
    "trackPlaceholder": "டோக்கன் எண் (எ.கா. 102)",
    "trackBtn": "கண்காணி",
    "myTokens": "என் டோக்கன்கள்:",
    "qrTitle": "QR ஸ்கேன் செய்து பதிவேற்றவும்",
    "qrSub": "கேமரா அல்லது Google Lens மூலம் ஸ்கேன் செய்யவும்.",
    "copy": "நகல்",
    "copied": "நகலெடுக்கப்பட்டது!",
    "bigQr": "பெரிய QR",
    "smallQr": "சிறியது",
    "dropTitle": "PDF அல்லது புகைப்படம் தேர்வு செய்க",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB வரை)",
    "removeFile": "நீக்கு",
    "nameLabel": "வாடிக்கையாளர் பெயர்",
    "namePlaceholder": "எ.கா. ராகுல்",
    "phoneLabel": "தொலைபேசி எண்",
    "phonePlaceholder": "10 இலக்க எண்",
    "pagesLabel": "பக்கங்கள்",
    "copiesLabel": "நகல்கள்",
    "colorLabel": "நிறம்",
    "bwOption": "கருப்பு & வெள்ளை",
    "colorOption": "கலர் அச்சு",
    "sidesLabel": "பக்க அமைப்பு",
    "singleSide": "ஒரு பக்கம்",
    "doubleSide": "இரு பக்கம்",
    "priceSummary": "கட்டண விவரம்",
    "basePrice": "அடிப்படைத் தொகை",
    "discount": "தள்ளுபடி",
    "totalPayable": "மொத்தத் தொகை",
    "prePrintUpiTitle": "அச்சுக்கு முன் UPI கட்டணம்",
    "prePrintUpiNote": "அச்சுக்கு அனுப்பும் முன் ரேண்டம் UPI ஐ மாற்றவும்",
    "randomUpiBtn": "ரேண்டம் UPI",
    "shopUpiBtn": "கடை UPI",
    "customUpiBtn": "தனிப்பயன்",
    "badgeRandom": "ரேண்டம் டெமோ UPI",
    "badgeShop": "கடை UPI",
    "badgeCustom": "தனிப்பயன் UPI",
    "proceedBtn": "கட்டணம் செலுத்தி அச்சுக்கு அனுப்பு",
    "uploadFirstErr": "முதலில் PDF அல்லது படம் தேர்வு செய்க!",
    "fileTypeErr": "PDF அல்லது படங்கள் மட்டுமே அனுமதி.",
    "fileSizeErr": "கோப்பு அளவு 25 MB க்குள் இருக்க வேண்டும்.",
    "invalidUpiErr": "சரியான UPI ID உள்ளிடவும்",
    "payModalTitle": "அச்சுக்கு முன் பணம் செலுத்தவும்",
    "payModalSub": "வரிசைக்கு அனுப்பும் முன் UPI அல்லது ரொக்கம் தேர்வு செய்க.",
    "payModeUpi": "UPI மூலம் செலுத்து",
    "payModeCash": "கவுண்டரில் ரொக்கம்",
    "upiScanHint": "PhonePe, GPay, Paytm மூலம் ஸ்கேன் செய்க",
    "openUpiApp": "UPI ஆப் திற",
    "utrLabel": "UTR எண் (விருப்பம்)",
    "utrPlaceholder": "எ.கா. 435612987451",
    "autoUtrBtn": "டெமோ UTR",
    "cashInfo": "கோப்பு கவுண்டர் வரிசையில் சேரும். பெறும்போது பணம் செலுத்தவும்.",
    "confirmPaidBtn": "செலுத்தினேன் — அச்சுக்கு அனுப்பு",
    "sendCashBtn": "வரிசைக்கு அனுப்பு (ரொக்கம்)",
    "cancel": "ரத்து",
    "tokenLabel": "டோக்கன் எண்",
    "statusReady": "அச்சு தயாராக உள்ளது!",
    "statusPrinting": "அச்சிடப்படுகிறது...",
    "statusReceived": "கோப்பு பெறப்பட்டது!",
    "timelineTitle": "நேரடி அச்சு கண்காணிப்பு",
    "refreshStatus": "புதுப்பி",
    "stUploaded": "பதிவேற்றம் முடிந்தது",
    "stQueue": "கடை வரிசை",
    "stPrinting": "அச்சிடும் பணி",
    "stPrinted": "தயாராக உள்ளது",
    "stPayment": "கட்டணம் & விநியோகம்",
    "viewReceipt": "ரசீது பார் / அச்சிடு",
    "newUpload": "புதிய கோப்பு",
    "receiptTitle": "அச்சு ரசீது",
    "printBill": "ரசீது அச்சிடு",
    "close": "மூடு",
    "paid": "செலுத்தப்பட்டது",
    "unpaid": "நிலுவை",
    "method": "முறை",
    "upiUsed": "UPI ID",
    "utrRef": "UTR எண்",
    "pendingStat": "நிலுவை",
    "printedStat": "முடிந்தது",
    "sheetsStat": "மொத்த பக்கங்கள்",
    "revenueStat": "மொத்த வருமானம்",
    "simulateJob": "+ டெமோ",
    "exportCsv": "CSV",
    "clearDone": "அழி",
    "approvePrint": "அனுமதி & அச்சிடு",
    "markPaid": "செலுத்தியதாக குறி",
    "settingsTitle": "கடை & UPI அமைப்புகள்",
    "shopNameLabel": "கடை பெயர்",
    "defaultUpiLabel": "முதன்மை UPI ID",
    "bwRateLabel": "B&W கட்டணம்",
    "colorRateLabel": "கலர் கட்டணம்",
    "enableRandomUpi": "ரேண்டம் டெமோ UPI இயக்கு",
    "saveSettings": "சேமி",
    "settingsSaved": "சேமிக்கப்பட்டது!",
    "upiPoolLabel": "ரேண்டம் UPI பட்டியல்",
    "addPoolHint": "ஒரு வரிக்கு ஒரு UPI ID.",
    "adminLoginTitle": "நிர்வாகி உள்நுழைவு",
    "adminLoginSub": "PIN உள்ளிடவும்",
    "adminPinHint": "டெமோ PIN: 7151",
    "unlockBtn": "திற",
    "wrongPin": "தவறான PIN!",
    "noJobs": "பணிகள் இல்லை.",
    "langLabel": "மொழி",
    "printersTitle": "பிரிண்டர்கள்",
    "autoTitle": "ஆட்டோமேஷன் விதிகள்",
    "bulkRule": "தள்ளுபடி விதி",
    "bulkRuleDesc": "20+ பக்கங்களுக்கு 10%, இரு பக்கத்திற்கு 5% தள்ளுபடி.",
    "autoApproveRule": "தானியங்கி அனுமதி",
    "autoApproveDesc": "சிறிய B&W கோப்புகளுக்கு தானியங்கி அனுமதி.",
    "chimeRule": "அறிவிப்பு",
    "chimeRuleDesc": "புதிய கோப்பு வரும்போது உடனடி தகவல்.",
    "enabled": "இயக்கம்",
    "disabled": "நிறுத்தம்",
    "sheets": "பக்கம்",
    "pagesShort": "ப.",
    "copiesShort": "ந.",
    "demoNotice": "டெமோ பயன்முறை: ரேண்டம் UPI சோதனைக்காக மட்டுமே.",
    "tokenNotFound": "டோக்கன் கிடைக்கவில்லை!",
    "jobSubmittedPaid": "கட்டணம் & அச்சுக்கு அனுப்பப்பட்டது! டோக்கன்",
    "jobSubmittedCash": "வரிசைக்கு அனுப்பப்பட்டது! டோக்கன்",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "பயன்படுத்து",
    "all": "அனைத்தும்",
    "pending": "நிலுவை",
    "printing": "அச்சிடல்",
    "printed": "தயார்",
    "reset": "மீட்டமை",
    "retentionLabel": "ஆவணம் எவ்வளவு நேரத்தில் தானாக அழிய வேண்டும்",
    "retentionHint": "நீங்கள் தேர்ந்தெடுத்த நேரம் முடிந்ததும் உங்கள் கோப்பு தளத்திலிருந்து தானாகவே அழிக்கப்படும்.",
    "ret30s": "30 வி. (சோதனை)",
    "ret5m": "5 நிமி.",
    "ret15m": "15 நிமி.",
    "ret30m": "30 நிமி.",
    "ret1h": "1 மணி",
    "ret6h": "6 மணி",
    "ret24h": "24 மணி",
    "autoEraseBadge": "தானாக அழியும்",
    "docErasedTitle": "ஆவணம் தானாகவே அழிக்கப்பட்டது",
    "docErasedSub": "தனியுரிமைக்காக உங்கள் கோப்பு தளத்திலிருந்து நிரந்தரமாக நீக்கப்பட்டது.",
    "docErasedName": "[ஆவணம் அழிக்கப்பட்டது]",
    "eraseNowBtn": "இப்போதே அழி",
    "docErasedToast": "தனியுரிமைக்காக ஆவணம் தானாக அழிக்கப்பட்டது!",
    "docDeletedEarly": "ஆவணம் உடனடியாக அழிக்கப்பட்டது!",
    "eraseFullRowLabel": "நேரம் முடிந்ததும் முழு பதிவையும் வரிசையிலிருந்து நீக்கு",
    "stPrivacy": "ஆவண தனியுரிமை & தானியங்கி அழிப்பு",
    "privacyActive": "தானியங்கி அழிப்பு நேரம் இயங்குகிறது",
    "previewBtn": "முன்னோட்டம்",
    "previewTitle": "அச்சுக்கு முன் ஆவணத்தைச் சரிபார்க்கவும்",
    "previewSub": "அச்சிடுவதற்கு முன் கோப்பும் அமைப்புகளும் சரியாக உள்ளதா எனப் பார்க்கவும்.",
    "verifyPrintBtn": "சரி — அச்சிடு",
    "rejectBtn": "நிராகரி",
    "browserPrintBtn": "உலாவி அச்சு",
    "openNewTabBtn": "கோப்பைத் திற",
    "rotateBtn": "சுழற்று",
    "zoomInBtn": "பெரிதாக்கு",
    "zoomFitBtn": "பொருத்து",
    "checkReadable": "கோப்பு தெளிவாக உள்ளது",
    "checkSettings": "பக்கங்கள், நகல்கள், நிறம் சரி",
    "checkPayment": "கட்டணம் / UPI சரிபார்க்கப்பட்டது",
    "rejectReasonLabel": "நிராகரிப்பு காரணம்",
    "rejectPlaceholder": "வாடிக்கையாளருக்கான குறிப்பு...",
    "reasonBlurry": "மங்கலாக உள்ளது",
    "reasonWrongFile": "தவறான கோப்பு",
    "reasonMismatch": "அமைப்புகள் பொருந்தவில்லை",
    "reasonPayment": "கட்டணம் சரிபார்க்கப்படவில்லை",
    "rejectedStatus": "நிராகரிக்கப்பட்டது",
    "rejectedBannerTitle": "நிர்வாகி கோப்பை நிராகரித்தார்",
    "requirePreviewLabel": "ஒவ்வொரு அச்சுக்கும் முன் நிர்வாகி முன்னோட்டம் அவசியம்",
    "demoPreviewNote": "இந்த டெமோ பதிவின் நேரடி கோப்பு சேமிக்கப்படவில்லை. புதிதாகப் பதிவேற்றும் PDF மற்றும் படங்கள் இங்கே தோன்றும்.",
    "jobVerifiedToast": "சரிபார்க்கப்பட்டது — அச்சுக்கு அனுப்பப்பட்டது!",
    "jobRejectedToast": "கோப்பு நிராகரிக்கப்பட்டது.",
    "reuploadBtn": "சரியான கோப்பைப் பதிவேற்றுக",
    "filterRejected": "நிராகரிக்கப்பட்டது",
    "printPosterBtn": "QR போஸ்டர் அச்சு",
    "printReportBtn": "அறிக்கை அச்சு",
    "printTokenBtn": "டோக்கன் சீட்டு அச்சு",
    "standardBillBtn": "A4 பில்",
    "thermalBillBtn": "தெர்மல் 80mm",
    "posterBanner": "ஸ்கேன் செய்து அச்சிட்டு பணம் செலுத்துங்கள்",
    "posterSub": "போனிலிருந்து நேரடியாக PDF அல்லது படம் அனுப்புங்கள்!",
    "posterScanUpload": "1. கோப்பு பதிவேற்ற ஸ்கேன் செய்க",
    "posterScanUpi": "2. கட்டணத்திற்கு UPI ஸ்கேன் செய்க",
    "posterStep1": "1. QR ஸ்கேன் செய்க",
    "posterStep2": "2. PDF / படம் பதிவேற்றுக",
    "posterStep3": "3. UPI செலுத்தி பெறுக",
    "reportTitle": "அச்சு வரிசை & வருமான அறிக்கை",
    "reportGenerated": "நேரம்",
    "mobilePrintBtn": "மொபைல் அச்சு",
    "shareSlipBtn": "பகிர் / மொபைல் அச்சு",
    "downloadFileBtn": "பதிவிறக்கம்",
    "mobilePrintHint": "Android: Share → Print. iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "மொபைல் & வயர்லெஸ் அச்சு வழிகாட்டி",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "மொபைல் அச்சைத் தட்டி Share வழியே Print Service, HP Smart, Epson அல்லது RawBT தேர்வு செய்க.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share பட்டியலில் Print (AirPrint) தேர்வு செய்க.",
    "mobilePrintSharedToast": "மொபைல் அச்சு / பகிர்வு திறக்கப்பட்டது!",
    "mobilePrintFallbackToast": "கோப்பு பதிவிறக்கப்பட்டது — திறந்து அச்சிடவும்!",
    "noLiveFileToast": "நேரடி கோப்பு இல்லை — டோக்கன் சீட்டு அச்சிடப்படுகிறது.",
    "autoDetectBtn": "பிரிண்டரைக் கண்டறி",
    "scanUsbBtn": "USB பிரிண்டர் ஸ்கேன்",
    "downloadPs1Btn": "Windows ஸ்கிரிப்ட் (.ps1)",
    "printerReadyLabel": "பிரிண்டர் இணைக்கப்பட்டுள்ளது",
    "printerFallbackLabel": "பிரிண்டர் இல்லை — Microsoft Print to PDF இயக்கம்",
    "printerScanningLabel": "பிரிண்டர் தேடப்படுகிறது...",
    "autoPrintPdfBtn": "தானியங்கி அச்சு / PDF",
    "autoPrintFallbackToast": "பிரிண்டர் இல்லை — 'Microsoft Print to PDF' / 'Save as PDF' தேர்வு செய்க.",
    "autoPrintSentAgentToast": "நேரடியாக பிரிண்டருக்கு அனுப்பப்பட்டது!",
    "autoPrintStartedToast": "பிரிண்டர் தயார் — அச்சு தொடங்குகிறது!",
    "usbScanUnsupported": "WebUSB க்கு Chrome/Edge தேவை.",
    "usbPrinterAdded": "USB பிரிண்டர் கண்டறியப்பட்டது!",
    "driverHubTitle": "அனைத்து நிறுவன பிரிண்டர் டிரைவர் பட்டியல்",
    "driverHubSub": "அனைத்து முக்கிய நிறுவனங்களின் அதிகாரப்பூர்வ டிரைவர் இணைப்புகள்.",
    "driverSearchPlaceholder": "நிறுவனம் அல்லது மாடல் தேடு (HP, Canon, Epson...)",
    "officialDriverBtn": "அதிகாரப்பூர்வ டிரைவர்",
    "setActiveBtn": "இயக்கு",
    "activePrinterBadge": "செயலில்",
    "fallbackActiveBtn": "Microsoft Print to PDF பயன்படுத்து",
    "autoPrintRuleLabel": "பிரிண்டர் இருந்தால் தானாக அச்சிடு (இல்லையெனில் PDF)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "பாதுகாப்பு காரணமாக வலைத்தளம் Windows டிரைவர்களை நேரடியாக நிறுவ முடியாது."
  },
  "gu": {
    "subtitleCustomer": "સ્કેન • અપલોડ • UPI પેમેન્ટ • ઝડપી પ્રિન્ટ",
    "subtitleAdmin": "એડમિન કંટ્રોલ • ક્યૂ • બહુભાષા • સ્માર્ટ UPI",
    "tabUpload": "કસ્ટમર અપલોડ",
    "tabQueue": "શોપ ક્યૂ અને QR",
    "tabPrinters": "પ્રિન્ટર",
    "tabAutomation": "ઓટોમેશન",
    "adminLogin": "એડમિન",
    "lock": "લોક",
    "welcome": "સ્વાગત છે",
    "heroSub": "ફોનથી સીધી પ્રિન્ટ મોકલો — ટોકન, UPI પેમેન્ટ અને લાઈવ ટ્રેકિંગ",
    "trackPlaceholder": "ટોકન નાખો (જેમ કે 102)",
    "trackBtn": "ટ્રેક",
    "myTokens": "મારા ટોકન:",
    "qrTitle": "QR સ્કેન કરીને સીધી ફાઈલ મોકલો",
    "qrSub": "ફોન કેમેરા અથવા Google Lens થી સ્કેન કરો.",
    "copy": "કોપી",
    "copied": "કોપી થઈ ગયું!",
    "bigQr": "મોટો QR",
    "smallQr": "નાનો",
    "dropTitle": "PDF અથવા ફોટો પસંદ કરો",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB સુધી)",
    "removeFile": "હટાવો",
    "nameLabel": "ગ્રાહકનું નામ",
    "namePlaceholder": "જેમ કે રાહુલ કુમાર",
    "phoneLabel": "મોબાઈલ નંબર",
    "phonePlaceholder": "10 અંકનો નંબર",
    "pagesLabel": "પેજ",
    "copiesLabel": "કોપી",
    "colorLabel": "રંગ",
    "bwOption": "બ્લેક & વ્હાઇટ",
    "colorOption": "કલર પ્રિન્ટ",
    "sidesLabel": "સાઈડ",
    "singleSide": "એક બાજુ",
    "doubleSide": "બંને બાજુ",
    "priceSummary": "બિલની વિગત",
    "basePrice": "મૂળ રકમ",
    "discount": "ડિસ્કાઉન્ટ",
    "totalPayable": "કુલ રકમ",
    "prePrintUpiTitle": "પ્રિન્ટ પહેલા UPI પેમેન્ટ",
    "prePrintUpiNote": "પ્રિન્ટ મોકલતા પહેલા રેન્ડમ UPI ID બદલો અથવા ચકાસો",
    "randomUpiBtn": "રેન્ડમ UPI",
    "shopUpiBtn": "શોપ UPI",
    "customUpiBtn": "કસ્ટમ",
    "badgeRandom": "રેન્ડમ ડેમો UPI",
    "badgeShop": "શોપ UPI",
    "badgeCustom": "કસ્ટમ UPI",
    "proceedBtn": "પેમેન્ટ કરો અને પ્રિન્ટ મોકલો",
    "uploadFirstErr": "પહેલા PDF અથવા ફોટો પસંદ કરો!",
    "fileTypeErr": "માત્ર PDF અથવા ફોટો માન્ય છે.",
    "fileSizeErr": "ફાઈલ 25 MB થી નાની હોવી જોઈએ.",
    "invalidUpiErr": "સાચી UPI ID નાખો",
    "payModalTitle": "પ્રિન્ટ પહેલા પેમેન્ટ પૂરું કરો",
    "payModalSub": "ક્યૂમાં મોકલતા પહેલા UPI અથવા કેશ પસંદ કરો.",
    "payModeUpi": "UPI થી પેમેન્ટ",
    "payModeCash": "કાઉન્ટર પર રોકડ",
    "upiScanHint": "PhonePe, GPay, Paytm અથવા BHIM થી સ્કેન કરો",
    "openUpiApp": "UPI એપ ખોલો",
    "utrLabel": "UTR નંબર (વૈકલ્પિક)",
    "utrPlaceholder": "જેમ કે 435612987451",
    "autoUtrBtn": "ડેમો UTR",
    "cashInfo": "ફાઈલ કાઉન્ટર ક્યૂમાં Unpaid તરીકે જશે.",
    "confirmPaidBtn": "પેમેન્ટ થઈ ગયું — પ્રિન્ટ મોકલો",
    "sendCashBtn": "ક્યૂમાં મોકલો (રોકડ)",
    "cancel": "રદ કરો",
    "tokenLabel": "ટોકન નંબર",
    "statusReady": "પ્રિન્ટ તૈયાર છે!",
    "statusPrinting": "પ્રિન્ટ થઈ રહ્યું છે...",
    "statusReceived": "ફાઈલ કાઉન્ટર પર મળી ગઈ!",
    "timelineTitle": "લાઈવ પ્રિન્ટ ટ્રેકિંગ",
    "refreshStatus": "રિફ્રેશ",
    "stUploaded": "ફાઈલ અપલોડ થઈ",
    "stQueue": "કાઉન્ટર ક્યૂ",
    "stPrinting": "પ્રિન્ટિંગ શરૂ",
    "stPrinted": "પ્રિન્ટ તૈયાર",
    "stPayment": "પેમેન્ટ & ડિલિવરી",
    "viewReceipt": "રસીદ જુઓ / પ્રિન્ટ",
    "newUpload": "નવી ફાઈલ અપલોડ",
    "receiptTitle": "પ્રિન્ટ રસીદ",
    "printBill": "રસીદ પ્રિન્ટ",
    "close": "બંધ કરો",
    "paid": "ચૂકવેલ",
    "unpaid": "બાકી",
    "method": "પદ્ધતિ",
    "upiUsed": "UPI ID",
    "utrRef": "UTR નંબર",
    "pendingStat": "પેન્ડિંગ",
    "printedStat": "પ્રિન્ટ પૂરા",
    "sheetsStat": "કુલ પેજ",
    "revenueStat": "કુલ આવક",
    "simulateJob": "+ ડેમો જોબ",
    "exportCsv": "CSV ડાઉનલોડ",
    "clearDone": "પૂરા હટાવો",
    "approvePrint": "મંજૂર & પ્રિન્ટ",
    "markPaid": "ચૂકવેલ માર્ક કરો",
    "settingsTitle": "શોપ & UPI સેટિંગ્સ",
    "shopNameLabel": "દુકાનનું નામ",
    "defaultUpiLabel": "મુખ્ય UPI ID",
    "bwRateLabel": "B&W દર",
    "colorRateLabel": "કલર દર",
    "enableRandomUpi": "રેન્ડમ ડેમો UPI ચાલુ રાખો",
    "saveSettings": "સેવ કરો",
    "settingsSaved": "સેવ થઈ ગયું!",
    "upiPoolLabel": "રેન્ડમ UPI યાદી",
    "addPoolHint": "દરેક લાઈનમાં એક UPI ID લખો.",
    "adminLoginTitle": "એડમિન લોગિન",
    "adminLoginSub": "PIN નાખો",
    "adminPinHint": "ડેમો PIN: 7151",
    "unlockBtn": "ખોલો",
    "wrongPin": "ખોટો PIN!",
    "noJobs": "હમણાં કોઈ જોબ નથી.",
    "langLabel": "ભાષા",
    "printersTitle": "પ્રિન્ટર હબ",
    "autoTitle": "ઓટોમેશન નિયમો",
    "bulkRule": "બલ્ક અને ડુપ્લેક્સ ડિસ્કાઉન્ટ",
    "bulkRuleDesc": "20+ પેજ પર 10% અને બંને બાજુ પર 5% છૂટ.",
    "autoApproveRule": "સ્માર્ટ ઓટો-મંજૂરી",
    "autoApproveDesc": "નાના B&W જોબ આપમેળે મંજૂર થાય છે.",
    "chimeRule": "નવા જોબની સૂચના",
    "chimeRuleDesc": "નવી ફાઈલ આવતા તરત જ જાણ કરે છે.",
    "enabled": "ચાલુ",
    "disabled": "બંધ",
    "sheets": "પેજ",
    "pagesShort": "પે.",
    "copiesShort": "કો.",
    "demoNotice": "ડેમો મોડ: રેન્ડમ UPI માત્ર ટેસ્ટિંગ માટે છે.",
    "tokenNotFound": "ટોકન મળ્યું નથી!",
    "jobSubmittedPaid": "પેમેન્ટ થઈ ગયું અને પ્રિન્ટમાં મોકલ્યું! ટોકન",
    "jobSubmittedCash": "કાઉન્ટર ક્યૂમાં મોકલ્યું! ટોકન",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "લાગુ કરો",
    "all": "બધા",
    "pending": "પેન્ડિંગ",
    "printing": "પ્રિન્ટિંગ",
    "printed": "તૈયાર",
    "reset": "રીસેટ",
    "retentionLabel": "ડોક્યુમેન્ટ કેટલા સમય પછી ઓટો-ઇરેઝ થાય",
    "retentionHint": "તમે પસંદ કરેલો સમય પૂરો થતાં જ અપલોડ કરેલું ડોક્યુમેન્ટ સાઇટ પરથી આપોઆપ ભૂંસાઈ જશે.",
    "ret30s": "30 સે. (ટેસ્ટ)",
    "ret5m": "5 મિનિટ",
    "ret15m": "15 મિનિટ",
    "ret30m": "30 મિનિટ",
    "ret1h": "1 કલાક",
    "ret6h": "6 કલાક",
    "ret24h": "24 કલાક",
    "autoEraseBadge": "ઓટો-ઇરેઝ",
    "docErasedTitle": "ડોક્યુમેન્ટ આપોઆપ ભૂંસાઈ ગયું",
    "docErasedSub": "તમારી ગોપનીયતા માટે અપલોડ કરેલી ફાઇલ કાયમ માટે હટાવી દેવાઈ છે.",
    "docErasedName": "[ડોક્યુમેન્ટ ભૂંસાઈ ગયું]",
    "eraseNowBtn": "હમણાં જ ભૂંસો",
    "docErasedToast": "ગોપનીયતા માટે ડોક્યુમેન્ટ આપોઆપ ભૂંસાઈ ગયું!",
    "docDeletedEarly": "ડોક્યુમેન્ટ તરત જ ભૂંસાઈ ગયું!",
    "eraseFullRowLabel": "સમય પૂરો થાય ત્યારે આખું જોબ કાર્ડ ક્યૂમાંથી હટાવો",
    "stPrivacy": "ડોક્યુમેન્ટ પ્રાઈવસી & ઓટો-ઇરેઝ",
    "privacyActive": "ઓટો-ઇરેઝ ટાઈમર ચાલુ છે",
    "previewBtn": "પ્રીવ્યૂ",
    "previewTitle": "પ્રિન્ટ પહેલા ડોક્યુમેન્ટ ચકાસો",
    "previewSub": "પ્રિન્ટ કરતાં પહેલાં ફાઈલ અને સેટિંગ્સ સાચાં છે કે નહીં તે જુઓ.",
    "verifyPrintBtn": "સાચું છે — પ્રિન્ટ કરો",
    "rejectBtn": "ખોટું / રિજેક્ટ",
    "browserPrintBtn": "બ્રાઉઝર પ્રિન્ટ",
    "openNewTabBtn": "ફાઈલ ખોલો",
    "rotateBtn": "ફેરવો",
    "zoomInBtn": "ઝૂમ",
    "zoomFitBtn": "ફિટ",
    "checkReadable": "ફાઈલ સ્પષ્ટ અને વાંચી શકાય તેવી છે",
    "checkSettings": "પેજ, કોપી, રંગ અને સાઈડ સાચાં છે",
    "checkPayment": "પેમેન્ટ / UPI ચકાસ્યું છે",
    "rejectReasonLabel": "રિજેક્ટ કરવાનું કારણ",
    "rejectPlaceholder": "ગ્રાહક માટે કારણ લખો...",
    "reasonBlurry": "ઝાંખું / અસ્પષ્ટ",
    "reasonWrongFile": "ખોટી ફાઈલ અપલોડ થઈ",
    "reasonMismatch": "સેટિંગ્સ મેળ ખાતી નથી",
    "reasonPayment": "પેમેન્ટ ચકાસાયું નથી",
    "rejectedStatus": "રિજેક્ટ કર્યું",
    "rejectedBannerTitle": "એડમિને ફાઈલ રિજેક્ટ કરી",
    "requirePreviewLabel": "દરેક પ્રિન્ટ પહેલા એડમિન પ્રીવ્યૂ ફરજિયાત રાખો",
    "demoPreviewNote": "આ ડેમો રેકોર્ડની લાઈવ ફાઈલ ઉપલબ્ધ નથી. નવી અપલોડ કરેલી PDF અને ફોટા અહીં સીધા દેખાશે.",
    "jobVerifiedToast": "ચકાસણી પૂર્ણ — પ્રિન્ટ માટે મંજૂર!",
    "jobRejectedToast": "ફાઈલ રિજેક્ટ થઈ છે.",
    "reuploadBtn": "સાચી ફાઈલ અપલોડ કરો",
    "filterRejected": "રિજેક્ટ",
    "printPosterBtn": "QR પોસ્ટર પ્રિન્ટ",
    "printReportBtn": "રિપોર્ટ પ્રિન્ટ",
    "printTokenBtn": "ટોકન સ્લિપ પ્રિન્ટ",
    "standardBillBtn": "A4 બિલ",
    "thermalBillBtn": "થર્મલ 80mm",
    "posterBanner": "સ્કેન કરો, પ્રિન્ટ કરો અને પેમેન્ટ કરો",
    "posterSub": "ફોનથી સીધી PDF અથવા ફોટો મોકલો!",
    "posterScanUpload": "1. ફાઈલ અપલોડ માટે સ્કેન કરો",
    "posterScanUpi": "2. પેમેન્ટ માટે UPI સ્કેન કરો",
    "posterStep1": "1. QR સ્કેન કરો",
    "posterStep2": "2. PDF / ફોટો અપલોડ",
    "posterStep3": "3. UPI પેમેન્ટ અને પ્રિન્ટ",
    "reportTitle": "પ્રિન્ટ ક્યૂ અને આવક રિપોર્ટ",
    "reportGenerated": "સમય",
    "mobilePrintBtn": "મોબાઇલ પ્રિન્ટ",
    "shareSlipBtn": "શેર / મોબાઇલ પ્રિન્ટ",
    "downloadFileBtn": "ડાઉનલોડ",
    "mobilePrintHint": "Android: Share → Print. iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "મોબાઇલ અને વાયરલેસ પ્રિન્ટિંગ ગાઇડ",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "મોબાઇલ પ્રિન્ટ દબાવી Share માંથી Print Service, HP Smart, Epson અથવા RawBT પસંદ કરો.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share મેનુમાંથી Print (AirPrint) પસંદ કરો.",
    "mobilePrintSharedToast": "મોબાઇલ પ્રિન્ટ / શેર મેનુ ખુલ્યું!",
    "mobilePrintFallbackToast": "ફાઇલ ડાઉનલોડ થઈ — ખોલીને Print કરો!",
    "noLiveFileToast": "લાઇવ ફાઇલ નથી — ટોકન સ્લિપ પ્રિન્ટ થાય છે.",
    "autoDetectBtn": "પ્રિન્ટર ઓટો-ડિટેક્ટ",
    "scanUsbBtn": "USB પ્રિન્ટર સ્કેન",
    "downloadPs1Btn": "Windows સ્ક્રિપ્ટ (.ps1)",
    "printerReadyLabel": "પ્રિન્ટર જોડાયેલ છે",
    "printerFallbackLabel": "પ્રિન્ટર નથી — Microsoft Print to PDF ચાલુ",
    "printerScanningLabel": "પ્રિન્ટર શોધાઈ રહ્યું છે...",
    "autoPrintPdfBtn": "ઓટો-પ્રિન્ટ / Save PDF",
    "autoPrintFallbackToast": "પ્રિન્ટર ઉપલબ્ધ નથી — 'Microsoft Print to PDF' / 'Save as PDF' પસંદ કરો.",
    "autoPrintSentAgentToast": "સીધું પ્રિન્ટર પર મોકલ્યું!",
    "autoPrintStartedToast": "પ્રિન્ટર તૈયાર — પ્રિન્ટ શરૂ થાય છે!",
    "usbScanUnsupported": "WebUSB માટે Chrome/Edge જરૂરી છે.",
    "usbPrinterAdded": "USB પ્રિન્ટર મળ્યું!",
    "driverHubTitle": "બધી કંપનીઓના પ્રિન્ટર ડ્રાઈવર હબ",
    "driverHubSub": "તમામ મોટી કંપનીઓના ઓફિશિયલ યુનિવર્સલ ડ્રાઈવર લિંક.",
    "driverSearchPlaceholder": "બ્રાન્ડ અથવા મોડલ શોધો (HP, Canon, Epson...)",
    "officialDriverBtn": "ઓફિશિયલ ડ્રાઈવર",
    "setActiveBtn": "એક્ટિવ કરો",
    "activePrinterBadge": "એક્ટિવ",
    "fallbackActiveBtn": "Microsoft Print to PDF વાપરો",
    "autoPrintRuleLabel": "પ્રિન્ટર હોય તો ઓટો-પ્રિન્ટ (નહીં તો PDF)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "બ્રાઉઝર સુરક્ષાને કારણે વેબસાઈટ Windows ડ્રાઈવર સીધા ઇન્સ્ટોલ કરી શકતી નથી."
  },
  "te": {
    "subtitleCustomer": "స్కాన్ • అప్‌లోడ్ • UPI పేమెంట్ • తక్షణ ప్రింట్",
    "subtitleAdmin": "అడ్మిన్ కంట్రోల్ • క్యూ • బహుళ భాషలు • స్మార్ట్ UPI",
    "tabUpload": "కస్టమర్ అప్‌లోడ్",
    "tabQueue": "షాప్ క్యూ & QR",
    "tabPrinters": "ప్రింటర్లు",
    "tabAutomation": "ఆటోమేషన్",
    "adminLogin": "అడ్మిన్",
    "lock": "లాక్",
    "welcome": "స్వాగతం",
    "heroSub": "మీ ఫోన్ నుండి నేరుగా ప్రింట్ పంపండి — తక్షణ టోకెన్, UPI పేమెంట్ & లైవ్ ట్రాకింగ్",
    "trackPlaceholder": "టోకెన్ నంబర్ నమోదు చేయండి (ఉదా. 102)",
    "trackBtn": "ట్రాక్",
    "myTokens": "నా టోకెన్లు:",
    "qrTitle": "QR స్కాన్ చేసి నేరుగా అప్‌లోడ్ చేయండి",
    "qrSub": "ఫోన్ కెమెరా లేదా Google Lens తో స్కాన్ చేసి PDF లేదా ఫోటో అప్‌లోడ్ చేయండి.",
    "copy": "కాపీ",
    "copied": "కాపీ అయింది!",
    "bigQr": "పెద్ద QR",
    "smallQr": "చిన్నది",
    "dropTitle": "PDF లేదా ఫోటో ఎంచుకోవడానికి ట్యాప్ చేయండి",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB వరకు) — ఆటో పేజీ లెక్కింపు",
    "removeFile": "తొలగించు",
    "nameLabel": "కస్టమర్ పేరు",
    "namePlaceholder": "ఉదా. రాహుల్ కుమార్ (ఐచ్ఛికం)",
    "phoneLabel": "ఫోన్ నంబర్",
    "phonePlaceholder": "10 అంకెల నంబర్ (ఐచ్ఛికం)",
    "pagesLabel": "పేజీలు",
    "copiesLabel": "కాపీలు",
    "colorLabel": "ప్రింట్ రంగు",
    "bwOption": "బ్లాక్ & వైట్",
    "colorOption": "కలర్ ప్రింట్",
    "sidesLabel": "ప్రింట్ వైపులా",
    "singleSide": "ఒక వైపు",
    "doubleSide": "రెండు వైపులా",
    "priceSummary": "బిల్లు అంచనా",
    "basePrice": "మూల మొత్తం",
    "discount": "తగ్గింపు",
    "totalPayable": "చెల్లించాల్సిన మొత్తం",
    "prePrintUpiTitle": "ప్రింట్‌కు ముందు UPI పేమెంట్",
    "prePrintUpiNote": "ప్రింట్‌కు పంపే ముందు రాండమ్ డెమో UPI ID మార్చండి లేదా చూడండి",
    "randomUpiBtn": "రాండమ్ UPI",
    "shopUpiBtn": "షాప్ UPI",
    "customUpiBtn": "కస్టమ్",
    "badgeRandom": "రాండమ్ డెమో UPI",
    "badgeShop": "షాప్ UPI",
    "badgeCustom": "కస్టమ్ UPI",
    "proceedBtn": "చెల్లించి ప్రింట్‌కు పంపండి",
    "uploadFirstErr": "దయచేసి ముందుగా PDF లేదా ఫోటో ఎంచుకోండి!",
    "fileTypeErr": "PDF లేదా చిత్ర ఫైళ్లు మాత్రమే అనుమతించబడతాయి.",
    "fileSizeErr": "ఫైల్ పరిమాణం 25 MB లోపు ఉండాలి.",
    "invalidUpiErr": "సరైన UPI ID నమోదు చేయండి (ఉదా. name@ybl)",
    "payModalTitle": "ప్రింట్‌కు ముందు పేమెంట్ పూర్తి చేయండి",
    "payModalSub": "క్యూకు పంపే ముందు UPI లేదా కౌంటర్ క్యాష్ ఎంచుకోండి.",
    "payModeUpi": "UPI ద్వారా చెల్లించండి",
    "payModeCash": "కౌంటర్‌లో నగదు",
    "upiScanHint": "PhonePe, GPay, Paytm లేదా BHIM తో స్కాన్ చేయండి",
    "openUpiApp": "UPI యాప్ తెరవండి",
    "utrLabel": "UTR / లావాదేవీ నంబర్ (ఐచ్ఛికం)",
    "utrPlaceholder": "ఉదా. 435612987451",
    "autoUtrBtn": "డెమో UTR",
    "cashInfo": "మీ ఫైల్ కౌంటర్ క్యూకు Unpaid (Cash) గా పంపబడుతుంది. తీసుకునేటప్పుడు చెల్లించండి.",
    "confirmPaidBtn": "చెల్లించాను — ప్రింట్‌కు పంపండి",
    "sendCashBtn": "క్యూకు పంపండి (నగదు)",
    "cancel": "రద్దు",
    "tokenLabel": "టోకెన్ నంబర్",
    "statusReady": "ప్రింట్ సిద్ధంగా ఉంది!",
    "statusPrinting": "ప్రింటింగ్ జరుగుతోంది...",
    "statusReceived": "ఫైల్ కౌంటర్‌కు చేరింది!",
    "timelineTitle": "లైవ్ ప్రింట్ ట్రాకింగ్",
    "refreshStatus": "రిఫ్రెష్",
    "stUploaded": "ఫైల్ అప్‌లోడ్ & టోకెన్ సిద్ధం",
    "stQueue": "షాప్ కౌంటర్ క్యూ",
    "stPrinting": "ప్రింటింగ్ ప్రారంభమైంది",
    "stPrinted": "ప్రింట్ పూర్తయింది",
    "stPayment": "పేమెంట్ & అందజేత",
    "viewReceipt": "రసీదు చూడండి / ప్రింట్",
    "newUpload": "మరో ఫైల్ అప్‌లోడ్",
    "receiptTitle": "ప్రింట్ రసీదు / బిల్లు",
    "printBill": "రసీదు ప్రింట్",
    "close": "మూసివేయి",
    "paid": "చెల్లించబడింది",
    "unpaid": "చెల్లించలేదు",
    "method": "చెల్లింపు విధానం",
    "upiUsed": "వాడిన UPI ID",
    "utrRef": "UTR / రిఫరెన్స్",
    "pendingStat": "పెండింగ్",
    "printedStat": "పూర్తయినవి",
    "sheetsStat": "మొత్తం పేజీలు",
    "revenueStat": "మొత్తం ఆదాయం",
    "simulateJob": "+ డెమో జాబ్",
    "exportCsv": "CSV డౌన్‌లోడ్",
    "clearDone": "పూర్తయినవి తొలగించు",
    "approvePrint": "ఆమోదించి ప్రింట్",
    "markPaid": "చెల్లించినట్లు గుర్తించు",
    "settingsTitle": "షాప్ & రాండమ్ UPI సెట్టింగ్‌లు",
    "shopNameLabel": "షాప్ పేరు",
    "defaultUpiLabel": "డిఫాల్ట్ UPI ID",
    "bwRateLabel": "B&W ధర (₹/పేజీ)",
    "colorRateLabel": "కలర్ ధర (₹/పేజీ)",
    "enableRandomUpi": "ప్రింట్‌కు ముందు రాండమ్ డెమో UPI అనుమతించు",
    "saveSettings": "సెట్టింగ్‌లు సేవ్ చేయి",
    "settingsSaved": "సెట్టింగ్‌లు సేవ్ అయ్యాయి!",
    "upiPoolLabel": "రాండమ్ UPI జాబితా (లైన్‌కు ఒకటి)",
    "addPoolHint": "కస్టమర్లు వీటి నుండి రాండమ్ UPI ఎంచుకోవచ్చు.",
    "adminLoginTitle": "షాప్ అడ్మిన్ లాగిన్",
    "adminLoginSub": "క్యూ & సెట్టింగ్‌ల కోసం PIN నమోదు చేయండి",
    "adminPinHint": "డెమో PIN: 7151",
    "unlockBtn": "డ్యాష్‌బోర్డ్ తెరవండి",
    "wrongPin": "తప్పు PIN! 7151 ప్రయత్నించండి",
    "noJobs": "ప్రస్తుతం క్యూలో పనులు లేవు.",
    "langLabel": "భాష",
    "printersTitle": "కనెక్ట్ అయిన ప్రింటర్లు",
    "autoTitle": "ఆటోమేషన్ నియమాలు",
    "bulkRule": "బల్క్ & డ్యూప్లెక్స్ తగ్గింపు",
    "bulkRuleDesc": "20+ పేజీలపై 10% మరియు రెండు వైపులా 5% తగ్గింపు.",
    "autoApproveRule": "స్మార్ట్ ఆటో-ఆమోదం",
    "autoApproveDesc": "చిన్న B&W పెయిడ్ పనులకు ఆటో ఆమోదం.",
    "chimeRule": "కొత్త జాబ్ అలర్ట్",
    "chimeRuleDesc": "కొత్త ఫైల్ వచ్చినప్పుడు వెంటనే నోటిఫికేషన్ చూపుతుంది.",
    "enabled": "ఆన్",
    "disabled": "ఆఫ్",
    "sheets": "పేజీలు",
    "pagesShort": "పే.",
    "copiesShort": "కా.",
    "demoNotice": "డెమో మోడ్: రాండమ్ UPI ID లు పరీక్ష కోసం మాత్రమే. అడ్మిన్ సెట్టింగ్‌లలో నిజమైన UPI సెట్ చేయండి.",
    "tokenNotFound": "టోకెన్ కనుగొనబడలేదు!",
    "jobSubmittedPaid": "పేమెంట్ నమోదు చేసి ప్రింట్‌కు పంపబడింది! టోకెన్",
    "jobSubmittedCash": "కౌంటర్ క్యూకు పంపబడింది! టోకెన్",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "వర్తింపజేయి",
    "all": "అన్నీ",
    "pending": "పెండింగ్",
    "printing": "ప్రింటింగ్",
    "printed": "పూర్తి",
    "reset": "రీసెట్",
    "retentionLabel": "డాక్యుమెంట్ ఎంతసేపటి తర్వాత ఆటో-ఎరేజ్ అవ్వాలి",
    "retentionHint": "మీరు ఎంచుకున్న సమయం ముగియగానే మీ డాక్యుమెంట్ సైట్ నుండి ఆటోమేటిక్‌గా తొలగించబడుతుంది.",
    "ret30s": "30 సె. (టెస్ట్)",
    "ret5m": "5 నిమి.",
    "ret15m": "15 నిమి.",
    "ret30m": "30 నిమి.",
    "ret1h": "1 గంట",
    "ret6h": "6 గంటలు",
    "ret24h": "24 గంటలు",
    "autoEraseBadge": "ఆటో-ఎరేజ్",
    "docErasedTitle": "డాక్యుమెంట్ ఆటోమేటిక్‌గా తొలగించబడింది",
    "docErasedSub": "మీ గోప్యత కోసం అప్‌లోడ్ చేసిన ఫైల్ సైట్ నుండి శాశ్వతంగా తీసివేయబడింది.",
    "docErasedName": "[డాక్యుమెంట్ తొలగించబడింది]",
    "eraseNowBtn": "ఇప్పుడే తొలగించు",
    "docErasedToast": "గోప్యత కోసం డాక్యుమెంట్ ఆటోమేటిక్‌గా తొలగించబడింది!",
    "docDeletedEarly": "డాక్యుమెంట్ వెంటనే తొలగించబడింది!",
    "eraseFullRowLabel": "సమయం ముగియగానే పూర్తి జాబ్ కార్డును క్యూ నుండి తొలగించు",
    "stPrivacy": "డాక్యుమెంట్ గోప్యత & ఆటో-ఎరేజ్",
    "privacyActive": "ఆటో-ఎరేజ్ టైమర్ నడుస్తోంది",
    "previewBtn": "ప్రివ్యూ",
    "previewTitle": "ప్రింట్‌కు ముందు డాక్యుమెంట్ తనిఖీ చేయండి",
    "previewSub": "ప్రింట్ చేసే ముందు ఫైల్ మరియు సెట్టింగ్‌లు సరైనవో లేదో చూడండి.",
    "verifyPrintBtn": "సరైనదే — ప్రింట్ చేయి",
    "rejectBtn": "తిరస్కరించు",
    "browserPrintBtn": "బ్రౌజర్ ప్రింట్",
    "openNewTabBtn": "ఫైల్ తెరవండి",
    "rotateBtn": "తిప్పు",
    "zoomInBtn": "జూమ్",
    "zoomFitBtn": "ఫిట్",
    "checkReadable": "ఫైల్ స్పష్టంగా చదవగలిగేలా ఉంది",
    "checkSettings": "పేజీలు, కాపీలు, రంగు సరిపోయాయి",
    "checkPayment": "పేమెంట్ / UPI నిర్ధారించబడింది",
    "rejectReasonLabel": "తిరస్కరణ కారణం",
    "rejectPlaceholder": "కస్టమర్ కోసం కారణం రాయండి...",
    "reasonBlurry": "మసకగా ఉంది",
    "reasonWrongFile": "తప్పు ఫైల్ అప్‌లోడ్ అయింది",
    "reasonMismatch": "సెట్టింగ్‌లు సరిపోలలేదు",
    "reasonPayment": "పేమెంట్ నిర్ధారించబడలేదు",
    "rejectedStatus": "తిరస్కరించబడింది",
    "rejectedBannerTitle": "షాప్ అడ్మిన్ ఫైల్‌ను తిరస్కరించారు",
    "requirePreviewLabel": "ప్రతి ప్రింట్‌కు ముందు అడ్మిన్ ప్రివ్యూ తప్పనిసరి",
    "demoPreviewNote": "ఈ డెమో రికార్డుకు లైవ్ ఫైల్ లేదు. కొత్తగా అప్‌లోడ్ చేసిన PDF మరియు ఫోటోలు ఇక్కడ నేరుగా కనిపిస్తాయి.",
    "jobVerifiedToast": "ధృవీకరించబడింది — ప్రింట్‌కు ఆమోదం!",
    "jobRejectedToast": "ఫైల్ తిరస్కరించబడింది.",
    "reuploadBtn": "సరైన ఫైల్ అప్‌లోడ్ చేయండి",
    "filterRejected": "తిరస్కరించినవి",
    "printPosterBtn": "QR పోస్టర్ ప్రింట్",
    "printReportBtn": "రిపోర్ట్ ప్రింట్",
    "printTokenBtn": "టోకెన్ స్లిప్ ప్రింట్",
    "standardBillBtn": "A4 బిల్లు",
    "thermalBillBtn": "థర్మల్ 80mm",
    "posterBanner": "స్కాన్ చేయండి, ప్రింట్ & పే చేయండి",
    "posterSub": "మీ ఫోన్ నుండి నేరుగా PDF లేదా ఫోటో పంపండి!",
    "posterScanUpload": "1. అప్‌లోడ్ కోసం QR స్కాన్ చేయండి",
    "posterScanUpi": "2. పేమెంట్ కోసం UPI స్కాన్ చేయండి",
    "posterStep1": "1. QR స్కాన్ చేయండి",
    "posterStep2": "2. PDF / ఫోటో అప్‌లోడ్",
    "posterStep3": "3. UPI చెల్లించి తీసుకోండి",
    "reportTitle": "ప్రింట్ క్యూ & ఆదాయ రిపోర్ట్",
    "reportGenerated": "సమయం",
    "mobilePrintBtn": "మొబైల్ ప్రింట్",
    "shareSlipBtn": "షేర్ / మొబైల్ ప్రింట్",
    "downloadFileBtn": "డౌన్‌లోడ్",
    "mobilePrintHint": "Android: Share → Print. iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "మొబైల్ & వైర్‌లెస్ ప్రింటింగ్ గైడ్",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "మొబైల్ ప్రింట్ నొక్కి Share నుండి Print Service, HP Smart, Epson లేదా RawBT ఎంచుకోండి.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share మెనూ నుండి Print (AirPrint) ఎంచుకోండి.",
    "mobilePrintSharedToast": "మొబైల్ ప్రింట్ / షేర్ మెనూ తెరవబడింది!",
    "mobilePrintFallbackToast": "ఫైల్ డౌన్‌లోడ్ అయింది — తెరిచి Print చేయండి!",
    "noLiveFileToast": "లైవ్ ఫైల్ లేదు — టోకెన్ స్లిప్ ప్రింట్ అవుతోంది.",
    "autoDetectBtn": "ప్రింటర్ ఆటో-డిటెక్ట్",
    "scanUsbBtn": "USB ప్రింటర్ స్కాన్",
    "downloadPs1Btn": "Windows స్క్రిప్ట్ (.ps1)",
    "printerReadyLabel": "ప్రింటర్ కనెక్ట్ అయింది",
    "printerFallbackLabel": "ప్రింటర్ లేదు — Microsoft Print to PDF ఆన్",
    "printerScanningLabel": "ప్రింటర్ వెతుకుతోంది...",
    "autoPrintPdfBtn": "ఆటో-ప్రింట్ / PDF సేవ్",
    "autoPrintFallbackToast": "ప్రింటర్ లేదు — 'Microsoft Print to PDF' / 'Save as PDF' ఎంచుకోండి.",
    "autoPrintSentAgentToast": "నేరుగా ప్రింటర్‌కు పంపబడింది!",
    "autoPrintStartedToast": "ప్రింటర్ సిద్ధం — ప్రింట్ ప్రారంభమవుతోంది!",
    "usbScanUnsupported": "WebUSB కోసం Chrome/Edge అవసరం.",
    "usbPrinterAdded": "USB ప్రింటర్ గుర్తించబడింది!",
    "driverHubTitle": "అన్ని బ్రాండ్ల ప్రింటర్ డ్రైవర్ హబ్",
    "driverHubSub": "ప్రధాన కంపెనీల అధికారిక యూనివర్సల్ డ్రైవర్ లింకులు.",
    "driverSearchPlaceholder": "బ్రాండ్ లేదా మోడల్ వెతకండి (HP, Canon, Epson...)",
    "officialDriverBtn": "అధికారిక డ్రైవర్",
    "setActiveBtn": "యాక్టివ్ చేయి",
    "activePrinterBadge": "యాక్టివ్",
    "fallbackActiveBtn": "Microsoft Print to PDF వాడు",
    "autoPrintRuleLabel": "ప్రింటర్ ఉంటే ఆటో-ప్రింట్ (లేకపోతే PDF సేవ్)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "బ్రౌజర్ భద్రత కారణంగా వెబ్‌సైట్ Windows డ్రైవర్లను నేరుగా ఇన్‌స్టాల్ చేయదు."
  },
  "kn": {
    "subtitleCustomer": "ಸ್ಕ್ಯಾನ್ • ಅಪ್‌ಲೋಡ್ • UPI ಪಾವತಿ • ತಕ್ಷಣ ಪ್ರಿಂಟ್",
    "subtitleAdmin": "ಅಡ್ಮಿನ್ ನಿಯಂತ್ರಣ • ಕ್ಯೂ • ಬಹು ಭಾಷೆಗಳು • ಸ್ಮಾರ್ಟ್ UPI",
    "tabUpload": "ಗ್ರಾಹಕರ ಅಪ್‌ಲೋಡ್",
    "tabQueue": "ಶಾಪ್ ಕ್ಯೂ & QR",
    "tabPrinters": "ಪ್ರಿಂಟರ್‌ಗಳು",
    "tabAutomation": "ಆಟೋಮೇಷನ್",
    "adminLogin": "ಅಡ್ಮಿನ್",
    "lock": "ಲಾಕ್",
    "welcome": "ಸ್ವಾಗತ",
    "heroSub": "ನಿಮ್ಮ ಫೋನ್‌ನಿಂದ ನೇರವಾಗಿ ಪ್ರಿಂಟ್ ಕಳುಹಿಸಿ — ಟೋಕನ್, UPI ಪಾವತಿ & ಲೈವ್ ಟ್ರ್ಯಾಕಿಂಗ್",
    "trackPlaceholder": "ಟೋಕನ್ ಸಂಖ್ಯೆ ನಮೂದಿಸಿ (ಉದಾ. 102)",
    "trackBtn": "ಟ್ರ್ಯಾಕ್",
    "myTokens": "ನನ್ನ ಟೋಕನ್‌ಗಳು:",
    "qrTitle": "QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ ನೇರವಾಗಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ",
    "qrSub": "ಫೋನ್ ಕ್ಯಾಮೆರಾ ಅಥವಾ Google Lens ನಿಂದ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ.",
    "copy": "ಕಾಪಿ",
    "copied": "ಕಾಪಿ ಆಗಿದೆ!",
    "bigQr": "ದೊಡ್ಡ QR",
    "smallQr": "ಚಿಕ್ಕದು",
    "dropTitle": "PDF ಅಥವಾ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಲು ಟ್ಯಾಪ್ ಮಾಡಿ",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB ವರೆಗೆ)",
    "removeFile": "ತೆಗೆದುಹಾಕಿ",
    "nameLabel": "ಗ್ರಾಹಕರ ಹೆಸರು",
    "namePlaceholder": "ಉದಾ. ರಾಹುಲ್ ಕುಮಾರ್ (ಐಚ್ಛಿಕ)",
    "phoneLabel": "ಫೋನ್ ಸಂಖ್ಯೆ",
    "phonePlaceholder": "10 ಅಂಕಿಗಳ ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)",
    "pagesLabel": "ಪುಟಗಳು",
    "copiesLabel": "ಪ್ರತಿಗಳು",
    "colorLabel": "ಪ್ರಿಂಟ್ ಬಣ್ಣ",
    "bwOption": "ಬ್ಲ್ಯಾಕ್ & ವೈಟ್",
    "colorOption": "ಕಲರ್ ಪ್ರಿಂಟ್",
    "sidesLabel": "ಪ್ರಿಂಟ್ ಬದಿಗಳು",
    "singleSide": "ಒಂದು ಬದಿ",
    "doubleSide": "ಎರಡು ಬದಿ",
    "priceSummary": "ಬಿಲ್ ವಿವರ",
    "basePrice": "ಮೂಲ ಮೊತ್ತ",
    "discount": "ರಿಯಾಯಿತಿ",
    "totalPayable": "ಒಟ್ಟು ಪಾವತಿ",
    "prePrintUpiTitle": "ಪ್ರಿಂಟ್‌ಗೂ ಮುನ್ನ UPI ಪಾವತಿ",
    "prePrintUpiNote": "ಪ್ರಿಂಟ್‌ಗೆ ಕಳುಹಿಸುವ ಮೊದಲು ರಾಂಡಮ್ ಡೆಮೊ UPI ID ಬದಲಿಸಿ",
    "randomUpiBtn": "ರಾಂಡಮ್ UPI",
    "shopUpiBtn": "ಶಾಪ್ UPI",
    "customUpiBtn": "ಕಸ್ಟಮ್",
    "badgeRandom": "ರಾಂಡಮ್ ಡೆಮೊ UPI",
    "badgeShop": "ಶಾಪ್ UPI",
    "badgeCustom": "ಕಸ್ಟಮ್ UPI",
    "proceedBtn": "ಪಾವತಿಸಿ ಪ್ರಿಂಟ್‌ಗೆ ಕಳುಹಿಸಿ",
    "uploadFirstErr": "ದಯವಿಟ್ಟು ಮೊದಲು PDF ಅಥವಾ ಫೋಟೋ ಆಯ್ಕೆಮಾಡಿ!",
    "fileTypeErr": "PDF ಅಥವಾ ಚಿತ್ರ ಫೈಲ್‌ಗಳಿಗೆ ಮಾತ್ರ ಅನುಮತಿ.",
    "fileSizeErr": "ಫೈಲ್ ಗಾತ್ರ 25 MB ಒಳಗಿರಬೇಕು.",
    "invalidUpiErr": "ಸರಿಯಾದ UPI ID ನಮೂದಿಸಿ",
    "payModalTitle": "ಪ್ರಿಂಟ್‌ಗೂ ಮುನ್ನ ಪಾವತಿ ಪೂರ್ಣಗೊಳಿಸಿ",
    "payModalSub": "ಕ್ಯೂಗೆ ಕಳುಹಿಸುವ ಮೊದಲು UPI ಅಥವಾ ನಗದು ಆಯ್ಕೆಮಾಡಿ.",
    "payModeUpi": "UPI ಮೂಲಕ ಪಾವತಿ",
    "payModeCash": "ಕೌಂಟರ್‌ನಲ್ಲಿ ನಗದು",
    "upiScanHint": "PhonePe, GPay, Paytm ಅಥವಾ BHIM ಮೂಲಕ ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    "openUpiApp": "UPI ಆ್ಯಪ್ ತೆರೆಯಿರಿ",
    "utrLabel": "UTR ಸಂಖ್ಯೆ (ಐಚ್ಛಿಕ)",
    "utrPlaceholder": "ಉದಾ. 435612987451",
    "autoUtrBtn": "ಡೆಮೊ UTR",
    "cashInfo": "ನಿಮ್ಮ ಫೈಲ್ ಕೌಂಟರ್ ಕ್ಯೂಗೆ Unpaid ಆಗಿ ಹೋಗುತ್ತದೆ. ತೆಗೆದುಕೊಳ್ಳುವಾಗ ಪಾವತಿಸಿ.",
    "confirmPaidBtn": "ಪಾವತಿಸಿದ್ದೇನೆ — ಪ್ರಿಂಟ್‌ಗೆ ಕಳುಹಿಸಿ",
    "sendCashBtn": "ಕ್ಯೂಗೆ ಕಳುಹಿಸಿ (ನಗದು)",
    "cancel": "ರದ್ದು",
    "tokenLabel": "ಟೋಕನ್ ಸಂಖ್ಯೆ",
    "statusReady": "ಪ್ರಿಂಟ್ ಸಿದ್ಧವಾಗಿದೆ!",
    "statusPrinting": "ಪ್ರಿಂಟ್ ಆಗುತ್ತಿದೆ...",
    "statusReceived": "ಫೈಲ್ ಕೌಂಟರ್‌ಗೆ ತಲುಪಿದೆ!",
    "timelineTitle": "ಲೈವ್ ಪ್ರಿಂಟ್ ಟ್ರ್ಯಾಕಿಂಗ್",
    "refreshStatus": "ರಿಫ್ರೆಶ್",
    "stUploaded": "ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಆಯಿತು",
    "stQueue": "ಶಾಪ್ ಕೌಂಟರ್ ಕ್ಯೂ",
    "stPrinting": "ಪ್ರಿಂಟಿಂಗ್ ಆರಂಭ",
    "stPrinted": "ಪ್ರಿಂಟ್ ಸಿದ್ಧವಾಗಿದೆ",
    "stPayment": "ಪಾವತಿ & ವಿತರಣೆ",
    "viewReceipt": "ರಸೀದಿ ನೋಡಿ / ಪ್ರಿಂಟ್",
    "newUpload": "ಹೊಸ ಫೈಲ್ ಅಪ್‌ಲೋಡ್",
    "receiptTitle": "ಪ್ರಿಂಟ್ ರಸೀದಿ",
    "printBill": "ರಸೀದಿ ಪ್ರಿಂಟ್",
    "close": "ಮುಚ್ಚಿ",
    "paid": "ಪಾವತಿಸಲಾಗಿದೆ",
    "unpaid": "ಬಾಕಿ",
    "method": "ಪಾವತಿ ವಿಧಾನ",
    "upiUsed": "ಬಳಸಿದ UPI ID",
    "utrRef": "UTR ಸಂಖ್ಯೆ",
    "pendingStat": "ಬಾಕಿ",
    "printedStat": "ಪೂರ್ಣಗೊಂಡವು",
    "sheetsStat": "ಒಟ್ಟು ಪುಟಗಳು",
    "revenueStat": "ಒಟ್ಟು ಆದಾಯ",
    "simulateJob": "+ ಡೆಮೊ ಜಾಬ್",
    "exportCsv": "CSV ಡೌನ್‌ಲೋಡ್",
    "clearDone": "ಪೂರ್ಣಗೊಂಡವು ಅಳಿಸಿ",
    "approvePrint": "ಅನುಮೋದಿಸಿ & ಪ್ರಿಂಟ್",
    "markPaid": "ಪಾವತಿಸಿದಂತೆ ಗುರುತಿಸಿ",
    "settingsTitle": "ಶಾಪ್ & UPI ಸೆಟ್ಟಿಂಗ್ಸ್",
    "shopNameLabel": "ಶಾಪ್ ಹೆಸರು",
    "defaultUpiLabel": "ಡೀಫಾಲ್ಟ್ UPI ID",
    "bwRateLabel": "B&W ದರ (₹/ಪುಟ)",
    "colorRateLabel": "ಕಲರ್ ದರ (₹/ಪುಟ)",
    "enableRandomUpi": "ರಾಂಡಮ್ ಡೆಮೊ UPI ಅನುಮತಿಸಿ",
    "saveSettings": "ಸೆಟ್ಟಿಂಗ್ಸ್ ಉಳಿಸಿ",
    "settingsSaved": "ಉಳಿಸಲಾಗಿದೆ!",
    "upiPoolLabel": "ರಾಂಡಮ್ UPI ಪಟ್ಟಿ (ಸಾಲಿಗೆ ಒಂದು)",
    "addPoolHint": "ಗ್ರಾಹಕರು ಇವುಗಳಿಂದ ರಾಂಡಮ್ UPI ಆಯ್ಕೆಮಾಡಬಹುದು.",
    "adminLoginTitle": "ಅಡ್ಮಿನ್ ಲಾಗಿನ್",
    "adminLoginSub": "PIN ನಮೂದಿಸಿ",
    "adminPinHint": "ಡೆಮೊ PIN: 7151",
    "unlockBtn": "ತೆರೆಯಿರಿ",
    "wrongPin": "ತಪ್ಪು PIN!",
    "noJobs": "ಕ್ಯೂನಲ್ಲಿ ಯಾವುದೇ ಕೆಲಸಗಳಿಲ್ಲ.",
    "langLabel": "ಭಾಷೆ",
    "printersTitle": "ಪ್ರಿಂಟರ್‌ಗಳು",
    "autoTitle": "ಆಟೋಮೇಷನ್ ನಿಯಮಗಳು",
    "bulkRule": "ಬಲ್ಕ್ & ಡ್ಯೂಪ್ಲೆಕ್ಸ್ ರಿಯಾಯಿತಿ",
    "bulkRuleDesc": "20+ ಪುಟಗಳಿಗೆ 10% ಮತ್ತು ಎರಡು ಬದಿಗೆ 5% ರಿಯಾಯಿತಿ.",
    "autoApproveRule": "ಸ್ಮಾರ್ಟ್ ಆಟೋ-ಅನುಮೋದನೆ",
    "autoApproveDesc": "ಚಿಕ್ಕ B&W ಪೇಯ್ಡ್ ಕೆಲಸಗಳಿಗೆ ಸ್ವಯಂ ಅನುಮೋದನೆ.",
    "chimeRule": "ಹೊಸ ಜಾಬ್ ಅಲರ್ಟ್",
    "chimeRuleDesc": "ಹೊಸ ಫೈಲ್ ಬಂದಾಗ ತಕ್ಷಣ ಸೂಚನೆ.",
    "enabled": "ಆನ್",
    "disabled": "ಆಫ್",
    "sheets": "ಪುಟಗಳು",
    "pagesShort": "ಪು.",
    "copiesShort": "ಪ್ರ.",
    "demoNotice": "ಡೆಮೊ ಮೋಡ್: ರಾಂಡಮ್ UPI ID ಗಳು ಪರೀಕ್ಷೆಗಾಗಿ ಮಾತ್ರ.",
    "tokenNotFound": "ಟೋಕನ್ ಸಿಗಲಿಲ್ಲ!",
    "jobSubmittedPaid": "ಪಾವತಿ ಆಗಿದೆ & ಪ್ರಿಂಟ್‌ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ! ಟೋಕನ್",
    "jobSubmittedCash": "ಕೌಂಟರ್ ಕ್ಯೂಗೆ ಕಳುಹಿಸಲಾಗಿದೆ! ಟೋಕನ್",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "ಅನ್ವಯಿಸಿ",
    "all": "ಎಲ್ಲಾ",
    "pending": "ಬಾಕಿ",
    "printing": "ಪ್ರಿಂಟಿಂಗ್",
    "printed": "ಸಿದ್ಧ",
    "reset": "ರೀಸೆಟ್",
    "retentionLabel": "ಡಾಕ್ಯುಮೆಂಟ್ ಎಷ್ಟು ಹೊತ್ತಿನ ನಂತರ ಸ್ವಯಂ-ಅಳಿಸಬೇಕು",
    "retentionHint": "ನೀವು ಆಯ್ಕೆಮಾಡಿದ ಸಮಯ ಮುಗಿದ ತಕ್ಷಣ ನಿಮ್ಮ ಡಾಕ್ಯುಮೆಂಟ್ ಸೈಟ್‌ನಿಂದ ತಾನಾಗಿಯೇ ಅಳಿಸಲ್ಪಡುತ್ತದೆ.",
    "ret30s": "30 ಸೆ. (ಟೆಸ್ಟ್)",
    "ret5m": "5 ನಿಮಿ.",
    "ret15m": "15 ನಿಮಿ.",
    "ret30m": "30 ನಿಮಿ.",
    "ret1h": "1 ಗಂಟೆ",
    "ret6h": "6 ಗಂಟೆ",
    "ret24h": "24 ಗಂಟೆ",
    "autoEraseBadge": "ಸ್ವಯಂ-ಅಳಿಕೆ",
    "docErasedTitle": "ಡಾಕ್ಯುಮೆಂಟ್ ತಾನಾಗಿಯೇ ಅಳಿಸಲ್ಪಟ್ಟಿದೆ",
    "docErasedSub": "ನಿಮ್ಮ ಗೌಪ್ಯತೆಗಾಗಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ ಫೈಲ್ ಶಾಶ್ವತವಾಗಿ ತೆಗೆದುಹಾಕಲಾಗಿದೆ.",
    "docErasedName": "[ಡಾಕ್ಯುಮೆಂಟ್ ಅಳಿಸಲಾಗಿದೆ]",
    "eraseNowBtn": "ಈಗಲೇ ಅಳಿಸಿ",
    "docErasedToast": "ಗೌಪ್ಯತೆಗಾಗಿ ಡಾಕ್ಯುಮೆಂಟ್ ತಾನಾಗಿಯೇ ಅಳಿಸಲ್ಪಟ್ಟಿದೆ!",
    "docDeletedEarly": "ಡಾಕ್ಯುಮೆಂಟ್ ತಕ್ಷಣ ಅಳಿಸಲಾಗಿದೆ!",
    "eraseFullRowLabel": "ಸಮಯ ಮುಗಿದಾಗ ಸಂಪೂರ್ಣ ಜಾಬ್ ಕಾರ್ಡ್ ತೆಗೆದುಹಾಕಿ",
    "stPrivacy": "ಡಾಕ್ಯುಮೆಂಟ್ ಗೌಪ್ಯತೆ & ಸ್ವಯಂ-ಅಳಿಕೆ",
    "privacyActive": "ಸ್ವಯಂ-ಅಳಿಕೆ ಟೈಮರ್ ಚಾಲನೆಯಲ್ಲಿದೆ",
    "previewBtn": "ಪೂರ್ವವೀಕ್ಷಣೆ",
    "previewTitle": "ಪ್ರಿಂಟ್‌ಗೂ ಮುನ್ನ ದಾಖಲೆ ಪರಿಶೀಲಿಸಿ",
    "previewSub": "ಪ್ರಿಂಟ್ ಮಾಡುವ ಮೊದಲು ಫೈಲ್ ಮತ್ತು ಸೆಟ್ಟಿಂಗ್ಸ್ ಸರಿಯಾಗಿವೆಯೇ ಎಂದು ನೋಡಿ.",
    "verifyPrintBtn": "ಸರಿಯಾಗಿದೆ — ಪ್ರಿಂಟ್ ಮಾಡಿ",
    "rejectBtn": "ತಿರಸ್ಕರಿಸಿ",
    "browserPrintBtn": "ಬ್ರೌಸರ್ ಪ್ರಿಂಟ್",
    "openNewTabBtn": "ಫೈಲ್ ತೆರೆಯಿರಿ",
    "rotateBtn": "ತಿರುಗಿಸಿ",
    "zoomInBtn": "ಜೂಮ್",
    "zoomFitBtn": "ಫಿಟ್",
    "checkReadable": "ಫೈಲ್ ಸ್ಪಷ್ಟವಾಗಿದೆ",
    "checkSettings": "ಪುಟಗಳು, ಪ್ರತಿಗಳು, ಬಣ್ಣ ಸರಿಯಾಗಿವೆ",
    "checkPayment": "ಪಾವತಿ / UPI ಪರಿಶೀಲಿಸಲಾಗಿದೆ",
    "rejectReasonLabel": "ತಿರಸ್ಕರಿಸುವ ಕಾರಣ",
    "rejectPlaceholder": "ಗ್ರಾಹಕರಿಗೆ ಕಾರಣ ಬರೆಯಿರಿ...",
    "reasonBlurry": "ಮಸುಕಾಗಿದೆ / ಸ್ಪಷ್ಟವಿಲ್ಲ",
    "reasonWrongFile": "ತಪ್ಪು ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಆಗಿದೆ",
    "reasonMismatch": "ಸೆಟ್ಟಿಂಗ್ಸ್ ಹೊಂದುತ್ತಿಲ್ಲ",
    "reasonPayment": "ಪಾವತಿ ಪರಿಶೀಲಿಸಲಾಗಿಲ್ಲ",
    "rejectedStatus": "ತಿರಸ್ಕರಿಸಲಾಗಿದೆ",
    "rejectedBannerTitle": "ಅಡ್ಮಿನ್ ಫೈಲ್ ತಿರಸ್ಕರಿಸಿದ್ದಾರೆ",
    "requirePreviewLabel": "ಪ್ರತಿ ಪ್ರಿಂಟ್‌ಗೂ ಮುನ್ನ ಅಡ್ಮಿನ್ ಪೂರ್ವವೀಕ್ಷಣೆ ಕಡ್ಡಾಯ",
    "demoPreviewNote": "ಈ ಡೆಮೊ ದಾಖಲೆಯ ಲೈವ್ ಫೈಲ್ ಲಭ್ಯವಿಲ್ಲ. ಹೊಸದಾಗಿ ಅಪ್‌ಲೋಡ್ ಮಾಡಿದ PDF ಮತ್ತು ಫೋಟೋಗಳು ಇಲ್ಲಿ ಕಾಣಿಸುತ್ತವೆ.",
    "jobVerifiedToast": "ಪರಿಶೀಲನೆ ಪೂರ್ಣ — ಪ್ರಿಂಟ್‌ಗೆ ಅನುಮೋದನೆ!",
    "jobRejectedToast": "ಫೈಲ್ ತಿರಸ್ಕರಿಸಲಾಗಿದೆ.",
    "reuploadBtn": "ಸರಿಯಾದ ಫೈಲ್ ಅಪ್‌ಲೋಡ್ ಮಾಡಿ",
    "filterRejected": "ತಿರಸ್ಕೃತ",
    "printPosterBtn": "QR ಪೋಸ್ಟರ್ ಪ್ರಿಂಟ್",
    "printReportBtn": "ವರದಿ ಪ್ರಿಂಟ್",
    "printTokenBtn": "ಟೋಕನ್ ಸ್ಲಿಪ್ ಪ್ರಿಂಟ್",
    "standardBillBtn": "A4 ಬಿಲ್",
    "thermalBillBtn": "ಥರ್ಮಲ್ 80mm",
    "posterBanner": "ಸ್ಕ್ಯಾನ್ ಮಾಡಿ, ಪ್ರಿಂಟ್ & ಪೇ ಮಾಡಿ",
    "posterSub": "ನಿಮ್ಮ ಫೋನ್‌ನಿಂದ ನೇರವಾಗಿ PDF ಅಥವಾ ಫೋಟೋ ಕಳುಹಿಸಿ!",
    "posterScanUpload": "1. ಅಪ್‌ಲೋಡ್‌ಗೆ QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    "posterScanUpi": "2. ಪಾವತಿಗೆ UPI ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    "posterStep1": "1. QR ಸ್ಕ್ಯಾನ್ ಮಾಡಿ",
    "posterStep2": "2. PDF / ಫೋಟೋ ಅಪ್‌ಲೋಡ್",
    "posterStep3": "3. UPI ಪಾವತಿಸಿ ಪಡೆಯಿರಿ",
    "reportTitle": "ಪ್ರಿಂಟ್ ಕ್ಯೂ & ಆದಾಯ ವರದಿ",
    "reportGenerated": "ಸಮಯ",
    "mobilePrintBtn": "ಮೊಬೈಲ್ ಪ್ರಿಂಟ್",
    "shareSlipBtn": "ಶೇರ್ / ಮೊಬೈಲ್ ಪ್ರಿಂಟ್",
    "downloadFileBtn": "ಡೌನ್‌ಲೋಡ್",
    "mobilePrintHint": "Android: Share → Print. iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "ಮೊಬೈಲ್ & ವೈರ್‌ಲೆಸ್ ಪ್ರಿಂಟಿಂಗ್ ಮಾರ್ಗದರ್ಶಿ",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "ಮೊಬೈಲ್ ಪ್ರಿಂಟ್ ಒತ್ತಿ Share ನಿಂದ Print Service, HP Smart, Epson ಅಥವಾ RawBT ಆಯ್ಕೆಮಾಡಿ.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share ಮೆನುವಿನಿಂದ Print (AirPrint) ಆಯ್ಕೆಮಾಡಿ.",
    "mobilePrintSharedToast": "ಮೊಬೈಲ್ ಪ್ರಿಂಟ್ / ಶೇರ್ ತೆರೆಯಲಾಗಿದೆ!",
    "mobilePrintFallbackToast": "ಫೈಲ್ ಡೌನ್‌ಲೋಡ್ ಆಗಿದೆ — ತೆರೆದು Print ಮಾಡಿ!",
    "noLiveFileToast": "ಲೈವ್ ಫೈಲ್ ಇಲ್ಲ — ಟೋಕನ್ ಸ್ಲಿಪ್ ಪ್ರಿಂಟ್ ಆಗುತ್ತಿದೆ.",
    "autoDetectBtn": "ಪ್ರಿಂಟರ್ ಆಟೋ-ಡಿಟೆಕ್ಟ್",
    "scanUsbBtn": "USB ಪ್ರಿಂಟರ್ ಸ್ಕ್ಯಾನ್",
    "downloadPs1Btn": "Windows ಸ್ಕ್ರಿಪ್ಟ್ (.ps1)",
    "printerReadyLabel": "ಪ್ರಿಂಟರ್ ಸಂಪರ್ಕವಾಗಿದೆ",
    "printerFallbackLabel": "ಪ್ರಿಂಟರ್ ಇಲ್ಲ — Microsoft Print to PDF ಆನ್",
    "printerScanningLabel": "ಪ್ರಿಂಟರ್ ಹುಡುಕಲಾಗುತ್ತಿದೆ...",
    "autoPrintPdfBtn": "ಆಟೋ-ಪ್ರಿಂಟ್ / PDF ಉಳಿಸಿ",
    "autoPrintFallbackToast": "ಪ್ರಿಂಟರ್ ಇಲ್ಲ — 'Microsoft Print to PDF' / 'Save as PDF' ಆಯ್ಕೆಮಾಡಿ.",
    "autoPrintSentAgentToast": "ನೇರವಾಗಿ ಪ್ರಿಂಟರ್‌ಗೆ ಕಳುಹಿಸಲಾಗಿದೆ!",
    "autoPrintStartedToast": "ಪ್ರಿಂಟರ್ ಸಿದ್ಧ — ಪ್ರಿಂಟ್ ಆರಂಭವಾಗುತ್ತಿದೆ!",
    "usbScanUnsupported": "WebUSB ಗೆ Chrome/Edge ಅಗತ್ಯವಿದೆ.",
    "usbPrinterAdded": "USB ಪ್ರಿಂಟರ್ ಪತ್ತೆಯಾಗಿದೆ!",
    "driverHubTitle": "ಎಲ್ಲಾ ಬ್ರ್ಯಾಂಡ್ ಪ್ರಿಂಟರ್ ಡ್ರೈವರ್ ಹಬ್",
    "driverHubSub": "ಎಲ್ಲಾ ಪ್ರಮುಖ ಕಂಪನಿಗಳ ಅಧಿಕೃತ ಡ್ರೈವರ್ ಲಿಂಕ್‌ಗಳು.",
    "driverSearchPlaceholder": "ಬ್ರ್ಯಾಂಡ್ ಅಥವಾ ಮಾಡೆಲ್ ಹುಡುಕಿ (HP, Canon, Epson...)",
    "officialDriverBtn": "ಅಧಿಕೃತ ಡ್ರೈವರ್",
    "setActiveBtn": "ಸಕ್ರಿಯಗೊಳಿಸಿ",
    "activePrinterBadge": "ಸಕ್ರಿಯ",
    "fallbackActiveBtn": "Microsoft Print to PDF ಬಳಸಿ",
    "autoPrintRuleLabel": "ಪ್ರಿಂಟರ್ ಇದ್ದರೆ ಆಟೋ-ಪ್ರಿಂಟ್ (ಇಲ್ಲದಿದ್ದರೆ PDF)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "ಬ್ರೌಸರ್ ಭದ್ರತೆಯಿಂದಾಗಿ ವೆಬ್‌ಸೈಟ್ Windows ಡ್ರೈವರ್‌ಗಳನ್ನು ನೇರವಾಗಿ ಇನ್‌ಸ್ಟಾಲ್ ಮಾಡಲಾಗದು."
  },
  "ml": {
    "subtitleCustomer": "സ്കാൻ • അപ്‌ലോഡ് • UPI പേയ്‌മെന്റ് • ഉടൻ പ്രിന്റ്",
    "subtitleAdmin": "അഡ്മിൻ നിയന്ത്രണം • ക്യൂ • ബഹുഭാഷ • സ്മാർട്ട് UPI",
    "tabUpload": "അപ്‌ലോഡ്",
    "tabQueue": "ഷോപ്പ് ക്യൂ & QR",
    "tabPrinters": "പ്രിന്ററുകൾ",
    "tabAutomation": "ഓട്ടോമേഷൻ",
    "adminLogin": "അഡ്മിൻ",
    "lock": "ലോക്ക്",
    "welcome": "സ്വാഗതം",
    "heroSub": "ഫോണിൽ നിന്ന് നേരിട്ട് പ്രിന്റ് അയക്കൂ — ടോക്കൺ, UPI പേയ്‌മെന്റ് & ലൈവ് ട്രാക്കിംഗ്",
    "trackPlaceholder": "ടോക്കൺ നമ്പർ നൽകുക (ഉദാ. 102)",
    "trackBtn": "ട്രാക്ക്",
    "myTokens": "എന്റെ ടോക്കണുകൾ:",
    "qrTitle": "QR സ്കാൻ ചെയ്ത് നേരിട്ട് അപ്‌ലോഡ് ചെയ്യുക",
    "qrSub": "ഫോൺ ക്യാമറ അല്ലെങ്കിൽ Google Lens ഉപയോഗിച്ച് സ്കാൻ ചെയ്യുക.",
    "copy": "കോപ്പി",
    "copied": "കോപ്പി ചെയ്തു!",
    "bigQr": "വലിയ QR",
    "smallQr": "ചെറുത്",
    "dropTitle": "PDF അല്ലെങ്കിൽ ഫോട്ടോ തിരഞ്ഞെടുക്കാൻ ടാപ്പ് ചെയ്യുക",
    "dropSub": "PDF, JPG, PNG, WEBP (25 MB വരെ)",
    "removeFile": "നീക്കം ചെയ്യുക",
    "nameLabel": "ഉപഭോക്താവിന്റെ പേര്",
    "namePlaceholder": "ഉദാ. രാഹുൽ (ഐച്ഛികം)",
    "phoneLabel": "ഫോൺ നമ്പർ",
    "phonePlaceholder": "10 അക്ക നമ്പർ (ഐച്ഛികം)",
    "pagesLabel": "പേജുകൾ",
    "copiesLabel": "പകർപ്പുകൾ",
    "colorLabel": "നിറം",
    "bwOption": "ബ്ലാക്ക് & വൈറ്റ്",
    "colorOption": "കളർ പ്രിന്റ്",
    "sidesLabel": "വശങ്ങൾ",
    "singleSide": "ഒരു വശം",
    "doubleSide": "രണ്ട് വശവും",
    "priceSummary": "ബിൽ വിവരം",
    "basePrice": "അടിസ്ഥാന തുക",
    "discount": "കിഴിവ്",
    "totalPayable": "ആകെ തുക",
    "prePrintUpiTitle": "പ്രിന്റിന് മുമ്പ് UPI പേയ്‌മെന്റ്",
    "prePrintUpiNote": "പ്രിന്റിന് അയയ്ക്കുന്നതിന് മുമ്പ് റാൻഡം ഡെമോ UPI ID മാറ്റുക",
    "randomUpiBtn": "റാൻഡം UPI",
    "shopUpiBtn": "ഷോപ്പ് UPI",
    "customUpiBtn": "കസ്റ്റം",
    "badgeRandom": "റാൻഡം ഡെമോ UPI",
    "badgeShop": "ഷോപ്പ് UPI",
    "badgeCustom": "കസ്റ്റം UPI",
    "proceedBtn": "പണമടച്ച് പ്രിന്റിന് അയക്കുക",
    "uploadFirstErr": "ദയവായി ആദ്യം ഒരു PDF അല്ലെങ്കിൽ ഫോട്ടോ തിരഞ്ഞെടുക്കുക!",
    "fileTypeErr": "PDF അല്ലെങ്കിൽ ചിത്ര ഫയലുകൾ മാത്രം അനുവദിക്കും.",
    "fileSizeErr": "ഫയൽ വലിപ്പം 25 MB-ൽ താഴെയായിരിക്കണം.",
    "invalidUpiErr": "ശരിയായ UPI ID നൽകുക",
    "payModalTitle": "പ്രിന്റിന് മുമ്പ് പേയ്‌മെന്റ് പൂർത്തിയാക്കുക",
    "payModalSub": "ക്യൂവിലേക്ക് അയക്കുന്നതിന് മുമ്പ് UPI അല്ലെങ്കിൽ ക്യാഷ് തിരഞ്ഞെടുക്കുക.",
    "payModeUpi": "UPI വഴി അടയ്ക്കുക",
    "payModeCash": "കൗണ്ടറിൽ പണം",
    "upiScanHint": "PhonePe, GPay, Paytm അല്ലെങ്കിൽ BHIM ഉപയോഗിച്ച് സ്കാൻ ചെയ്യുക",
    "openUpiApp": "UPI ആപ്പ് തുറക്കുക",
    "utrLabel": "UTR നമ്പർ (ഐച്ഛികം)",
    "utrPlaceholder": "ഉദാ. 435612987451",
    "autoUtrBtn": "ഡെമോ UTR",
    "cashInfo": "നിങ്ങളുടെ ഫയൽ കൗണ്ടർ ക്യൂവിലേക്ക് Unpaid ആയി അയക്കും. വാങ്ങുമ്പോൾ പണമടയ്ക്കാം.",
    "confirmPaidBtn": "അടച്ചു — പ്രിന്റിന് അയക്കുക",
    "sendCashBtn": "ക്യൂവിലേക്ക് അയക്കുക (ക്യാഷ്)",
    "cancel": "റദ്ദാക്കുക",
    "tokenLabel": "ടോക്കൺ നമ്പർ",
    "statusReady": "പ്രിന്റ് തയ്യാറാണ്!",
    "statusPrinting": "പ്രിന്റ് ചെയ്യുന്നു...",
    "statusReceived": "ഫയൽ കൗണ്ടറിൽ ലഭിച്ചു!",
    "timelineTitle": "ലൈവ് പ്രിന്റ് ട്രാക്കിംഗ്",
    "refreshStatus": "പുതുക്കുക",
    "stUploaded": "ഫയൽ അപ്‌ലോഡ് ചെയ്തു",
    "stQueue": "ഷോപ്പ് കൗണ്ടർ ക്യൂ",
    "stPrinting": "പ്രിന്റിംഗ് ആരംഭിച്ചു",
    "stPrinted": "പ്രിന്റ് തയ്യാർ",
    "stPayment": "പേയ്‌മെന്റും കൈമാറ്റവും",
    "viewReceipt": "രസീത് കാണുക / പ്രിന്റ്",
    "newUpload": "പുതിയ ഫയൽ അപ്‌ലോഡ്",
    "receiptTitle": "പ്രിന്റ് രസീത്",
    "printBill": "രസീത് പ്രിന്റ്",
    "close": "അടയ്ക്കുക",
    "paid": "അടച്ചു",
    "unpaid": "ബാക്കി",
    "method": "രീതി",
    "upiUsed": "ഉപയോഗിച്ച UPI ID",
    "utrRef": "UTR നമ്പർ",
    "pendingStat": "പെൻഡിംഗ്",
    "printedStat": "പൂർത്തിയായത്",
    "sheetsStat": "ആകെ പേജുകൾ",
    "revenueStat": "ആകെ വരുമാനം",
    "simulateJob": "+ ഡെമോ ജോബ്",
    "exportCsv": "CSV ഡൗൺലോഡ്",
    "clearDone": "പൂർത്തിയായവ നീക്കുക",
    "approvePrint": "അനുമതി & പ്രിന്റ്",
    "markPaid": "അടച്ചതായി അടയാളപ്പെടുത്തുക",
    "settingsTitle": "ഷോപ്പ് & UPI ക്രമീകരണങ്ങൾ",
    "shopNameLabel": "ഷോപ്പ് പേര്",
    "defaultUpiLabel": "ഡിഫോൾട്ട് UPI ID",
    "bwRateLabel": "B&W നിരക്ക് (₹/പേജ്)",
    "colorRateLabel": "കളർ നിരക്ക് (₹/പേജ്)",
    "enableRandomUpi": "റാൻഡം ഡെമോ UPI അനുവദിക്കുക",
    "saveSettings": "സേവ് ചെയ്യുക",
    "settingsSaved": "സേവ് ചെയ്തു!",
    "upiPoolLabel": "റാൻഡം UPI ലിസ്റ്റ് (വരിയിൽ ഒന്ന്)",
    "addPoolHint": "ഉപഭോക്താക്കൾക്ക് ഇവയിൽ നിന്ന് തിരഞ്ഞെടുക്കാം.",
    "adminLoginTitle": "അഡ്മിൻ ലോഗിൻ",
    "adminLoginSub": "PIN നൽകുക",
    "adminPinHint": "ഡെമോ PIN: 7151",
    "unlockBtn": "തുറക്കുക",
    "wrongPin": "തെറ്റായ PIN!",
    "noJobs": "ക്യൂവിൽ ജോബുകളൊന്നുമില്ല.",
    "langLabel": "ഭാഷ",
    "printersTitle": "പ്രിന്ററുകൾ",
    "autoTitle": "ഓട്ടോമേഷൻ നിയമങ്ങൾ",
    "bulkRule": "ബൾക്ക് & ഡ്യൂപ്ലക്സ് കിഴിവ്",
    "bulkRuleDesc": "20+ പേജുകൾക്ക് 10%, രണ്ട് വശത്തിനും 5% കിഴിവ്.",
    "autoApproveRule": "സ്മാർട്ട് ഓട്ടോ-അനുമതി",
    "autoApproveDesc": "ചെറിയ B&W പണമടച്ച ജോബുകൾ സ്വയം അംഗീകരിക്കും.",
    "chimeRule": "പുതിയ ജോബ് അലേർട്ട്",
    "chimeRuleDesc": "പുതിയ ഫയൽ വരുമ്പോൾ ഉടൻ അറിയിപ്പ്.",
    "enabled": "ഓൺ",
    "disabled": "ഓഫ്",
    "sheets": "പേജുകൾ",
    "pagesShort": "പേ.",
    "copiesShort": "പ.",
    "demoNotice": "ഡെമോ മോഡ്: റാൻഡം UPI ID-കൾ പരീക്ഷണത്തിന് മാത്രമാണ്.",
    "tokenNotFound": "ടോക്കൺ കണ്ടെത്താനായില്ല!",
    "jobSubmittedPaid": "പണമടച്ച് പ്രിന്റിന് അയച്ചു! ടോക്കൺ",
    "jobSubmittedCash": "കൗണ്ടർ ക്യൂവിലേക്ക് അയച്ചു! ടോക്കൺ",
    "customUpiPlaceholder": "name@okaxis",
    "apply": "പ്രയോഗിക്കുക",
    "all": "എല്ലാം",
    "pending": "പെൻഡിംഗ്",
    "printing": "പ്രിന്റിംഗ്",
    "printed": "തയ്യാർ",
    "reset": "റീസെറ്റ്",
    "retentionLabel": "ഡോക്യുമെന്റ് എത്ര സമയത്തിന് ശേഷം ഓട്ടോ-ഇറേസ് ചെയ്യണം",
    "retentionHint": "നിങ്ങൾ തിരഞ്ഞെടുത്ത സമയം കഴിയുമ്പോൾ ഡോക്യുമെന്റ് സൈറ്റിൽ നിന്ന് തനിയെ മായ്ക്കപ്പെടും.",
    "ret30s": "30 സെ. (ടെസ്റ്റ്)",
    "ret5m": "5 മിനിറ്റ്",
    "ret15m": "15 മിനിറ്റ്",
    "ret30m": "30 മിനിറ്റ്",
    "ret1h": "1 മണിക്കൂർ",
    "ret6h": "6 മണിക്കൂർ",
    "ret24h": "24 മണിക്കൂർ",
    "autoEraseBadge": "ഓട്ടോ-ഇറേസ്",
    "docErasedTitle": "ഡോക്യുമെന്റ് തനിയെ മായ്ക്കപ്പെട്ടു",
    "docErasedSub": "സ്വകാര്യതയ്ക്കായി അപ്‌ലോഡ് ചെയ്ത ഫയൽ സൈറ്റിൽ നിന്ന് സ്ഥിരമായി നീക്കം ചെയ്തു.",
    "docErasedName": "[ഡോക്യുമെന്റ് മായ്ച്ചു]",
    "eraseNowBtn": "ഇപ്പോൾ തന്നെ മായ്ക്കുക",
    "docErasedToast": "സ്വകാര്യതയ്ക്കായി ഡോക്യുമെന്റ് തനിയെ മായ്ക്കപ്പെട്ടു!",
    "docDeletedEarly": "ഡോക്യുമെന്റ് ഉടൻ മായ്ക്കപ്പെട്ടു!",
    "eraseFullRowLabel": "സമയം കഴിയുമ്പോൾ മുഴുവൻ ജോബ് കാർഡും ക്യൂവിൽ നിന്ന് നീക്കം ചെയ്യുക",
    "stPrivacy": "ഡോക്യുമെന്റ് സ്വകാര്യത & ഓട്ടോ-ഇറേസ്",
    "privacyActive": "ഓട്ടോ-ഇറേസ് ടൈമർ പ്രവർത്തിക്കുന്നു",
    "previewBtn": "പ്രിവ്യൂ",
    "previewTitle": "പ്രിന്റിന് മുമ്പ് രേഖ പരിശോധിക്കുക",
    "previewSub": "പ്രിന്റ് ചെയ്യുന്നതിന് മുമ്പ് ഫയലും സെറ്റിംഗുകളും ശരിയാണോ എന്ന് പരിശോധിക്കുക.",
    "verifyPrintBtn": "ശരിയാണ് — പ്രിന്റ് ചെയ്യുക",
    "rejectBtn": "നിരസിക്കുക",
    "browserPrintBtn": "ബ്രൗസർ പ്രിന്റ്",
    "openNewTabBtn": "ഫയൽ തുറക്കുക",
    "rotateBtn": "കറക്കുക",
    "zoomInBtn": "സൂം",
    "zoomFitBtn": "ഫിറ്റ്",
    "checkReadable": "ഫയൽ വ്യക്തമായി വായിക്കാം",
    "checkSettings": "പേജുകൾ, പകർപ്പുകൾ, നിറം ശരിയാണ്",
    "checkPayment": "പേയ്‌മെന്റ് / UPI പരിശോധിച്ചു",
    "rejectReasonLabel": "നിരസിക്കാനുള്ള കാരണം",
    "rejectPlaceholder": "ഉപഭോക്താവിന് കുറിപ്പ്...",
    "reasonBlurry": "മങ്ങിയത് / വ്യക്തമല്ല",
    "reasonWrongFile": "തെറ്റായ ഫയൽ",
    "reasonMismatch": "സെറ്റിംഗുകൾ പൊരുത്തപ്പെടുന്നില്ല",
    "reasonPayment": "പേയ്‌മെന്റ് സ്ഥിരീകരിച്ചിട്ടില്ല",
    "rejectedStatus": "നിരസിച്ചു",
    "rejectedBannerTitle": "അഡ്മിൻ ഫയൽ നിരസിച്ചു",
    "requirePreviewLabel": "ഓരോ പ്രിന്റിനും മുമ്പ് അഡ്മിൻ പ്രിവ്യൂ നിർബന്ധമാക്കുക",
    "demoPreviewNote": "ഈ ഡെമോ റെക്കോർഡിന്റെ ലൈവ് ഫയൽ ലഭ്യമല്ല. പുതുതായി അപ്‌ലോഡ് ചെയ്യുന്ന PDF-ഉം ഫോട്ടോകളും ഇവിടെ കാണാം.",
    "jobVerifiedToast": "പരിശോധന പൂർത്തിയായി — പ്രിന്റിന് അനുമതി!",
    "jobRejectedToast": "ഫയൽ നിരസിച്ചു.",
    "reuploadBtn": "ശരിയായ ഫയൽ അപ്‌ലോഡ് ചെയ്യുക",
    "filterRejected": "നിരസിച്ചത്",
    "printPosterBtn": "QR പോസ്റ്റർ പ്രിന്റ്",
    "printReportBtn": "റിപ്പോർട്ട് പ്രിന്റ്",
    "printTokenBtn": "ടോക്കൺ സ്ലിപ്പ് പ്രിന്റ്",
    "standardBillBtn": "A4 ബിൽ",
    "thermalBillBtn": "തെർമൽ 80mm",
    "posterBanner": "സ്കാൻ ചെയ്യുക, പ്രിന്റ് & പേ ചെയ്യുക",
    "posterSub": "ഫോണിൽ നിന്ന് നേരിട്ട് PDF അല്ലെങ്കിൽ ഫോട്ടോ അയക്കൂ!",
    "posterScanUpload": "1. അപ്‌ലോഡിനായി QR സ്കാൻ ചെയ്യുക",
    "posterScanUpi": "2. പേയ്‌മെന്റിനായി UPI സ്കാൻ ചെയ്യുക",
    "posterStep1": "1. QR സ്കാൻ ചെയ്യുക",
    "posterStep2": "2. PDF / ഫോട്ടോ അപ്‌ലോഡ്",
    "posterStep3": "3. UPI അടച്ച് വാങ്ങുക",
    "reportTitle": "പ്രിന്റ് ക്യൂ & വരുമാന റിപ്പോർട്ട്",
    "reportGenerated": "സമയം",
    "mobilePrintBtn": "മൊബൈൽ പ്രിന്റ്",
    "shareSlipBtn": "ഷെയർ / മൊബൈൽ പ്രിന്റ്",
    "downloadFileBtn": "ഡൗൺലോഡ്",
    "mobilePrintHint": "Android: Share → Print. iPhone: Share → AirPrint.",
    "mobilePrintGuideTitle": "മൊബൈൽ & വയർലെസ് പ്രിന്റിംഗ് ഗൈഡ്",
    "mobilePrintAndroid": "Android (Wi-Fi / Bluetooth / OTG)",
    "mobilePrintAndroidDesc": "മൊബൈൽ പ്രിന്റ് അമർത്തി Share മെനുവിൽ നിന്ന് Print Service, HP Smart, Epson അല്ലെങ്കിൽ RawBT തിരഞ്ഞെടുക്കുക.",
    "mobilePrintIos": "iPhone / iPad (AirPrint)",
    "mobilePrintIosDesc": "Share മെനുവിൽ നിന്ന് Print (AirPrint) തിരഞ്ഞെടുക്കുക.",
    "mobilePrintSharedToast": "മൊബൈൽ പ്രിന്റ് / ഷെയർ മെനു തുറന്നു!",
    "mobilePrintFallbackToast": "ഫയൽ ഡൗൺലോഡ് ചെയ്തു — തുറന്ന് Print ചെയ്യുക!",
    "noLiveFileToast": "ലൈവ് ഫയൽ ഇല്ല — ടോക്കൺ സ്ലിപ്പ് പ്രിന്റ് ചെയ്യുന്നു.",
    "autoDetectBtn": "പ്രിന്റർ ഓട്ടോ-ഡിറ്റക്ട്",
    "scanUsbBtn": "USB പ്രിന്റർ സ്കാൻ",
    "downloadPs1Btn": "Windows സ്ക്രിപ്റ്റ് (.ps1)",
    "printerReadyLabel": "പ്രിന്റർ കണക്ട് ചെയ്തു",
    "printerFallbackLabel": "പ്രിന്റർ ഇല്ല — Microsoft Print to PDF സജീവം",
    "printerScanningLabel": "പ്രിന്റർ തിരയുന്നു...",
    "autoPrintPdfBtn": "ഓട്ടോ-പ്രിന്റ് / PDF സേവ്",
    "autoPrintFallbackToast": "പ്രിന്റർ ലഭ്യമല്ല — 'Microsoft Print to PDF' / 'Save as PDF' തിരഞ്ഞെടുക്കുക.",
    "autoPrintSentAgentToast": "നേരിട്ട് പ്രിന്ററിലേക്ക് അയച്ചു!",
    "autoPrintStartedToast": "പ്രിന്റർ തയ്യാർ — പ്രിന്റ് തുടങ്ങുന്നു!",
    "usbScanUnsupported": "WebUSB-യ്ക്ക് Chrome/Edge ആവശ്യമാണ്.",
    "usbPrinterAdded": "USB പ്രിന്റർ കണ്ടെത്തി!",
    "driverHubTitle": "എല്ലാ ബ്രാൻഡ് പ്രിന്റർ ഡ്രൈവർ ഹബ്",
    "driverHubSub": "പ്രധാന പ്രിന്റർ കമ്പനികളുടെ ഔദ്യോഗിക യൂണിവേഴ്സൽ ഡ്രൈവർ ലിങ്കുകൾ.",
    "driverSearchPlaceholder": "ബ്രാൻഡ് അല്ലെങ്കിൽ മോഡൽ തിരയുക (HP, Canon, Epson...)",
    "officialDriverBtn": "ഔദ്യോഗിക ഡ്രൈവർ",
    "setActiveBtn": "സജീവമാക്കുക",
    "activePrinterBadge": "സജീവം",
    "fallbackActiveBtn": "Microsoft Print to PDF ഉപയോഗിക്കുക",
    "autoPrintRuleLabel": "പ്രിന്റർ ഉണ്ടെങ്കിൽ ഓട്ടോ-പ്രിന്റ് (ഇല്ലെങ്കിൽ PDF)",
    "agentUrlLabel": "Local Print Agent URL",
    "browserLimitNote": "ബ്രൗസർ സുരക്ഷ കാരണം വെബ്സൈറ്റിന് Windows ഡ്രൈവറുകൾ സ്വയം ഇൻസ്റ്റാൾ ചെയ്യാൻ കഴിയില്ല."
  }
};

    // =========================================================================
    // 3. STATE, PERSISTENCE & RANDOM UPI GENERATOR
    // =========================================================================
    const STORE_KEYS = {
      lang: "moony_portal_lang_v2",
      settings: "moony_portal_settings_v2",
      jobs: "moony_portal_jobs_v2",
      myTokens: "moony_portal_tokens_v2"
    };

    const DEFAULT_UPI_POOL = [
      "smartprint.demo48@ybl",
      "quickcopy.test72@okaxis",
      "xeroxpay.demo19@paytm",
      "moony.demo93@okicici",
      "fastprint.hub54@okhdfcbank",
      "counter.demo61@ibl"
    ];

    const DEFAULT_SETTINGS = {
      shopName: "Moony Manish Shop",
      upiId: "7979785383@yapl",
      bwRate: 2,
      colorRate: 10,
      adminPin: "7151",
      lastTokenNumber: 103,
      enableRandomUpi: true,
      eraseFullRowOnExpire: false,
      requirePreviewBeforePrint: true,
      autoPrintFallbackPdf: true,
      localAgentUrl: "http://localhost:5000",
      bulkEnabled: true,
      autoApproveEnabled: true,
      chimeEnabled: true,
      upiPool: [...DEFAULT_UPI_POOL]
    };

    const SEED_JOBS = [
      {
        id: "MOONYMANISH-102",
        customer_name: "Amit Kumar",
        customer_phone: "9835100112",
        file_name: "Aadhaar_Card_Print.pdf",
        file_type: "PDF",
        pages: 1,
        copies: 2,
        color_mode: "bw",
        sides: "single",
        base_amount: 4,
        discount_applied: 0,
        total_price: 4,
        status: "Pending Approval",
        payment_status: "Paid",
        payment_method: "UPI",
        upi_id: "smartprint.demo48@ybl",
        upi_mode: "random",
        utr: "435610293847",
        retention_seconds: 3600,
        expires_at: new Date(Date.now() + 52 * 60000).toISOString(),
        doc_erased: false,
        erased_at: null,
        file_data: null,
        created_at: new Date(Date.now() - 8 * 60000).toISOString()
      },
      {
        id: "MOONYMANISH-103",
        customer_name: "Priya Verma",
        customer_phone: "9431002211",
        file_name: "College_Notes_Ch4.pdf",
        file_type: "PDF",
        pages: 12,
        copies: 2,
        color_mode: "bw",
        sides: "double",
        base_amount: 48,
        discount_applied: 7,
        total_price: 41,
        status: "Printed",
        payment_status: "Paid",
        payment_method: "UPI",
        upi_id: "7979785383@yapl",
        upi_mode: "shop",
        utr: "435618442910",
        retention_seconds: 1800,
        expires_at: new Date(Date.now() - 5 * 60000).toISOString(),
        doc_erased: true,
        erased_at: new Date(Date.now() - 5 * 60000).toISOString(),
        file_data: null,
        created_at: new Date(Date.now() - 35 * 60000).toISOString()
      }
    ];

    function loadJSON(key, fallback) {
      try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
      catch { return fallback; }
    }
    function saveJSON(key, val) {
      try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
    }

    const state = {
      lang: loadJSON(STORE_KEYS.lang, "hi"),
      settings: { ...DEFAULT_SETTINGS, ...loadJSON(STORE_KEYS.settings, {}) },
      jobs: loadJSON(STORE_KEYS.jobs, SEED_JOBS),
      myTokens: loadJSON(STORE_KEYS.myTokens, ["MOONYMANISH-102"]),
      tab: "upload",
      isAdmin: false,
      showLogin: false,
      loginPin: "",
      // Upload form state
      file: null,
      fileName: "",
      fileType: "",
      filePreview: null,
      customerName: "",
      customerPhone: "",
      pages: 1,
      copies: 1,
      colorMode: "bw",
      sides: "single",
      retentionSeconds: 3600,
      trackInput: "",
      trackedJobId: null,
      bigQr: false,
      // Pre-print UPI state
      selectedUpi: "",
      upiMode: "random", // "random" | "shop" | "custom"
      customUpiInput: "",
      showCustomUpi: false,
      showPayModal: false,
      payMethod: "upi", // "upi" | "cash"
      utrInput: "",
      // Receipt modal
      receiptJobId: null,
      receiptThermal: false,
      tokenPrintJobId: null,
      // Admin Pre-Print Preview & Verification modal
      previewJobId: null,
      previewRotate: 0,
      previewZoom: false,
      previewRejectReason: "",
      previewChecks: { readable: false, settings: false, payment: false },
      // Printer auto-detect & driver hub
      printerScanState: "pdf_fallback", // "scanning" | "ready" | "pdf_fallback"
      detectedPrinters: [],
      localAgentOnline: false,
      activePrinterName: "Microsoft Print to PDF",
      activePrinterMode: "pdf", // "physical" | "pdf"
      driverSearch: "",
      // Admin filter
      queueFilter: "all"
    };

    function t(key) {
      return (I18N[state.lang] && I18N[state.lang][key]) || I18N.en[key] || key;
    }

    function generateRandomUpi(avoid) {
      const pool = (state.settings.upiPool && state.settings.upiPool.length)
        ? state.settings.upiPool.filter(x => x && x.includes("@"))
        : DEFAULT_UPI_POOL;
      const shouldCreateFresh = Math.random() < 0.45 || pool.length === 0;
      if (!shouldCreateFresh) {
        const candidates = pool.filter(x => x !== avoid);
        if (candidates.length > 0) return candidates[Math.floor(Math.random() * candidates.length)];
        return pool[Math.floor(Math.random() * pool.length)];
      }
      const prefixes = ["smartprint", "quickcopy", "xeroxpay", "docprint", "fastprint", "printdemo", "moonyprint"];
      const handles = ["ybl", "okaxis", "okicici", "paytm", "okhdfcbank", "ibl", "axl"];
      const p = prefixes[Math.floor(Math.random() * prefixes.length)];
      const h = handles[Math.floor(Math.random() * handles.length)];
      const n = Math.floor(1000 + Math.random() * 9000);
      return `${p}.demo${n}@${h}`;
    }

    function generateDemoUtr() {
      return "4" + String(Math.floor(10000000000 + Math.random() * 89999999999));
    }

    // Initialize default active UPI
    if (!state.selectedUpi) {
      state.selectedUpi = state.settings.enableRandomUpi ? generateRandomUpi() : state.settings.upiId;
      state.upiMode = state.settings.enableRandomUpi ? "random" : "shop";
    }


    const RETENTION_OPTIONS = [
      { sec: 30, labelKey: "ret30s" },
      { sec: 300, labelKey: "ret5m" },
      { sec: 900, labelKey: "ret15m" },
      { sec: 1800, labelKey: "ret30m" },
      { sec: 3600, labelKey: "ret1h" },
      { sec: 21600, labelKey: "ret6h" },
      { sec: 86400, labelKey: "ret24h" }
    ];

    function formatRemaining(ms) {
      if (ms <= 0) return "00:00";
      const totalSec = Math.ceil(ms / 1000);
      const h = Math.floor(totalSec / 3600);
      const m = Math.floor((totalSec % 3600) / 60);
      const s = totalSec % 60;
      const pad = n => String(n).padStart(2, "0");
      return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
    }


    // In-memory Blob URL store for instant PDF/image preview (revoked on auto-erase!)
    const LIVE_FILES = new Map();
    function getJobPreviewSrc(job) {
      if (!job || job.doc_erased) return null;
      const live = LIVE_FILES.get(job.id);
      if (live && live.url) return { url: live.url, type: job.file_type || (live.mime === "application/pdf" ? "PDF" : "IMAGE"), mime: live.mime };
      if (job.file_data) {
        const isPdf = String(job.file_data).startsWith("data:application/pdf") || job.file_type === "PDF";
        return { url: job.file_data, type: isPdf ? "PDF" : "IMAGE", mime: isPdf ? "application/pdf" : (job.file_mime || "image/png") };
      }
      return null;
    }
    function openAdminPreview(jobId) {
      state.previewJobId = jobId;
      state.previewRotate = 0;
      state.previewZoom = false;
      state.previewRejectReason = "";
      state.previewChecks = { readable: false, settings: false, payment: false };
      render();
    }
    function approveVerifiedJob(jobId) {
      const j = state.jobs.find(x => x.id === jobId);
      if (!j || j.doc_erased) return;
      j.status = j.payment_status === "Paid" ? "Printed & Paid" : "Printed";
      j.verified_before_print = true;
      j.reject_reason = null;
      j.reviewed_at = new Date().toISOString();
      state.previewJobId = null;
      saveAll(); render();
      showToast(`${t("jobVerifiedToast")} (#${j.id})`, "success");
    }
    function rejectJobFromPreview(jobId, reason) {
      const j = state.jobs.find(x => x.id === jobId);
      if (!j) return;
      j.status = "Rejected";
      j.reject_reason = String(reason || "").trim() || t("reasonWrongFile");
      j.reviewed_at = new Date().toISOString();
      state.previewJobId = null;
      state.previewRejectReason = "";
      saveAll(); render();
      showToast(`${t("jobRejectedToast")} (#${j.id})`, "error");
    }

    function printTarget(target) {
      if (typeof document === "undefined" || !document.body) return;
      document.body.dataset.printTarget = target;
      const cleanup = () => {
        try { delete document.body.dataset.printTarget; } catch {}
        if (typeof window !== "undefined") window.removeEventListener("afterprint", cleanup);
      };
      if (typeof window !== "undefined") {
        window.addEventListener("afterprint", cleanup);
        setTimeout(() => { if (typeof window.print === "function") window.print(); }, 60);
        setTimeout(cleanup, 4000);
      }
    }
    function printTokenSlip(jobId) {
      state.tokenPrintJobId = jobId;
      render();
      printTarget("token");
    }
    function printShopPoster() {
      printTarget("poster");
    }

    function dataUrlToBlob(dataUrl, fallbackMime) {
      const parts = String(dataUrl).split(",");
      if (parts.length < 2) return null;
      const mimeMatch = parts[0].match(/:(.*?);/);
      const mime = mimeMatch ? mimeMatch[1] : (fallbackMime || "application/octet-stream");
      const bin = atob(parts[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    }

    async function getJobFileObject(job) {
      const prev = getJobPreviewSrc(job);
      if (!prev) return null;
      try {
        let blob = null;
        if (String(prev.url).startsWith("data:")) {
          blob = dataUrlToBlob(prev.url, prev.mime);
        } else if (typeof fetch === "function") {
          const res = await fetch(prev.url);
          blob = await res.blob();
        }
        if (!blob) return null;
        const mime = blob.type || prev.mime || (prev.type === "PDF" ? "application/pdf" : "image/png");
        const safeName = (job.file_name && !job.doc_erased) ? job.file_name : `print-${job.id}.${prev.type === "PDF" ? "pdf" : "png"}`;
        if (typeof File === "function") return new File([blob], safeName, { type: mime });
        return blob;
      } catch {
        return null;
      }
    }

    function downloadJobFile(job) {
      const prev = getJobPreviewSrc(job);
      if (!prev) { showToast(t("noLiveFileToast"), "info"); printTokenSlip(job.id); return; }
      const a = document.createElement("a");
      a.href = prev.url;
      a.download = (job.file_name && !job.doc_erased) ? job.file_name : `print-${job.id}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      showToast(t("mobilePrintFallbackToast"), "success");
    }

    async function mobilePrintJob(job) {
      if (!job) return;
      const prev = getJobPreviewSrc(job);
      if (!prev) {
        showToast(t("noLiveFileToast"), "info");
        printTokenSlip(job.id);
        return;
      }
      // 1. Try native mobile Web Share Sheet with actual File (Android Print / AirPrint / HP Smart / Epson / Canon)
      try {
        const fileObj = await getJobFileObject(job);
        if (fileObj && navigator && typeof navigator.share === "function" && (!navigator.canShare || navigator.canShare({ files: [fileObj] }))) {
          await navigator.share({
            files: [fileObj],
            title: `${state.settings.shopName} — #${job.id}`,
            text: `${job.file_name} (${job.pages}p × ${job.copies}c • ${job.color_mode.toUpperCase()} • ${job.sides})`
          });
          showToast(t("mobilePrintSharedToast"), "success");
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
      // 2. Fallback for images: in-page print (no blocked popups on iOS/Android!)
      if (prev.type === "IMAGE") {
        state.tokenPrintJobId = job.id;
        render();
        printTarget("file");
        return;
      }
      // 3. Fallback for PDFs: download so mobile user can open & tap Print
      downloadJobFile(job);
    }

    async function shareJobSlip(job) {
      if (!job) return;
      const lines = [
        `${state.settings.shopName} — Print Token`,
        `Token: #${job.id}`,
        `Customer: ${job.customer_name}`,
        `File: ${job.file_name}`,
        `Specs: ${job.pages}p × ${job.copies}c • ${job.color_mode.toUpperCase()} • ${job.sides}`,
        `Total: ₹${job.total_price} (${job.payment_status} • ${job.payment_method})`,
        job.upi_id ? `UPI: ${job.upi_id}` : "",
        job.utr ? `UTR: ${job.utr}` : ""
      ].filter(Boolean).join("\n");
      try {
        if (navigator && typeof navigator.share === "function") {
          await navigator.share({ title: `Print Token #${job.id}`, text: lines });
          showToast(t("mobilePrintSharedToast"), "success");
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return;
      }
      copyText(lines);
    }

    function printQueueReport() {
      printTarget("report");
    }

    function printJobInBrowser(job) {
      const prev = getJobPreviewSrc(job);
      if (!prev) { printTokenSlip(job.id); return; }
      const w = window.open("", "_blank", "width=900,height=700");
      if (!w) { window.open(prev.url, "_blank"); return; }
      const escTitle = String(job.id || "Print").replace(/[<>"]/g, "");
      if (prev.type === "IMAGE") {
        w.document.write(`<!DOCTYPE html><html><head><title>Print #${escTitle}</title></head><body style="margin:0;display:flex;justify-content:center;align-items:center;min-height:100vh;"><img src="${prev.url}" style="max-width:100%;max-height:100vh;object-fit:contain;" onload="window.focus();window.print();" /></body></html>`);
      } else {
        w.document.write(`<!DOCTYPE html><html><head><title>Print #${escTitle}</title></head><body style="margin:0;"><iframe src="${prev.url}" style="border:0;width:100vw;height:100vh;" onload="setTimeout(()=>{try{this.contentWindow.focus();this.contentWindow.print();}catch(e){}},350);"></iframe></body></html>`);
      }
      w.document.close();
    }

    function eraseJobDocFields(job, nowIso) {
      const live = LIVE_FILES.get(job.id);
      if (live && live.url && typeof URL !== "undefined" && URL.revokeObjectURL) {
        try { URL.revokeObjectURL(live.url); } catch {}
      }
      LIVE_FILES.delete(job.id);
      job.doc_erased = true;
      job.erased_at = nowIso;
      job.file_data = null;
      job.file_name = t("docErasedName");
    }

    function purgeExpiredDocuments(silent = false) {
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      let changed = false;
      const erasedIds = [];
      const kept = [];
      for (const job of state.jobs) {
        if (!job.expires_at) { kept.push(job); continue; }
        const expMs = new Date(job.expires_at).getTime();
        if (now >= expMs) {
          if (state.settings.eraseFullRowOnExpire && !job.doc_erased) {
            erasedIds.push(job.id);
            changed = true;
            continue;
          }
          if (!job.doc_erased) {
            eraseJobDocFields(job, nowIso);
            erasedIds.push(job.id);
            changed = true;
          }
        }
        kept.push(job);
      }
      if (changed) {
        state.jobs = kept;
        if (state.trackedJobId && !state.jobs.some(j => j.id === state.trackedJobId)) state.trackedJobId = null;
        saveAll();
        if (!silent && erasedIds.length) showToast(`${t("docErasedToast")} (#${erasedIds[0]})`, "info");
        render();
      }
      return erasedIds;
    }

    function eraseJobNow(jobId) {
      const job = state.jobs.find(j => j.id === jobId);
      if (!job) return;
      eraseJobDocFields(job, new Date().toISOString());
      saveAll(); render();
      showToast(`${t("docDeletedEarly")} (#${job.id})`, "success");
    }

    function tickCountdowns() {
      const erased = purgeExpiredDocuments(false);
      if (erased.length) return;
      const now = Date.now();
      document.querySelectorAll("[data-countdown]").forEach(el => {
        const exp = Number(el.dataset.exp || 0);
        if (exp) el.textContent = formatRemaining(Math.max(0, exp - now));
      });
      document.querySelectorAll("[data-countdown-bar]").forEach(el => {
        const exp = Number(el.dataset.exp || 0);
        const total = Math.max(1000, Number(el.dataset.total || 1000));
        el.style.width = `${Math.max(0, Math.min(100, ((exp - now) / total) * 100)).toFixed(1)}%`;
      });
    }

    function calcPrice() {
      const pages = Math.max(1, Number(state.pages) || 1);
      const copies = Math.max(1, Number(state.copies) || 1);
      const totalSheets = pages * copies;
      const rate = state.colorMode === "color" ? Number(state.settings.colorRate || 10) : Number(state.settings.bwRate || 2);
      const base = totalSheets * rate;
      let pct = 0;
      const reasons = [];
      if (state.settings.bulkEnabled) {
        if (totalSheets >= 20) { pct += 10; reasons.push("Bulk 10%"); }
        if (state.sides === "double") { pct += 5; reasons.push("Duplex 5%"); }
      }
      pct = Math.min(50, pct);
      const discount = Math.round(base * pct / 100);
      const total = Math.max(1, base - discount);
      return { pages, copies, totalSheets, rate, base, discount, total, reasons };
    }

    function makeUpiUrl(upiId, amount, note) {
      return `upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(state.settings.shopName || "Moony Manish Shop")}&am=${encodeURIComponent(amount)}&cu=INR&tn=${encodeURIComponent(note || "PrintOrder")}`;
    }

    function esc(s) {
      return String(s == null ? "" : s)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
    }

    function formatOptionBtn(text) {
      const str = String(text || "").trim();
      const m = str.match(/^(.*?)\s*(\([^()]+\))\s*$/);
      if (m && m[1]) {
        return `<span>${esc(m[1])}</span><small class="opt-sub">${esc(m[2])}</small>`;
      }
      return `<span>${esc(str)}</span>`;
    }

    function showToast(msg, type = "info") {
      const root = document.getElementById("toast-root");
      if (!root) return;
      const el = document.createElement("div");
      el.className = `toast ${type === "success" ? "success" : type === "error" ? "error" : ""}`;
      el.textContent = msg;
      root.appendChild(el);
      setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity 0.25s"; setTimeout(() => el.remove(), 260); }, 3400);
    }

    function copyText(txt) {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(txt).then(() => showToast(t("copied"), "success")).catch(() => showToast(txt, "info"));
      } else {
        const ta = document.createElement("textarea");
        ta.value = txt; document.body.appendChild(ta); ta.select();
        try { document.execCommand("copy"); showToast(t("copied"), "success"); } catch {}
        ta.remove();
      }
    }

    function saveAll() {
      saveJSON(STORE_KEYS.lang, state.lang);
      saveJSON(STORE_KEYS.settings, state.settings);
      saveJSON(STORE_KEYS.jobs, state.jobs);
      saveJSON(STORE_KEYS.myTokens, state.myTokens);
    }

    // Best-effort client-side PDF page count
    async function detectPdfPages(file) {
      try {
        const buf = await file.arrayBuffer();
        const txt = new TextDecoder("latin1").decode(buf);
        const matches = txt.match(/\/Type\s*\/Page[^s]/g);
        if (matches && matches.length > 0) return Math.min(500, matches.length);
        const cntMatch = txt.match(/\/Count\s+(\d+)/);
        if (cntMatch) return Math.max(1, Math.min(500, parseInt(cntMatch[1], 10)));
      } catch {}
      return 1;
    }

    // =========================================================================
    // 4. ACTIONS
    // =========================================================================
    function setLang(code) {
      state.lang = code;
      document.documentElement.lang = code === "hinglish" ? "en" : code;
      saveJSON(STORE_KEYS.lang, code);
      render();
    }

    function shuffleUpi() {
      state.selectedUpi = generateRandomUpi(state.selectedUpi);
      state.upiMode = "random";
      state.showCustomUpi = false;
      render();
      showToast(`UPI: ${state.selectedUpi}`, "info");
    }

    function useShopUpi() {
      state.selectedUpi = state.settings.upiId || "7979785383@yapl";
      state.upiMode = "shop";
      state.showCustomUpi = false;
      render();
    }

    function applyCustomUpi() {
      const val = state.customUpiInput.trim();
      if (!/^[a-zA-Z0-9._-]{2,64}@[a-zA-Z]{2,32}$/.test(val)) {
        showToast(t("invalidUpiErr"), "error");
        return;
      }
      state.selectedUpi = val;
      state.upiMode = "custom";
      state.showCustomUpi = false;
      render();
      showToast(`UPI: ${val}`, "success");
    }

    async function handleFileSelect(file) {
      if (!file) return;
      const ext = (file.name || "").split(".").pop().toLowerCase();
      const mime = (file.type || "").toLowerCase();
      const allowed = ["pdf", "jpg", "jpeg", "png", "webp", "heic", "heif", "bmp"];
      if (mime !== "application/pdf" && !mime.startsWith("image/") && !allowed.includes(ext)) {
        showToast(t("fileTypeErr"), "error");
        return;
      }
      if (file.size > 25 * 1024 * 1024) {
        showToast(t("fileSizeErr"), "error");
        return;
      }
      state.file = file;
      state.fileName = file.name;
      if (mime === "application/pdf" || ext === "pdf") {
        state.fileType = "PDF";
        state.filePreview = null;
        state.pages = await detectPdfPages(file);
        render();
      } else {
        state.fileType = "IMAGE";
        state.pages = 1;
        const fr = new FileReader();
        fr.onload = e => { state.filePreview = e.target.result; render(); };
        fr.readAsDataURL(file);
      }
    }

    function openPrePrintPayment() {
      if (!state.fileName) {
        showToast(t("uploadFirstErr"), "error");
        return;
      }
      // Fresh random UPI automatically if enabled & currently unset
      if (!state.selectedUpi) {
        state.selectedUpi = state.settings.enableRandomUpi ? generateRandomUpi() : state.settings.upiId;
        state.upiMode = state.settings.enableRandomUpi ? "random" : "shop";
      }
      state.payMethod = "upi";
      state.showPayModal = true;
      render();
    }

    function submitPrintOrder() {
      const p = calcPrice();
      state.settings.lastTokenNumber = Number(state.settings.lastTokenNumber || 103) + 1;
      const tokenId = `MOONYMANISH-${state.settings.lastTokenNumber}`;
      const isUpi = state.payMethod === "upi";
      const autoApproved = !state.settings.requirePreviewBeforePrint && isUpi && state.settings.autoApproveEnabled && state.colorMode === "bw" && p.totalSheets <= 10 && p.total <= 50;
      const newJob = {
        id: tokenId,
        customer_name: state.customerName.trim() || "Walk-in Customer",
        customer_phone: state.customerPhone.trim(),
        file_name: state.fileName,
        file_type: state.fileType || "PDF",
        pages: p.pages,
        copies: p.copies,
        color_mode: state.colorMode,
        sides: state.sides,
        base_amount: p.base,
        discount_applied: p.discount,
        total_price: p.total,
        status: autoApproved ? "Printing..." : "Pending Approval",
        payment_status: isUpi ? "Paid" : "Unpaid",
        payment_method: isUpi ? "UPI" : "Counter Cash",
        upi_id: isUpi ? state.selectedUpi : null,
        upi_mode: isUpi ? state.upiMode : null,
        utr: isUpi ? (state.utrInput.trim() || generateDemoUtr()) : null,
        retention_seconds: Number(state.retentionSeconds) || 3600,
        expires_at: new Date(Date.now() + (Number(state.retentionSeconds) || 3600) * 1000).toISOString(),
        doc_erased: false,
        erased_at: null,
        file_data: (state.filePreview && state.filePreview.length < 400000) ? state.filePreview : null,
        created_at: new Date().toISOString()
      };
      if (state.file && typeof URL !== "undefined" && URL.createObjectURL) {
        try {
          LIVE_FILES.set(tokenId, {
            url: URL.createObjectURL(state.file),
            mime: state.file.type || (newJob.file_type === "PDF" ? "application/pdf" : "image/png"),
            name: state.file.name,
            size: state.file.size
          });
        } catch {}
      }
      state.jobs.unshift(newJob);
      state.myTokens = [tokenId, ...state.myTokens.filter(x => x !== tokenId)].slice(0, 6);
      state.trackedJobId = tokenId;
      state.showPayModal = false;
      state.utrInput = "";
      state.file = null;
      state.fileName = "";
      state.filePreview = null;
      // Rotate random UPI for the next customer
      if (state.settings.enableRandomUpi) {
        state.selectedUpi = generateRandomUpi(state.selectedUpi);
        state.upiMode = "random";
      }
      saveAll();
      render();
      showToast(`${isUpi ? t("jobSubmittedPaid") : t("jobSubmittedCash")} #${tokenId}`, "success");
    }

    function trackToken(raw) {
      let q = String(raw || "").trim().replace(/^#/, "").toUpperCase();
      if (!q) return;
      if (/^\d+$/.test(q)) q = `MOONYMANISH-${q}`;
      const found = state.jobs.find(j => j.id.toUpperCase() === q);
      if (!found) { showToast(t("tokenNotFound"), "error"); return; }
      state.trackedJobId = found.id;
      state.trackInput = "";
      render();
    }

    function simulateIncomingJob() {
      const names = ["Rohan Das", "Sneha Gupta", "Vikash Yadav", "Neha Singh", "Ankit Sharma"];
      const files = ["Resume_Final.pdf", "PAN_Card.jpg", "Assignment_Unit3.pdf", "Bill_Scan.png", "Form_16.pdf"];
      state.settings.lastTokenNumber = Number(state.settings.lastTokenNumber || 103) + 1;
      const tokenId = `MOONYMANISH-${state.settings.lastTokenNumber}`;
      const pages = Math.floor(1 + Math.random() * 8);
      const copies = Math.floor(1 + Math.random() * 3);
      const color = Math.random() < 0.25 ? "color" : "bw";
      const rate = color === "color" ? state.settings.colorRate : state.settings.bwRate;
      const base = pages * copies * rate;
      const randUpi = generateRandomUpi();
      const job = {
        id: tokenId,
        customer_name: names[Math.floor(Math.random() * names.length)],
        customer_phone: "98" + Math.floor(10000000 + Math.random() * 89999999),
        file_name: files[Math.floor(Math.random() * files.length)],
        file_type: "PDF",
        pages, copies, color_mode: color, sides: Math.random() < 0.4 ? "double" : "single",
        base_amount: base, discount_applied: 0, total_price: base,
        status: "Pending Approval",
        payment_status: "Paid", payment_method: "UPI",
        upi_id: randUpi, upi_mode: "random", utr: generateDemoUtr(),
        retention_seconds: 900, expires_at: new Date(Date.now() + 900 * 1000).toISOString(), doc_erased: false, erased_at: null, file_data: null,
        created_at: new Date().toISOString()
      };
      state.jobs.unshift(job);
      saveAll();
      render();
      showToast(`#${tokenId} • ${job.file_name} (₹${job.total_price})`, "success");
    }

    function exportCsv() {
      const headers = ["Token", "Customer", "Phone", "File", "Pages", "Copies", "Mode", "Sides", "Total", "Status", "Payment", "Method", "UPI ID", "UTR", "Created"];
      const rows = state.jobs.map(j => [
        j.id, j.customer_name, j.customer_phone || "", j.file_name, j.pages, j.copies,
        j.color_mode, j.sides, j.total_price, j.status, j.payment_status, j.payment_method,
        j.upi_id || "", j.utr || "", j.created_at
      ].map(v => `"${String(v).replace(/"/g, '""')}"`).join(","));
      const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = "moony_print_jobs.csv"; a.click();
      URL.revokeObjectURL(url);
      showToast("CSV downloaded!", "success");
    }

    // =========================================================================
        // 5. SVG ICONS
    const icon = (path, sz = 16) =>
      `<svg width="${sz}" height="${sz}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
    const IC = {
      printer: s => icon('<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/><rect x="6" y="14" width="12" height="8" rx="1"/>', s),
      upload: s => icon('<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>', s),
      globe: s => icon('<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>', s),
      shuffle: s => icon('<path d="m18 14 4 4-4 4"/><path d="m18 2 4 4-4 4"/><path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22"/><path d="M2 6h1.972a4 4 0 0 1 3.6 2.2"/><path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45"/>', s),
      copy: s => icon('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>', s),
      check: s => icon('<polyline points="20 6 9 17 4 12"/>', s),
      qr: s => icon('<rect width="5" height="5" x="3" y="3" rx="1"/><rect width="5" height="5" x="16" y="3" rx="1"/><rect width="5" height="5" x="3" y="16" rx="1"/><path d="M21 16h-3a2 2 0 0 0-2 2v3"/><path d="M12 7v3a2 2 0 0 1-2 2H7"/><path d="M12 16v.01"/><path d="M16 12h1"/><path d="M12 21v-1"/>', s),
      lock: s => icon('<rect width="18" height="11" x="3" y="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>', s),
      x: s => icon('<path d="M18 6 6 18"/><path d="m6 6 12 12"/>', s),
      zap: s => icon('<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>', s),
      wallet: s => icon('<path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"/><path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"/>', s),
      file: s => icon('<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>', s),
      trash: s => icon('<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>', s),
      eye: s => icon('<path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>', s),
      receipt: s => icon('<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M14 8H8"/><path d="M16 12H8"/>', s)
    };

    const portalOrigin = () => (typeof window !== "undefined" && window.location && window.location.origin.startsWith("http"))
      ? (window.location.origin + window.location.pathname.replace(/index\.html$/, "")).replace(/\/$/, "")
      : "https://hilarious-dieffenbachia-2b4976.netlify.app";

    // BroadcastChannel for cross-tab live queue sync
    const syncChannel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("moony_manish_portal_sync_v2") : null;
    if (syncChannel) {
      syncChannel.onmessage = e => {
        if (e.data && e.data.type === "sync") {
          state.jobs = loadJSON(STORE_KEYS.jobs, state.jobs);
          state.settings = { ...DEFAULT_SETTINGS, ...loadJSON(STORE_KEYS.settings, state.settings) };
          render();
        }
      };
    }
    const _origSaveAll = saveAll;
    saveAll = function () {
      _origSaveAll();
      try { if (syncChannel) syncChannel.postMessage({ type: "sync" }); } catch {}
    };

    function badgeUpi(mode) {
      if (mode === "shop") return `<span class="badge badge-shop">${esc(t("badgeShop"))}</span>`;
      if (mode === "custom") return `<span class="badge badge-custom">${esc(t("badgeCustom"))}</span>`;
      return `<span class="badge badge-random">${esc(t("badgeRandom"))}</span>`;
    }


    const PRINTER_BRAND_DRIVERS = [
      { id: "ms-pdf", brand: "Microsoft Print to PDF", driver: "Built-in Windows PDF Fallback", type: "Built-in Fallback", models: "Windows 10 / 11 • Auto-Fallback Save as PDF", url: "https://learn.microsoft.com/en-us/windows-hardware/drivers/print/", isFallback: true },
      { id: "ms-ipp", brand: "Microsoft IPP Class Driver", driver: "Universal Driverless Wi-Fi / LAN", type: "Driverless IPP", models: "Mopria / AirPrint / Network IPP Printers", url: "https://learn.microsoft.com/en-us/windows-hardware/drivers/print/ipp-class-driver" },
      { id: "hp", brand: "HP", driver: "HP Universal Print Driver (UPD) / HP Smart", type: "Universal UPD", models: "LaserJet M1005, M404dn, Smart Tank 580, Neverstop", url: "https://support.hp.com/drivers" },
      { id: "canon", brand: "Canon", driver: "Canon UFR II / Generic Plus PCL6", type: "Universal PCL6", models: "LBP2900B, imageCLASS MF244dw, PIXMA G2010 / G3010", url: "https://www.canon.co.in/support" },
      { id: "epson", brand: "Epson", driver: "Epson Universal Print Driver", type: "Universal UPD", models: "EcoTank L3250, L3210, L8050, M2140, WorkForce", url: "https://www.epson.co.in/support" },
      { id: "brother", brand: "Brother", driver: "Brother Universal Printer Driver (PCL/PS)", type: "Universal UPD", models: "HL-L2321D, DCP-T426W, DCP-L2541DW, MFC Series", url: "https://support.brother.com/g/b/countrytop.aspx" },
      { id: "samsung", brand: "Samsung", driver: "Samsung Universal Print Driver V3 (HP)", type: "Universal V3", models: "Xpress M2020, M2835, ML-2161, ProXpress", url: "https://support.hp.com/drivers/printers" },
      { id: "ricoh", brand: "Ricoh", driver: "Ricoh PCL6 Universal Driver", type: "Universal PCL6", models: "SP 111, SP 210, Aficio MP, IM C Series", url: "https://support.ricoh.com/" },
      { id: "kyocera", brand: "Kyocera", driver: "Kyocera KX Universal Printer Driver", type: "Universal KX", models: "ECOSYS M2040dn, FS-1025MFP, TASKalfa", url: "https://www.kyoceradocumentsolutions.com/support_product/" },
      { id: "xerox", brand: "Xerox", driver: "Xerox Global Print Driver (GPD)", type: "Global UPD", models: "WorkCentre 3025, VersaLink, Phaser 3260", url: "https://www.support.xerox.com/" },
      { id: "pantum", brand: "Pantum", driver: "Pantum Universal Printer Driver", type: "Universal UPD", models: "P2500W, M6500NW, BP5100DN, BM5100", url: "https://global.pantum.com/support/download/driver/" },
      { id: "thermal", brand: "TVS / Rugtek / Xprinter", driver: "ESC/POS 58mm & 80mm Thermal Driver", type: "Thermal POS", models: "RP3160, RP3200, XP-58, RawBT (Android)", url: "https://www.tvs-e.in/downloads/" }
    ];

    async function detectPrinters(silent = false) {
      state.printerScanState = "scanning";
      if (!silent) render();
      const found = [];
      let agentOnline = false;
      // 1. Probe optional Local Shop Print Agent (Node/Windows helper) with fast timeout
      const agentBase = String(state.settings.localAgentUrl || "http://localhost:5000").replace(/\/$/, "");
      if (typeof fetch === "function") {
        try {
          const ctrl = typeof AbortController === "function" ? new AbortController() : null;
          const timer = ctrl ? setTimeout(() => ctrl.abort(), 1200) : null;
          const res = await fetch(`${agentBase}/api/printers`, ctrl ? { signal: ctrl.signal } : undefined);
          if (timer) clearTimeout(timer);
          if (res && res.ok) {
            const data = await res.json();
            const arr = Array.isArray(data) ? data : (data.printers || []);
            for (const p of arr) {
              const nm = typeof p === "string" ? p : (p.name || p.Name || "Printer");
              if (!/microsoft print to pdf|onenote|fax|xps/i.test(nm)) {
                found.push({ name: nm, source: "Local Agent", status: "Ready" });
              }
            }
            agentOnline = true;
          }
        } catch {}
      }
      // 2. Check already-paired WebUSB printer devices (classCode 7 = Printer)
      if (typeof navigator !== "undefined" && navigator.usb && typeof navigator.usb.getDevices === "function") {
        try {
          const devs = await navigator.usb.getDevices();
          for (const d of devs) {
            const label = [d.manufacturerName, d.productName].filter(Boolean).join(" ") || `USB Printer (${d.vendorId}:${d.productId})`;
            if (!found.some(x => x.name === label)) found.push({ name: label, source: "WebUSB", status: "Ready" });
          }
        } catch {}
      }
      state.detectedPrinters = found;
      state.localAgentOnline = agentOnline;
      if (found.length > 0) {
        state.printerScanState = "ready";
        state.activePrinterName = found[0].name;
        state.activePrinterMode = "physical";
        if (!silent) showToast(`${t("printerReadyLabel")}: ${found[0].name}`, "success");
      } else {
        state.printerScanState = "pdf_fallback";
        state.activePrinterName = "Microsoft Print to PDF";
        state.activePrinterMode = "pdf";
        if (!silent) showToast(t("printerFallbackLabel"), "info");
      }
      render();
      return { found, agentOnline };
    }

    async function scanUsbPrinter() {
      if (typeof navigator === "undefined" || !navigator.usb || typeof navigator.usb.requestDevice !== "function") {
        showToast(t("usbScanUnsupported"), "info");
        return;
      }
      try {
        const dev = await navigator.usb.requestDevice({ filters: [{ classCode: 7 }] });
        const label = [dev.manufacturerName, dev.productName].filter(Boolean).join(" ") || `USB Printer (${dev.vendorId}:${dev.productId})`;
        if (!state.detectedPrinters.some(x => x.name === label)) {
          state.detectedPrinters.unshift({ name: label, source: "WebUSB", status: "Ready" });
        }
        state.printerScanState = "ready";
        state.activePrinterName = label;
        state.activePrinterMode = "physical";
        render();
        showToast(`${t("usbPrinterAdded")} (${label})`, "success");
      } catch (err) {
        if (err && err.name === "NotFoundError") return;
        showToast(t("usbScanUnsupported"), "info");
      }
    }

    async function autoPrintWithFallback(job) {
      if (!job || job.doc_erased) return;
      const agentBase = String(state.settings.localAgentUrl || "http://localhost:5000").replace(/\/$/, "");
      // 1. Direct print via Local Shop Print Agent if connected with a physical printer
      if (state.localAgentOnline && state.activePrinterMode === "physical" && typeof fetch === "function") {
        try {
          const res = await fetch(`${agentBase}/api/print`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jobId: job.id, fileName: job.file_name, copies: job.copies, colorMode: job.color_mode, sides: job.sides, printer: state.activePrinterName })
          });
          if (res && res.ok) {
            approveVerifiedJob(job.id);
            showToast(t("autoPrintSentAgentToast"), "success");
            return { mode: "agent" };
          }
        } catch {}
      }
      // 2. Check whether a physical printer is active or if we should trigger Microsoft Print to PDF fallback
      const hasPhysical = state.activePrinterMode === "physical" && state.activePrinterName && !/microsoft print to pdf/i.test(state.activePrinterName);
      if (hasPhysical) {
        showToast(`${t("autoPrintStartedToast")} (${state.activePrinterName})`, "success");
        const prev = getJobPreviewSrc(job);
        if (prev) printJobInBrowser(job); else printTokenSlip(job.id);
        return { mode: "physical" };
      }
      // 3. Fallback: Microsoft Print to PDF / Save as PDF
      state.activePrinterName = "Microsoft Print to PDF";
      state.activePrinterMode = "pdf";
      state.printerScanState = "pdf_fallback";
      showToast(t("autoPrintFallbackToast"), "info");
      const prev = getJobPreviewSrc(job);
      if (prev) {
        if (prev.type === "IMAGE") {
          state.tokenPrintJobId = job.id;
          render();
          printTarget("file");
        } else {
          printJobInBrowser(job);
        }
      } else {
        printTokenSlip(job.id);
      }
      return { mode: "pdf_fallback" };
    }

    function renderHeader() {
      const pending = state.jobs.filter(j => j.status === "Pending Approval").length;
      const opts = LANGS.map(l => `<option value="${l.code}" ${state.lang === l.code ? "selected" : ""}>${l.native}</option>`).join("");
      const tabs = [
        { id: "upload", label: t("tabUpload"), ic: IC.upload(14) },
        { id: "queue", label: t("tabQueue"), ic: IC.qr(14), badge: pending, admin: true },
        { id: "printers", label: t("tabPrinters"), ic: IC.printer(14), admin: true },
        { id: "automation", label: t("tabAutomation"), ic: IC.zap(14), admin: true }
      ];
      return `
        <header class="site-header">
          <div class="header-inner">
            <div class="header-top">
              <div class="brand">
                <div class="brand-icon">${IC.printer(20)}</div>
                <div class="min-w-0">
                  <h1 class="truncate">${esc(state.settings.shopName)}</h1>
                  <p class="truncate">${esc(state.isAdmin ? t("subtitleAdmin") : t("subtitleCustomer"))}</p>
                </div>
              </div>
              <div class="header-actions">
                <label class="lang-select-wrap">
                  ${IC.globe(14)}
                  <select id="lang-select" aria-label="${esc(t("langLabel"))}">${opts}</select>
                </label>
                ${state.isAdmin
                  ? `<button id="btn-logout" class="btn-danger-ghost">${IC.lock(14)}<span>${esc(t("lock"))}</span></button>`
                  : `<button id="btn-login" class="btn-ghost">${IC.lock(14)}<span>${esc(t("adminLogin"))}</span></button>`}
              </div>
            </div>
            <div class="header-bottom">
              <div class="tab-strip">
                ${tabs.map(tb => {
                  if (tb.admin && !state.isAdmin) return "";
                  return `<button data-tab="${tb.id}" class="tab-btn ${state.tab === tb.id ? "active" : ""}">${tb.ic}<span>${esc(tb.label)}</span>${tb.badge ? `<span class="badge badge-unpaid tabular">${tb.badge}</span>` : ""}</button>`;
                }).join("")}
              </div>
              <div class="lang-pills">
                ${["en","hi","hinglish","te","kn","ta","ml"].map(c => LANGS.find(x => x.code === c)).filter(Boolean).map(l => `<button data-lang="${l.code}" class="pill-lang ${state.lang === l.code ? "active" : ""}">${l.native}</button>`).join("")}
              </div>
            </div>
          </div>
        </header>
      `;
    }

    function renderTracked(job) {
      const isPrinting = job.status === "Printing..." || job.status === "Printed" || job.status === "Printed & Paid";
      const isPrinted = job.status === "Printed" || job.status === "Printed & Paid";
      const isPaid = job.payment_status === "Paid";
      const stages = [
        { title: t("stUploaded"), done: true, active: false, sub: `${job.file_name} • #${job.id}` },
        { title: t("stQueue"), done: isPrinting || job.status === "Pending Approval", active: job.status === "Pending Approval", sub: job.status },
        { title: t("stPrinting"), done: isPrinted, active: job.status === "Printing...", sub: `${job.pages} × ${job.copies}` },
        { title: t("stPrinted"), done: isPrinted, active: false, sub: isPrinted ? t("statusReady") : "—" },
        { title: t("stPayment"), done: isPaid, active: isPrinted && !isPaid, sub: isPaid ? `${t("paid")} • ₹${job.total_price}${job.upi_id ? " • " + job.upi_id : ""}` : `${t("unpaid")} • ₹${job.total_price}` }
      ];
      return `
        <div class="card stack">
          <div style="text-align:center;" class="stack">
            <div style="width:52px;height:52px;border-radius:999px;background:var(--success);color:#fff;display:flex;align-items:center;justify-content:center;margin:0 auto;">${IC.check(26)}</div>
            <div><span class="badge badge-custom mono" style="padding:5px 12px;font-size:12px;">${esc(t("tokenLabel"))}: #${esc(job.id)}</span></div>
            <h2 style="margin:0;font-size:20px;font-weight:800;">${esc(job.status === "Rejected" ? t("rejectedBannerTitle") : isPrinted ? t("statusReady") : job.status === "Printing..." ? t("statusPrinting") : t("statusReceived"))}</h2>
            ${job.status === "Rejected" ? `<div class="rejected-box stack" style="gap:6px;text-align:left;"><strong>❌ ${esc(t("rejectedBannerTitle"))}</strong>${job.reject_reason ? `<div style="font-size:12px;">${esc(job.reject_reason)}</div>` : ""}<div><button type="button" id="btn-reupload" class="btn-primary btn-sm">${esc(t("reuploadBtn"))}</button></div></div>` : ""}
            <p class="muted" style="margin:0;">${esc(job.file_name)} • ${job.pages}${esc(t("pagesShort"))} × ${job.copies}${esc(t("copiesShort"))} • ${job.color_mode.toUpperCase()} • ₹${job.total_price}</p>
          </div>
          <div class="sub-box stack">
            <div class="row-between"><strong style="font-size:12px;text-transform:uppercase;">${esc(t("timelineTitle"))}</strong><button id="btn-refresh-track" class="btn-ghost btn-sm">↻ ${esc(t("refreshStatus"))}</button></div>
            ${stages.map((s, i) => `
              <div class="tl-item">
                <div class="tl-rail">
                  <div class="tl-dot ${s.done ? "done" : s.active ? "active" : ""}">${s.done ? "✓" : i + 1}</div>
                  ${i < stages.length - 1 ? `<div class="tl-line ${s.done ? "done" : ""}"></div>` : ""}
                </div>
                <div class="min-w-0">
                  <div style="font-size:12px;font-weight:700;">${esc(s.title)}</div>
                  <div class="muted truncate">${esc(s.sub)}</div>
                </div>
              </div>
            `).join("")}
          </div>
          ${(() => {
            const isErased = !!job.doc_erased;
            const expMs = job.expires_at ? new Date(job.expires_at).getTime() : 0;
            const totalMs = Math.max(1000, (Number(job.retention_seconds) || 3600) * 1000);
            const leftMs = Math.max(0, expMs - Date.now());
            const pct = expMs ? Math.max(0, Math.min(100, (leftMs / totalMs) * 100)) : 0;
            if (isErased) {
              return `<div class="privacy-box erased stack" style="gap:4px;font-size:12px;"><strong style="color:var(--success);">🔒 ${esc(t("docErasedTitle"))}</strong><span class="muted">${esc(t("docErasedSub"))}</span></div>`;
            }
            return `<div class="privacy-box stack" style="gap:8px;font-size:12px;">
              <div class="row-between"><strong>⏱ ${esc(t("autoEraseBadge"))}: <span class="mono tabular" style="color:var(--warning);" data-countdown="${esc(job.id)}" data-exp="${expMs}">${formatRemaining(leftMs)}</span></strong><button type="button" data-erase-now="${esc(job.id)}" class="btn-danger-ghost btn-sm">${esc(t("eraseNowBtn"))}</button></div>
              <div class="progress-track"><div class="progress-fill" data-countdown-bar="${esc(job.id)}" data-exp="${expMs}" data-total="${totalMs}" style="width:${pct.toFixed(1)}%"></div></div>
              <span class="muted">${esc(t("retentionHint"))}</span>
            </div>`;
          })()}
                    <div class="sub-box stack" style="gap:6px;font-size:12px;">
            <div class="row-between"><span class="muted">${esc(t("method"))}</span><strong>${esc(job.payment_method)} (${isPaid ? esc(t("paid")) : esc(t("unpaid"))})</strong></div>
            ${job.upi_id ? `<div class="row-between"><span class="muted">${esc(t("upiUsed"))}</span><strong class="mono">${esc(job.upi_id)}</strong></div>` : ""}
            ${job.utr ? `<div class="row-between"><span class="muted">${esc(t("utrRef"))}</span><span class="mono">${esc(job.utr)}</span></div>` : ""}
          </div>
          <div class="grid-2">
            <button data-open-receipt="${esc(job.id)}" class="btn-primary" style="padding:11px;">${IC.receipt(15)}<span>${esc(t("viewReceipt"))}</span></button>
            <button type="button" data-print-token="${esc(job.id)}" class="btn-ghost" style="padding:11px;">${IC.printer(14)}<span>${esc(t("printTokenBtn"))}</span></button>
            <button type="button" data-mobile-print="${esc(job.id)}" class="btn-success" style="padding:11px;">📱 ${esc(t("mobilePrintBtn"))}</button>
            <button type="button" data-share-slip="${esc(job.id)}" class="btn-ghost" style="padding:11px;">${esc(t("shareSlipBtn"))}</button>
            <button id="btn-new-upload" class="btn-ghost" style="padding:11px;grid-column:span 2;">${esc(t("newUpload"))}</button>
          </div>
        </div>
      `;
    }

    function renderUploadView() {
      const tracked = state.trackedJobId ? state.jobs.find(j => j.id === state.trackedJobId) : null;
      const p = calcPrice();
      const url = portalOrigin();
      return `
        <section class="narrow stack">
          <div class="card hero">
            <div>
              <div class="hero-eyebrow">${esc(t("welcome"))}</div>
              <h2>${esc(state.settings.shopName)}</h2>
              <p>${esc(t("heroSub"))}</p>
            </div>
            <div class="hero-icon">${IC.zap(24)}</div>
          </div>

          <div class="card stack" style="gap:10px;padding:14px;">
            <form id="track-form" class="row">
              <input id="track-input" class="input mono" value="${esc(state.trackInput)}" placeholder="${esc(t("trackPlaceholder"))}" />
              <button type="submit" class="btn-primary shrink-0">${esc(t("trackBtn"))}</button>
            </form>
            ${state.myTokens.length ? `<div class="row" style="flex-wrap:wrap;"><span class="muted" style="font-weight:700;">${esc(t("myTokens"))}</span>${state.myTokens.map(id => `<button data-track="${esc(id)}" class="btn-ghost btn-sm mono">#${esc(id.replace("MOONYMANISH-", ""))}</button>`).join("")}</div>` : ""}
          </div>

          ${tracked ? renderTracked(tracked) : `
            <div class="card qr-card ${state.bigQr ? "big" : ""}" style="padding:14px;">
              <div class="qr-wrap shrink-0">${QR.svg(url, state.bigQr ? 176 : 76)}</div>
              <div class="min-w-0 stack" style="flex:1;gap:6px;">
                <div class="row-between">
                  <strong style="font-size:13px;">${esc(t("qrTitle"))}</strong>
                  <button id="btn-toggle-qr" class="btn-ghost btn-sm">${esc(state.bigQr ? t("smallQr") : t("bigQr"))}</button>
                </div>
                <p class="muted" style="margin:0;">${esc(t("qrSub"))}</p>
                <div class="row">
                  <span class="mono muted truncate" style="background:var(--bg);border:1px solid var(--border);padding:4px 8px;border-radius:8px;max-width:210px;">${esc(url)}</span>
                  <button id="btn-copy-portal" class="btn-ghost btn-sm">${IC.copy(12)}<span>${esc(t("copy"))}</span></button>
                </div>
              </div>
            </div>

            <form id="upload-form" class="card stack">
              <input id="file-input" type="file" accept=".pdf,image/*" class="hidden" />
              <div id="dropzone" class="dropzone ${state.fileName ? "has-file" : ""}">
                ${state.fileName ? `
                  <div class="row-between">
                    <div class="row min-w-0">
                      ${state.filePreview
                        ? `<img src="${state.filePreview}" alt="preview" style="width:48px;height:48px;object-fit:cover;border-radius:10px;border:1px solid var(--border);" />`
                        : `<div class="dropzone-icon" style="margin:0;">${IC.file(22)}</div>`}
                      <div class="min-w-0">
                        <div class="truncate" style="font-size:13px;font-weight:800;">${esc(state.fileName)}</div>
                        <div class="muted">${esc(state.fileType)} • ${state.pages} ${esc(t("sheets"))}</div>
                      </div>
                    </div>
                    <button type="button" id="btn-remove-file" class="btn-danger-ghost btn-sm">${esc(t("removeFile"))}</button>
                  </div>
                ` : `
                  <div class="dropzone-icon">${IC.upload(22)}</div>
                  <div style="font-size:14px;font-weight:800;">${esc(t("dropTitle"))}</div>
                  <div class="muted" style="margin-top:4px;">${esc(t("dropSub"))}</div>
                `}
              </div>

              <div class="grid-2-sm stack">
                <div><label class="label">${esc(t("nameLabel"))}</label><input id="inp-name" class="input" value="${esc(state.customerName)}" placeholder="${esc(t("namePlaceholder"))}" /></div>
                <div><label class="label">${esc(t("phoneLabel"))}</label><input id="inp-phone" class="input" value="${esc(state.customerPhone)}" placeholder="${esc(t("phonePlaceholder"))}" /></div>
              </div>

              <div class="grid-2">
                <div>
                  <label class="label">${esc(t("pagesLabel"))}</label>
                  <div class="stepper"><button type="button" data-step="pages:-1">−</button><input id="inp-pages" type="number" min="1" max="500" value="${state.pages}" class="tabular" /><button type="button" data-step="pages:1">+</button></div>
                </div>
                <div>
                  <label class="label">${esc(t("copiesLabel"))}</label>
                  <div class="stepper"><button type="button" data-step="copies:-1">−</button><input id="inp-copies" type="number" min="1" max="200" value="${state.copies}" class="tabular" /><button type="button" data-step="copies:1">+</button></div>
                </div>
              </div>

              <div>
                <label class="label">${esc(t("colorLabel"))}</label>
                <div class="grid-2" style="align-items:stretch;">
                  <button type="button" data-color="bw" class="btn-option ${state.colorMode === "bw" ? "btn-primary" : "btn-ghost"}"><span>${esc(t("bwOption"))}</span><small class="opt-sub">₹${state.settings.bwRate} / ${esc(t("pagesShort"))}</small></button>
                  <button type="button" data-color="color" class="btn-option ${state.colorMode === "color" ? "btn-primary" : "btn-ghost"}"><span>${esc(t("colorOption"))}</span><small class="opt-sub">₹${state.settings.colorRate} / ${esc(t("pagesShort"))}</small></button>
                </div>
              </div>

              <div>
                <label class="label">${esc(t("sidesLabel"))}</label>
                <div class="grid-2" style="align-items:stretch;">
                  <button type="button" data-sides="single" class="btn-option ${state.sides === "single" ? "btn-primary" : "btn-ghost"}">${formatOptionBtn(t("singleSide"))}</button>
                  <button type="button" data-sides="double" class="btn-option ${state.sides === "double" ? "btn-primary" : "btn-ghost"}">${formatOptionBtn(t("doubleSide"))}</button>
                </div>
              </div>

              <div class="sub-box stack" style="gap:8px;">
                <div class="row-between"><label class="label" style="margin:0;">⏱ ${esc(t("retentionLabel"))}</label><strong class="mono" style="font-size:12px;color:var(--primary);">${esc(t((RETENTION_OPTIONS.find(r => r.sec === Number(state.retentionSeconds)) || RETENTION_OPTIONS[4]).labelKey))}</strong></div>
                <div class="ret-pills">
                  ${RETENTION_OPTIONS.map(opt => `<button type="button" data-retention="${opt.sec}" class="${Number(state.retentionSeconds) === opt.sec ? "btn-primary" : "btn-ghost"} btn-sm">${esc(t(opt.labelKey))}</button>`).join("")}
                </div>
                <p class="muted" style="margin:0;">${esc(t("retentionHint"))}</p>
              </div>

                            <div class="sub-box" style="font-size:12px;">
                <div class="row-between"><span class="muted">${esc(t("basePrice"))} (${p.totalSheets} × ₹${p.rate})</span><strong class="tabular">₹${p.base}</strong></div>
                ${p.discount > 0 ? `<div class="row-between" style="color:var(--success);font-weight:700;margin-top:4px;"><span>${esc(t("discount"))} (${p.reasons.join(" + ")})</span><span class="tabular">−₹${p.discount}</span></div>` : ""}
                <div class="price-total"><span>${esc(t("totalPayable"))}</span><span class="tabular">₹${p.total}</span></div>
              </div>

              <div class="sub-box stack" style="gap:8px;">
                <div class="row-between">
                  <span class="row" style="font-size:12px;font-weight:800;color:var(--success);">${IC.wallet(15)}<span style="color:var(--text);">${esc(t("prePrintUpiTitle"))}</span></span>
                  ${badgeUpi(state.upiMode)}
                </div>
                <p class="muted" style="margin:0;">${esc(t("prePrintUpiNote"))}</p>
                <div class="upi-chip">
                  <strong class="mono truncate" style="font-size:12px;">${esc(state.selectedUpi)}</strong>
                  <div class="row">
                    ${state.settings.enableRandomUpi ? `<button type="button" id="btn-inline-shuffle" class="btn-primary btn-sm">${IC.shuffle(12)}<span>${esc(t("randomUpiBtn"))}</span></button>` : ""}
                    <button type="button" id="btn-inline-shop" class="btn-ghost btn-sm">${esc(t("shopUpiBtn"))}</button>
                    <button type="button" id="btn-inline-copy" class="btn-ghost btn-sm">${esc(t("copy"))}</button>
                  </div>
                </div>
              </div>

              <button type="submit" class="btn-primary btn-lg">${IC.wallet(18)}<span>${esc(t("proceedBtn"))} • ₹${p.total}</span></button>
              <p class="muted" style="margin:0;text-align:center;">${esc(t("demoNotice"))}</p>
            </form>
          `}
        </section>
      `;
    }

    function renderPrePrintPayModal() {
      if (!state.showPayModal) return "";
      const p = calcPrice();
      const upiUrl = makeUpiUrl(state.selectedUpi, p.total, `Print-${state.fileName.slice(0, 16)}`);
      return `
        <div class="modal-backdrop">
          <div class="modal">
            <div class="modal-head">
              <div>
                <h3>${esc(t("payModalTitle"))}</h3>
                <p class="muted" style="margin:3px 0 0;">${esc(t("payModalSub"))}</p>
              </div>
              <button id="btn-close-pay" class="btn-ghost btn-sm">${IC.x(15)}</button>
            </div>
            <div class="modal-body">
              <div class="sub-box row-between">
                <div class="min-w-0">
                  <div class="truncate" style="font-size:13px;font-weight:800;">${esc(state.fileName)}</div>
                  <div class="muted">${p.pages}${esc(t("pagesShort"))} × ${p.copies}${esc(t("copiesShort"))} • ${state.colorMode.toUpperCase()}</div>
                </div>
                <strong class="tabular" style="font-size:18px;color:var(--success);">₹${p.total}</strong>
              </div>
              <div class="grid-2" style="align-items:stretch;">
                <button type="button" data-paymode="upi" class="btn-option ${state.payMethod === "upi" ? "btn-primary" : "btn-ghost"}">${formatOptionBtn(t("payModeUpi"))}</button>
                <button type="button" data-paymode="cash" class="btn-option ${state.payMethod === "cash" ? "btn-primary" : "btn-ghost"}">${formatOptionBtn(t("payModeCash"))}</button>
              </div>
              ${state.payMethod === "upi" ? `
                <div class="sub-box stack" style="align-items:center;">
                  <div class="qr-wrap">${QR.svg(upiUrl, 168)}</div>
                  <div class="muted">${esc(t("upiScanHint"))}</div>
                  <div class="upi-chip" style="width:100%;">
                    <div class="min-w-0"><div style="margin-bottom:2px;">${badgeUpi(state.upiMode)}</div><strong class="mono truncate" style="display:block;font-size:12px;">${esc(state.selectedUpi)}</strong></div>
                    <button type="button" id="btn-modal-copy" class="btn-ghost btn-sm">${esc(t("copy"))}</button>
                  </div>
                  <div class="row" style="flex-wrap:wrap;justify-content:center;">
                    ${state.settings.enableRandomUpi ? `<button type="button" id="btn-modal-shuffle" class="btn-primary btn-sm">${IC.shuffle(13)}<span>${esc(t("randomUpiBtn"))}</span></button>` : ""}
                    <button type="button" id="btn-modal-shop" class="btn-ghost btn-sm">${esc(t("shopUpiBtn"))}</button>
                    <button type="button" id="btn-modal-custom-toggle" class="btn-ghost btn-sm">${esc(t("customUpiBtn"))}</button>
                    <a href="${esc(upiUrl)}" class="btn-link btn-success btn-sm">${esc(t("openUpiApp"))}</a>
                  </div>
                  ${state.showCustomUpi ? `<div class="row" style="width:100%;"><input id="inp-custom-upi" class="input mono" value="${esc(state.customUpiInput)}" placeholder="${esc(t("customUpiPlaceholder"))}" /><button type="button" id="btn-apply-custom-upi" class="btn-primary btn-sm">${esc(t("apply"))}</button></div>` : ""}
                </div>
                <div>
                  <label class="label">${esc(t("utrLabel"))}</label>
                  <div class="row"><input id="inp-utr" class="input mono" value="${esc(state.utrInput)}" placeholder="${esc(t("utrPlaceholder"))}" /><button type="button" id="btn-auto-utr" class="btn-ghost shrink-0">${esc(t("autoUtrBtn"))}</button></div>
                </div>
                <button type="button" id="btn-confirm-submit" class="btn-success btn-lg">${IC.check(17)}<span>${esc(t("confirmPaidBtn"))} • ₹${p.total}</span></button>
              ` : `
                <div class="sub-box muted">${esc(t("cashInfo"))}</div>
                <button type="button" id="btn-confirm-submit" class="btn-primary btn-lg">${IC.printer(17)}<span>${esc(t("sendCashBtn"))} • ₹${p.total}</span></button>
              `}
            </div>
          </div>
        </div>
      `;
    }

    function renderPrintableSheets() {
      const origin = portalOrigin();
      const shopUpi = state.settings.upiId || "7979785383@yapl";
      const upiQrVal = `upi://pay?pa=${encodeURIComponent(shopUpi)}&pn=${encodeURIComponent(state.settings.shopName || "Moony Manish Shop")}&cu=INR`;
      const tokJob = state.jobs.find(j => j.id === (state.tokenPrintJobId || state.trackedJobId || state.receiptJobId));
      const pending = state.jobs.filter(j => j.status === "Pending Approval").length;
      const printed = state.jobs.filter(j => j.status === "Printed" || j.status === "Printed & Paid").length;
      const sheets = state.jobs.reduce((a, j) => a + (Number(j.pages) || 1) * (Number(j.copies) || 1), 0);
      const revenue = state.jobs.filter(j => j.payment_status === "Paid").reduce((a, j) => a + Number(j.total_price || 0), 0);
      return `
        <div id="printable-poster" class="print-only-sheet">
          <div class="poster-sheet">
            <div class="poster-banner">${esc(t("posterBanner"))}</div>
            <h1 style="font-size:28px;font-weight:800;margin:6px 0;">${esc(state.settings.shopName)}</h1>
            <p style="font-size:13px;color:#475569;margin:0 0 6px;">${esc(t("posterSub"))}</p>
            <p style="font-size:13px;font-weight:700;margin:0;">B&amp;W: ₹${state.settings.bwRate}/pg &bull; Color: ₹${state.settings.colorRate}/pg</p>
            <div class="poster-grid">
              <div class="poster-box">
                <strong style="font-size:12px;color:#1d4ed8;">${esc(t("posterScanUpload"))}</strong>
                ${QR.svg(origin, 175)}
                <span class="mono" style="font-size:11px;word-break:break-all;">${esc(origin)}</span>
              </div>
              <div class="poster-box upi">
                <strong style="font-size:12px;color:#047857;">${esc(t("posterScanUpi"))}</strong>
                ${QR.svg(upiQrVal, 175)}
                <span class="mono" style="font-size:12px;font-weight:700;">${esc(shopUpi)}</span>
              </div>
            </div>
            <div class="poster-steps">
              <div>${esc(t("posterStep1"))}</div><div>${esc(t("posterStep2"))}</div><div>${esc(t("posterStep3"))}</div>
            </div>
          </div>
        </div>
        ${tokJob ? `<div id="printable-token-slip" class="print-only-sheet">
          <div class="token-slip-sheet">
            <div style="font-size:15px;font-weight:800;">${esc(state.settings.shopName)}</div>
            <div style="font-size:11px;color:#475569;margin-bottom:8px;">${esc(t("tokenLabel"))}</div>
            <div class="mono" style="font-size:20px;font-weight:800;border:2px solid #0f172a;border-radius:10px;padding:6px;margin-bottom:10px;">#${esc(tokJob.id)}</div>
            <div style="font-size:12px;text-align:left;line-height:1.5;margin-bottom:10px;">
              <div><strong>${esc(tokJob.customer_name)}</strong></div>
              <div>${esc(tokJob.file_name)}</div>
              <div>${tokJob.pages}${esc(t("pagesShort"))} × ${tokJob.copies}${esc(t("copiesShort"))} • ${tokJob.color_mode.toUpperCase()} • ${tokJob.sides}</div>
              <div><strong>₹${tokJob.total_price} (${tokJob.payment_status})</strong></div>
              ${tokJob.upi_id ? `<div class="mono" style="font-size:11px;">${esc(tokJob.upi_id)}</div>` : ""}
            </div>
            <div style="display:flex;justify-content:center;margin:8px 0;">${QR.svg(origin + "/?token=" + encodeURIComponent(tokJob.id), 120)}</div>
            <div style="font-size:10px;color:#64748b;">${esc(new Date(tokJob.created_at).toLocaleString())}</div>
          </div>
        </div>` : ""}
        ${(() => {
          const prev = tokJob ? getJobPreviewSrc(tokJob) : null;
          if (!prev || prev.type !== "IMAGE") return "";
          return `<div id="printable-file-sheet" class="print-only-sheet"><img src="${prev.url}" alt="${esc(tokJob.file_name)}" /></div>`;
        })()}
        <div id="printable-report" class="print-only-sheet">
          <div class="report-sheet">
            <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #0f172a;padding-bottom:8px;">
              <h2 style="margin:0;font-size:20px;font-weight:800;">${esc(state.settings.shopName)} — ${esc(t("reportTitle"))}</h2>
              <div style="font-size:11px;color:#475569;">${esc(t("reportGenerated"))}: ${esc(new Date().toLocaleString())}</div>
            </div>
            <div class="report-kpis">
              <div class="report-kpi"><div style="font-size:11px;color:#475569;">${esc(t("pendingStat"))}</div><strong style="font-size:18px;">${pending}</strong></div>
              <div class="report-kpi"><div style="font-size:11px;color:#475569;">${esc(t("printedStat"))}</div><strong style="font-size:18px;">${printed}</strong></div>
              <div class="report-kpi"><div style="font-size:11px;color:#475569;">${esc(t("sheetsStat"))}</div><strong style="font-size:18px;">${sheets}</strong></div>
              <div class="report-kpi"><div style="font-size:11px;color:#475569;">${esc(t("revenueStat"))}</div><strong style="font-size:18px;">₹${revenue}</strong></div>
            </div>
            <table class="report-table">
              <thead><tr><th>Token</th><th>Customer</th><th>File</th><th>Specs</th><th>Status</th><th>Payment</th><th style="text-align:right;">Total</th></tr></thead>
              <tbody>${state.jobs.map(j => `<tr><td class="mono">#${esc(j.id)}</td><td>${esc(j.customer_name)}</td><td>${esc(j.file_name)}</td><td>${j.pages}×${j.copies} ${j.color_mode.toUpperCase()}</td><td>${esc(j.status)}</td><td>${esc(j.payment_status)} (${esc(j.payment_method)})</td><td style="text-align:right;font-weight:700;">₹${j.total_price}</td></tr>`).join("")}</tbody>
            </table>
          </div>
        </div>
      `;
    }

    function renderReceiptModal() {
      if (!state.receiptJobId) return "";
      const job = state.jobs.find(j => j.id === state.receiptJobId);
      if (!job) return "";
      const isPaid = job.payment_status === "Paid";
      const upiUrl = job.upi_id ? makeUpiUrl(job.upi_id, job.total_price, `Bill-${job.id}`) : "";
      return `
        <div class="modal-backdrop">
          <div style="max-width:520px;width:100%;" class="stack">
            <div class="row no-print" style="justify-content:flex-end;">
              <button type="button" id="btn-toggle-thermal" class="btn-ghost">${esc(state.receiptThermal ? t("standardBillBtn") : t("thermalBillBtn"))}</button>
              <button type="button" data-share-slip="${esc(job.id)}" class="btn-ghost">📱 ${esc(t("shareSlipBtn"))}</button>
              <button type="button" data-print-token="${esc(job.id)}" class="btn-ghost">${esc(t("printTokenBtn"))}</button>
              <button type="button" id="btn-print-receipt" class="btn-primary">${IC.printer(14)}<span>${esc(t("printBill"))}</span></button>
              <button id="btn-close-receipt" class="btn-ghost">${esc(t("close"))}</button>
            </div>
            <div id="printable-receipt" class="receipt-box ${state.receiptThermal ? "thermal" : ""}">
              <div class="receipt-head">
                <div><h3 style="margin:0;font-size:18px;font-weight:800;">${esc(state.settings.shopName)}</h3><div style="font-size:12px;opacity:.8;">${esc(t("receiptTitle"))}</div></div>
                <span class="badge" style="background:${isPaid ? "#10b981" : "#f59e0b"};color:#fff;padding:4px 10px;">${isPaid ? esc(t("paid")) : esc(t("unpaid"))}</span>
              </div>
              <div class="receipt-body">
                <div class="row-between" style="padding-bottom:10px;border-bottom:1px solid #e2e8f0;">
                  <div><div style="color:#64748b;">${esc(t("tokenLabel"))}</div><strong class="mono" style="font-size:14px;">#${esc(job.id)}</strong></div>
                  <div style="text-align:right;"><strong>${esc(job.customer_name)}</strong><div class="mono" style="color:#64748b;">${esc(new Date(job.created_at).toLocaleString())}</div></div>
                </div>
                <div class="stack" style="gap:6px;">
                  <div class="row-between"><span>${esc(job.file_name)}</span><strong>${job.pages}p × ${job.copies}c (${job.color_mode.toUpperCase()})</strong></div>
                  <div class="row-between"><span>${esc(t("basePrice"))}</span><span>₹${job.base_amount || job.total_price}</span></div>
                  ${job.discount_applied ? `<div class="row-between" style="color:#059669;font-weight:700;"><span>${esc(t("discount"))}</span><span>−₹${job.discount_applied}</span></div>` : ""}
                  <div class="price-total"><span>${esc(t("totalPayable"))}</span><span>₹${job.total_price}</span></div>
                </div>
                <div class="sub-box row-between" style="background:#f8fafc;">
                  <div class="stack" style="gap:3px;">
                    <strong>${esc(t("method"))}: ${esc(job.payment_method)}</strong>
                    ${job.upi_id ? `<span class="mono">${esc(t("upiUsed"))}: <strong>${esc(job.upi_id)}</strong></span>` : ""}
                    ${job.utr ? `<span class="mono" style="color:#475569;">${esc(t("utrRef"))}: ${esc(job.utr)}</span>` : ""}
                  </div>
                  ${upiUrl ? `<div class="qr-wrap">${QR.svg(upiUrl, 86)}</div>` : ""}
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }


    function renderPreviewModal() {
      if (!state.previewJobId) return "";
      const job = state.jobs.find(j => j.id === state.previewJobId);
      if (!job) return "";
      const prev = getJobPreviewSrc(job);
      const isPaid = job.payment_status === "Paid";
      const isErased = !!job.doc_erased;
      const expMs = job.expires_at ? new Date(job.expires_at).getTime() : 0;
      const reasons = ["reasonBlurry", "reasonWrongFile", "reasonMismatch", "reasonPayment"];
      return `
        <div class="modal-backdrop">
          <div class="modal modal-lg">
            <div class="modal-head">
              <div class="min-w-0">
                <div class="row" style="flex-wrap:wrap;gap:6px;">
                  <strong class="mono" style="color:var(--primary);font-size:12px;">#${esc(job.id)}</strong>
                  <h3>${esc(t("previewTitle"))}</h3>
                </div>
                <p class="muted truncate" style="margin:3px 0 0;">${esc(job.file_name)} • ${esc(job.customer_name)}${job.customer_phone ? " • " + esc(job.customer_phone) : ""}</p>
              </div>
              <button id="btn-close-preview" class="btn-ghost btn-sm">${IC.x(15)}</button>
            </div>
            <div class="modal-body">
              <div class="row-between">
                <div class="spec-chips">
                  <span class="spec-chip">${job.pages}${esc(t("pagesShort"))} × ${job.copies}${esc(t("copiesShort"))}</span>
                  <span class="spec-chip">${job.color_mode.toUpperCase()}</span>
                  <span class="spec-chip">${job.sides === "double" ? esc(t("doubleSide")) : esc(t("singleSide"))}</span>
                  <span class="badge ${isPaid ? "badge-paid" : "badge-unpaid"}">${isPaid ? esc(t("paid")) : esc(t("unpaid"))} • ₹${job.total_price}</span>
                  ${job.upi_id ? `<span class="spec-chip mono">${esc(job.upi_id)}</span>` : ""}
                  ${!isErased && expMs ? `<span class="spec-chip mono">⏱ <span data-countdown="${esc(job.id)}" data-exp="${expMs}">${formatRemaining(Math.max(0, expMs - Date.now()))}</span></span>` : ""}
                </div>
                ${prev && prev.type === "IMAGE" ? `<div class="row">
                  <button type="button" id="btn-prev-rotate" class="btn-ghost btn-sm">↻ ${esc(t("rotateBtn"))}</button>
                  <button type="button" id="btn-prev-zoom" class="btn-ghost btn-sm">${esc(state.previewZoom ? t("zoomFitBtn") : t("zoomInBtn"))}</button>
                </div>` : ""}
                ${prev && prev.type === "PDF" ? `<a href="${esc(prev.url)}" target="_blank" rel="noopener" class="btn-link btn-ghost btn-sm">${esc(t("openNewTabBtn"))} ↗</a>` : ""}
              </div>

              <div class="preview-stage">
                ${isErased ? `
                  <div style="text-align:center;padding:24px;" class="stack">
                    <strong style="color:var(--success);font-size:14px;">🔒 ${esc(t("docErasedTitle"))}</strong>
                    <span class="muted">${esc(t("docErasedSub"))}</span>
                  </div>
                ` : prev && prev.type === "IMAGE" ? `
                  <img src="${prev.url}" alt="${esc(job.file_name)}" class="${state.previewZoom ? "zoomed" : ""}" style="transform:rotate(${state.previewRotate}deg);" />
                ` : prev && prev.type === "PDF" ? `
                  <iframe src="${prev.url}" title="${esc(job.file_name)}"></iframe>
                ` : `
                  <div style="text-align:center;max-width:420px;padding:20px;" class="stack">
                    <div class="dropzone-icon" style="margin:0 auto;">${IC.file(22)}</div>
                    <strong style="font-size:14px;">${esc(job.file_name)}</strong>
                    <span class="muted">${esc(t("demoPreviewNote"))}</span>
                  </div>
                `}
              </div>

              <div class="checklist-box">
                <label class="check-row"><input type="checkbox" data-pcheck="readable" ${state.previewChecks.readable ? "checked" : ""} /><span>${esc(t("checkReadable"))}</span></label>
                <label class="check-row"><input type="checkbox" data-pcheck="settings" ${state.previewChecks.settings ? "checked" : ""} /><span>${esc(t("checkSettings"))}</span></label>
                <label class="check-row"><input type="checkbox" data-pcheck="payment" ${state.previewChecks.payment ? "checked" : ""} /><span>${esc(t("checkPayment"))}</span></label>
              </div>

              <div class="stack" style="gap:6px;">
                <label class="label" style="margin:0;">${esc(t("rejectReasonLabel"))}</label>
                <div class="ret-pills">
                  ${reasons.map(rk => `<button type="button" data-rej-chip="${esc(t(rk))}" class="btn-ghost btn-sm">${esc(t(rk))}</button>`).join("")}
                </div>
                <input id="inp-reject-reason" class="input" value="${esc(state.previewRejectReason)}" placeholder="${esc(t("rejectPlaceholder"))}" />
              </div>

              <div class="mobile-print-box">📱 ${esc(t("mobilePrintHint"))}</div>
              <div class="row-between" style="padding-top:10px;border-top:1px solid var(--border);">
                <button type="button" id="btn-prev-reject" class="btn-danger">✕ ${esc(t("rejectBtn"))}</button>
                <div class="row" style="flex-wrap:wrap;">
                  ${`<button type="button" id="btn-prev-autoprint-pdf" class="btn-ghost" style="border-color:var(--warning);color:#92400e;background:var(--warning-bg);">⚡ ${esc(t("autoPrintPdfBtn"))}</button>
                  <button type="button" id="btn-prev-mobile-print" class="btn-primary">📱 ${esc(t("mobilePrintBtn"))}</button>
                  ${prev ? `<button type="button" id="btn-prev-download" class="btn-ghost">⬇ ${esc(t("downloadFileBtn"))}</button>` : ""}
                  <button type="button" id="btn-prev-browser-print" class="btn-ghost">${esc(prev ? t("browserPrintBtn") : t("printTokenBtn"))}</button>`}
                  <button type="button" id="btn-prev-approve" ${isErased ? "disabled style='opacity:.45;cursor:not-allowed;'" : ""} class="btn-success">✓ ${esc(t("verifyPrintBtn"))}</button>
                </div>
              </div>
            </div>
          </div>
        </div>
      `;
    }

    function renderQueueView() {
      const pending = state.jobs.filter(j => j.status === "Pending Approval").length;
      const printed = state.jobs.filter(j => j.status === "Printed" || j.status === "Printed & Paid").length;
      const sheets = state.jobs.reduce((a, j) => a + (Number(j.pages) || 1) * (Number(j.copies) || 1), 0);
      const revenue = state.jobs.filter(j => j.payment_status === "Paid").reduce((a, j) => a + Number(j.total_price || 0), 0);
      const filtered = state.jobs.filter(j => {
        if (state.queueFilter === "pending") return j.status === "Pending Approval";
        if (state.queueFilter === "printing") return j.status === "Printing...";
        if (state.queueFilter === "printed") return j.status === "Printed" || j.status === "Printed & Paid";
        if (state.queueFilter === "rejected") return j.status === "Rejected";
        return true;
      });
      return `
        <section class="stack">
          <div class="grid-4">
            <div class="card"><div class="muted">${esc(t("pendingStat"))}</div><div class="kpi-val tabular" style="color:var(--warning);">${pending}</div></div>
            <div class="card"><div class="muted">${esc(t("printedStat"))}</div><div class="kpi-val tabular" style="color:var(--success);">${printed}</div></div>
            <div class="card"><div class="muted">${esc(t("sheetsStat"))}</div><div class="kpi-val tabular" style="color:var(--primary);">${sheets}</div></div>
            <div class="card"><div class="muted">${esc(t("revenueStat"))}</div><div class="kpi-val tabular" style="color:var(--success);">₹${revenue}</div></div>
          </div>
          <div class="admin-grid">
            <div class="card stack">
              <div class="row-between">
                <div class="row">${["all", "pending", "printing", "printed", "rejected"].map(f => `<button data-filter="${f}" class="tab-btn btn-sm ${state.queueFilter === f ? "active" : ""}">${esc(f === "rejected" ? t("filterRejected") : t(f))}</button>`).join("")}</div>
                <div class="row" style="flex-wrap:wrap;">
                  <button id="btn-sim-job" class="btn-primary btn-sm">${esc(t("simulateJob"))}</button>
                  <button id="btn-print-poster" class="btn-ghost btn-sm">${IC.printer(13)}<span>${esc(t("printPosterBtn"))}</span></button>
                  <button id="btn-print-report" class="btn-ghost btn-sm">${IC.printer(13)}<span>${esc(t("printReportBtn"))}</span></button>
                  <button id="btn-export-csv" class="btn-ghost btn-sm">${esc(t("exportCsv"))}</button>
                  <button id="btn-clear-done" class="btn-ghost btn-sm">${esc(t("clearDone"))}</button>
                </div>
              </div>
              ${filtered.length === 0 ? `<p class="muted" style="text-align:center;padding:28px 0;">${esc(t("noJobs"))}</p>` : filtered.map(j => {
                const isPaid = j.payment_status === "Paid", isPrinted = j.status === "Printed" || j.status === "Printed & Paid";
                return `
                  <div class="job-row">
                    <div class="min-w-0 stack" style="gap:4px;">
                      <div class="row" style="flex-wrap:wrap;">
                        <strong class="mono" style="color:var(--primary);font-size:12px;">#${esc(j.id)}</strong>
                        <span class="badge ${isPrinted ? "badge-paid" : "badge-pending"}">${esc(j.status === "Rejected" ? t("rejectedStatus") : j.status)}</span>
                        <span class="badge ${isPaid ? "badge-paid" : "badge-unpaid"}">${isPaid ? esc(t("paid")) : esc(t("unpaid"))} • ₹${j.total_price}</span>
                        ${j.doc_erased ? `<span class="badge badge-shop">🔒 ${esc(t("docErasedTitle"))}</span>` : j.expires_at ? `<span class="badge badge-pending mono">⏱ <span data-countdown="${esc(j.id)}" data-exp="${new Date(j.expires_at).getTime()}">${formatRemaining(Math.max(0, new Date(j.expires_at).getTime() - Date.now()))}</span></span>` : ""}
                      </div>
                      <div class="truncate" style="font-size:13px;font-weight:700;">${esc(j.file_name)} <span class="muted" style="font-weight:400;">— ${esc(j.customer_name)}</span></div>
                      <div class="muted">${j.pages}${esc(t("pagesShort"))} × ${j.copies}${esc(t("copiesShort"))} • ${j.color_mode.toUpperCase()} • ${j.sides}${j.upi_id ? ` • <span class="mono">${esc(j.upi_id)}</span>` : ""}</div>
                    </div>
                    <div class="row shrink-0" style="flex-wrap:wrap;">
                      <button data-preview-job="${esc(j.id)}" class="btn-ghost btn-sm" style="border-color:var(--primary);color:var(--primary);">${IC.eye(13)}<span>${esc(t("previewBtn"))}</span></button>
                      ${!isPrinted ? `<button data-print-job="${esc(j.id)}" class="btn-primary btn-sm">${esc(t("approvePrint"))}</button>` : ""}
                      ${!isPaid ? `<button data-pay-job="${esc(j.id)}" class="btn-success btn-sm">${esc(t("markPaid"))}</button>` : ""}
                      <button data-open-receipt="${esc(j.id)}" class="btn-ghost btn-sm">${IC.receipt(13)}</button>
                      <button data-del-job="${esc(j.id)}" class="btn-danger-ghost btn-sm">${IC.trash(13)}</button>
                    </div>
                  </div>
                `;
              }).join("")}
            </div>

            <form id="settings-form" class="card stack">
              <h3 style="margin:0;font-size:15px;font-weight:800;">${esc(t("settingsTitle"))}</h3>
              <div><label class="label">${esc(t("shopNameLabel"))}</label><input name="shopName" class="input" value="${esc(state.settings.shopName)}" /></div>
              <div><label class="label">${esc(t("defaultUpiLabel"))}</label><input name="upiId" class="input mono" value="${esc(state.settings.upiId)}" /></div>
              <div class="grid-2">
                <div><label class="label">${esc(t("bwRateLabel"))}</label><input name="bwRate" type="number" min="1" class="input tabular" value="${state.settings.bwRate}" /></div>
                <div><label class="label">${esc(t("colorRateLabel"))}</label><input name="colorRate" type="number" min="1" class="input tabular" value="${state.settings.colorRate}" /></div>
              </div>
              <label class="row" style="font-size:12px;font-weight:600;cursor:pointer;"><input name="enableRandomUpi" type="checkbox" ${state.settings.enableRandomUpi ? "checked" : ""} /><span>${esc(t("enableRandomUpi"))}</span></label>
              <label class="row" style="font-size:12px;font-weight:600;cursor:pointer;"><input name="eraseFullRowOnExpire" type="checkbox" ${state.settings.eraseFullRowOnExpire ? "checked" : ""} /><span>${esc(t("eraseFullRowLabel"))}</span></label>
              <label class="row" style="font-size:12px;font-weight:600;cursor:pointer;"><input name="requirePreviewBeforePrint" type="checkbox" ${state.settings.requirePreviewBeforePrint ? "checked" : ""} /><span>${esc(t("requirePreviewLabel"))}</span></label>
              <label class="row" style="font-size:12px;font-weight:600;cursor:pointer;"><input name="autoPrintFallbackPdf" type="checkbox" ${state.settings.autoPrintFallbackPdf ? "checked" : ""} /><span>${esc(t("autoPrintRuleLabel"))}</span></label>
              <div><label class="label">${esc(t("agentUrlLabel"))}</label><input name="localAgentUrl" class="input mono" value="${esc(state.settings.localAgentUrl || "http://localhost:5000")}" /></div>
              <div><label class="label">${esc(t("upiPoolLabel"))}</label><textarea name="upiPool" rows="4" class="textarea mono">${esc((state.settings.upiPool || []).join("\n"))}</textarea><div class="muted" style="margin-top:4px;">${esc(t("addPoolHint"))}</div></div>
              <button type="submit" class="btn-primary btn-lg">${esc(t("saveSettings"))}</button>
            </form>
          </div>
        </section>
      `;
    }

    function renderPrintersView() {
      const q = (state.driverSearch || "").trim().toLowerCase();
      const filtered = PRINTER_BRAND_DRIVERS.filter(b => !q || `${b.brand} ${b.driver} ${b.models} ${b.type}`.toLowerCase().includes(q));
      const isReady = state.activePrinterMode === "physical" && state.printerScanState === "ready";
      return `
        <section class="stack">
          <div class="row-between">
            <h2 style="margin:0;font-size:18px;font-weight:800;">${esc(t("printersTitle"))}</h2>
            <div class="row" style="flex-wrap:wrap;">
              <button type="button" id="btn-detect-printers" class="btn-primary">↻ ${esc(t("autoDetectBtn"))}</button>
              <button type="button" id="btn-scan-usb" class="btn-ghost">🔌 ${esc(t("scanUsbBtn"))}</button>
              <a href="./setup_printers_windows.ps1" download="setup_printers_windows.ps1" class="btn-link btn-ghost">⬇ ${esc(t("downloadPs1Btn"))}</a>
            </div>
          </div>

          <div class="printer-status-bar ${isReady ? "ready" : "pdf"}">
            <div class="stack" style="gap:3px;max-width:740px;">
              <strong style="font-size:13px;">${state.printerScanState === "scanning" ? "⏳ " + esc(t("printerScanningLabel")) : isReady ? "🟢 " + esc(t("printerReadyLabel")) + ": " + esc(state.activePrinterName) : "📄 " + esc(t("printerFallbackLabel"))}</strong>
              <span class="muted">${esc(t("browserLimitNote"))}</span>
            </div>
            <button type="button" id="btn-use-ms-pdf" class="btn-ghost btn-sm">${esc(t("fallbackActiveBtn"))}</button>
          </div>

          ${state.detectedPrinters.length ? `<div class="printer-grid">${state.detectedPrinters.map(p => `<div class="card row-between" style="padding:12px;"><div><strong style="display:block;font-size:13px;">${esc(p.name)}</strong><span class="muted">${esc(p.source)}</span></div><button type="button" data-select-printer="${esc(p.name)}" class="${state.activePrinterName === p.name ? "btn-success" : "btn-primary"} btn-sm">${esc(state.activePrinterName === p.name ? t("activePrinterBadge") : t("setActiveBtn"))}</button></div>`).join("")}</div>` : ""}

          <div class="card stack" style="gap:12px;">
            <div class="row-between">
              <div style="max-width:560px;">
                <h3 style="margin:0;font-size:15px;font-weight:800;">${esc(t("driverHubTitle"))}</h3>
                <p class="muted" style="margin:3px 0 0;">${esc(t("driverHubSub"))}</p>
              </div>
              <input id="inp-driver-search" class="input" style="max-width:290px;" value="${esc(state.driverSearch)}" placeholder="${esc(t("driverSearchPlaceholder"))}" />
            </div>
            <div class="driver-grid">
              ${filtered.map(b => {
                const isAct = (b.isFallback && state.activePrinterMode === "pdf") || state.activePrinterName === b.brand;
                return `<div class="driver-card ${isAct ? "active" : ""}">
                  <div class="row-between"><strong style="font-size:14px;">${esc(b.brand)}</strong><span class="badge ${b.isFallback ? "badge-unpaid" : "badge-pending"}">${esc(b.type)}</span></div>
                  <div style="font-size:12px;font-weight:700;">${esc(b.driver)}</div>
                  <div class="muted">${esc(b.models)}</div>
                  <div class="row" style="margin-top:auto;padding-top:4px;flex-wrap:wrap;">
                    <button type="button" data-select-brand="${esc(b.brand)}" data-is-fb="${b.isFallback ? "1" : "0"}" class="${isAct ? "btn-success" : "btn-ghost"} btn-sm">${esc(isAct ? t("activePrinterBadge") : t("setActiveBtn"))}</button>
                    <a href="${esc(b.url)}" target="_blank" rel="noopener" class="btn-link btn-primary btn-sm">${esc(t("officialDriverBtn"))} ↗</a>
                  </div>
                </div>`;
              }).join("")}
            </div>
          </div>

          <div class="card stack" style="gap:10px;">
            <h3 style="margin:0;font-size:15px;font-weight:800;">📱 ${esc(t("mobilePrintGuideTitle"))}</h3>
            <div class="grid-2-sm stack">
              <div class="sub-box stack" style="gap:4px;"><strong>${esc(t("mobilePrintAndroid"))}</strong><span class="muted">${esc(t("mobilePrintAndroidDesc"))}</span></div>
              <div class="sub-box stack" style="gap:4px;"><strong>${esc(t("mobilePrintIos"))}</strong><span class="muted">${esc(t("mobilePrintIosDesc"))}</span></div>
            </div>
          </div>
        </section>
      `;
    }

    function renderAutomationView() {
      const rules = [
        { key: "bulkEnabled", title: t("bulkRule"), desc: t("bulkRuleDesc") },
        { key: "autoApproveEnabled", title: t("autoApproveRule"), desc: t("autoApproveDesc") },
        { key: "chimeEnabled", title: t("chimeRule"), desc: t("chimeRuleDesc") }
      ];
      return `<section class="narrow stack"><h2 style="margin:0;font-size:18px;font-weight:800;">${esc(t("autoTitle"))}</h2>${rules.map(r => `<div class="card row-between"><div><strong>${esc(r.title)}</strong><div class="muted">${esc(r.desc)}</div></div><button data-toggle-rule="${r.key}" class="${state.settings[r.key] ? "btn-success" : "btn-ghost"}">${state.settings[r.key] ? esc(t("enabled")) : esc(t("disabled"))}</button></div>`).join("")}</section>`;
    }

    function renderLoginModal() {
      if (!state.showLogin) return "";
      return `
        <div class="modal-backdrop">
          <div class="modal" style="max-width:360px;">
            <div class="modal-head">
              <div><h3>${esc(t("adminLoginTitle"))}</h3><p class="muted" style="margin:3px 0 0;">${esc(t("adminLoginSub"))}</p></div>
              <button id="btn-close-login" class="btn-ghost btn-sm">${IC.x(15)}</button>
            </div>
            <form id="login-form" class="modal-body">
              <input id="inp-pin" type="password" autofocus placeholder="PIN" class="input mono" />
              <div class="muted">${esc(t("adminPinHint"))}</div>
              <button type="submit" class="btn-primary btn-lg">${esc(t("unlockBtn"))}</button>
            </form>
          </div>
        </div>
      `;
    }

    function render() {
      document.title = `${state.settings.shopName} — Smart Print Portal`;
      const app = document.getElementById("app");
      let body = renderUploadView();
      if (state.tab === "queue" && state.isAdmin) body = renderQueueView();
      else if (state.tab === "printers" && state.isAdmin) body = renderPrintersView();
      else if (state.tab === "automation" && state.isAdmin) body = renderAutomationView();
      app.innerHTML = `${renderHeader()}<main class="main">${body}</main>${renderPrePrintPayModal()}${renderPreviewModal()}${renderReceiptModal()}${renderLoginModal()}${renderPrintableSheets()}`;
      bindEvents();
    }

    function bindEvents() {
      const $ = id => document.getElementById(id);
      if ($("lang-select")) $("lang-select").onchange = e => setLang(e.target.value);
      document.querySelectorAll("[data-lang]").forEach(b => b.onclick = () => setLang(b.dataset.lang));
      document.querySelectorAll("[data-tab]").forEach(b => b.onclick = () => { state.tab = b.dataset.tab; render(); });
      if ($("btn-login")) $("btn-login").onclick = () => { state.showLogin = true; render(); };
      if ($("btn-logout")) $("btn-logout").onclick = () => { state.isAdmin = false; state.tab = "upload"; render(); };
      if ($("btn-close-login")) $("btn-close-login").onclick = () => { state.showLogin = false; render(); };
      if ($("login-form")) $("login-form").onsubmit = e => {
        e.preventDefault();
        if (($("inp-pin").value || "").trim() === String(state.settings.adminPin || "7151")) {
          state.isAdmin = true; state.showLogin = false; state.tab = "queue"; render(); showToast("Admin unlocked!", "success");
        } else showToast(t("wrongPin"), "error");
      };
      if ($("track-form")) $("track-form").onsubmit = e => { e.preventDefault(); trackToken($("track-input").value); };
      document.querySelectorAll("[data-track]").forEach(b => b.onclick = () => trackToken(b.dataset.track));
      if ($("btn-refresh-track")) $("btn-refresh-track").onclick = () => { render(); showToast("Synced!", "info"); };
      if ($("btn-new-upload")) $("btn-new-upload").onclick = () => { state.trackedJobId = null; render(); };
      if ($("btn-toggle-qr")) $("btn-toggle-qr").onclick = () => { state.bigQr = !state.bigQr; render(); };
      if ($("btn-copy-portal")) $("btn-copy-portal").onclick = () => copyText(portalOrigin());
      const dz = $("dropzone"), fi = $("file-input");
      if (dz && fi) {
        dz.onclick = e => { if (e.target.closest("#btn-remove-file")) return; fi.click(); };
        dz.ondragover = e => e.preventDefault();
        dz.ondrop = e => { e.preventDefault(); if (e.dataTransfer.files[0]) handleFileSelect(e.dataTransfer.files[0]); };
        fi.onchange = e => { if (e.target.files[0]) handleFileSelect(e.target.files[0]); };
      }
      if ($("btn-remove-file")) $("btn-remove-file").onclick = e => { e.stopPropagation(); state.file = null; state.fileName = ""; state.filePreview = null; state.pages = 1; render(); };
      if ($("inp-name")) $("inp-name").oninput = e => state.customerName = e.target.value;
      if ($("inp-phone")) $("inp-phone").oninput = e => state.customerPhone = e.target.value;
      if ($("inp-pages")) $("inp-pages").onchange = e => { state.pages = Math.max(1, Number(e.target.value) || 1); render(); };
      if ($("inp-copies")) $("inp-copies").onchange = e => { state.copies = Math.max(1, Number(e.target.value) || 1); render(); };
      document.querySelectorAll("[data-step]").forEach(b => b.onclick = () => { const [k, d] = b.dataset.step.split(":"); state[k] = Math.max(1, Number(state[k] || 1) + Number(d)); render(); });
      document.querySelectorAll("[data-color]").forEach(b => b.onclick = () => { state.colorMode = b.dataset.color; render(); });
      document.querySelectorAll("[data-sides]").forEach(b => b.onclick = () => { state.sides = b.dataset.sides; render(); });
      document.querySelectorAll("[data-retention]").forEach(b => b.onclick = () => { state.retentionSeconds = Number(b.dataset.retention); render(); });
      document.querySelectorAll("[data-erase-now]").forEach(b => b.onclick = () => eraseJobNow(b.dataset.eraseNow));
      if ($("btn-inline-shuffle")) $("btn-inline-shuffle").onclick = shuffleUpi;
      if ($("btn-inline-shop")) $("btn-inline-shop").onclick = useShopUpi;
      if ($("btn-inline-copy")) $("btn-inline-copy").onclick = () => copyText(state.selectedUpi);
      if ($("upload-form")) $("upload-form").onsubmit = e => { e.preventDefault(); openPrePrintPayment(); };
      if ($("btn-close-pay")) $("btn-close-pay").onclick = () => { state.showPayModal = false; render(); };
      document.querySelectorAll("[data-paymode]").forEach(b => b.onclick = () => { state.payMethod = b.dataset.paymode; render(); });
      if ($("btn-modal-shuffle")) $("btn-modal-shuffle").onclick = shuffleUpi;
      if ($("btn-modal-shop")) $("btn-modal-shop").onclick = useShopUpi;
      if ($("btn-modal-copy")) $("btn-modal-copy").onclick = () => copyText(state.selectedUpi);
      if ($("btn-modal-custom-toggle")) $("btn-modal-custom-toggle").onclick = () => { state.showCustomUpi = !state.showCustomUpi; state.customUpiInput = state.upiMode === "custom" ? state.selectedUpi : ""; render(); };
      if ($("inp-custom-upi")) $("inp-custom-upi").oninput = e => state.customUpiInput = e.target.value;
      if ($("btn-apply-custom-upi")) $("btn-apply-custom-upi").onclick = applyCustomUpi;
      if ($("inp-utr")) $("inp-utr").oninput = e => state.utrInput = e.target.value;
      if ($("btn-auto-utr")) $("btn-auto-utr").onclick = () => { state.utrInput = generateDemoUtr(); render(); };
      if ($("btn-confirm-submit")) $("btn-confirm-submit").onclick = submitPrintOrder;
      document.querySelectorAll("[data-open-receipt]").forEach(b => b.onclick = () => { state.receiptJobId = b.dataset.openReceipt; render(); });
      if ($("btn-close-receipt")) $("btn-close-receipt").onclick = () => { state.receiptJobId = null; render(); };
      document.querySelectorAll("[data-filter]").forEach(b => b.onclick = () => { state.queueFilter = b.dataset.filter; render(); });
      if ($("btn-sim-job")) $("btn-sim-job").onclick = simulateIncomingJob;
      if ($("btn-export-csv")) $("btn-export-csv").onclick = exportCsv;
      if ($("btn-print-poster")) $("btn-print-poster").onclick = printShopPoster;
      if ($("btn-print-report")) $("btn-print-report").onclick = printQueueReport;
      if ($("btn-print-receipt")) $("btn-print-receipt").onclick = () => printTarget("receipt");
      if ($("btn-toggle-thermal")) $("btn-toggle-thermal").onclick = () => { state.receiptThermal = !state.receiptThermal; render(); };
      document.querySelectorAll("[data-print-token]").forEach(b => b.onclick = () => printTokenSlip(b.dataset.printToken));
      document.querySelectorAll("[data-mobile-print]").forEach(b => b.onclick = () => {
        const j = state.jobs.find(x => x.id === b.dataset.mobilePrint);
        if (j) mobilePrintJob(j);
      });
      document.querySelectorAll("[data-share-slip]").forEach(b => b.onclick = () => {
        const j = state.jobs.find(x => x.id === b.dataset.shareSlip);
        if (j) shareJobSlip(j);
      });
      if ($("btn-prev-mobile-print")) $("btn-prev-mobile-print").onclick = () => {
        const j = state.jobs.find(x => x.id === state.previewJobId);
        if (j) mobilePrintJob(j);
      };
      if ($("btn-prev-download")) $("btn-prev-download").onclick = () => {
        const j = state.jobs.find(x => x.id === state.previewJobId);
        if (j) downloadJobFile(j);
      };
      if ($("btn-clear-done")) $("btn-clear-done").onclick = () => { state.jobs = state.jobs.filter(j => j.status !== "Printed" && j.status !== "Printed & Paid"); saveAll(); render(); };
      document.querySelectorAll("[data-preview-job]").forEach(b => b.onclick = () => openAdminPreview(b.dataset.previewJob));
      document.querySelectorAll("[data-print-job]").forEach(b => b.onclick = () => {
        const j = state.jobs.find(x => x.id === b.dataset.printJob);
        if (!j) return;
        if (state.settings.requirePreviewBeforePrint && !j.verified_before_print) {
          openAdminPreview(j.id);
          return;
        }
        approveVerifiedJob(j.id);
      });
      if ($("btn-reupload")) $("btn-reupload").onclick = () => { state.trackedJobId = null; render(); };
      if ($("btn-close-preview")) $("btn-close-preview").onclick = () => { state.previewJobId = null; render(); };
      if ($("btn-prev-rotate")) $("btn-prev-rotate").onclick = () => { state.previewRotate = (state.previewRotate + 90) % 360; render(); };
      if ($("btn-prev-zoom")) $("btn-prev-zoom").onclick = () => { state.previewZoom = !state.previewZoom; render(); };
      document.querySelectorAll("[data-pcheck]").forEach(c => c.onchange = () => { state.previewChecks[c.dataset.pcheck] = c.checked; });
      document.querySelectorAll("[data-rej-chip]").forEach(b => b.onclick = () => { state.previewRejectReason = b.dataset.rejChip; render(); });
      if ($("inp-reject-reason")) $("inp-reject-reason").oninput = e => state.previewRejectReason = e.target.value;
      if ($("btn-prev-reject")) $("btn-prev-reject").onclick = () => rejectJobFromPreview(state.previewJobId, state.previewRejectReason);
      if ($("btn-prev-approve")) $("btn-prev-approve").onclick = () => {
        const j = state.jobs.find(x => x.id === state.previewJobId);
        approveVerifiedJob(state.previewJobId);
        if (j && state.settings.autoPrintFallbackPdf) autoPrintWithFallback(j);
      };
      if ($("btn-prev-autoprint-pdf")) $("btn-prev-autoprint-pdf").onclick = () => {
        const j = state.jobs.find(x => x.id === state.previewJobId);
        if (j) autoPrintWithFallback(j);
      };
      if ($("btn-detect-printers")) $("btn-detect-printers").onclick = () => detectPrinters(false);
      if ($("btn-scan-usb")) $("btn-scan-usb").onclick = scanUsbPrinter;
      if ($("btn-use-ms-pdf")) $("btn-use-ms-pdf").onclick = () => {
        state.activePrinterName = "Microsoft Print to PDF";
        state.activePrinterMode = "pdf";
        state.printerScanState = "pdf_fallback";
        render();
        showToast(t("printerFallbackLabel"), "info");
      };
      if ($("inp-driver-search")) $("inp-driver-search").oninput = e => {
        state.driverSearch = e.target.value;
        const pos = e.target.selectionStart;
        render();
        const el = $("inp-driver-search");
        if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch {} }
      };
      document.querySelectorAll("[data-select-printer]").forEach(b => b.onclick = () => {
        state.activePrinterName = b.dataset.selectPrinter;
        state.activePrinterMode = "physical";
        state.printerScanState = "ready";
        render();
        showToast(`${t("printerReadyLabel")}: ${b.dataset.selectPrinter}`, "success");
      });
      document.querySelectorAll("[data-select-brand]").forEach(b => b.onclick = () => {
        const isFb = b.dataset.isFb === "1";
        state.activePrinterName = isFb ? "Microsoft Print to PDF" : b.dataset.selectBrand;
        state.activePrinterMode = isFb ? "pdf" : "physical";
        state.printerScanState = isFb ? "pdf_fallback" : "ready";
        render();
        showToast(isFb ? t("printerFallbackLabel") : `${t("printerReadyLabel")}: ${b.dataset.selectBrand}`, isFb ? "info" : "success");
      });
      if ($("btn-prev-browser-print")) $("btn-prev-browser-print").onclick = () => {
        const j = state.jobs.find(x => x.id === state.previewJobId);
        if (j) printJobInBrowser(j);
      };
      document.querySelectorAll("[data-pay-job]").forEach(b => b.onclick = () => { const j = state.jobs.find(x => x.id === b.dataset.payJob); if (j) { j.payment_status = "Paid"; if (j.status === "Printed") j.status = "Printed & Paid"; saveAll(); render(); showToast(`#${j.id} Paid!`, "success"); } });
      document.querySelectorAll("[data-del-job]").forEach(b => b.onclick = () => { state.jobs = state.jobs.filter(x => x.id !== b.dataset.delJob); saveAll(); render(); });
      if ($("settings-form")) $("settings-form").onsubmit = e => {
        e.preventDefault();
        const fd = new FormData(e.target);
        state.settings.shopName = String(fd.get("shopName") || "").trim() || "Moony Manish Shop";
        state.settings.upiId = String(fd.get("upiId") || "").trim() || "7979785383@yapl";
        state.settings.bwRate = Math.max(1, Number(fd.get("bwRate")) || 2);
        state.settings.colorRate = Math.max(1, Number(fd.get("colorRate")) || 10);
        state.settings.enableRandomUpi = Boolean(fd.get("enableRandomUpi"));
        state.settings.eraseFullRowOnExpire = Boolean(fd.get("eraseFullRowOnExpire"));
        state.settings.requirePreviewBeforePrint = Boolean(fd.get("requirePreviewBeforePrint"));
        state.settings.autoPrintFallbackPdf = Boolean(fd.get("autoPrintFallbackPdf"));
        state.settings.localAgentUrl = String(fd.get("localAgentUrl") || "http://localhost:5000").trim();
        const pool = String(fd.get("upiPool") || "").split(/\r?\n/).map(s => s.trim()).filter(s => s.includes("@"));
        state.settings.upiPool = pool.length ? pool : [...DEFAULT_UPI_POOL];
        if (!state.settings.enableRandomUpi) { state.selectedUpi = state.settings.upiId; state.upiMode = "shop"; }
        saveAll(); render(); showToast(t("settingsSaved"), "success");
      };
      document.querySelectorAll("[data-toggle-rule]").forEach(b => b.onclick = () => { const k = b.dataset.toggleRule; state.settings[k] = !state.settings[k]; saveAll(); render(); });
    }

    purgeExpiredDocuments(true);
    render();
    setInterval(tickCountdowns, 1000);
