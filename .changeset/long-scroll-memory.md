---
'jankless': patch
---

Full-mode `scroll()` uses far less memory, and long scrolls no longer lose the browser. The screenshots for blank rows and replays were all sent to the browser in one message and decoded at the same time, which took several GB for a long scroll, and with `speed: 'slow'` the measurement could fail with "Target page, context or browser has been closed". They're now sent and decoded a few at a time. The replay's frames are only checked for blank rows when a replay is made, so a check that passes also finishes sooner.
