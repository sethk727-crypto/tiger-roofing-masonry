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

## Storms

- About every 3 hours the script reads the National Weather Service forecast for 200 ZIP codes and the national severe storm outlook, up to 3 days ahead. Roof danger is rated from wind gusts, rain, ice and snow (`ROOF_RULES` in `Code.gs`). When two ZIP codes face the same danger, the one with more owner-lived homes built 1990 to 2009 comes first.
- When a storm that is hard on roofs is coming, the owners get an email and a phone alert, and **Today** lists the open leads there, with a text ready to send. Leads added from the storm map never asked us for anything, so they are left out.
- People who signed up for storm alerts on the website get one email before and one after, at most one of each per week, between 8 AM and 7 PM. Nobody else does. The emails come from the Google account that ran setup; and tigercustom@gmail.com gets the replies.
- Storm emails must show a mailing address. It is not in this public file: fill in `MAIL_ADDRESS` near the top of the storm settings in your own pasted copy. The script remembers it within the hour, so later pastes can leave it blank. Until it has one, no storm emails go out.
- Every storm email has an unsubscribe link to `/stop/`. If someone replies STOP instead, type anything in their row's `Unsubscribed` column on the `Storm Signups` tab.
- On **Report**, at the bottom: **Email me a sample** sends both emails to the owners only, and **Turn storm emails off** stops them.

## Texts and repeat forms

- **Text** opens the phone's own texts with the words filled in. After it, the app asks if it was sent, and brings the person back tomorrow. The app cannot read texts, so tap **They texted back** when they answer.
- If someone with an open lead fills out the form again, the same lead is updated and both phones ring, at most once an hour for one person unless they ask for a new visit time. A new lead is made only if the old one is Won, Lost or Junk.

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
