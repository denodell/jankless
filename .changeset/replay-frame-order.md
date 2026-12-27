---
'jankless': patch
---

Replays no longer break partway through. Chrome sometimes sends two of the frames for a replay in the wrong order, and the video then stopped playing or showed garbled frames from that point. The frames are now put in the order they were shown before the video is made.
