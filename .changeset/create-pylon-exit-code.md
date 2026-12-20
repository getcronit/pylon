---
'create-pylon': patch
---

Exit with code 1 when scaffolding fails. The error was only logged, so a script got exit
code 0 for a project that was never created.
