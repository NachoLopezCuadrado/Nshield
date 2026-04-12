<p align="center">
  <img src="src/assets/logo.png" alt="N Shield" width="180" />
</p>

<h1 align="center">N Shield</h1>

<p align="center">
  <strong>🛡️ Security, Cleanup & Optimization for macOS</strong>
</p>

<p align="center">
  <a href="#features">Features</a> •
  <a href="#installation">Install</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#tech-stack">Stack</a> •
  <a href="#development">Dev</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20ARM64-000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS ARM64" />
  <img src="https://img.shields.io/badge/electron-33-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 33" />
  <img src="https://img.shields.io/badge/react-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/github/license/KrilinZ/nshield?style=for-the-badge&color=00e5ff" alt="License" />
  <img src="https://img.shields.io/github/v/release/KrilinZ/nshield?style=for-the-badge&color=10b981" alt="Release" />
</p>

---

**N Shield** is a free, open-source macOS utility that combines **security auditing**, **disk cleanup**, **app management**, and **system optimization** into a single, beautifully designed native app.

> Think of it as CleanMyMac meets a security scanner — but free, open-source, and built for Apple Silicon.

---

## Features

### 🔒 Security Scanner
- **15 security checks** covering Firewall, FileVault, SIP, Gatekeeper, Stealth Mode, and more
- **Batch fix** — select multiple issues and fix them all at once with a single sudo prompt
- **Security score** — visual gauge showing your system's hardening level (0–100%)
- Checks for Remote Login (SSH), Remote Management (ARD), Auto-Login, Screen Lock, and DNS security

### 🧹 Disk Cleanup
- **8 cleanup categories**: System Cache, Logs, Xcode DerivedData, Homebrew cache, npm cache, Docker, Trash, Downloads
- **Docker deep clean** — 5-level prune (containers, images, volumes, builder cache, system)
- **Real space recovered** — uses `docker system df` for accurate reclaimable space, not disk image size
- Select categories individually or clean everything in one click

### 📦 Application Manager
- **App Uninstaller** — lists all apps in `/Applications` with real sizes, uninstalls to Trash with automatic cleanup of associated data (App Support, Caches, Preferences, Saved State)
- **Apple app detection** — identifies system apps by `CFBundleIdentifier` (com.apple.*) to prevent accidental removal
- **Homebrew Manager** — scans all installed formulae and casks with `brew leaves` dependency analysis
- **Optimize Brew** — one-click `autoremove` + `cleanup --prune=all` to remove orphan dependencies and old versions
- **Startup Manager** — view and toggle LaunchAgents/LaunchDaemons with enable/disable switches

### 🚀 System Optimizer
- **Real-time metrics** — RAM usage (via `vm_stat`), APFS disk usage (via `diskutil`, matching Finder), top processes
- **Self-filtering** — N Shield excludes itself from the top processes list
- **7 optimization actions**: Flush DNS, Free RAM, Rebuild Spotlight, Rebuild Launch Services, Speed up Dock, Speed up Animations, Disable Dashboard

---

## Installation

### Download
Download the latest `.dmg` from the [Releases](https://github.com/KrilinZ/nshield/releases) page.

### Build from source
```bash
git clone https://github.com/KrilinZ/nshield.git
cd nshield
npm install
npm run app:build
# DMG output: dist/N Shield-1.0.0-arm64.dmg
```

> **Note:** The app is currently signed ad-hoc. On first launch, right-click → Open to bypass Gatekeeper.

---

## Screenshots

### 🔒 Security Scanner
> 15 checks with severity levels (Critical, High, Medium, Info) and a global security score

<p align="center">
  <img src="docs/security.png" alt="Security Scanner" width="900" />
</p>

### 🧹 Disk Cleanup
> 10 cleanup categories with selectable items and real-time size detection

<p align="center">
  <img src="docs/cleanup.png" alt="Disk Cleanup" width="900" />
</p>

### 📦 Application Manager
> Uninstall apps, manage Homebrew packages, and control startup items

<p align="center">
  <img src="docs/apps.png" alt="Application Manager" width="900" />
</p>

### 🚀 System Optimizer
> Real-time RAM, APFS disk usage, top processes, and one-click optimizations

<p align="center">
  <img src="docs/optimizer.png" alt="System Optimizer" width="900" />
</p>

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| **Runtime** | Electron 33 |
| **Frontend** | React 19 + Vite 6 |
| **Styling** | Vanilla CSS (custom design system) |
| **Icons** | Lucide React |
| **Build** | electron-builder → `.dmg` (ARM64) |
| **IPC** | Node.js main process ↔ context bridge ↔ React renderer |

### Architecture

```
┌─────────────────────────────────────────────┐
│                 Electron                     │
│  ┌──────────┐  ┌──────────┐  ┌───────────┐ │
│  │ main.js  │←→│preload.js│←→│  React UI │ │
│  │ (Node)   │  │ (Bridge) │  │  (Vite)   │ │
│  └──────────┘  └──────────┘  └───────────┘ │
│       │                            │        │
│  ┌────┴────┐              ┌────────┴──────┐│
│  │  macOS  │              │  Components   ││
│  │ shell   │              │ ┌───────────┐ ││
│  │ commands│              │ │ Security  │ ││
│  │ sudo    │              │ │ Cleanup   │ ││
│  │ diskutil│              │ │ Apps/Brew │ ││
│  │ brew    │              │ │ Optimizer │ ││
│  └─────────┘              │ └───────────┘ ││
│                           └───────────────┘│
└─────────────────────────────────────────────┘
```

### IPC Handlers

| Channel | Description |
|---------|------------|
| `shield:scan` | Run 15 security checks |
| `shield:fix` | Fix a security issue (sudo) |
| `cleanup:scan` | Scan 8 cleanup categories |
| `cleanup:clean` | Clean selected categories |
| `apps:scan` | List installed applications |
| `apps:uninstall` | Uninstall selected apps |
| `brew:scan` | Scan Homebrew packages |
| `brew:uninstall` | Uninstall brew packages |
| `brew:cleanup` | Autoremove + cleanup |
| `startup:scan` | List Launch Agents/Daemons |
| `startup:toggle` | Enable/disable startup items |
| `optimizer:stats` | Get system metrics |
| `optimizer:run` | Run optimization action |

---

## Development

### Prerequisites
- macOS 13+ (Apple Silicon)
- Node.js 20+
- npm 9+

### Setup
```bash
git clone https://github.com/KrilinZ/nshield.git
cd nshield
npm install
```

### Run in development
```bash
npm run dev
```

### Build production DMG
```bash
npm run app:build
```

---

## Design System

N Shield uses a custom dark design system with glassmorphism effects:

| Token | Value | Usage |
|-------|-------|-------|
| `--accent-cyan` | `#00e5ff` | Primary accent (from logo) |
| `--accent-green` | `#10b981` | Pass / success states |
| `--accent-red` | `#ef4444` | Fail / error states |
| `--accent-orange` | `#f59e0b` | Warnings / dependencies |
| `--accent-purple` | `#8b5cf6` | Casks / optimize actions |
| `--bg-primary` | `#060609` | Main background |
| `--bg-card` | `rgba(12,18,24,0.7)` | Card backgrounds (blur) |

---

## Known Technical Decisions

| Problem | Solution |
|---------|----------|
| Electron doesn't inherit user's PATH | `SHELL_ENV` injects `/opt/homebrew/bin` manually |
| `df` shows only APFS System volume (~12GB) | `diskutil apfs list` for real container usage |
| Docker shows 1.6GB fixed disk | `docker system df` for reclaimable space only |
| `ps aux --sort` doesn't work on macOS | `ps -eo pid,pcpu,pmem,comm -r` with `-r` flag |
| ARD false positive (agent loaded but not running) | Verify with `pgrep -x ARDAgent` |
| App scan crash with no error | `formatSize` was scoped inside cleanup handler — moved to global |

---

## Roadmap

- [ ] Apple notarization for public distribution
- [ ] Auto-updates via electron-updater
- [ ] Intel (x86_64) build support
- [ ] Menubar quick-status widget
- [ ] Scheduled cleanup tasks
- [ ] Export security report as PDF
- [ ] Localization (EN/ES)

---

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

1. Fork the project
2. Create your feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  Made with 🖤 by <a href="https://github.com/KrilinZ">KrilinZ</a>
</p>
