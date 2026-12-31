---
'playwright-jankless': patch
---

Automatic mode no longer adds 100ms to tests that never open a page, such as API tests. It waited after every test for the page's last measurements, even when there was no page to send any. Tests that open a page still wait, and their results are the same.
