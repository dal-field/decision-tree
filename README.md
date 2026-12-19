# Decision Tree

A static decision-tree app for walking a process one card at a time. Each card is one decision: a title, a description of what takes place, and multiple-choice options.

This site is plain HTML, CSS, and JavaScript. It runs from any folder of files and is meant to be hosted on GitHub Pages, including a project URL such as `https://dal-field.github.io/decision-tree/`.

## Features

- **Cards** page: one decision card, with a directory-style path of the branches taken
- Edit a card’s title, description, and options in place
- An option’s text becomes the title of the new card it leads to, and the two stay in sync
- Choose an option with the arrow button to open the card it leads to. Enter moves to the next option, or adds another option after the last one
- Add options that create a new card, or link an option to an existing earlier or later card. A link to an existing card does not rename that card
- **Tree** page: the whole process from a larger view. It stays empty until a card has been filled in or an option has been added
- Process switching, JSON export, and JSON import live in the Menu
- A new process starts with one empty card. Adding an option and following it opens the next card, titled with that option’s text
- Saved data uses the same `decision-tree-app-v1` browser storage and JSON format as before. An untouched copy of the old sample process is cleared on load; processes you created or edited are kept

## Run locally

From the repository root:

```bash
python3 -m http.server 8080
```

Then open [http://localhost:8080/](http://localhost:8080/).

No build step is required. Use relative paths only, so the same files work at the site root or under `/decision-tree/`.

## GitHub Pages

Pushes to `main` run `.github/workflows/pages.yml`, which publishes the repository with GitHub Actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`).

In the repository settings, Pages should use **GitHub Actions** as the source.
