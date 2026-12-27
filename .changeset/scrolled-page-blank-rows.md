---
'chrome-jankless': patch
---

Blank rows are now measured in the installed Chrome when the page has already scrolled, such as when a setup step scrolls it. The picture of the list at rest was taken from the top of the page instead of from the part on screen, so `scroll()` in full mode reported that the list couldn't be prepared.
