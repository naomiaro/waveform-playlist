# Where the sources are

Shallow clones in `~/Code/a11y-sources/`, indexed in XERJ as the prefix `a11y`
(skill `xerj`). If the folder is missing on a machine, clone the six repos
below with `git clone --depth 1` into it, or read the same pages online: the addresses are in SKILL.md, "References".

```sh
mkdir -p ~/Code/a11y-sources && cd ~/Code/a11y-sources
for r in w3c/wcag w3c/aria-practices alphagov/govuk-design-system alphagov/govuk-frontend uswds/uswds-site uswds/uswds; do
  git clone --depth 1 "https://github.com/$r.git"
done
```

```sh
xerj search --prefix a11y -k 5 "slider aria-valuetext media seek"
xerj search --prefix a11y -k 5 "character key shortcuts turn off remap"
```

| Source                             | Clone                                                                                                                                                                                                  | What to read there                                                                                                                                                  |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| WCAG 2.2 Understanding             | `wcag/understanding/21/`, `wcag/understanding/22/`, older criteria in `wcag/understanding/20/`                                                                                                         | The "Intent" section of the criterion: what passes, what fails, the exceptions. `guidelines/sc/<version>/<name>.html` is the normative text.                        |
| WAI-ARIA Authoring Practices (APG) | `aria-practices/content/patterns/<pattern>/` (button, slider, toolbar, dialog-modal, tooltip, grid, listbox, menu-button, alert), `content/practices/keyboard-interface/` (shortcuts, roving tabindex) | Keyboard interaction and the roles, states and properties of a widget GOV.UK and USWDS do not have                                                                  |
| USWDS accessibility tests          | `uswds-site/_data/accessibility-tests/<component>.yml`                                                                                                                                                 | One checklist per component: each check with its WCAG criterion, test type (general, zoom, keyboard, screen reader) and status (pass, fail, conditional, exception) |
| USWDS guidance                     | `uswds-site/_components/`                                                                                                                                                                              | The component page's Accessibility section                                                                                                                          |
| GOV.UK Design System               | `govuk-design-system/src/components/<name>/index.md`, `src/accessibility/accessibility-strategy/index.md`, `src/get-started/focus-states/`, `src/styles/colour/`                                       | Component guidance, what they test with, focus and colour rules                                                                                                     |
| GOV.UK Frontend                    | `govuk-frontend/docs/contributing/test-components-using-accessibility-acceptance-criteria.md`, `shared/helpers/puppeteer.js` (`axe()`)                                                                 | The acceptance criteria every component meets; how they run axe on every example                                                                                    |

To print a criterion's Intent from a clone:

```sh
python3 -I -c 'import re,html,sys;t=open(sys.argv[1]).read();m=re.search(r"<section id=\"intent\">(.*?)</section>",t,re.S);print(html.unescape(re.sub(r"\s+"," ",re.sub(r"<[^>]+>"," ",m.group(1))))[:3000])' ~/Code/a11y-sources/wcag/understanding/22/dragging-movements.html
```
