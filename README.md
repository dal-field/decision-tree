# Decision Tree

Interactive decision-tree builder and player for guided scripts. Create a process, add decisions with titles, descriptions, and multiple-choice options, then walk through the process one decision at a time.

This is a static site. It runs from any folder of files and is meant to be hosted on GitHub Pages, including a project URL such as `https://dal-field.github.io/decision-tree/`.

## Features

- Create, rename, duplicate, and delete processes
- Edit each decision’s title, description, and options
- Point an option at a new decision, an existing decision (including a loop back), or the end of the process
- Visual process map with forward links and dashed loop-back links
- Player with Back, Start over, and a breadcrumb of choices
- Browser storage plus JSON export and import
- Included sample process that demonstrates a loop-back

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
