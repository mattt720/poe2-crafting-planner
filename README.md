# PoE2 crafting planner

Paste a Path of Exile 2 item you want. It finds the cheapest way to make it at this hour's prices: the steps, the chance at each one, the average cost and the bad-luck cost.

**[Download it for Windows](https://github.com/mattt720/poe2-crafting-planner/releases/latest/download/Crafting.planner.zip)** (10 or 11, 64-bit, 38 MB). Nothing to install.

1. Right-click the zip, pick Properties, tick **Unblock** if it's there, and press OK.
2. Right-click it again, pick **Extract All...**, and put it somewhere it can stay.
3. Open **Start planner** in the folder that makes.

It updates itself when you open it. The green "Code" button above only has the source, which won't start by a double-click: use the link.

The odds are community estimates, and nobody's are exact. Try an expensive step on a cheap item first.

If you have Node 22.19 or later you can also run it from the source: `node app.mjs`. That one doesn't update itself.

## Whose work this is

The engine and its data are [POE2HTC](https://github.com/Dboire9/POE2_HTC)'s, changed by the patches in `build/`. Everything else it uses is in `licences/NOTICES.txt`. It's all free software under the [AGPL-3.0](LICENSE), with no warranty.

The game's pictures, names and texts belong to Grinding Gear Games. This isn't affiliated with or endorsed by them.
