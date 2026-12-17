# Towers of Babble Word Finder

## ▶ [Open the word finder](https://sittch.github.io/TowersOfBabbleWordFinder/)

**https://sittch.github.io/TowersOfBabbleWordFinder/**

A word finder for [Towers of Babble](https://store.steampowered.com/app/4984400/Towers_of_Babble/) that runs in your browser, with nothing to install. Enter your letters to see every word you can make with the game's own dictionary, along with each word's tower, harvester, or modifier stats.

- Search by available letters, starting and ending letters, and letters the word contains, with `?` and `*` wildcards
- Filter by length, stats, effects, resources, and whether a mod adds or multiplies, and sort by any stat, length, or DPS
- Use All Tiles: find combinations of words that use every one of your letters
- Level Select: search every level by word, difficulty, restriction, quest, faction, or map type, and apply its word restrictions and quests
- Void levels: your starting letters filled in, and every relic offer in order, since both depend only on the level's word
- Letter and harvest upgrades, relics, quest rewards, and (optionally) talents, included in every word's stats
- Secret classes tagged, including those a word only reaches with your upgrades
- Semantic bonuses, with words that match the ones you've already made tagged
- Your buildings and the mods on them, so semantic matches only use free slots and mods you haven't placed
- Warnings when you're close to the building limit, or to having more towers than harvesters on levels that don't allow it
- Communal talents, used for minor quest rewards and the building limit
- Meta words spelled with your buildings' first letters, and the secret classes each building has with its mods and meta words, with room to plan buildings you haven't made yet
- Mods that add a secret class to, or have a semantic bonus on, a building you pick
- Quest tracking, with the words that count towards each quest tagged
- Show or hide individual details to avoid spoilers
- Favorites and used words, saved in your browser

## Differences from Mootzfeldt's app

### Only in the web version
- Runs in the browser, with nothing to install

### Only in Mootzfeldt's app
- Link the game folder to load the word data straight from the game files, so it stays current when the game updates

## Updating the game data

`web/tools/extract/extract_game_data.ps1` (Windows PowerShell) rebuilds the level and second semantic data from an installed copy of the game, which it only reads:

```powershell
powershell -ExecutionPolicy Bypass -File web/tools/extract/extract_game_data.ps1 -Game "<game folder>"
```

`web/gamedata.js` holds the secret class, relic, and talent tables, and needs checking by hand after a game update.

---

This is a browser version of the original desktop app by [Mootzfeldt](https://github.com/Mootzfeldt/TowersOfBabbleWordFinder), whose design and word data extraction it's built on. Towers of Babble and all its data belong to [Everybody House Games](https://everybodyhousegames.com/). This is a fan-made tool and isn't affiliated with them. The background is Pieter Bruegel the Elder's *The Tower of Babel* (Rotterdam, about 1568), a [public domain image from Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Pieter_Bruegel_the_Elder_-_The_Tower_of_Babel_(Rotterdam)_-_Google_Art_Project_-_edited.jpg), recolored in the browser.
