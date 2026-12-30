---
'jankless': patch
---

Jankless no longer slows down pages with long lists while it measures them. On a list with no id or `aria-label`, it read all of the list's text on every scroll event, and did the same for the whole page on a key press with nothing focused. With 10,000 rows, that made the page drop frames that were then reported as the page's own. If your checks cover a page like this, their results will look better after you upgrade, so record their baselines again.
