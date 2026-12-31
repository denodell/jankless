---
'jankless': patch
'playwright-jankless': patch
'chrome-jankless': patch
---

Naming functions through source maps is much faster after the first test. Your app's scripts and maps are now kept while the test worker runs, and downloaded again only when the server says they've changed. A server that never answers for a map holds up one test for ten seconds instead of every test, and reading a large map takes about a fifth of the memory.
