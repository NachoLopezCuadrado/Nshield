<p align="center">
  <img src="src/assets/logo.png" alt="N Shield" width="180" />
</p>

<h1 align="center">N Shield</h1>

<p align="center">
  <strong>🛡️ Security, Active Defense, Cleanup & Optimization for macOS</strong>
</p>

<p align="center">
  <em>No te defiendas. Contraataca.</em>
</p>

<p align="center">
  <a href="#-dejar-perfecto-one-click">Dejar perfecto</a> •
  <a href="#features">Features</a> •
  <a href="#active-defense">Active Defense</a> •
  <a href="#installation">Install</a> •
  <a href="#screenshots">Screenshots</a> •
  <a href="#tech-stack">Stack</a> •
  <a href="#development">Dev</a> •
  <a href="#license">License</a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/platform-macOS%20(Apple%20Silicon%20%7C%20Intel)-000?style=for-the-badge&logo=apple&logoColor=white" alt="macOS" />
  <img src="https://img.shields.io/badge/electron-33-47848F?style=for-the-badge&logo=electron&logoColor=white" alt="Electron 33" />
  <img src="https://img.shields.io/badge/react-19-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 19" />
  <img src="https://img.shields.io/github/license/NachoLopezCuadrado/Nshield?style=for-the-badge&color=00e5ff" alt="License" />
  <a href="https://github.com/NachoLopezCuadrado/Nshield/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NachoLopezCuadrado/Nshield/ci.yml?branch=main&style=for-the-badge&label=CI" alt="CI" /></a>
</p>

---

**N Shield** is a free, open-source macOS utility that combines **security auditing**, **active network defense**, **firewall management**, **disk cleanup**, **app management**, and **system optimization** into a single, beautifully designed native app.

> Think of it as CleanMyMac meets a Blue Team security suite — but free, open-source, and built for Apple Silicon.

**New:** press **✨ Dejar perfecto** and N Shield cleans, optimizes, hardens and audits your Mac in one go, asking for your password at most once (or never, with the opt-in passwordless mode).

---

## Features

### 🔥 Firewall & Network Protection
- **Real-time protection score** — visual gauge showing your network hardening level (0–100%)
- **Auto-Configure** — one-click button enables macOS Firewall + Stealth Mode automatically via secure sudo
- **Stealth Mode** — makes your Mac invisible on public networks (no response to ICMP ping, port scans)
- **Firewall Rules Manager** — view and control which apps have network access
- **Live Connection Inspector** — real-time table of all established and outgoing connections
- **Internal Port Scanner** — detects open ports and flags suspicious services (RDP, high ports, trojans)

### 🎯 Active Defense — Attack Radar
- **Honeypot Infrastructure** — deploys decoy servers on high-value ports (MySQL 3306, Admin 8080, SSH 2222) to attract and identify attackers
- **Level 3 Aggressive Response** — psychological warfare against intruders:
  - ⛔ **Kernel-level IP blocking** via `pfctl` firewall rules
  - 🚩 **False Flag Banner** — injects intimidating government-style warning into attacker's terminal
  - 🕸️ **Dynamic Tarpit** — traps attacker connections, sending garbage bytes every 1-30s to freeze their bots
  - 🔍 **Counter-Reconnaissance** — instant Reverse DNS + port scan back at attacker's IP
- **Tactical Console** — hacker-style green terminal UI showing live threat dissection
- **ISP Abuse Report Generator** — one-click automated report to attacker's Internet Service Provider
- **Persistent State** — honeypot settings survive app restarts (saved to local config)

### 🔒 Security Scanner
- **15 security checks** covering Firewall, FileVault, SIP, Gatekeeper, Stealth Mode, and more
- **Batch fix** — select multiple issues and fix them all at once with a single sudo prompt
- **Security score** — visual gauge showing your system's hardening level (0–100%)
- Checks for Remote Login (SSH), Remote Management (ARD), Auto-Login, Screen Lock, and DNS security

### 🧹 Disk Cleanup
- **8 cleanup categories**: System Cache, Logs, Xcode DerivedData, Homebrew cache, npm cache, Docker, Trash, Downloads
- **Caches and logs: only old files** (caches older than 3 days, logs older than 7), so apps that are running keep the files they are writing; system caches that hold iCloud or account state are skipped. Same rules as «Dejar perfecto»
- **Trash is never ticked by default**: emptying it can't be undone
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

### 📡 Envíos de datos (data egress monitor)
- Lists every process with an open connection leaving the Mac: destination IP, reverse DNS, organization/ASN and country (public RDAP, only the remote IP is sent, 7-day cache, can be turned off), port, bytes sent and current upload rate
- Checks who signed each program (`codesign`, `spctl`: Apple, notarized Developer ID, Homebrew, ad-hoc, unsigned) and where it runs from
- Verdict per connection and per process — **Legítimo / Revisar / Sospechoso** — always with the reasons in Spanish (unsigned binary, temp or hidden folder, C2/Tor ports, IP without a name, destination unrelated to the developer, tracking/telemetry, large sustained upload, unsigned launch agent…)
- Background watch (every 45 s, can be turned off) with a system notification for new suspicious connections or anomalous uploads; trust list for processes and destinations; 7-day history of where each program sent data
- Actions: trust, close process (with confirmation), show in Finder. It does not block traffic: macOS's application firewall only filters inbound, so for a permanent block use an outbound firewall such as LuLu or Little Snitch
- "Dejar perfecto" reports suspicious senders (never closes them) and subtracts up to 30 points from the security score
- Limitation: running as the user, connections of root-owned system daemons are not visible

## ✨ Dejar perfecto (one-click)

One button that cleans, optimizes and hardens the Mac, shows live progress and ends with a report: space freed, security score, what was fixed and what is left for you.

- **Cleans only regenerable data**: app caches, logs, temp files and developer caches (Homebrew, npm, yarn, pnpm, Xcode), and only files older than 3–7 days. It never touches Trash, Downloads, Docker volumes, Mail attachments or `.DS_Store`.
- **Hardens one way only**: firewall + logging, stealth mode, Gatekeeper, automatic security updates (XProtect / config data), guest account off, auto-login off, password right after locking.
- **Audits like the specialist tools**: malware/adware scan, startup persistence (unsigned or orphaned LaunchAgents/Daemons, items in hidden folders), network hijacks (system proxy, `/etc/hosts`, configuration profiles) and pending macOS updates. Findings are reported, never changed on their own.
- **Fix it right there**: every warning has its own button. Install pending Apple updates, disable a startup item, quarantine a file, turn off a proxy or `/etc/hosts` redirects, close or trust a program that sends data, turn a protection back on. Anything that stops or moves something asks first and can be undone, except closing a program. macOS upgrades, FileVault and profiles open the exact System Settings screen, because Apple only allows them from there; "Volver a comprobar" then re-checks just that point.

### Password prompts

- Without setup, every run asks for the admin password **once** (all root tasks are batched).
- **Modo sin contraseña** (opt-in): installs a root-owned helper at `/Library/PrivilegedHelperTools/com.nshield.helper` plus `/etc/sudoers.d/nshield`, letting only your user run only that script. It accepts a fixed list of actions that raise security or are harmless maintenance, so nothing else can abuse it. Anything that lowers protection (turning the firewall off, deleting system files) still asks for the password. Turn it off from the same screen.

## Active Defense

N Shield transforms passive macOS security into **Active Tactical Intelligence**. Instead of simply blocking connections, N Shield attracts attackers into carefully designed traps, analyzes their behavior, and neutralizes them.

### How It Works

```
                    Attacker scans your IP
                           │
                           ▼
                 ┌─────────────────┐
                 │   Honeypot Ports │
                 │  3306  8080 2222 │
                 └────────┬────────┘
                          │
                   Attacker connects
                          │
                          ▼
              ┌───────────────────────┐
              │  N Shield Intercepts  │
              │                       │
              │  1. Log IP & Port     │
              │  2. Block via pfctl   │
              │  3. Send False Flag   │
              │  4. Activate Tarpit   │
              │  5. Counter-Scan IP   │
              │  6. Resolve ISP       │
              └───────────┬───────────┘
                          │
                          ▼
              ┌───────────────────────┐
              │   Tactical Console    │
              │                       │
              │  Live threat data     │
              │  Attacker profile     │
              │  ISP Abuse Report     │
              └───────────────────────┘
```

### Defense Levels

| Level | Name | Actions |
|-------|------|---------|
| 1 | **Passive** | Log the connection, alert the user |
| 2 | **Active** | Log + block IP at kernel level (`pfctl`) |
| 3 | **Aggressive** | Log + block + False Flag banner + Tarpit + Counter-scan + ISP report |

> ⚠️ **Legal Note:** N Shield does NOT perform any illegal "hack-back" actions. All countermeasures are defensive in nature: blocking, logging, deception, and ISP reporting. The tarpit operates only on connections the attacker initiated.

---

## Installation

### Download
Signed `.dmg` builds will be published on the [Releases](https://github.com/NachoLopezCuadrado/Nshield/releases) page. Until then, build it from source (takes about a minute).

### Build from source
```bash
git clone https://github.com/NachoLopezCuadrado/Nshield.git
cd Nshield
npm install
npm run app:build
# DMG output: dist/N Shield-1.0.0-arm64.dmg
```

> **Note:** The app is currently signed ad-hoc. On first launch, right-click → Open to bypass Gatekeeper.

---

## Screenshots

### 🔥 Firewall & Active Defense
> Honeypot controls, trap mode toggle, and attack radar

<p align="center">
  <img src="docs/firewall.png" alt="Firewall Panel" width="900" />
</p>

### 🎯 Tactical Console & Counter-Intelligence
> Live threat trace, counter-measures deployment, and ISP abuse report generator

<p align="center">
  <img src="docs/tactical.png" alt="Tactical Console" width="700" />
</p>

### 🚩 False Flag — Psychological Banner
> Intimidating warning injected into the attacker's terminal session

<p align="center">
  <img src="docs/banner.png" alt="False Flag Banner" width="700" />
</p>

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
| **Styling** | Vanilla CSS (custom dark design system, glassmorphism) |
| **Icons** | Lucide React |
| **Build** | electron-builder → `.dmg` (ARM64) |
| **IPC** | Node.js main process ↔ context bridge ↔ React renderer |
| **Defense** | Node.js `net` module (honeypots) + `pfctl` (kernel firewall) |

### Architecture

```
┌──────────────────────────────────────────────────────┐
│                     Electron                          │
│  ┌──────────┐  ┌──────────┐  ┌────────────────────┐ │
│  │ main.js  │←→│preload.js│←→│     React UI       │ │
│  │ (Node)   │  │ (Bridge) │  │     (Vite)         │ │
│  └──────────┘  └──────────┘  └────────────────────┘ │
│       │                              │               │
│  ┌────┴──────────┐          ┌────────┴─────────────┐│
│  │ IPC Backends  │          │     Components       ││
│  │ ┌───────────┐ │          │ ┌──────────────────┐ ││
│  │ │ security  │ │          │ │ SecurityPanel    │ ││
│  │ │ firewall  │ │          │ │ FirewallPanel    │ ││
│  │ │ defense   │ │←────────→│ │  └─ Attack Radar │ ││
│  │ │ cleanup   │ │          │ │  └─ Tactical UI  │ ││
│  │ │ apps      │ │          │ │ CleanupPanel     │ ││
│  │ │ optimizer │ │          │ │ AppsPanel        │ ││
│  │ │ startup   │ │          │ │ OptimizerPanel   │ ││
│  │ └───────────┘ │          │ └──────────────────┘ ││
│  │               │          └──────────────────────┘│
│  │  macOS APIs   │                                   │
│  │  sudo/pfctl   │                                   │
│  │  socketfilterfw│                                  │
│  └───────────────┘                                   │
└──────────────────────────────────────────────────────┘
```

### IPC Handlers

| Channel | Description |
|---------|------------|
| `shield:scan` | Run 15 security checks |
| `shield:fix` | Fix a security issue (sudo) |
| `firewall:status` | Get firewall state, stealth mode, score |
| `firewall:auto-configure` | Enable firewall + stealth mode |
| `firewall:toggle` | Toggle firewall, stealth, block-all |
| `firewall:rules` | List application firewall rules |
| `firewall:connections` | List active network connections |
| `firewall:ports` | Scan open local ports |
| `defense:start` | Start honeypot servers |
| `defense:stop` | Stop honeypot servers |
| `defense:status` | Get honeypot state & threat list |
| `defense:set-level` | Set response level (1-3) |
| `defense:clear` | Clear threat log |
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
git clone https://github.com/NachoLopezCuadrado/Nshield.git
cd Nshield
npm install
```

### Tests

```bash
npm test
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
| `--accent-red` | `#ef4444` | Fail / error / threats |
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
| `socketfilterfw` returns "on"/"off" not "enabled"/"disabled" | Regex matches both `/enabled\|on/i` with negative lookahead for "disabled"/"off" |
| Honeypot state lost on app restart | Persistent JSON config in `app.getPath('userData')` |
| `status.score` null on initial render crashes React | Optional chaining `status?.score` with nullish coalescing |

---

## Roadmap

- [x] Firewall management panel with auto-configuration
- [x] Active Defense Honeypots (Level 1-3)
- [x] Tactical Console with live threat tracking
- [x] ISP Abuse Report generator
- [x] Persistent honeypot state
- [ ] Apple notarization for public distribution
- [ ] Auto-updates via electron-updater
- [x] Intel (x86_64) build support
- [x] Malware database scanner
- [x] One-click "Dejar perfecto" (clean + optimize + harden + audit with final report)
- [x] Single password prompt per run + opt-in passwordless helper (fixed whitelist)
- [x] Persistence audit (unsigned / orphaned LaunchAgents & Daemons)
- [x] Network hijack checks (system proxy, /etc/hosts, configuration profiles)
- [ ] VPN status & leak detection
- [ ] Menubar quick-status widget
- [ ] Scheduled "Dejar perfecto" runs (weekly, from the menu bar)
- [ ] Export security report as PDF
- [ ] Localization (EN/ES)

---

## Contributing

Contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request, and report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

---

## License

This project is licensed under the MIT License — see the [LICENSE](LICENSE) file for details.

---

<p align="center">
  Made with 🖤 in Madrid by <a href="https://github.com/NachoLopezCuadrado">Nacho López Cuadrado</a>
</p>


---

⭐ **Found it useful?** Star this repo and [follow @NachoLopezCuadrado](https://github.com/NachoLopezCuadrado) on GitHub to get new releases and tools in your feed.
