Seep King Online

A) Same Wi-Fi test (Android phone): install Termux, then
   pkg install nodejs unzip
   termux-setup-storage
   unzip ~/storage/downloads/seep-king-online.zip -d seep && cd seep
   node server.js
   You open http://localhost:3000 ; friends open http://YOUR-PHONE-IP:3000 (phone's Wi-Fi or hotspot IP).

B) Internet: upload these files to a GitHub repository, then on render.com create a
   "Web Service" from it. Build command: (leave empty or "npm install"). Start command: npm start.

Rooms live in memory: a server restart ends running games.
