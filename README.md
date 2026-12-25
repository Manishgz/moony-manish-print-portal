# Moony Manish Shop — Smart Print Portal (11 Languages + Pre-Print Random UPI + Auto-Erase Timer)

Upgraded standalone version of `https://hilarious-dieffenbachia-2b4976.netlify.app` with:

## Features
1. **11 Languages (including ALL 4 South Indian Languages)**
   - **English**, **हिन्दी (Hindi)**, **Hinglish**, **भोजपुरी (Bhojpuri)**, **বাংলা (Bengali)**, **मराठी (Marathi)**, **ગુજરાતી (Gujarati)**
   - **South Indian Languages:** **తెలుగు (Telugu)**, **ಕನ್ನಡ (Kannada)**, **தமிழ் (Tamil)**, **മലയാളം (Malayalam)**
   - Header dropdown + scrollable quick language pills + Google Fonts for all regional scripts
   - All **154 UI keys** translated and saved in `localStorage`

2. **Customer-Selectable Document Auto-Erase Timer**
   - Customers choose how long their uploaded document stays on the site: **30s (Test)**, **5 min**, **15 min**, **30 min**, **1 hour** *(default)*, **6 hours**, or **24 hours**
   - Live countdown timer and progress bar appear on the tracking card and inside the Admin Queue
   - As soon as the timer reaches `00:00`, the app automatically wipes the stored document data and replaces the filename with `[Document Erased]` (plus an Admin Settings toggle to delete the entire job card from the queue on expiry)
   - Customers also get an **Erase Document Now** button on their tracking card to delete early anytime

3. **Random UPI ID & Pre-Print Payment Step**
   - Inline **Pre-Print Payment UPI** preview with **Random UPI** shuffle, **Shop UPI**, and **Copy**
   - **Pre-Print Payment Modal** opens before sending to the print queue: scannable offline ISO/IEC 18004 SVG QR code (`upi://pay?...`), Random / Shop / Custom UPI selector, optional UTR / Demo UTR, and Counter Cash option
   - Admin Settings (`PIN: 7151`) lets you configure your real Shop UPI ID, Random Demo UPI toggle, Random UPI pool, and auto-erase full-row deletion toggle

## Deploy to Netlify
Drag and drop this `moony-manish-print-portal` folder onto Netlify → **Deploys → Deploy manually** (no build step required).
