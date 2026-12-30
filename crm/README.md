# Tiger Leads

A small phone app for the leads that come in from the website form.

- `crm/Code.gs` runs in Google, attached to the form's response Sheet. It is the only file you paste.
- `app/` is the app itself, served at https://www.tigerroofingmasonry.co/app/. It holds no customer data; it asks the script for it with a private link.
- The form's own tab, `Form Responses 1`, is only read, never changed. Everything the app saves goes in the `CRM` tab.

## Install (about 10 minutes, on a computer)

`app/` has to be live on the website first, or the link in the email has nothing to open.

1. Open the form's response Sheet, signed in to the Google account that should own the app. Choose **Extensions > Apps Script**.
2. If an older script for lead emails is there, delete its code. Paste all of `crm/Code.gs` into `Code.gs` and save.
3. Pick **setup** next to Run, then press **Run**. Google asks for permission. On "Google hasn't verified this app", choose **Advanced**, then **Go to (project name)**, then allow it.
4. Read the log at the bottom. It says how many leads were copied in, which rows were skipped as tests, and whether the storm check could reach the weather services.
5. Choose **Deploy > New deployment**. Type: **Web app**. Execute as: **Me**. Who has access: **Anyone**. Press **Deploy** and copy the web app URL.
6. Open that URL once in a browser. It says "This link isn't valid". That is correct: the visit tells the script its own address, and the private link is then emailed to tigercustom@gmail.com and to you.
7. On each phone, open the link from the email.
   - iPhone: in Safari, tap **Share > Add to Home Screen**. Open the app from the new icon, then tap **Turn on phone alerts**. Alerts on iPhone only work from the icon.
   - Android: in Chrome, tap **Turn on phone alerts**, then the menu and **Add to Home screen**.
8. On **Report**, at the bottom, tap **Send a test alert** on each phone.
9. Send one test through the website form. Check the email, the phone alert and the app, then open the lead and tap **Not a real lead**.

Anyone with the private link can see the leads. Do not forward it.

## No email with the link?

Look in spam, then run **setup** again: it sends the same link again. To build it by hand, take the code between `/s/` and `/exec` in the web app URL, and `TOKEN` from **Project Settings > Script Properties**:

    https://www.tigerroofingmasonry.co/app/#d=CODE&k=TOKEN

## Changing the script later

Paste the new `Code.gs`, save, then **Deploy > Manage deployments > Edit (pencil) > Version: New version > Deploy**. This keeps the same link. A *new deployment* makes a new address and breaks the link on both phones. If the new version adds columns, they are added by themselves.

Changes to `app/` go live with the website. Nothing to do in Google.

## If the private link gets out

In **Project Settings > Script Properties**, delete `TOKEN`, then run **setup** again. The old link stops working and a new one is emailed to both of you.

## Tests

They use made-up leads and a stand-in for Google. Nothing is sent. The second one needs Playwright with Chromium.

    node crm/test/server.test.cjs
    node crm/test/page.test.cjs [folder for screenshots]
