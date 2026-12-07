# Your tasks (only you can do these)

Agents add exact file names and setting names here as they build.

## Before the overnight run
- [ ] Plug in the charger and leave the lid open and VS Code running.
- [ ] Free disk space, ideally to 20 GB.
- [ ] Reload VS Code and start a new Claude session, so the new agents and tools load.
- [ ] Recommended: `gh auth logout`. The saved GitHub token can delete repositories, and the run does not need it.

## After the build
- [ ] Sign up at http://localhost:2020, create an API key, run `./local/knitting.sh install-app`.
- [ ] Fill in your candidate profile and mark which facts may be used in emails.
- [ ] Set your approval-page password (command supplied by the build).
- [ ] Create a second, limited CRM API key for the sender (after installing app 0.4.0 or later):
  1. In a terminal in the project folder: `read -rs TWENTY_API_KEY && export TWENTY_API_KEY`, paste your Admin API key, Enter (nothing is shown). Then `node knitting-app/src/roles/sender-role.ts; unset TWENTY_API_KEY`. It creates the role "Knitting sender". Run it again after any change to outreach message fields.
  2. At http://localhost:2020, Settings > Developers: create a new API key and choose the role "Knitting sender", not Admin.
  3. Put that key only in the sender's settings (setting name to be added by the sender build).
  - Limits of this role: the key can also create new, mostly empty outreach messages (the CRM ties "create" to "update"); it can read every field of people, contact methods and drafts, and workspace member records; it can write the four sender fields on any draft.
- [ ] Add your Claude API key, after checking the credit in the Anthropic Console.
- [ ] Create a Google OAuth client and connect Gmail (send permission only).
- [ ] Optional: Hunter, Prospeo or Reacher keys.
- [ ] Confirm the Workspace plan and mailbox, then DNS: see `DOMAIN_AND_WORKSPACE_READINESS.md`.
- [ ] Send one test email to yourself.
- [ ] Licence review, then decide about going live.

Never paste a key or token into the chat.
