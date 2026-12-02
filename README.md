# Towers of Babble Word Finder
This is a word finder inspired by similar programs for Scrabble, but specifically adapted to the game Towers of Babble by Everybody House Games. As the game explains the game uses a variant of the US Scrabble Dictionary, so to match the games dictionary I extracted the words directly from the game files. The normal Towers, Mods and Harvesters are all located in a file called units.json placed inside the TowersOfBabble_Data\StreamingAssets. The cursed words were harder to find, as they are only listed in a document called cursed_words.txt without any stats. I had an AI extract the data and make a json file with the stats. Most of the program was written with AI, only fine-tuning, correction and styling was done by me.

### The program has the following features:
- Find words by available letters
- Find words starting or / and ending with specific letters
- Find words containing specific letters, in order or out of order and with specific amount
- Combine any of the above
- Sort words by stats, type, group and filter
- Save favorite words and find them easily

## Web version
The `web/` folder holds a browser version of the word finder with the same features as the desktop app: search, sorting, stat filters, clever mode, letter upgrades, semantic bonuses, favorites and used words. Nothing needs to be installed: everything runs in the browser, and favorites, used words and letter upgrades are saved in the browser (favorites and used words can be exported and imported as `user_data.json` from the ⚙ menu, which also accepts the desktop app's file). Linking the game folder is desktop-only; in the browser you can load newer data files from the ⚙ menu instead.

**Hosting it on GitHub Pages:** in the repository settings go to *Pages* → *Build and deployment* → *Source* and choose **GitHub Actions**. The workflow in `.github/workflows/pages.yml` then publishes the site on every push to `main`, at `https://<user>.github.io/TowersOfBabbleWordFinder/`.

**Running it locally:** browsers block loading the data files from `file://`, so serve the folder:
```
cd web
py -m http.server 8000
```
then open http://localhost:8000.

**Updating the data:** after changing anything in `game_data/`, run `py web/tools/build_data.py` to regenerate `web/data/` (the Pages workflow also does this automatically). The word list is packed so the browser downloads about 2 MB up front; the semantic-bonus data (about 8 MB) is only downloaded the first time a word's details are opened.

## Compiling
In releases you will find a zip file containing an exe, but if you would like to compile it yourself you are welcome to do so. I compiled it using PyInstaller with the following command:
```
py -m PyInstaller --onedir --windowed --clean --noconfirm --noupx --icon=icon.ico --add-data "outfit_font.ttf;." TowersOfBabbleWordFinder.py
```
If you do not have the dependicies you will need to install a few libraries, here is a command:
```
py -m pip install nicegui pywebview numpy pyinstaller
```
After building it you would need to move the folder `game_data` into the newly created folder inside `\dist\TowersOfBabbleWordFinder` if you do not want to link the program directly to the game files.

## Open Source
This is my first time publishing a repository publically and I am still in the process of learning. If you see anything wrong you are welcome to suggest/edit. I want this to be open source and I am very open to new features and bug fixes. The only thing is that I want it to match my design goals for the program, which are:
- Runs locally and does not connect to the internet, with the exception of an (optional) dictionary definition of words upon requesting it. (currently a button that opens a link, though I want to look into a different approach.)
- Simple to use, but not lacking in ability to do advanced searches.
- Functional code. I do not mind code being written by AI, as long as it works and does not slow the program down or make it unusable. This is not a big or important project and is just something I personally wanted while playing the game. Though if it can be beneficial to other people, great!
