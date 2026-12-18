# Contributing to N Shield

Thanks for helping out. A few rules keep the project safe and easy to review.

## Setup

```bash
git clone https://github.com/NachoLopezCuadrado/Nshield.git
cd Nshield
npm install
npm run dev
```

Requirements: macOS 13+, Node.js 20+.

## Before you open a pull request

1. Branch from `main` (`feat/…`, `fix/…`, `docs/…`).
2. Run `npm test` and `npm run build`: both must pass. CI runs them on every PR.
3. Add a test in `test/` for any new logic that does not need root or a real Mac.
4. Keep commits small and use [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`).

## Rules for privileged code

N Shield runs commands as root, so these are non-negotiable:

- Never build a shell command from user input or network data without strict validation.
- Anything that **lowers** protection must always ask for the password. Do not add it to the passwordless helper whitelist.
- Cleanup only touches regenerable data. Never delete user files.
- Explain in the PR what each new `sudo` command does and why it is needed.

## Reporting bugs and ideas

Use the issue templates. For vulnerabilities, follow [SECURITY.md](SECURITY.md) instead.
