# Phase 5 study: reclaiming virtual disk space

Status: **not run.** It needs WSL and Docker Desktop on the maintainer's machine and a disposable
distribution (`wsl --import` of a small root filesystem) so nothing real is touched.

To record here when it is run (see ADR 0007):

| Question | Result |
|---|---|
| `wsl --version` and `docker version` | |
| Does `wsl --manage <distro> --set-sparse true` work without administrator rights, and does the file then shrink by itself after files are deleted? | |
| Does Docker Desktop's data disk shrink after `docker system prune -a` without compaction? | |
| Does `Optimize-VHD` exist on this edition of Windows? Does `diskpart` compaction work, and from which elevation? | |
| What state is the disk in if compaction is interrupted? | |
