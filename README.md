
# Competitive Monitoring Dashboard

A lightweight, browser-based dashboard for monitoring competitors, adding real-time updates, auto-classifying changes, and visualizing activity through charts.  
This tool allows teams to track competitor movements such as product releases, pricing updates, and marketing campaigns — all stored locally in the browser.

---

##  Features

### **🔹 Add Competitors**
- Add competitor name and website
- Competitors automatically appear in the update dropdown
- Saved using `localStorage`

### **🔹 Add Updates**
- Select a competitor and submit an update
- Automatic category classification:
  - Pricing Change
  - Product Release
  - Marketing Campaign
  - General Update
- Updates include timestamps

### **🔹 Real-Time Activity Feed**
- Displays update text, competitor, category, and time
- Color-coded categories for easy scanning

### **🔹 Live Statistics Chart**
- Bar chart shows the number of updates per competitor
- Automatically refreshes when new updates are added
- Uses Chart.js

### **🔹 Browser Persistence**
- All data (competitors, updates, stats) is stored in the browser
- Automatically loads on page refresh

---

