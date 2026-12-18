# Security Policy

N Shield runs privileged actions on your Mac, so security reports get top priority.

## Supported versions

Only the latest version on `main` receives fixes.

## Reporting a vulnerability

**Please do not open a public issue for security problems.**

Use GitHub's private reporting instead: go to the **Security** tab of this repository and click **Report a vulnerability**. Include:

- what you found and where (file, IPC channel, helper action…)
- steps to reproduce, or a proof of concept
- the impact you expect (privilege escalation, data exposure, bypass of the passwordless whitelist…)

You will get an answer within 72 hours. Once a fix is released you will be credited in the release notes, unless you prefer to stay anonymous.

## Scope

Especially interesting:

- the privileged helper (`/Library/PrivilegedHelperTools/com.nshield.helper`) and its `sudoers.d` rule
- command injection in any `runCmd` / `sudo` path
- the Electron bridge (`preload.js`) and IPC handlers
- honeypot listeners exposed on the network
