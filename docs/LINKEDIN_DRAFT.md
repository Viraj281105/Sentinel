# LinkedIn post (draft, not posted)

Draft only. Nothing has been published. Edit freely; replace the link once a release exists.

---

My C: drive filled up again, and the cause was the usual one: build folders, package caches and
Docker, spread across a dozen projects.

So I built Sentinel, a free, open-source Windows tool for developers who want their disk space back
without risking their work.

What it does:
- Shows what is using the space, and what grew since last week.
- Finds build output, dependency folders, package caches and old Git worktrees, and says what each one costs to get back.
- Moves things to a quarantine you can undo, instead of deleting. (Deleting at once is optional, and only for things a tool rebuilds.)
- Explains Docker and WSL disk use and gives you the commands to shrink the virtual disk. It does not run them.
- Keeps a tamper-evident log of every change. Nothing is sent over the network.
- A read-only `sentinel` command for scripts: audit check and a report that can hide your user name.

What it does not do: auto-clean in the background, touch your documents, or phone home.

Honest limits: Windows only, early beta, and the Docker/WSL steps have not yet been tested end to end on a machine other than mine.

Rust + Tauri + React. Apache-2.0.

[link to the release page once published]

#rust #tauri #opensource #developertools #windows
