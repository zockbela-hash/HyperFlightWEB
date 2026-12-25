# HyperFlightWEB

Facettiertes Low-Poly-3D-Luftkampfspiel (Three.js + Electron + WebSocket VS-Server).

## Features
- **3D Low-Poly Grafik:** Triangulierter Ozean mit Sonnenreflexion, prozedurale 5-Zonen-Inseln mit Palmen & Berggipfeln, detaillierte Jets, Zerstörer, Bunker, SAM-Batterien sowie beide Super-Bosse (**GOLIATH** & **TITAN** inkl. 3D-Atompilz).
- **6DoF-Flugphysik & Spezialmanöver:** Loopings, Rückenflug, Ausweichrolle (`2x A/D`), Kvochur’s Bell / Dauer-Drift (`2x S` + halten), `180°`-Wende (`2x W`), Zwillings-Laser, manuelle Zielerfassung (`T`), Zielsuchraketen (`B`), Flares (`G`).
- **4 Steuerungsmodi:** Maus + Tastatur, Nur Tastatur, Touch (Mobile/iPad mit frei verschieb- & skalierbarem Cockpit-Layout) sowie **Controller / Steam Deck** (native HTML5 Gamepad API).
- **Control-Einstellungsmenü (`SETUP`):** Remapping für Tastatur & Controller, Empfindlichkeit, Totzone, Y-Invertierung und Live-Touch-Layout-Editor.
- **Fotomodus (`P`):** Zeitstopp, 360°-Kamera (Tasten / Mausziehen / 1-Finger-Touch), Zoom (`E`/`Q` / Mausrad / 2-Finger-Pinch / Buttons), HUD ein/aus (`H`), PNG-Screenshot.
- **Roguelite & Modularer 3D-Kampfjet (v2.0.0):** 10 Slots × 3 Bauteil-Versionen (= 30 einzigartige 3D-Module mit eigenen Icons & Mechaniken), Minecraft-ähnliche XP-Orbs mit Verschmelzung, Level-Up-Auswahl mit XP-Sparen & Duplikat-Upgrade-Sets (Rot / Blau / Grün), Blaupausen-Werkstatt im Pausenmenü, zufällige 3D-Schwachstellen (`Super-HUD-Cockpit`), `Time-Booster` Zeitstopp, `Warp-Booster` Wurmlöcher, `Ant-missiles` Anti-Overkill-Schwarm, `Davy-Cone`, `Bomber-Body`, `Gunship`, Stratosphären-Flug ohne Höhenlimit (`Starship-thruster`) und umschaltbare Sekundärwaffen.
- **Integrierter VS-Modus (1v1 bis 4v4):** Ein-Port-HTTP+WebSocket-Server (`3847`) direkt in der Desktop-App + **QR-Code**, bei jedem Start neuer **Beitrittscode** (`HF-XXXXX-XXXXX-XXXXX`), direkte `IP:Port`-Verbindung, Adapter-Auswahl & automatische LAN-Suche. Frei konfigurierbare 10-Slot-Loadouts + unendliche VS-Werkstatt (mit optionalem Host-Werkstatt-Limit), FFA/Teams, Spielerlimit, Kill-/Zeitlimit (inkl. **Unbegrenzt**), Respawn-Zeit, KI-Gegner & Insel-SAMs.

## Nutzung auf dem Steam Deck (Linux)
1. `HyperFlightWEB-2.0.0.AppImage` herunterladen (aus GitHub Releases oder Google Drive `HyperflightWEB`).
2. Ausführbar machen (`Eigenschaften → Berechtigungen → Als Programm ausführbar machen` oder `chmod +x HyperFlightWEB-2.0.0.AppImage`).
3. In Steam als **Steam-fremdes Spiel hinzufügen**, im **Gaming Mode** das Controller-Layout auf **„Gamepad“** stellen und starten.

## Lokal entwickeln & bauen
```bash
npm install
npm run dev          # Web-Version im Browser
npm run electron     # Desktop-App lokal starten
npm run dist:linux   # Linux AppImage (Steam Deck)
npm run dist:win     # Windows Installer & Portable EXE
npm run server       # Eigenständiger VS-Server (node server/vsServer.js)
```

> Hinweis: Über **Actions → Build HyperFlightWEB Desktop Apps** in GitHub lassen sich sowohl **Linux `.AppImage`** als auch **Windows `.exe`** automatisch bauen.
