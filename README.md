# JCT Hub — Job Completion Tickets

A standalone platform with its own URL, backend, Google Sheet and user list. Architecture, sign-in and permissions match Project Hub; the base is Quotation Hub.

- URL (after it goes live): <https://asana-sec.github.io/jct-hub/>
- **Super admins (3)**: `sam.secov@gmail.com`, `szesian.mitosc@gmail.com`, `eileen.secov@gmail.com` (listed in SUPER_ADMINS in `assets/core.js`)
- The Google sign-in Client ID is the same as Project Hub's

> This repo is public. Client details, logos, stamps, signatures, phone numbers and real JCT content must never go into the code. They are loaded after launch with the **Import** buttons inside the app.

## Features

- **JCT Details List (super admin only)**: one entry per Project / Contract / Service No. (a sheet of `JCT DETAILS LIST.xlsx`).
  - Each entry holds the client company name and short name, client contract no. and title, the client logo, the contractor logo, the default contractor's stamp, a default "Submit to" company and the price list (work description, UOM, unit price).
  - **Import JCT DETAILS LIST (Excel)** reads every sheet, including pictures placed in cells. Re-importing updates entries by number and price-list lines by description.
  - **Export to Excel** gives the list back in the same layout.
  - Only super admins can open, change, import or export it.
- **Running number**: `<No.>-JCT-YY-XXX`, e.g. `SCV-C085-JCT-26-001`.
  - Each Project / Contract / Service No. has its own counter, and it restarts at 001 every year.
  - YY comes from the JCT date.
  - A deleted number is never reused.
- **Revisions**: on every save after editing, you choose:
  - **Yes**: the number gets `-R1`, `-R2`… and the previous version stays in the history. It can still be opened and downloaded.
  - **No**: keep the number and overwrite.
- **Output**: PRICED and UNPRICED, each as PDF or Excel. Section B (Acceptance of Work) is the same on every JCT and always starts on its own page.
  - PRICED shows the price per unit, quantity, unit, dates and value, with Excel formulas.
  - UNPRICED shows the work description, dates and remarks.
- **Line items (required)**:
  - Choose from the contract's price list (**Add from price list…** adds many lines at once) or type the line in.
  - A description typed by hand is added to that contract's price list when the JCT is saved, marked "from JCT".
  - Every line needs a description, price, quantity, unit and completion date.
- **Submit to**: company (with address, Tel, Fax) and Attention (Tender Secretary / Bid Secretary / Group Procurement / Procurement).
  - A new company is added to the company list.
  - Tel and Fax are saved with the company the first time and filled in after that. They can still be changed on each JCT. If they differ from the saved values, a checkbox offers to update the saved company.
- **Contractor sign-off (required)**:
  - **Stamp**: choose a stamp picture.
  - **Representative**: name, job title and signature. The signature is an uploaded picture or drawn on screen.
  - **Contract person(s)**: name, email and phone. You can add more than one.
  - Anything typed by hand is added to the drop-down lists.
- **Remark**: optional free text, printed under the supporting-documents boxes.
- **Database**: global search (number, contract, client, PO, work descriptions, people) and filters (department, number, client, year, created by, sort).
  - The list can be exported to Excel.
  - Every JCT records who created it and who last modified it, with date and time, plus a log of versions and activity.
- **Share link**: **Copy link**. Only people with access can open it. **Share…** gives individual people view or edit access.

**Permissions (same as Project Hub, by department)**: each person gets a level per department (Project / Contract / Service). A number's department is set in the JCT Details List; by default it comes from the prefix (SCV-P… Project, SCV-S… Service, other Contract).

| Level | What they can do |
|---|---|
| — | No access to the department. They still see JCTs shared with them. |
| Viewer | See and download every JCT of the department. |
| Contributor | Create JCTs and edit their own. |
| Editor | Edit and delete any JCT of the department. |
| Manager | Everything an Editor can do, plus edit and delete drop-down entries and saved companies. |
| Super admin | Everything, including the JCT Details List, Users & access and Import from Excel. |

## Launch steps (Sam, about 10 minutes)

1. Open <https://script.google.com/> with the account that will hold the data → **New project**. Rename it `JCT Hub API`.
2. Paste the whole of `apps-script/Code.gs` into `Code.gs`.
3. In the left panel, next to Files, click **+ → Script**, name it `Core`, and paste the whole of `assets/core.js` into it.
4. ⚙️ **Project Settings** → Time zone: `(GMT+08:00) Kuala Lumpur`.
5. Back in `Code.gs`, choose **setup** from the function menu → **Run** → authorise (unverified app → Advanced → Go to JCT Hub API). This creates the Google Sheet `JCT Hub — Data` with the starting drop-down lists.
6. **Deploy → New deployment** → Web app. Execute as **Me**, Who has access **Anyone**. Copy the **Web app URL** (ending in `/exec`) and give it to 小助.
7. 小助 checks the URL, puts it in `config.js` (and raises `config.js?v=` in index.html by 1), then pushes.
8. Sign in with sam.secov@gmail.com:
   1. **Users & access**: add colleagues and set their department levels.
   2. **Companies & lists → Import from Excel**: the private files in `100_Todo/outputs/jct-platform-data/`:
      - `OPTION LIST FOR COMPANY AND ADDRESS.xlsx` (88 companies)
      - `2026-12-19_jct-hub-starter-lists.xlsx` (representatives, job titles and contract persons from the sample JCTs)
   3. **JCT Details List → Import JCT DETAILS LIST (Excel)**: `JCT DETAILS LIST.xlsx`. This loads 3 numbers, their logos, the stamp and the price lists.
   4. Under **Companies & lists → Representatives**, add each representative's signature.

> Whenever Code.gs or core.js changes later, paste both files again, then **Deploy → Manage deployments → ✏️ → New version**. The URL stays the same.
> Keep the Google Sheet tabs as plain ranges. **Do not** convert them to Tables.

## Local testing

Open `http://localhost:8772/?demo` (launch.json name `jct-hub`). Add `&reset` to clear the example data and `&as=<email>` to switch account.

Example accounts:

| Account | Role |
|---|---|
| Sam | Super admin |
| Walter | Contract manager, Project editor |
| Adrian (example) | Contract and Service contributor |
| Eston (example) | Project contributor |
| Viewer | Contract viewer |

## File structure

| File | Purpose |
|---|---|
| `index.html` | Page entry point |
| `config.js` | Settings (API URL, Client ID, company name) |
| `assets/core.js` | Permission and data rules, shared by the page and the backend (pasted into the backend as Core.gs) |
| `assets/api.js` | Data layer (demo-mode example data / Google backend) |
| `assets/docs.js` | The JCT as PDF, Excel and the on-screen preview |
| `assets/app.js` | All screens and actions, including reading JCT DETAILS LIST.xlsx |
| `assets/style.css` | Styles |
| `apps-script/Code.gs` | Google backend |
