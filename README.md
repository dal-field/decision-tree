# Decision Tree

A static decision-tree app for walking a process one step at a time. Each step has a title, a description of what takes place, and multiple-choice options.

The site is plain HTML, CSS, and JavaScript. It is hosted on GitHub Pages, including a project URL such as `https://dal-field.github.io/decision-tree/`.

Sign-in, accounts, and saved processes are handled by a separate Cloudflare Worker in `worker/`. The Worker uses a dedicated D1 database and sends one-time codes from Decision Tree <signin@litflow.io> through Resend, using the `RESEND_API_KEY` secret. `litflow.io` is verified for sending in Resend. Deploy notes are in [DEPLOY.md](DEPLOY.md).

## Features

- Required email sign-in with a one-time code
- Saved processes stay private to the signed-in account
- While a saved sign-in is being checked, the app shows a loading symbol instead of the sign-in screen
- **Steps** page: one step, with a directory-style path of the branches taken and a back arrow to the parent step
- Edit a step’s title, description, and options in place. A long title wraps onto more lines instead of running off the card
- A step description can include links. Pasted or typed `http`, `https`, and `www.` addresses become clickable and open in a new tab. Select text and use Add link to add, edit, or remove a named link. Only `http`, `https`, `mailto`, and `tel` links are allowed
- Each step can use its own border color and background color. A border other than the default black glows. Colors stay with the saved process, including Tree view, export, import, and duplicate
- Each option row and its arrow button match the background, border, and glow of the step that option leads to
- An option’s text becomes the title of the new step it leads to, and the two stay in sync
- Choose an option with the arrow button to open the step it leads to. Enter moves to the next option, or adds another option after the last one
- Moving between steps lifts away from the current step, travels over the path, and lands on the next step. The back arrow and the directory path use the same motion
- On the Steps page, pinching out zooms from the current step into the Tree page. Pinching in on the Tree page zooms back to a step
- On a desktop, the scroll wheel and trackpad scrolling zoom the same way, including trackpad pinch. Zoom stays centered on the pointer. Scrolling still works inside text fields, the menu, and other panels that can scroll
- On the Tree page, tapping a step opens that step and restores the page zoom after a pinch-zoom
- On the Tree page, right-click a step, or hold it on a phone, to Duplicate it. Drag the copy onto a connection to insert it between two steps, onto an End to add it after that branch, or onto Start to make it the first step. The connection preview appears before you release. Releasing away from a target, or pressing Escape, discards the copy. The copy keeps the step’s title, description, option text, and colors, and its options start unlinked
- Add options that create a new step, or link an option to an existing earlier or later step. A link to an existing step does not rename that step
- If an option already leads to its own next step, linking that option keeps the next step in place. The next step then continues to the chosen step, including when that continuation is a loop
- **Tree** page: the whole process from a larger view. It stays empty until a step has been filled in or an option has been added. Each step title is centered at the top of its Tree card
- In Tree view, a shown step with no options gets a red End badge below it, including the start step
- Process switching, JSON export, JSON import, and sign out live in the Menu
- A new process starts with one empty step. Adding an option and following it opens the next step, titled with that option’s text
- Processes saved in the older link shape, where an option jumped past its own next step and left that step unlinked, are reconnected when the process is loaded
- JSON export and import still use the same process format as before
- Processes already saved in this browser under `decision-tree-app-v1` are left in place. After the first sign-in on that browser, they can be copied once into that account
- When a newer version has been published, an older open session shows a **Tap to update.** banner at the top of the page. Tapping it reloads onto the new version. Saved processes and the sign-in session stay in place

## API URL

Set the Worker URL in `js/config.js`. Leave it empty until the Worker is deployed. If the URL is missing, the app shows that sign-in is not configured.

## Run locally

Install and start the Worker:

```bash
cd worker
npm install
cp .dev.vars.example .dev.vars
```

Put a local `AUTH_PEPPER` value in `worker/.dev.vars`, then:

```bash
npx wrangler d1 migrations apply decision-tree-db --local
npx wrangler dev --local --ip 127.0.0.1 --port 8787
```

In another terminal, from the repository root:

```bash
python3 -m http.server 8080
```

Then open [http://localhost:8080/](http://localhost:8080/). Local sign-in talks to `http://127.0.0.1:8787`. Codes are sent from Decision Tree <signin@litflow.io> through Resend when `RESEND_API_KEY` is set in `worker/.dev.vars`.

No frontend build step is required. Use relative paths only, so the same files work at the site root or under `/decision-tree/`.

## GitHub Pages

Pushes to `main` run `.github/workflows/pages.yml`, which publishes the frontend files with GitHub Actions (`configure-pages`, `upload-pages-artifact`, `deploy-pages`). The workflow stamps `version.json` and `js/version.js` with the commit SHA so open sessions can detect the new deploy. Worker source is not published.

In the repository settings, Pages should use **GitHub Actions** as the source.
